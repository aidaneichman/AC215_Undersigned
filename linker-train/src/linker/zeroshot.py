"""Zero-shot frontier-model baseline on the frozen test set the linker is scored on.

Two ways to ask the model, both on the same 490 scored test passages:

  full    the passage and every candidate section of its rule; the model ranks its top 5.
  rerank  the same, but the model must choose among the linker's top 10 for that passage (the
          cascade idea, applied to every passage instead of the least sure 20%).

The passage is the linker's own query text without the instruction prefix: citations, section
numbers and headings masked, cut at 300 words. Labels and the passage's citations never reach the
prompt. Calls go through the Claude Code CLI (`claude -p`), so they run on a Claude plan, not an API
key. Every answer is cached by a hash of its prompt, so a rerun is free.

    uv run python src/main.py zeroshot --data DIR --linker ../docs/evidence/linker-train/in-pre
"""

from __future__ import annotations

import hashlib
import json
import random
import re
import subprocess
import tempfile
import threading
import time
from collections.abc import Callable
from concurrent.futures import ThreadPoolExecutor
from dataclasses import dataclass, field
from pathlib import Path

import numpy as np

from linker import data as D
from linker.metrics import accuracy, by_docket, paired

TOP = 5
MISS = 99  # labelled section not in the answer; scored as a miss at every k we report
SNIPPET_BUDGET = 6000  # words of section text per rule, shared across its sections
SNIPPET_MAX, SNIPPET_MIN = 400, 60
USAGE_KEYS = ("input_tokens", "cache_creation_input_tokens", "cache_read_input_tokens", "output_tokens")

SYSTEM = """You link passages from public comments on a proposed federal rule to the section of \
the rule each passage argues about.

Rule: {title} (docket {docket}).

Candidate sections, each with its heading and the start of its regulatory text:

{candidates}

You will get several passages, each from a public comment. Any section numbers, citations and \
headings the commenter wrote have been removed from the passage. Each passage is independent: \
judge each one on its own text.

For each passage, rank the {top} candidate sections it is most likely about, best first: the \
section whose requirements the commenter supports, opposes or asks to change. Judge by substance, \
not by shared words. Use the section refs exactly as listed (for example "{example}").

Answer with one JSON object and nothing else, mapping each passage id to its list of {top} refs:
{{"p1": ["ref", "ref", "ref", "ref", "ref"], "p2": [...]}}"""

RERANK_NOTE = "For each passage, only the refs listed under it are allowed. Rank {top} of those allowed refs."


@dataclass
class Candidate:
    ref: str
    heading: str
    snippet: str


def candidates(root: Path, rule: D.Rule) -> list[Candidate]:
    """The rule's sections in the order the linker ranks them, with heading and the start of the
    text. The word budget is split evenly, so a rule with few long sections shows more of each."""
    raw = json.loads((Path(root) / "rules" / f"{rule.docket}.json").read_text())
    text = {s["section"]: s["text"] for s in raw["sections"]}
    for c in raw["chunks"]:  # a section only present as chunks
        text.setdefault(c["section"], "")
        if c["section"] not in {s["section"] for s in raw["sections"]}:
            text[c["section"]] += " " + c["text"]
    per = max(SNIPPET_MIN, min(SNIPPET_MAX, SNIPPET_BUDGET // max(1, len(rule.sections))))
    out = []
    for s in rule.sections:
        words = text.get(s, "").split()
        snip = " ".join(words[:per]) + (" [...]" if len(words) > per else "")
        out.append(Candidate(s, rule.headings.get(s, ""), snip))
    return out


def rule_title(root: Path, docket: str) -> str:
    raw = json.loads((Path(root) / "rules" / f"{docket}.json").read_text())
    docs = raw.get("docs") or []
    for d in docs if isinstance(docs, list) else []:
        if isinstance(d, dict) and d.get("title"):
            return d["title"]
    return docket


def system_prompt(docket: str, title: str, cands: list[Candidate], rerank: bool) -> str:
    blocks = "\n".join(
        f'<section ref="{c.ref}">\n<heading>{c.heading}</heading>\n<text>{c.snippet}</text>\n</section>'
        for c in cands
    )
    s = SYSTEM.format(title=title, docket=docket, candidates=blocks, top=TOP, example=cands[0].ref)
    return s + ("\n\n" + RERANK_NOTE.format(top=TOP) if rerank else "")


def passage_text(p: dict) -> str:
    """What the linker reads, without its instruction prefix."""
    return " ".join(D.clean(p["masked"]).split()[: D.QUERY_MAX_WORDS])


def user_prompt(items: list[tuple[str, str, list[str]]], show_allowed: bool) -> str:
    """items: (id, passage text, allowed refs). The full list is already in the system prompt, so
    the allowed refs are printed per passage only for the rerank."""
    parts = []
    for pid, text, allowed in items:
        block = f'<passage id="{pid}">\n{text}\n</passage>'
        if show_allowed:
            block += f'\n<allowed id="{pid}">{", ".join(allowed)}</allowed>'
        parts.append(block)
    return "\n\n".join(parts)


# ---------- validation ----------


def norm_ref(r: object) -> str:
    return re.sub(r"^(§+|sec(tion)?\.?)\s*", "", str(r).strip(), flags=re.I).strip()


def parse_answer(
    text: str, ids: list[str], allowed: dict[str, list[str]]
) -> tuple[dict[str, list[str]], dict[str, str]]:
    """The model's text -> (id -> ranked refs, id -> problem). allowed maps id -> the refs it may use.

    A passage is good only with TOP distinct allowed refs. A bad passage keeps its usable refs (in
    order, duplicates and unknown refs dropped) so a failed re-ask still leaves its best answer."""
    got: dict[str, list[str]] = {}
    bad: dict[str, str] = {}
    try:
        obj = json.loads(text[text.index("{") : text.rindex("}") + 1])
        if not isinstance(obj, dict):
            raise ValueError
    except ValueError:
        return {i: [] for i in ids}, {i: "unparseable" for i in ids}
    for i in ids:
        raw = obj.get(i)
        if not isinstance(raw, list):
            got[i], bad[i] = [], "missing"
            continue
        refs, seen, problem = [], set(), None
        for r in raw:
            r = norm_ref(r)
            if r not in allowed[i]:
                problem = problem or "not_a_candidate"
            elif r in seen:
                problem = problem or "duplicate"
            else:
                refs.append(r)
                seen.add(r)
        if len(refs) < min(TOP, len(allowed[i])):
            problem = problem or "too_few"
        got[i] = refs[:TOP]
        if problem:
            bad[i] = problem
    return got, bad


# ---------- the model ----------


@dataclass
class Reply:
    text: str
    cost: float
    latency_s: float
    usage: dict
    model: str
    cached: bool = False


class ClaudeCLI:
    """`claude -p` with our own system prompt and no tools, run from an empty folder so no
    CLAUDE.md or project memory is read."""

    def __init__(self, model: str = "opus"):
        self.model = model
        self.cwd = tempfile.mkdtemp(prefix="zeroshot-")

    def __call__(self, system: str, user: str) -> Reply:
        cmd = [
            "claude", "-p", "--model", self.model, "--output-format", "json",
            "--tools", "", "--strict-mcp-config", "--disable-slash-commands",
            "--no-session-persistence", "--system-prompt", system,
        ]  # fmt: skip
        t0 = time.perf_counter()
        r = subprocess.run(cmd, input=user, capture_output=True, text=True, cwd=self.cwd, timeout=900)
        wall = time.perf_counter() - t0
        if r.returncode != 0 and not r.stdout.strip():
            raise RuntimeError(f"claude exited {r.returncode}: {r.stderr[-500:]}")
        out = json.loads(r.stdout)
        if out.get("is_error"):
            raise RuntimeError(f"claude error: {str(out.get('result'))[:500]}")
        u = out.get("usage", {})
        return Reply(
            text=out.get("result", ""),
            cost=float(out.get("total_cost_usd") or 0.0),
            latency_s=round(wall, 2),
            usage={k: u.get(k, 0) for k in USAGE_KEYS},  # fmt: skip
            model=",".join(out.get("modelUsage", {})) or self.model,
        )


def prompt_hash(model: str, system: str, user: str) -> str:
    return hashlib.sha256(f"{model}\0{system}\0{user}".encode()).hexdigest()[:20]


class Cache:
    """Raw answers by prompt hash: one JSON file per call, plus any committed ledger, so a rerun
    from a fresh checkout is free too. Stores the answer and its cost, never the prompt."""

    def __init__(self, folder: Path, ledgers: list[Path] = ()):
        self.folder = Path(folder)
        self.folder.mkdir(parents=True, exist_ok=True)
        self.known: dict[str, dict] = {}
        for led in ledgers:
            if led.exists():
                for line in led.read_text().splitlines():
                    e = json.loads(line)
                    self.known[e["hash"]] = e

    def get(self, h: str) -> Reply | None:
        f = self.folder / f"{h}.json"
        e = json.loads(f.read_text()) if f.exists() else self.known.get(h)
        if e is None:
            return None
        return Reply(e["text"], e["cost"], e["latency_s"], e["usage"], e["model"], cached=True)

    def put(self, h: str, r: Reply) -> None:
        e = {"text": r.text, "cost": r.cost, "latency_s": r.latency_s, "usage": r.usage, "model": r.model}
        (self.folder / f"{h}.json").write_text(json.dumps(e))


# ---------- the run ----------


@dataclass
class Run:
    ask: Callable[[str, str], Reply]
    cache: Cache
    model: str = "opus"
    budget: float = 40.0
    workers: int = 6
    spent: float = 0.0
    ledger: list[dict] = field(default_factory=list)
    stopped: bool = False
    _lock: threading.Lock = field(default_factory=threading.Lock)

    def call(self, mode, docket, system, items, show_allowed, attempt, qids) -> Reply | None:
        user = user_prompt(items, show_allowed)
        h = prompt_hash(self.model, system, user)
        r = self.cache.get(h)
        if r is None:
            with self._lock:
                if self.spent >= self.budget:
                    self.stopped = True
                    return None
            for tries in range(3):  # a CLI hiccup (rate limit, timeout) gets two more tries
                try:
                    r = self.ask(system, user)
                    break
                except (RuntimeError, subprocess.TimeoutExpired, json.JSONDecodeError) as e:
                    if tries == 2:
                        raise
                    print(f"retrying {docket} after: {str(e)[:200]}")
                    time.sleep(20 * (tries + 1))
            self.cache.put(h, r)
        with self._lock:
            if not r.cached:
                self.spent += r.cost
            self.ledger.append({
                "hash": h, "mode": mode, "docket": docket, "attempt": attempt,
                "passages": len(items), "qids": qids, "cost": r.cost,
                "latency_s": r.latency_s, "usage": r.usage, "model": r.model,
                "text": r.text,
            })  # fmt: skip
        return r

    def batch(self, mode, docket, system, items, show_allowed=False) -> tuple[dict, dict]:
        """One call for a batch, then one re-ask with only the passages whose answer failed."""
        allowed_all = {i[0]: i[2] for i in items}
        answers, problems = {}, {}
        todo = items
        for attempt in (1, 2):
            # Ids inside the prompt are p1..pN so the model never sees a hash; mapped back here.
            local = [(f"p{k + 1}", t, a) for k, (_, t, a) in enumerate(todo)]
            back = {f"p{k + 1}": q for k, (q, _, _) in enumerate(todo)}
            r = self.call(mode, docket, system, local, show_allowed, attempt, [q for q, _, _ in todo])
            if r is None:  # over budget
                problems.update({q: "not_asked" for q, _, _ in todo if q not in answers})
                break
            allowed = {lid: allowed_all[back[lid]] for lid, _, _ in local}
            got, bad = parse_answer(r.text, list(back), allowed)
            for lid, refs in got.items():
                q = back[lid]
                if lid not in bad or len(refs) >= len(answers.get(q, [])):
                    answers[q] = refs
                if lid in bad:
                    problems[q] = bad[lid]
                else:
                    problems.pop(q, None)
            todo = [it for it in todo if it[0] in problems]
            if not todo:
                break
        return answers, problems


def batches(passages: list[dict], size: int, seed: int) -> list[tuple[str, list[dict]]]:
    """Per docket, distinct passages in a seeded shuffle, cut into batches, so a batch mixes
    letters rather than reading one letter's passages together."""
    by: dict[str, dict[str, dict]] = {}
    for p in passages:
        by.setdefault(p["docket"], {}).setdefault(p["qid"], p)
    out = []
    for docket in sorted(by):
        ps = sorted(by[docket].values(), key=lambda p: p["qid"])
        random.Random(seed).shuffle(ps)
        out += [(docket, ps[i : i + size]) for i in range(0, len(ps), size)]
    return out


def run_mode(
    run: Run, mode: str, root: Path, rules: dict[str, D.Rule], passages: list[dict],
    linker_top: dict[str, list[str]], size: int, seed: int,
) -> tuple[dict[str, list[str]], dict[str, str]]:  # fmt: skip
    rerank = mode == "rerank"
    systems = {
        d: system_prompt(d, rule_title(root, d), candidates(root, rules[d]), rerank)
        for d in {p["docket"] for p in passages}
    }
    jobs = []
    for docket, ps in batches(passages, size, seed):
        full = rules[docket].sections
        items = [(p["qid"], passage_text(p), linker_top[p["qid"]] if rerank else full) for p in ps]
        jobs.append((docket, items))

    answers, problems = {}, {}
    with ThreadPoolExecutor(run.workers) as ex:
        for a, pr in ex.map(lambda j: run.batch(mode, j[0], systems[j[0]], j[1], rerank), jobs):
            answers.update(a)
            problems.update(pr)
    return answers, problems


# ---------- scoring ----------


def ranks_for(test: list[dict], answers: dict[str, list[str]], tail: dict[str, list[str]] | None = None):
    """One rank per scored passage. With tail, the linker's remaining top 10 follow the model's 5."""
    out = []
    for p in test:
        top = list(answers.get(p["qid"], []))
        if tail is not None:
            top += [s for s in tail[p["qid"]] if s not in top]
        out.append(top.index(p["section"]) + 1 if p["section"] in top else MISS)
    return out


def mrr_at(ranks: list[int], k: int) -> float:
    return round(sum(1 / r for r in ranks if r <= k) / len(ranks), 4)


def load_linker(run: Path) -> tuple[dict[tuple[str, str], int], dict[str, list[str]]]:
    """The linker's test predictions: rank per (qid, label) and top 10 per qid."""
    ranks, top = {}, {}
    for line in (Path(run) / "predictions.jsonl").read_text().splitlines():
        p = json.loads(line)
        if p["split"] == "test":
            ranks[(p["qid"], p["label"])] = p["rank"]
            top[p["qid"]] = p["top10"]
    return ranks, top


def score(test: list[dict], methods: dict[str, list[int]], base: str = "linker") -> dict:
    """Accuracy, MRR, per docket and the paired difference against base, all resampling comments."""
    comments = [p["comment"] for p in test]
    dockets = [p["docket"] for p in test]
    out = {}
    for name, ranks in methods.items():
        m = accuracy(ranks, comments, ks=(1, 3, 5))
        m["mrr@5"] = mrr_at(ranks, 5)
        m["by_docket"] = {d: v["acc@1"] for d, v in by_docket(ranks, comments, dockets, ks=(1,)).items()}
        if name != base:
            m[f"minus_{base}_points"] = {
                f"acc@{k}": paired(ranks, methods[base], comments, k=k) for k in (1, 3, 5)
            }
        out[name] = m
    return out


def spend(ledger: list[dict], mode: str, n_passages: int) -> dict:
    calls = [e for e in ledger if e["mode"] == mode]
    cost = sum(e["cost"] for e in calls)
    lat = sum(e["latency_s"] for e in calls)
    return {
        "calls": len(calls),
        "reasked_calls": sum(e["attempt"] == 2 for e in calls),
        "usd": round(cost, 4),
        "usd_per_1000_passages": round(1000 * cost / n_passages, 2),
        "model_seconds_per_passage": round(lat / n_passages, 2),
        "median_seconds_per_call": round(float(np.median([e["latency_s"] for e in calls] or [0])), 2),
        "tokens": {
            k: sum(e["usage"].get(k, 0) for e in calls)
            for k in (
                "input_tokens",
                "cache_creation_input_tokens",
                "cache_read_input_tokens",
                "output_tokens",
            )
        },
        "models": sorted({e["model"] for e in calls}),
    }


def time_linker(onnx_dir: Path, texts: list[str]) -> dict:
    """Seconds per passage to embed the query with the served ONNX model on this CPU, one at a time.
    Section windows are embedded once per rule at startup, so ranking adds one matrix product."""
    import onnxruntime as ort
    from tokenizers import Tokenizer

    sess = ort.InferenceSession(str(onnx_dir / "model.onnx"), providers=["CPUExecutionProvider"])
    tok = Tokenizer.from_file(str(onnx_dir / "tokenizer.json"))
    tok.enable_truncation(384)
    windows = np.random.default_rng(0).standard_normal((300, 384)).astype(np.float32)

    def one(t):
        e = tok.encode(D.QUERY_PREFIX + t)
        feed = {
            "input_ids": np.array([e.ids], dtype=np.int64),
            "attention_mask": np.array([e.attention_mask], dtype=np.int64),
            "token_type_ids": np.array([e.type_ids], dtype=np.int64),
        }
        v = sess.run(None, feed)[0][0, 0]
        return windows @ (v / np.linalg.norm(v))

    for t in texts[:10]:
        one(t)
    t0 = time.perf_counter()
    for t in texts:
        one(t)
    s = (time.perf_counter() - t0) / len(texts)
    return {
        "seconds_per_passage": round(s, 4),
        "passages": len(texts),
        "device": "CPU, one passage at a time",
    }


def main(args) -> None:
    root = Path(args.data)
    data = D.load(root)
    test = D.scored(data.test, data.rules)
    linker_rank, linker_top = load_linker(Path(args.linker))
    out = Path(args.out)
    out.mkdir(parents=True, exist_ok=True)
    ledger_path = out / "ledger.jsonl"
    cache = Cache(Path(args.cache), [ledger_path])
    run = Run(ClaudeCLI(args.model), cache, model=args.model, budget=args.budget, workers=args.workers)

    modes = ["full", "rerank"] if args.rerank else ["full"]
    answers, problems = {}, {}
    for mode in modes:
        answers[mode], problems[mode] = run_mode(
            run, mode, root, data.rules, test, linker_top, args.batch, args.seed
        )
        print(f"{mode}: {len(answers[mode])} answered, {len(problems[mode])} flagged, ${run.spent:.2f} spent")
        if run.stopped:
            print(f"stopped: spend passed ${args.budget}")
            break

    ledger = sorted(run.ledger, key=lambda e: (e["mode"], e["docket"], e["attempt"], e["hash"]))
    ledger_path.write_text("".join(json.dumps(e) + "\n" for e in ledger))

    methods = {"linker": [linker_rank[(p["qid"], p["section"])] for p in test]}
    names = {"full": "zero_shot", "rerank": "rerank_linker_top10"}
    for mode in answers:
        tail = linker_top if mode == "rerank" else None
        methods[names[mode]] = ranks_for(test, answers[mode], tail)
    metrics = {
        "n": len(test),
        "distinct_passages": len({p["qid"] for p in test}),
        "comments": len({p["comment"] for p in test}),
        "model": args.model,
        "batch": args.batch,
        "seed": args.seed,
        "methods": score(test, methods),
        "cost": {names[m]: spend(ledger, m, len({p["qid"] for p in test})) for m in answers},
        "parallel_calls": args.workers,
        "problems_after_reask": {names[m]: _count(problems[m]) for m in problems},
        "total_usd_this_run": round(run.spent, 4),
        "total_usd_all_calls": round(sum(e["cost"] for e in ledger), 4),
    }
    if args.onnx and Path(args.onnx).exists():
        metrics["linker_latency"] = time_linker(Path(args.onnx), [passage_text(p) for p in test])
    (out / "metrics.json").write_text(json.dumps(metrics, indent=1) + "\n")
    with (out / "predictions.jsonl").open("w") as f:
        for i, p in enumerate(test):
            row = {"qid": p["qid"], "docket": p["docket"], "comment": p["comment"], "label": p["section"]}
            row["linker_rank"] = methods["linker"][i]
            for mode in answers:
                row[f"{names[mode]}_top5"] = answers[mode].get(p["qid"], [])
                row[f"{names[mode]}_rank"] = methods[names[mode]][i]
                if p["qid"] in problems[mode]:
                    row[f"{names[mode]}_problem"] = problems[mode][p["qid"]]
            f.write(json.dumps(row) + "\n")
    print(
        json.dumps(
            {k: {m: v[m] for m in ("acc@1", "acc@3", "acc@5", "mrr")} for k, v in metrics["methods"].items()}
        )
    )


def _count(problems: dict[str, str]) -> dict[str, int]:
    out: dict[str, int] = {}
    for v in problems.values():
        out[v] = out.get(v, 0) + 1
    return out
