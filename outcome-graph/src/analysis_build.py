"""Build the analysis bundle for one rule from the argument graph's output (plan item F0).

The argument graph (argument-graph/) reads every passage of every letter and writes claims, the
judged pairs and the issues they form. This script adds what Oversight's analysis pages need and
writes it as a small bundle that Oversight loads (src/analysis.py):

  letters        each letter's organization, commenter type and campaign
  claims         each claim with its issue and its side of that issue
  issues         independent backers and opponents, theme, nearest agency ask
  themes         issues grouped by embedding similarity, each named and given an icon
  sections       the rule sections the issues concern
  organizations  organizations (never individuals) with their letters

Rerun it in one command whenever the argument graph is rebuilt, for example after pair judging:

    uv run python src/analysis_build.py --docket EPA-HQ-OW-2022-0801 \\
        --data ~/Downloads/ac215_Undersigned/data \\
        --graph ~/Downloads/f0-run/data/derived/graph/EPA-HQ-OW-2022-0801

The schema is in docs/analysis-bundle.md. Embeddings, theme names and icon matches are cached, so a
rerun embeds and names only what changed. Theme names cost one `claude -p` call per build (the
laptop's Claude Code login, never an API key); --no-names uses the top words instead.
"""

from __future__ import annotations

import argparse
import datetime as dt
import hashlib
import json
import math
import re
import shutil
import subprocess
import sys
import tarfile
import tempfile
from collections import Counter, defaultdict
from collections.abc import Callable
from pathlib import Path

import numpy as np
import pandas as pd

sys.path.insert(0, str(Path(__file__).resolve().parent))
from analysis import SCHEMA_VERSION, commenter_type, organization_from_title
from store import org_key

ROOT = Path(__file__).resolve().parents[2]
Embed = Callable[[list[str]], np.ndarray]

LUCIDE_VERSION = "1.90.0"
GENERIC_ICON = "messages-square"
ICON_THRESHOLD = 0.70  # cosine between a theme name and an icon's name and tags; below it, the generic icon
ASK_THRESHOLD = 0.82  # cosine between an issue and the agency's nearest ask; below it, no ask is shown
NAME_MODEL = "sonnet"
NAME_MAX_USD = 5.0
STOP = frozenset(
    """a an the of to and or for in on at by with from as is are be been was were that this these those
    it its their they them we our us epa rule proposed final should would could must may will can not no
    any all more less than also such which who what when where how other each per into under over about
    lcri lcrr require requirement requirements systems system water provide include including""".split()  # noqa: SIM905
)


# ------------------------------------------------------------------ embeddings, cached by text
def fastembed_embedder() -> Embed:
    from fastembed import TextEmbedding

    model = TextEmbedding("BAAI/bge-small-en-v1.5")

    def embed(texts: list[str]) -> np.ndarray:
        return np.array(list(model.embed(texts, batch_size=64)), dtype=np.float32)

    return embed


class VecCache:
    """Unit vectors keyed by sha1 of the text, kept in one .npz file between runs."""

    def __init__(self, path: Path | None, embed: Embed):
        self.path, self.embed, self.vecs = path, embed, {}
        if path and path.exists():
            with np.load(path) as z:
                self.vecs = {k: z[k] for k in z.files}
        self.added = 0

    def __call__(self, texts: list[str]) -> np.ndarray:
        keys = [hashlib.sha1(t.encode()).hexdigest() for t in texts]
        todo = list(dict.fromkeys(k for k in keys if k not in self.vecs))
        if todo:
            first = {k: t for k, t in zip(keys, texts, strict=True)}
            for i in range(0, len(todo), 2048):  # saved as it goes, so a stopped run resumes
                part = todo[i : i + 2048]
                out = unit(np.asarray(self.embed([first[k] for k in part]), dtype=np.float32))
                self.vecs.update(zip(part, out, strict=True))
                self.added += len(part)
                self.save()
        if not keys:
            return np.zeros((0, 384), dtype=np.float32)
        return np.stack([self.vecs[k] for k in keys])

    def save(self) -> None:
        if self.path and self.added:
            self.path.parent.mkdir(parents=True, exist_ok=True)
            tmp = self.path.with_suffix(".tmp.npz")
            np.savez(tmp, **self.vecs)
            tmp.replace(self.path)
            self.added = 0


def unit(v: np.ndarray) -> np.ndarray:
    return v / (np.linalg.norm(v, axis=-1, keepdims=True) + 1e-12)


# ------------------------------------------------------------------ inputs
def read_titles(raw_dir: Path) -> dict[str, str]:
    """Regulations.gov document id -> title ("Comment submitted by ...")."""
    out = {}
    p = raw_dir / "comments_index.jsonl"
    if p.exists():
        for line in p.read_text().splitlines():
            if line.strip():
                r = json.loads(line)
                out[r["id"]] = r.get("title") or ""
    return out


def letters_table(
    letters: pd.DataFrame, assignments: pd.DataFrame, campaigns: pd.DataFrame,
    titles: dict[str, str], passages: pd.DataFrame, claims: pd.DataFrame,
) -> pd.DataFrame:  # fmt: skip
    """One row per letter: who sent it, its type, its campaign, and whether it was read."""
    camp = dict(zip(assignments["letter_id"], assignments["campaign_id"], strict=True))
    size = dict(zip(campaigns["campaign_id"], campaigns["n_letters"].astype(int), strict=True))
    rep = dict(zip(campaigns["campaign_id"], campaigns["representative_letter_id"], strict=True))
    n_pass = passages.groupby("letter_id").size().to_dict()
    n_claims = claims.groupby("letter_id").size().to_dict()
    rows = []
    for r in letters.itertuples():
        title = titles.get(r.record_id) or titles.get(r.letter_id) or ""
        org = organization_from_title(title)
        kind = commenter_type(org)
        cid = camp.get(r.letter_id)
        cid = cid if isinstance(cid, str) and cid else None
        rows.append({
            "letter_id": r.letter_id,
            "record_id": r.record_id,
            # People are never named: an individual's or unknown sender's name is not kept.
            "organization": org if kind not in ("individual", "unknown") else None,
            "org_key": org_key(org) if kind not in ("individual", "unknown") else None,
            "commenter_type": kind,
            "campaign_id": cid,
            "campaign_size": size.get(cid, 1) if cid else 1,
            "is_campaign_copy": bool(cid) and rep.get(cid) != r.letter_id,
            "n_passages": int(n_pass.get(r.letter_id, 0)),
            "n_claims": int(n_claims.get(r.letter_id, 0)),
            "receive_date": r.receive_date,
        })  # fmt: skip
    return pd.DataFrame(rows)


# ------------------------------------------------------------------ issue ids, sides and backers
def stable_issue_ids(claim_issues: pd.DataFrame) -> dict[str, str]:
    """The argument graph numbers issues afresh on every run. Here an issue is named by its lowest
    claim id (claims keep their ids), so saved work still finds its issue after a rebuild:
    I000123 is the issue that holds claim C000123 (analysis.resolve_issue)."""
    low = claim_issues.groupby("issue_id")["claim_id"].min()
    return {i: "I" + str(c).removeprefix("C") for i, c in low.items()}


def unit_of(letter_id: str, campaign_id) -> str:
    """The independent unit behind a claim: its campaign (copies count once) or its letter."""
    return f"campaign:{campaign_id}" if isinstance(campaign_id, str) and campaign_id else letter_id


def sides(claims: pd.DataFrame, pairs: pd.DataFrame) -> dict[str, str]:
    """claim_id -> "for" or "against" its issue.

    Within an issue, claims joined by same_ask form camps; same_issue_opposite_side pairs join
    camps on opposite sides. The camp with the most independent backers is "for"; camps reached
    across an odd number of opposite-side links are "against". Without judged pairs every claim is
    "for".
    """
    out = {c: "for" for c in claims["claim_id"]}
    if pairs.empty or "verdict" not in pairs:
        return out
    issue_of = dict(zip(claims["claim_id"], claims["issue_id"], strict=True))
    units = {r.claim_id: unit_of(r.letter_id, r.campaign_id) for r in claims.itertuples()}
    parent = {c: c for c in out}

    def find(x):
        while parent[x] != x:
            parent[x] = parent[parent[x]]
            x = parent[x]
        return x

    same = pairs[pairs["verdict"] == "same_ask"]
    for a, b in zip(same["claim_a"], same["claim_b"], strict=True):
        if a in parent and b in parent and issue_of[a] == issue_of[b]:
            parent[find(a)] = find(b)
    opp = pairs[pairs["verdict"] == "same_issue_opposite_side"]
    links = defaultdict(set)
    for a, b in zip(opp["claim_a"], opp["claim_b"], strict=True):
        if a in parent and b in parent and issue_of[a] == issue_of[b]:
            ra, rb = find(a), find(b)
            if ra != rb:
                links[ra].add(rb)
                links[rb].add(ra)
    if not links:
        return out
    camp_units = defaultdict(set)
    for c in out:
        camp_units[find(c)].add(units[c])
    by_issue = defaultdict(list)
    for root in camp_units:
        by_issue[issue_of[root]].append(root)
    colour = {}
    for roots in by_issue.values():
        for start in sorted(roots, key=lambda r: (-len(camp_units[r]), r)):
            if start in colour:
                continue
            colour[start] = 0
            queue = [start]
            while queue:
                x = queue.pop()
                for y in links[x]:
                    if y not in colour:
                        colour[y] = 1 - colour[x]
                        queue.append(y)
    for c in out:
        if colour.get(find(c), 0) == 1:
            out[c] = "against"
    return out


def issue_table(
    issues: pd.DataFrame, claims: pd.DataFrame, vecs: np.ndarray
) -> tuple[pd.DataFrame, np.ndarray]:
    """Per issue: backers and opponents counted as independent units, and the issue's vector."""
    pos = {c: i for i, c in enumerate(claims["claim_id"])}
    rows, ivecs = [], []
    by_issue = claims.groupby("issue_id", sort=False)
    labels = dict(zip(issues["issue_id"], issues["label"], strict=True))
    for iss in issues.itertuples():
        if iss.issue_id not in by_issue.groups:
            continue
        g = by_issue.get_group(iss.issue_id)
        u = [unit_of(a, b) for a, b in zip(g["letter_id"], g["campaign_id"], strict=True)]
        g = g.assign(unit=u)
        fo, ag = g[g["side"] == "for"], g[g["side"] == "against"]
        idx = [pos[c] for c in g["claim_id"]]
        v = unit(vecs[idx].mean(axis=0))
        label = labels[iss.issue_id]
        label_claim = iss.label_claim_id
        if label_claim not in set(fo["claim_id"]) and len(fo):
            # the medoid sat on the minority side: label the issue from its majority side instead
            fidx = [pos[c] for c in fo["claim_id"]]
            best = fo.iloc[int(np.argmax(vecs[fidx] @ unit(vecs[fidx].mean(axis=0))))]
            label = best["ask"] if isinstance(best["ask"], str) and best["ask"] else best["quote"]
            label_claim = best["claim_id"]
        stances = Counter(g["stance"].fillna("other"))
        rows.append({
            "issue_id": iss.issue_id,
            "section_ref": iss.section_ref,
            "label": label,
            "label_claim_id": label_claim,
            "n_claims": len(g),
            "n_letters": int(g["letter_id"].nunique()),
            "n_letters_incl_copies": int(iss.n_letters_incl_copies),
            "n_campaigns": int(g["campaign_id"].dropna().nunique()),
            "backers": int(fo["unit"].nunique()),
            "opponents": int(ag["unit"].nunique()),
            "independent": int(g["unit"].nunique()),
            "stances": json.dumps(dict(sorted(stances.items()))),
            "significant": bool(iss.significant),
            "evidence": sorted({e for x in g["evidence_type"] for e in (list(x) if x is not None else [])}),
        })  # fmt: skip
        ivecs.append(v)
    return pd.DataFrame(rows), np.array(ivecs, dtype=np.float32).reshape(len(rows), -1)


# ------------------------------------------------------------------ themes
def theme_count(n_issues: int) -> int:
    """Themes per rule: about sqrt(issues)/4, between 8 and 30, never more than the issues."""
    return max(1, min(n_issues, min(30, max(8, round(math.sqrt(max(n_issues, 1)) / 4)))))


def kmeans(vecs: np.ndarray, weights: np.ndarray, k: int, seed: int = 0, iters: int = 40) -> np.ndarray:
    """Weighted spherical k-means with k-means++ starts. Returns each row's cluster, 0..k-1."""
    n = len(vecs)
    if n == 0:
        return np.zeros(0, dtype=int)
    k = min(k, n)
    rng = np.random.default_rng(seed)
    w = weights / weights.sum()
    centres = [vecs[rng.choice(n, p=w)]]
    for _ in range(1, k):
        d = 1 - np.max(vecs @ np.array(centres).T, axis=1)
        p = np.clip(d, 0, None) * w
        p = p / p.sum() if p.sum() > 0 else w
        centres.append(vecs[rng.choice(n, p=p)])
    c = np.array(centres)
    lab = np.zeros(n, dtype=int)
    for it in range(iters):
        new = np.argmax(vecs @ c.T, axis=1)
        if it and np.array_equal(new, lab):
            break
        lab = new
        for j in range(k):
            m = lab == j
            if m.any():
                c[j] = unit((vecs[m] * weights[m, None]).sum(axis=0))
    # number themes by size, largest first, so ids are stable for the same input
    order = np.argsort(-np.bincount(lab, weights=weights, minlength=k), kind="stable")
    rank = np.empty(k, dtype=int)
    rank[order] = np.arange(k)
    return rank[lab]


def top_words(texts: list[str], n: int = 3) -> list[str]:
    c = Counter(w for t in texts for w in dict.fromkeys(re.findall(r"[a-z][a-z\-]{2,}", t.lower())) if w not in STOP)
    return [w for w, _ in c.most_common(n)]


def theme_samples(issues: pd.DataFrame, ivecs: np.ndarray, centre: np.ndarray, n: int = 14) -> list[str]:
    """The labels that best show a theme: its most-backed issues near its centre."""
    score = (ivecs @ centre) + 0.05 * np.log1p(issues["independent"].to_numpy())
    return [str(x)[:220] for x in issues["label"].to_numpy()[np.argsort(-score)[:n]]]


def name_prompt(samples: dict[int, list[str]]) -> str:
    blocks = "\n\n".join(
        f"THEME {t}\n" + "\n".join(f"- {s}" for s in ss) for t, ss in sorted(samples.items())
    )
    return (
        "Below are groups of points public commenters made on an EPA drinking water rule (lead and "
        "copper pipes, sampling, notices). Give each group a short neutral name of two to four words "
        "that a staff analyst would use as a heading, in sentence case. No verbs telling EPA what to "
        "do, no quotation marks, and different names for different groups.\n\n"
        f"{blocks}\n\nReply with JSON only: {{\"names\": {{\"<theme number>\": \"<name>\"}}}}"
    )


def claude_names(prompt: str, model: str = NAME_MODEL) -> tuple[dict[str, str], float]:
    """One `claude -p` call. Runs in an empty folder so no repo instructions or tools apply."""
    if not shutil.which("claude"):
        raise RuntimeError("claude CLI not found")
    cmd = ["claude", "-p", "--model", model, "--output-format", "json", "--tools", "",
           "--setting-sources", "", "--strict-mcp-config", "--no-session-persistence"]  # fmt: skip
    with tempfile.TemporaryDirectory() as d:
        r = subprocess.run(cmd, check=False, input=prompt, capture_output=True, text=True, cwd=d, timeout=600)
    out = json.loads(r.stdout)
    if out.get("is_error"):
        raise RuntimeError(str(out)[:500])
    text = out["result"]
    m = re.search(r"\{.*\}", text, re.DOTALL)
    names = json.loads(m.group(0))["names"] if m else {}
    return {str(k): str(v).strip().strip(".") for k, v in names.items()}, float(out.get("total_cost_usd") or 0)


def name_themes(
    samples: dict[int, list[str]], cache: dict, namer: Callable[[str], tuple[dict, float]] | None,
    max_usd: float,
) -> tuple[dict[int, str], float, str]:  # fmt: skip
    """Theme number -> name. Names are cached by the theme's sample labels; one call names the rest."""
    sig = {t: hashlib.sha1("\n".join(ss).encode()).hexdigest()[:16] for t, ss in samples.items()}
    names = {t: cache[s] for t, s in sig.items() if s in cache}
    todo = {t: ss for t, ss in samples.items() if t not in names}
    usd, how = 0.0, "cache" if not todo else "words"
    if todo and namer and max_usd > 0:
        try:
            got, usd = namer(name_prompt(todo))
            for t in todo:
                if got.get(str(t)):
                    names[t] = got[str(t)]
                    cache[sig[t]] = got[str(t)]
            how = "model"
        except Exception as e:  # noqa: BLE001
            print(f"theme names: model call failed ({str(e)[:200]}); using top words", file=sys.stderr)
    for t, ss in samples.items():
        if t not in names:
            names[t] = " ".join(top_words(ss)).capitalize() or f"Theme {t + 1}"
    seen = Counter()
    for t in sorted(names):  # names must differ
        seen[names[t]] += 1
        if seen[names[t]] > 1:
            names[t] = f"{names[t]} ({seen[names[t]]})"
    return names, usd, how


# ------------------------------------------------------------------ icons (Lucide, ISC licence)
def lucide_dir(cache_dir: Path) -> Path | None:
    """The lucide-static package, fetched once with `npm pack` into the cache."""
    d = cache_dir / f"lucide-static-{LUCIDE_VERSION}" / "package"
    if (d / "tags.json").exists():
        return d
    if not shutil.which("npm"):
        return None
    d.parent.mkdir(parents=True, exist_ok=True)
    r = subprocess.run(["npm", "pack", f"lucide-static@{LUCIDE_VERSION}", "--silent"], check=False, cwd=d.parent,
                       capture_output=True, text=True, timeout=300)  # fmt: skip
    tgz = d.parent / f"lucide-static-{LUCIDE_VERSION}.tgz"
    if r.returncode or not tgz.exists():
        return None
    with tarfile.open(tgz) as t:
        t.extractall(d.parent, filter="data")
    return d if (d / "tags.json").exists() else None


def norm_label(s: str) -> str:
    return re.sub(r"[^a-z0-9]+", " ", s.lower()).strip()


def match_icons(
    names: dict[int, str], tags: dict[str, list[str]], embed: Embed, cache: dict,
    threshold: float = ICON_THRESHOLD,
) -> dict[int, tuple[str, float]]:  # fmt: skip
    """Theme -> (icon name, score). The cache (normalized label -> [icon, score]) is read first."""
    out, todo = {}, {}
    for t, n in names.items():
        hit = cache.get(norm_label(n))
        if hit:
            out[t] = (hit[0], float(hit[1]))
        else:
            todo[t] = n
    if todo:
        icons = sorted(tags)
        iv = embed([f"{i.replace('-', ' ')}: {', '.join(tags[i])}" for i in icons])
        tv = embed(list(todo.values()))
        sims = tv @ iv.T
        for row, t in enumerate(todo):
            j = int(np.argmax(sims[row]))
            s = float(sims[row, j])
            out[t] = (icons[j], s) if s >= threshold else (GENERIC_ICON, s)
            cache[norm_label(todo[t])] = [out[t][0], round(s, 4)]
    return out


def clean_svg(svg: str) -> str:
    svg = re.sub(r"<!--.*?-->", "", svg, flags=re.DOTALL)
    svg = re.sub(r'\s*class="[^"]*"', "", svg)
    return re.sub(r"\s+", " ", svg).replace("> <", "><").strip()


# ------------------------------------------------------------------ the agency's asks (precedent on this rule)
def agency_asks(outcomes_dir: Path) -> tuple[pd.DataFrame, dict[str, str]]:
    g = outcomes_dir / "graph.json"
    if not g.exists():
        return pd.DataFrame(columns=["ask_id", "label", "verdict", "code", "changed"]), {}
    nodes = json.loads(g.read_text())["nodes"]
    asks = pd.DataFrame([
        {"ask_id": n["id"], "label": n["label"], "verdict": n.get("verdict"), "code": n.get("code"),
         "changed": bool(n.get("changed"))}
        for n in nodes if n["kind"] == "ask"
    ])  # fmt: skip
    titles = {n["label"].replace("§", "").strip(): n.get("title") or "" for n in nodes if n["kind"] == "section"}
    return asks, titles


def nearest_asks(ivecs: np.ndarray, avecs: np.ndarray, threshold: float) -> tuple[np.ndarray, np.ndarray]:
    if not len(avecs) or not len(ivecs):
        return np.full(len(ivecs), -1), np.zeros(len(ivecs))
    best, score = np.zeros(len(ivecs), dtype=int), np.zeros(len(ivecs))
    for s in range(0, len(ivecs), 4096):
        sims = ivecs[s : s + 4096] @ avecs.T
        best[s : s + 4096] = sims.argmax(axis=1)
        score[s : s + 4096] = sims.max(axis=1)
    return np.where(score >= threshold, best, -1), score


# ------------------------------------------------------------------ the build
def section_label(ref: str) -> tuple[str, str]:
    part, _, sec = str(ref).partition("/")
    num = sec.replace("§", "").strip() or str(ref)
    return f"§ {num}", part.strip()


def build(
    docket: str, graph_dir: Path, data: Path, out: Path, cache_dir: Path, embed: Embed,
    namer: Callable[[str], tuple[dict, float]] | None = None, max_usd: float = NAME_MAX_USD,
    lucide: Path | None = None, ask_threshold: float = ASK_THRESHOLD,
) -> dict:  # fmt: skip
    derived = data / "derived"
    claims = pd.read_parquet(graph_dir / "claims.parquet")
    issues = pd.read_parquet(graph_dir / "issues.parquet")
    claim_issues = pd.read_parquet(graph_dir / "claim_issues.parquet")
    pairs = pd.read_parquet(graph_dir / "pairs.parquet") if (graph_dir / "pairs.parquet").exists() else pd.DataFrame()
    summary = json.loads((graph_dir / "summary.json").read_text()) if (graph_dir / "summary.json").exists() else {}
    letters = pd.read_parquet(derived / "letters" / docket / "letters.parquet")
    assignments = pd.read_parquet(derived / "campaigns" / docket / "assignments.parquet")
    campaigns = pd.read_parquet(derived / "campaigns" / docket / "campaigns.parquet")
    passages = pd.read_parquet(derived / "passages" / docket / "passages.parquet", columns=["passage_id", "letter_id"])
    titles = read_titles(data / "raw" / docket)

    claims = claims.merge(claim_issues[["claim_id", "issue_id", "how"]], on="claim_id", how="left")
    missing = int(claims["issue_id"].isna().sum())
    if missing:
        raise SystemExit(f"{missing} claims have no issue: the argument graph output is incomplete")

    ids = stable_issue_ids(claim_issues)
    claims["issue_id"] = claims["issue_id"].map(ids)
    issues = issues[issues["issue_id"].isin(ids)].assign(issue_id=lambda d: d["issue_id"].map(ids))

    cache_dir.mkdir(parents=True, exist_ok=True)
    vc = VecCache(cache_dir / "vectors.npz", embed)
    text = [a if isinstance(a, str) and a.strip() else (q or "") for a, q in zip(claims["ask"], claims["quote"], strict=True)]
    cvecs = vc(text)
    claims["side"] = claims["claim_id"].map(sides(claims, pairs))

    iss, ivecs = issue_table(issues, claims, cvecs)
    k = theme_count(len(iss))
    weights = iss["independent"].to_numpy(dtype=float)
    theme_of = kmeans(ivecs, weights, k)
    iss["theme_id"] = [f"T{t + 1:02d}" for t in theme_of]

    # name and icon each theme
    names_cache_p, icons_cache_p = cache_dir / "theme_names.json", cache_dir / "icon_cache.json"
    names_cache = json.loads(names_cache_p.read_text()) if names_cache_p.exists() else {}
    icons_cache = json.loads(icons_cache_p.read_text()) if icons_cache_p.exists() else {}
    samples, centres = {}, {}
    for t in range(k):
        m = theme_of == t
        if not m.any():
            continue
        centres[t] = unit(ivecs[m].mean(axis=0))
        samples[t] = theme_samples(iss[m].reset_index(drop=True), ivecs[m], centres[t])
    names, name_usd, name_how = name_themes(samples, names_cache, namer, max_usd)
    lucide = lucide if lucide is not None else lucide_dir(cache_dir)
    tags = json.loads((lucide / "tags.json").read_text()) if lucide else {}
    icons = match_icons(names, tags, vc, icons_cache) if tags else {t: (GENERIC_ICON, 0.0) for t in names}

    # the agency's nearest ask on this rule, for issues close enough to one
    asks, sec_titles = agency_asks(derived / "outcomes" / docket)
    avecs = vc(asks["label"].tolist()) if len(asks) else np.zeros((0, cvecs.shape[1]), dtype=np.float32)
    best, score = nearest_asks(ivecs, avecs, ask_threshold)
    iss["ask_id"] = [asks["ask_id"].iloc[b] if b >= 0 else None for b in best]
    iss["ask_score"] = np.round(score, 4)
    vc.save()

    # letters, organizations, sections, themes
    lt = letters_table(letters, assignments, campaigns, titles, passages, claims)
    claims = claims.merge(lt[["letter_id", "commenter_type", "org_key"]], on="letter_id", how="left")
    orgs = (
        lt.dropna(subset=["org_key"]).groupby("org_key")
        .agg(name=("organization", "first"), commenter_type=("commenter_type", "first"),
             n_letters=("letter_id", "nunique"), letter_ids=("letter_id", lambda s: sorted(s)))
        .reset_index()
    )  # fmt: skip
    claim_units = claims.assign(unit=[unit_of(a, b) for a, b in zip(claims["letter_id"], claims["campaign_id"], strict=True)])
    srows = []
    for ref, g in claim_units.groupby("section_ref"):
        label, part = section_label(ref)
        srows.append({"section_ref": ref, "label": label, "part": part,
                      "title": sec_titles.get(label.replace("§", "").strip(), ""),
                      "n_issues": int(g["issue_id"].nunique()), "n_claims": len(g),
                      "independent": int(g["unit"].nunique()), "n_letters": int(g["letter_id"].nunique())})  # fmt: skip
    sections = pd.DataFrame(srows)
    sections["_k"] = sections["label"].map(lambda s: [int(x) if x.isdigit() else 0 for x in re.findall(r"\d+", s)])
    sections = sections.sort_values("_k").drop(columns="_k").reset_index(drop=True)

    tu = claim_units.merge(iss[["issue_id", "theme_id"]], on="issue_id")
    trows = []
    for t in sorted(names):
        tid = f"T{t + 1:02d}"
        g = tu[tu["theme_id"] == tid]
        ti = iss[iss["theme_id"] == tid]
        trows.append({"theme_id": tid, "name": names[t], "icon": icons[t][0], "icon_score": round(icons[t][1], 4),
                      "n_issues": len(ti), "n_claims": len(g), "independent": int(g["unit"].nunique()),
                      "n_letters": int(g["letter_id"].nunique()),
                      "sections": [s for s, _ in Counter(g["section_ref"]).most_common()],
                      "samples": samples[t][:5]})  # fmt: skip
    themes = pd.DataFrame(trows)

    # write
    out.mkdir(parents=True, exist_ok=True)
    keep = ["claim_id", "letter_id", "passage_id", "campaign_id", "section_ref", "issue_id", "side", "quote",
            "quote_verified", "stance", "ask", "evidence_type", "commenter_type", "org_key"]  # fmt: skip
    claims[keep].to_parquet(out / "claims.parquet", index=False)
    iss.to_parquet(out / "issues.parquet", index=False)
    np.save(out / "issue_vecs.npy", ivecs.astype(np.float16))
    themes.to_parquet(out / "themes.parquet", index=False)
    sections.to_parquet(out / "sections.parquet", index=False)
    orgs.to_parquet(out / "organizations.parquet", index=False)
    lt.to_parquet(out / "letters.parquet", index=False)
    if len(asks):
        asks.to_parquet(out / "asks.parquet", index=False)
    used = sorted({i for i, _ in icons.values()} | {GENERIC_ICON})
    svgs = {}
    for name in used:
        p = lucide / "icons" / f"{name}.svg" if lucide else None
        if p and p.exists():
            svgs[name] = clean_svg(p.read_text())
    (out / "icons.json").write_text(json.dumps(svgs, indent=0))
    if lucide and (lucide / "LICENSE").exists():
        shutil.copy(lucide / "LICENSE", out / "ICONS_LICENSE.txt")
    names_cache_p.write_text(json.dumps(names_cache, indent=1, sort_keys=True))
    icons_cache_p.write_text(json.dumps(icons_cache, indent=1, sort_keys=True))
    manifest = {
        "schema": SCHEMA_VERSION,
        "docket": docket,
        "built_at": dt.datetime.now(dt.UTC).isoformat(timespec="seconds"),
        "source": {"graph_dir": str(graph_dir), "pairs_judged": int(summary.get("pairs_judged") or 0),
                   "argument_graph_usd": summary.get("usd_total"), "model": summary.get("model"),
                   "claims_sha1": hashlib.sha1((graph_dir / "claims.parquet").read_bytes()).hexdigest()[:12],
                   "issues_sha1": hashlib.sha1((graph_dir / "issues.parquet").read_bytes()).hexdigest()[:12]},
        "counts": {"letters": len(lt), "claims": len(claims), "issues": len(iss),
                   "issues_multi_claim": int((iss["n_claims"] > 1).sum()), "themes": len(themes),
                   "sections": len(sections), "organizations": len(orgs),
                   "issues_with_ask": int(iss["ask_id"].notna().sum())},
        "themes": {"k": k, "rule": "round(sqrt(issues)/4) clipped to 8..30", "names": name_how,
                   "name_usd": round(name_usd, 4), "icon_set": f"lucide-static {LUCIDE_VERSION} (ISC)",
                   "icon_threshold": ICON_THRESHOLD, "generic_icon": GENERIC_ICON},
        "ask_threshold": ask_threshold,
    }  # fmt: skip
    (out / "manifest.json").write_text(json.dumps(manifest, indent=2))
    return manifest


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--docket", default="EPA-HQ-OW-2022-0801")
    ap.add_argument("--data", type=Path, default=ROOT / "data", help="the DVC data folder (raw/ and derived/)")
    ap.add_argument("--graph", type=Path, help="argument-graph output (default <data>/derived/graph/<docket>)")
    ap.add_argument("--out", type=Path, help="bundle folder (default <data>/derived/analysis/<docket>)")
    ap.add_argument("--cache", type=Path, help="embedding, name and icon cache (default <out>/../.cache)")
    ap.add_argument("--no-names", action="store_true", help="name themes by their top words, no model call")
    ap.add_argument("--model", default=NAME_MODEL)
    ap.add_argument("--max-usd", type=float, default=NAME_MAX_USD)
    a = ap.parse_args()
    data = a.data.expanduser()
    graph = (a.graph or data / "derived" / "graph" / a.docket).expanduser()
    out = (a.out or data / "derived" / "analysis" / a.docket).expanduser()
    cache = (a.cache or out.parent / ".cache").expanduser()
    namer = None if a.no_names else (lambda p: claude_names(p, a.model))
    m = build(a.docket, graph, data, out, cache, fastembed_embedder(), namer, a.max_usd)
    print(json.dumps(m, indent=2))


if __name__ == "__main__":
    main()
