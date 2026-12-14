"""Score the cascade on the frozen test passages, against the linker alone.

    uv run python -m reader.evaluate                    # fake backend: checks the plumbing, free
    READER_BACKEND=anthropic uv run python -m reader.evaluate --sample 10   # a few real calls
    READER_BACKEND=anthropic uv run python -m reader.evaluate              # the full run

Inputs:
  --data   data/linking (DVC): test.json for each passage's masked text, rules/ for section text.
  --preds  the served linker's predictions on those passages: top 10 sections and margin for each.
           Default: the run behind the served model (`in-pre`, 65.5% top-1), read from the bucket.
  --cutoff the margin below which /link sets needs_reader; default 0.0265, the served model's.

Only flagged passages (margin under the cutoff) reach the readers; the rest keep the linker's
answer at no cost. Top-1 and top-5 are reported for the linker alone, the linker + small reader
(passages the small reader does not settle keep the linker's answer) and the full cascade. Passages
sent to the human queue are scored on their provisional answer, since no person has reviewed them.

Writes to --out: report.md, report.json, decisions.jsonl, steps.jsonl (one line per model call) and
human_queue.jsonl. --out defaults to reader/out/, which git ignores.
"""

from __future__ import annotations

import argparse
import json
import random
import re
import sys
import time
from collections import Counter
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

from reader.backends import make_backend
from reader.read import Candidate, ReaderConfig, read

SERVED_PREDS = "gs://ac215-undersigned-data/linker-runs/in-pre-us-east1-1029-1444/predictions.jsonl"
SERVED_CUTOFF = 0.0265
N_FROZEN = 490
MASK_TOKENS = re.compile(r"\[(CITATION|NUM|PARA|PART|HEADING)\]")


def clean(text: str) -> str:
    """The passage a model reads: mask tokens dropped (as linker-train's data.clean)."""
    return re.sub(r"\s+", " ", MASK_TOKENS.sub(" ", text)).strip()


def read_lines(path: str) -> list[str]:
    if path.startswith("gs://"):
        import gcsfs  # the `gcs` extra

        with gcsfs.GCSFileSystem().open(path, "r") as f:
            return f.read().splitlines()
    return Path(path).read_text().splitlines()


def load(data: Path, preds_path: str) -> tuple[list[dict], dict[str, dict[str, tuple[str, str]]]]:
    """Test predictions joined to passage text, and each rule's sections: ref -> (heading, text)."""
    texts = {p["qid"]: clean(p["masked"]) for p in json.loads((data / "test.json").read_text())}
    preds = [json.loads(line) for line in read_lines(preds_path)]
    preds = [p for p in preds if p["split"] == "test"]
    for p in preds:
        p["text"] = texts[p["qid"]]
    rules: dict[str, dict[str, tuple[str, str]]] = {}
    for path in sorted((data / "rules").glob("*.json")):
        raw = json.loads(path.read_text())
        secs = {s["section"]: (s["heading"], s["text"]) for s in raw["sections"]}
        for c in raw["chunks"]:  # a section the chunks have but the section list lacks
            if c["section"] not in secs:
                secs[c["section"]] = (c["heading"], c["text"])
        rules[raw["docket"]] = secs
    return preds, rules


def candidates(pred: dict, rules: dict) -> list[Candidate]:
    secs = rules[pred["docket"]]
    return [
        Candidate(ref, *secs.get(ref, ("", "")), rank=i)
        for i, ref in enumerate(pred["top10"], start=1)
    ]


def rank_of(label: str, ranking: list[str]) -> int:
    return ranking.index(label) + 1 if label in ranking else 99


def interval(hits: list[bool], comments: list[str], reps: int = 2000, seed: int = 0) -> list[float]:
    """Mean and 95% interval, resampling whole comments (as linker-train's report does)."""
    by: dict[str, list[bool]] = {}
    for h, c in zip(hits, comments, strict=True):
        by.setdefault(c, []).append(h)
    groups = list(by.values())
    rng = random.Random(seed)
    stats = []
    for _ in range(reps):
        pick = [groups[rng.randrange(len(groups))] for _ in groups]
        flat = [h for g in pick for h in g]
        stats.append(sum(flat) / len(flat))
    stats.sort()
    mean = sum(hits) / len(hits)
    return [round(100 * mean, 1), round(100 * stats[int(0.025 * reps)], 1),
            round(100 * stats[int(0.975 * reps)], 1)]  # fmt: skip


def small_only_ranking(pred: dict, decision: dict) -> list[str]:
    """Where the cascade would stop after the small reader: its pick if it settled the passage."""
    if decision["decided_by"] == "reader_small":
        return decision["ranking"]
    return pred["top10"]


def run(args: argparse.Namespace) -> dict:
    preds, rules = load(Path(args.data), args.preds)
    if not args.sample and len(preds) != N_FROZEN:
        print(f"warning: {len(preds)} test predictions, expected {N_FROZEN}", file=sys.stderr)
    flagged = [p for p in preds if p["margin"] < args.cutoff]
    if args.sample:
        flagged = random.Random(args.seed).sample(flagged, min(args.sample, len(flagged)))
    backend = make_backend(args.backend)
    config = ReaderConfig(use_small=not args.large_only)
    out = Path(args.out)
    out.mkdir(parents=True, exist_ok=True)
    print(
        f"{len(preds)} test passages, {len(flagged)} flagged for the readers "
        f"(margin < {args.cutoff}), backend {backend.name}",
        file=sys.stderr,
    )

    steps_f = (out / "steps.jsonl").open("w")

    def one(pred: dict) -> dict:
        def on_step(event: dict) -> None:
            steps_f.write(json.dumps({"qid": pred["qid"], "label": pred["label"], **event}) + "\n")

        d = read(pred["text"], candidates(pred, rules), backend, config, on_step).to_dict()
        return {"qid": pred["qid"], "label": pred["label"], "comment": pred["comment"],
                "docket": pred["docket"], "linker_rank": pred["rank"], **d}  # fmt: skip

    start = time.perf_counter()
    with ThreadPoolExecutor(args.workers) as pool:
        decisions = list(pool.map(one, flagged))
    steps_f.close()
    wall = time.perf_counter() - start

    with (out / "decisions.jsonl").open("w") as f:
        for d in decisions:
            f.write(json.dumps(d) + "\n")
    with (out / "human_queue.jsonl").open("w") as f:
        for d in decisions:
            if d["needs_human"]:
                pred_text = next(p["text"] for p in flagged if p["qid"] == d["qid"])
                f.write(json.dumps({"qid": d["qid"], "docket": d["docket"], "text": pred_text,
                                    "reason": d["human_reason"], "provisional": d["section"],
                                    "candidates": d["ranking"][:5]}) + "\n")  # fmt: skip

    by_key = {(d["qid"], d["label"]): d for d in decisions}
    # Score on every passage for a full run; on the sampled flagged ones only for a sample.
    scored = flagged if args.sample else preds
    comments = [p["comment"] for p in scored]
    rows = {}
    full = "linker + large reader only" if args.large_only else "linker + small + large reader"
    rankings = {"linker": lambda p, d: p["top10"]}
    if not args.large_only:
        rankings["linker + small reader"] = lambda p, d: (
            small_only_ranking(p, d) if d else p["top10"]
        )
    rankings[full] = lambda p, d: d["ranking"] if d else p["top10"]
    for name, fn in rankings.items():
        ranks = [rank_of(p["label"], fn(p, by_key.get((p["qid"], p["label"])))) for p in scored]
        rows[name] = {
            "top1": interval([r == 1 for r in ranks], comments),
            "top5": round(100 * sum(r <= 5 for r in ranks) / len(ranks), 1),
        }
    total_cost = sum(d["cost_usd"] for d in decisions)
    small_cost = sum(
        s["cost_usd"] for d in decisions for s in d["steps"] if s["level"] == "reader_small"
    )
    rows["linker"]["usd_per_1000"] = 0.0
    if not args.large_only:
        rows["linker + small reader"]["usd_per_1000"] = round(1000 * small_cost / len(scored), 2)
    rows[full]["usd_per_1000"] = round(1000 * total_cost / len(scored), 2)

    decided = Counter(d["decided_by"] for d in decisions)
    checks = Counter(s["check"] for d in decisions for s in d["steps"] if s["check"])
    report = {
        "backend": backend.name,
        "preds": args.preds,
        "cutoff": args.cutoff,
        "sample": args.sample or None,
        "n_scored": len(scored),
        "n_flagged": len(flagged),
        "reached_large": sum(
            any(s["level"] == "reader_large" for s in d["steps"]) for d in decisions
        ),
        "decided_by": dict(decided),
        "human_reasons": dict(Counter(d["human_reason"] for d in decisions if d["needs_human"])),
        "failed_checks": dict(checks),
        "total_usd": round(total_cost, 4),
        "wall_s": round(wall, 1),
        "config": vars(config),
        "methods": rows,
    }
    (out / "report.json").write_text(json.dumps(report, indent=2) + "\n")
    (out / "report.md").write_text(markdown(report))
    return report


def markdown(r: dict) -> str:
    scope = (
        f"a sample of {r['n_scored']} flagged passages (not comparable with the full-set numbers)"
        if r["sample"]
        else f"all {r['n_scored']} frozen test passages"
    )
    lines = [
        "# Reader cascade on the frozen test set",
        "",
        f"Backend `{r['backend']}`, scored on {scope}. {r['n_flagged']} passages flagged "
        f"(margin < {r['cutoff']}), {r['reached_large']} reached the large reader, "
        f"{r['decided_by'].get('human', 0)} went to the human queue. "
        f"Total cost ${r['total_usd']:.4f}.",
        "",
        "| Method | Top-1 (95% interval) | Top-5 | $ per 1,000 passages |",
        "|---|---|---|---|",
    ]
    for name, m in r["methods"].items():
        t = m["top1"]
        lines.append(
            f"| {name} | {t[0]}% ({t[1]} to {t[2]}) | {m['top5']}% | {m['usd_per_1000']:.2f} |"
        )
    lines += [
        "",
        "For comparison (`docs/linker-results.md`): the offline replay 70.7% top-1 at $1.33; "
        "Sonnet on "
        "every passage 75.4% at $19.58 (232 passages).",
        "",
        f"Decided by: {r['decided_by']}. Human queue reasons: {r['human_reasons']}. "
        f"Failed checks: {r['failed_checks'] or 'none'}.",
        "",
    ]
    return "\n".join(lines)


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(
        description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter
    )
    root = Path(__file__).resolve().parents[3]
    ap.add_argument("--data", default=str(root / "data" / "linking"))
    ap.add_argument("--preds", default=SERVED_PREDS)
    ap.add_argument("--cutoff", type=float, default=SERVED_CUTOFF)
    ap.add_argument(
        "--backend",
        default=None,
        help="fake | anthropic | vertex (default READER_BACKEND)",
    )
    ap.add_argument(
        "--large-only", action="store_true",
        help="skip the small reader: the large reader reads every flagged passage (baseline)",
    )  # fmt: skip
    ap.add_argument("--sample", type=int, default=0, help="read only this many flagged passages")
    ap.add_argument("--seed", type=int, default=0)
    ap.add_argument("--workers", type=int, default=4, help="passages read at once")
    ap.add_argument("--out", default=str(root / "reader" / "out"))
    report = run(ap.parse_args(argv))
    print(markdown(report))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
