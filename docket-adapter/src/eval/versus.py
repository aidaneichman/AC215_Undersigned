"""Step 7: DOCKET's own findings next to ours, where both exist.

    PYTHONPATH=src uv run python src/eval/versus.py

links    DOCKET matches comment claims to provisions of the proposed rule (LCRR has 5,125 pairs).
         Our linker ranks the sections of the same proposal for the same claim texts. DOCKET's
         claims carry no comment id and we hold no LCRR letters, so the claim sentence, which a
         model wrote for DOCKET, is what both sides see. DOCKET keeps only its positive matches.
changes  DOCKET's proposed-to-final change rows for LCRI and LCRR, next to our paragraph diff
         (rule_diff.parquet) and the asks our outcome graph marks as changing the rule. Reads the
         committed graph; nothing is rebuilt.
labels   20 change rows drawn at random, their label read against their own reason. The reading is
         label_verdicts.json, keyed by a hash of the row so that no DOCKET text is in git.
         `--sample` writes the rows to read to data/derived_docket/eval/label_sample.json.

Results go to data/derived_docket/eval/versus.json.
"""

from __future__ import annotations

import argparse
import gzip
import hashlib
import json
import random
import re
import sys
from collections import Counter
from pathlib import Path

import pandas as pd

from catalog import CHANGES, CLAIMS
from eval.linker import Linker, rule_from_diff
from eval.metrics import words
from eval.ours import OURS
from paths import DERIVED, DOWNLOADS, EXTERNAL, LCRI, LCRR

SECTION = re.compile(r"(\d{1,4}\.\d{1,5})")
MARKERS = re.compile(r"\(([A-Za-z0-9]+)\)")
SAMPLE, SEED = 20, 215
VERDICTS = Path(__file__).with_name("label_verdicts.json")
SAME_TEXT = 0.6


def section_of(ref: str | None) -> str | None:
    """'§ 141.81(b)(3)(iii)' -> '141.81'."""
    m = SECTION.search(ref or "")
    return m.group(1) if m else None


def read_lines(path: Path, docket: str | None = None) -> list[dict]:
    opener = gzip.open if path.suffix == ".gz" else open
    with opener(path, "rt", encoding="utf-8") as f:
        rows = [json.loads(line) for line in f if line.strip()]
    return [r for r in rows if docket is None or r["docket_id"] == docket]


# ---------------------------------------------------------------- links
def claims_by_section(pairs: list[dict]) -> list[dict]:
    """One row per claim: its text, and every section DOCKET matched it to, most matches first."""
    out: dict[str, dict] = {}
    for p in pairs:
        s = section_of(p["unit_section"])
        if s is None:
            continue
        row = out.setdefault(p["claim_id"], {"text": p["claim_text"], "sections": Counter()})
        row["sections"][s] += 1
    return [
        {"claim_id": k, "text": v["text"], "sections": [s for s, _ in v["sections"].most_common()]}
        for k, v in out.items()
    ]


def link_agreement(claims: list[dict], ranked: list[list[str]]) -> dict:
    """How often our first section, or one of our first five, is one DOCKET matched.

    DOCKET can only match sections it cut units from, so agreement is also given with our ranking
    cut to those sections. `always_the_commonest` is what naming one section every time would
    score.
    """
    offered = Counter(s for c in claims for s in c["sections"])
    within = [[s for s in r if s in offered] for r in ranked]
    n = len(claims)

    def share(rs: list[list[str]], k: int) -> float:
        hits = [bool(set(r[:k]) & set(c["sections"])) for c, r in zip(claims, rs, strict=True)]
        return round(sum(hits) / n, 4)

    by_section = {}
    for s, count in offered.most_common():
        mine = [r for c, r in zip(claims, ranked, strict=True) if s in c["sections"]]
        cut = [r for c, r in zip(claims, within, strict=True) if s in c["sections"]]
        by_section[s] = {
            "claims": count,
            "our_first_section": round(sum(r[0] == s for r in mine) / count, 4),
            "our_first_among_docket_sections": round(sum(r[0] == s for r in cut) / count, 4),
        }
    return {
        "claims": n,
        "sections_docket_offers": len(offered),
        "sections_we_rank": len(ranked[0]) if ranked else 0,
        "top1": share(ranked, 1),
        "top5": share(ranked, 5),
        "top1_among_docket_sections": share(within, 1),
        "always_the_commonest": round(offered.most_common(1)[0][1] / n, 4) if n else None,
        "our_first_section_not_offered_by_docket": round(
            sum(r[0] not in offered for r in ranked) / n, 4
        ),
        "our_first_section": dict(Counter(r[0] for r in ranked).most_common()),
        "by_section": by_section,
    }


# ---------------------------------------------------------------- changes
def last_marker(ref: str | None) -> str | None:
    """The innermost paragraph label: '§ 141.80(c)(3)(i)(A)-(C)' -> 'A' (the first of a range)."""
    first = re.split(r"-|–", ref if isinstance(ref, str) else "")[0]
    found = MARKERS.findall(first)
    return found[-1] if found else None


def matching_paragraph(row: dict, diff: pd.DataFrame) -> str | None:
    """How our diff treats the paragraph of a DOCKET change row, or None when it has none.

    The diff keeps only a paragraph's own label, so a match needs the section, the label, and most
    of the words of DOCKET's summary. Among several, the closest in words wins."""
    best, op = 0.0, None
    diff = diff.assign(proposed=diff.proposed.fillna(""), final=diff.final.fillna(""))
    for side, summary, text in (
        ("section_final", "f_summary", "final"),
        ("section_proposed", "p_summary", "proposed"),
    ):
        s, m = section_of(row[side]), last_marker(row[side])
        want = set(w for w in words(row[summary]) if len(w) > 3)
        near = diff[(diff.section == s) & (diff.marker.map(last_marker) == m)]
        for p in near.itertuples():
            share = len(want & set(words(getattr(p, text)))) / len(want) if want else 0.0
            if share > best:
                best, op = share, p.op
    return op if best >= SAME_TEXT else None


def change_overlap(rows: list[dict], diff: pd.DataFrame, graph: dict, details: dict) -> dict:
    changed = diff[diff.op != "unchanged"]
    asks = {n["id"]: n for n in graph["nodes"] if n["kind"] == "ask"}
    about: dict[str, set[str]] = {}
    for e in graph["edges"]:
        if e["kind"] == "about":
            about.setdefault(e["source"], set()).add(e["target"].removeprefix("sec:"))
    with_change = {i for i in asks if (details.get(i) or {}).get("final_rule_change")}
    asked = Counter(s for i in with_change for s in about.get(i, ()))
    theirs = Counter(section_of(r["section_final"]) for r in rows)
    ops = [matching_paragraph(r, diff) for r in rows]
    per_section = changed.groupby("section").size()
    in_both = sorted(set(theirs) & set(per_section.index))
    return {
        "docket_rows": len(rows),
        "docket_sections": dict(theirs),
        "docket_labels": dict(Counter(r["label"] for r in rows)),
        "found_in_our_diff_as": {str(k): v for k, v in Counter(ops).items()},
        "rows_in_a_section_we_show_changed": sum(
            section_of(r["section_final"]) in per_section.index for r in rows
        ),
        "rows_in_a_section_one_of_our_changing_asks_is_about": sum(
            asked[section_of(r["section_final"])] > 0 for r in rows
        ),
        "our_changed_paragraphs": len(changed),
        "our_sections_with_changes": len(per_section),
        "our_changed_paragraphs_in_sections_docket_has": int(per_section[in_both].sum()),
        "sections_only_we_have": {
            s: int(n)
            for s, n in per_section.sort_values(ascending=False).items()
            if s not in theirs
        },
        "sections_only_docket_has": sorted(set(theirs) - set(per_section.index)),
        "our_asks": len(asks),
        "our_asks_that_changed_the_rule": len(with_change),
        "of_those_tied_to_a_section": sum(bool(about.get(i)) for i in with_change),
        "of_those_in_a_section_docket_has": sum(
            bool(about.get(i, set()) & set(theirs)) for i in with_change
        ),
    }


# ---------------------------------------------------------------- labels
def row_key(row: dict) -> str:
    return hashlib.sha1(f"{row['proposed_unit_id']}|{row['final_unit_id']}".encode()).hexdigest()[
        :12
    ]


def draw(rows: list[dict], n: int = SAMPLE, seed: int = SEED) -> list[dict]:
    labelled = [r for r in rows if r["label"]]
    return random.Random(seed).sample(labelled, min(n, len(labelled)))


def label_check(rows: list[dict], verdicts: dict[str, str]) -> dict:
    sample = draw(rows)
    read = [verdicts.get(row_key(r), "unread") for r in sample]
    relabelled = [r["label"] != r["original_label"] for r in sample]
    pairs = list(zip(read, relabelled, strict=True))
    return {
        "rows": len(rows),
        "rows_relabelled_by_docket": sum(r["label"] != r["original_label"] for r in rows),
        "sample": len(sample),
        "verdicts": dict(Counter(read)),
        "sample_relabelled": sum(relabelled),
        "contradictions_among_relabelled": sum(v == "contradicts" and c for v, c in pairs),
        "contradictions_among_the_rest": sum(v == "contradicts" and not c for v, c in pairs),
    }


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    ap.add_argument("--claims", type=Path, default=EXTERNAL / "_benchmark" / CLAIMS)
    ap.add_argument("--changes", type=Path, default=DOWNLOADS / CHANGES)
    ap.add_argument("--sample", action="store_true", help="only write the 20 rows to read")
    args = ap.parse_args(argv)
    out = DERIVED / "eval"
    out.mkdir(parents=True, exist_ok=True)
    changes = read_lines(args.changes)
    if args.sample:
        keep = ("label", "original_label", "reason", "p_summary", "f_summary")
        rows = [{"key": row_key(r), **{k: r[k] for k in keep}} for r in draw(changes)]
        (out / "label_sample.json").write_text(json.dumps(rows, indent=2) + "\n")
        print(f"{len(rows)} rows in {out / 'label_sample.json'}")
        return 0
    base = OURS / "derived"
    result: dict = {"changes": {}}
    for d in (LCRI, LCRR):
        folder = base / "outcomes" / d
        result["changes"][d] = change_overlap(
            [r for r in changes if r["docket_id"] == d],
            pd.read_parquet(base / "responses" / d / "rule_diff.parquet"),
            json.loads((folder / "graph.json").read_text()),
            json.loads((folder / "details.json").read_text()),
        )
    result["labels"] = label_check(
        changes, json.loads(VERDICTS.read_text()) if VERDICTS.exists() else {}
    )
    if args.claims.exists():
        claims = claims_by_section(read_lines(args.claims, LCRR))
        linker = Linker(rule_from_diff(base / "responses" / LCRR / "rule_diff.parquet"))
        ranked = linker.ranked([c["text"] for c in claims])
        result["links"] = {"docket_id": LCRR, **link_agreement(claims, ranked)}
    else:
        print(f"no claims file at {args.claims}; run fetch.py --fetch", file=sys.stderr)
    (out / "versus.json").write_text(json.dumps(result, indent=2) + "\n")
    print(json.dumps(result, indent=2))
    return 0


if __name__ == "__main__":
    sys.exit(main())
