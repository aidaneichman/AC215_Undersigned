"""Step 5: does DOCKET's text say what ours says, record by record?

For every record of the docket in either source: presence, distinct-word Jaccard, the share of our
words DOCKET has, the length ratio, and our text_source. Writes text_agreement.parquet (one row per
record) and text_agreement.json (summary and the records under 0.5).

    PYTHONPATH=src uv run python src/eval/text_agreement.py

Our committed letters (LCRI) have names, addresses and emails masked, so DOCKET's text gets the same
masking first; names in mid-sentence still differ. Letters processed on this disk (WOTUS) are not
masked, and neither side is. `--docket-letters` pointed at letters_full compares every attachment
instead of the main one (use --tag to keep both results).
"""

from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path

import pandas as pd

from eval.metrics import coverage, jaccard, length_ratio, words
from eval.ours import masked_like_ours, root_of
from letters import load_rows, pages, segments
from paths import DERIVED, EXTERNAL, LCRI

LOW = 0.5


def compare(ours: pd.DataFrame, theirs: pd.DataFrame, attempted: set[str]) -> pd.DataFrame:
    """One row per record in either source. `attempted` is every record we collected, including the
    ones our processor could not turn into a letter."""
    a, b = ours.set_index("record_id"), theirs.set_index("record_id")
    rows = []
    for rid in sorted(attempted | set(a.index) | set(b.index)):
        x = a.text[rid] if rid in a.index else None
        y = b.text[rid] if rid in b.index else None
        both = x is not None and y is not None
        rows.append(
            {
                "record_id": rid,
                "collected_by_us": rid in attempted or x is not None,
                "in_ours": x is not None,
                "in_docket": y is not None,
                "text_source": a.text_source[rid] if x is not None else None,
                "docket_kind": b.kind[rid] if y is not None else None,
                "words_ours": len(words(x)) if x is not None else None,
                "words_docket": len(words(y)) if y is not None else None,
                "jaccard": jaccard(x, y) if both else None,
                "coverage": coverage(x, y) if both else None,
                "length_ratio": length_ratio(x, y) if both else None,
            }
        )
    return pd.DataFrame(rows)


def _spread(s: pd.Series) -> dict:
    q = s.quantile([0.1, 0.5, 0.9])
    return {"p10": round(q[0.1], 3), "median": round(q[0.5], 3), "p90": round(q[0.9], 3)}


def summarize(t: pd.DataFrame) -> dict:
    both = t[t.in_ours & t.in_docket]
    out = {
        "records_collected_by_us": int(t.collected_by_us.sum()),
        "letters_ours": int(t.in_ours.sum()),
        "letters_docket": int(t.in_docket.sum()),
        "in_both": len(both),
        "docket_missing": int((t.collected_by_us & ~t.in_docket).sum()),
        "only_docket_has_a_letter": int((~t.in_ours & t.in_docket).sum()),
        "by_text_source": {},
        "low_overlap": len(both[both.jaccard < LOW]),
        "low_overlap_records": both[both.jaccard < LOW]
        .sort_values("jaccard")[
            ["record_id", "text_source", "jaccard", "coverage", "words_ours", "words_docket"]
        ]
        .round(3)
        .to_dict("records"),
    }
    for name, g in [("all", both), *both.groupby("text_source")]:
        out["by_text_source"][name] = {
            "records": len(g),
            "jaccard": _spread(g.jaccard),
            "coverage": _spread(g.coverage),
            "length_ratio": _spread(g.length_ratio.dropna()),
            "jaccard_at_least_0.9": round(float((g.jaccard >= 0.9).mean()), 3),
            "jaccard_under_0.5": int((g.jaccard < LOW).sum()),
        }
    return out


def attempted_records(report: Path) -> set[str]:
    return {e["record_id"] for e in json.loads(report.read_text())["events"]}


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    ap.add_argument("--docket", default=LCRI)
    ap.add_argument("--docket-letters", type=Path, default=DERIVED / "letters")
    ap.add_argument("--snapshot", type=Path, default=EXTERNAL)
    ap.add_argument("--out", type=Path, default=DERIVED / "eval")
    ap.add_argument("--tag", default="", help="added to the output file names")
    args = ap.parse_args(argv)
    root, masked = root_of(args.docket)
    folder = root / "derived" / "letters" / args.docket
    ours = pd.read_parquet(folder / "letters.parquet")
    theirs = pd.read_parquet(args.docket_letters / args.docket / "letters.parquet")
    if masked:
        theirs["text"] = [masked_like_ours(t) for t in theirs.text]
    seen = attempted_records(folder / "processing_report.json")
    in_release = len(theirs)
    theirs = theirs[theirs.record_id.isin(seen)]  # a docket we collected only part of
    t = compare(ours, theirs, seen)
    summary = {"docket_id": args.docket, **summarize(t)}
    raw = load_rows(args.snapshot, args.docket)
    listed = raw["Attachment Files"].str.strip() != ""
    unread = listed & ~raw.canonical_text.map(lambda t: any(pages("".join(segments(t)[1]))))
    summary["docket_letters_in_all"] = in_release
    summary["docket_records_listing_attachments"] = int(listed.sum())
    summary["docket_records_with_no_attachment_text"] = int(unread.sum())
    summary["docket_posted_first"] = raw["Posted Date"].min()[:10]
    args.out.mkdir(parents=True, exist_ok=True)
    t.to_parquet(args.out / f"text_agreement_{args.docket}{args.tag}.parquet", index=False)
    path = args.out / f"text_agreement_{args.docket}{args.tag}.json"
    path.write_text(json.dumps(summary, indent=2) + "\n")
    print(json.dumps({k: v for k, v in summary.items() if k != "low_overlap_records"}, indent=2))
    return 0


if __name__ == "__main__":
    sys.exit(main())
