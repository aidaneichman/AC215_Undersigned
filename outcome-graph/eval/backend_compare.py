"""Compare extract and assign from two model backends on one rule (docs/intake-vertex-eval.md).

    uv run python eval/backend_compare.py --reference OPUS/<docket> --extract NEW/<docket> --assign NEW2/<docket>

Each folder is an outcomes/<docket> folder, holding raw/ and assign/. --assign is a run of assign.py on
the reference's own asks, so its ask ids are the reference's and the two can be compared directly.
Prints JSON.
"""

from __future__ import annotations

import argparse
import json
from collections import Counter
from pathlib import Path

import numpy as np

MATCH = 0.85  # cosine of two asks in the same topic, at or above which they count as the same ask


def load(folder: Path) -> list[dict]:
    return [json.loads(p.read_text()) for p in sorted(folder.glob("*.json"))]


def embed(texts: list[str]) -> np.ndarray:
    from fastembed import TextEmbedding

    v = np.array(list(TextEmbedding("BAAI/bge-small-en-v1.5").embed(texts, batch_size=32)))
    return v / np.linalg.norm(v, axis=1, keepdims=True)


def pair(sim: np.ndarray) -> list[tuple[int, int, float]]:
    """One-to-one pairs, highest similarity first, down to MATCH."""
    out, rows, cols = [], set(), set()
    for flat in np.argsort(-sim, axis=None):
        i, j = divmod(int(flat), sim.shape[1])
        if sim[i, j] < MATCH:
            break
        if i not in rows and j not in cols:
            out.append((i, j, float(sim[i, j])))
            rows.add(i)
            cols.add(j)
    return out


def share(n: int, of: int) -> float | None:
    return round(n / of, 4) if of else None


def compare_extract(reference: list[dict], other: list[dict], vectors=embed) -> dict:
    new = {d["code"]: d["asks"] for d in other}
    topics = [(d["asks"], new[d["code"]]) for d in reference if d["code"] in new]
    vec = vectors([a["ask"] for old, got in topics for a in old + got])
    at = matched = same = moved = 0
    confusion: Counter = Counter()
    for old, got in topics:
        a, b = vec[at : at + len(old)], vec[at + len(old) : at + len(old) + len(got)]
        at += len(old) + len(got)
        if not old or not got:
            continue
        for i, j, _ in pair(a @ b.T):
            matched += 1
            v, w = old[i]["verdict"], got[j]["verdict"]
            same += v == w
            # whether the agency moved at all, which the maps' won/lost record rests on
            moved += (v in ("adopted", "partly_adopted")) == (w in ("adopted", "partly_adopted"))
            if v != w:
                confusion[f"{v} -> {w}"] += 1
    n_old = sum(len(o) for o, _ in topics)
    n_new = sum(len(g) for _, g in topics)
    most = sum(min(len(o), len(g)) for o, g in topics)  # pairs there could be at any MATCH
    exact = sum(bool(a["quote_verified"]) for _, g in topics for a in g)
    return {"topics": len(topics), "topics_missing": len(reference) - len(topics),
            "reference_asks": n_old, "new_asks": n_new, "matched": matched,
            "reference_asks_matched": share(matched, n_old), "most_that_could_match": share(most, n_old), "new_asks_matched": share(matched, n_new),
            "verdict_agreement": share(same, matched), "moved_or_not_agreement": share(moved, matched),
            "quotes_verified": share(exact, n_new), "verdict_changes": dict(confusion.most_common(8))}  # fmt: skip


def compare_assign(reference: list[dict], other: list[dict], topics: set[str] | None = None) -> dict:
    """topics: score only these topics' batches (a sample). Unanswered excerpts in them count as misses."""
    if topics:
        keep = lambda docs: [d for d in docs if d["key"].rsplit("_", 1)[0] in topics]
        reference, other = keep(reference), keep(other)
    rows = lambda docs: {r["entry_id"]: (r["ask"], r["side"]) for d in docs for r in d["rows"]}
    old, new = rows(reference), rows(other)
    both = [e for e in old if e in new]
    same = [e for e in both if old[e][0] == new[e][0]]
    tied = [e for e in same if old[e][0]]
    return {"batches": len(reference), "excerpts": len(old), "answered": len(both), "same_ask": share(len(same), len(old)),
            "same_ask_and_tied": len(tied),
            "same_side": share(sum(old[e][1] == new[e][1] for e in tied), len(tied)),
            "tied_reference": share(sum(bool(old[e][0]) for e in both), len(both)),
            "tied_new": share(sum(bool(new[e][0]) for e in both), len(both))}  # fmt: skip


def usd(docs: list[dict]) -> float:
    return round(sum(d["usd"] for d in docs), 2)


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    for name in ("reference", "extract", "assign"):
        ap.add_argument(f"--{name}", type=Path, required=True)
    ap.add_argument("--assign-topics", nargs="*", default=[], help="score assign on these topics only")
    a = ap.parse_args()
    old_raw, old_assign = load(a.reference / "raw"), load(a.reference / "assign")
    new_raw, new_assign = load(a.extract / "raw"), load(a.assign / "assign")
    print(json.dumps({
        "extract": compare_extract(old_raw, new_raw), "assign": compare_assign(old_assign, new_assign, set(a.assign_topics)),
        "usd": {"reference_extract": usd(old_raw), "reference_assign": usd(old_assign),
                "new_extract": usd(new_raw), "new_assign": usd(new_assign)}}, indent=1))  # fmt: skip


if __name__ == "__main__":
    main()
