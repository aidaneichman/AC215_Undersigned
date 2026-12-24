"""Rules someone could ask for, listed from DOCKET alone.

A docket is a candidate when DOCKET knows both its proposed and its final rule: from the bulk file's
documents, or from the change-labels file, whose rows each pair a proposed unit with a final one.

    uv run python src/catalog.py

Writes data/derived_docket/catalog.parquet, best candidates first:
  docket_id, agency_id, title, epa_water, has_proposed, has_final, rule_source, final_posted,
  comments          public submissions in the bulk file (documents posted since January 2024 only)
  copies            the same, counting the copies a campaign record stands for
  change_rows       proposed-to-final changes DOCKET labels
  claim_links       DOCKET's comment-claim to provision links, null when that file is absent
  response_document always "unknown": the bulk file holds no supporting documents, and this makes no
                    request to find out

Order: EPA Office of Water first, then comments, then claim links, then change rows.
"""

from __future__ import annotations

import argparse
import gzip
import json
import sys
from collections import Counter
from pathlib import Path

import pandas as pd

from paths import DERIVED, DOWNLOADS, EXTERNAL
from snapshot import PUBLIC_SUBMISSION

CHANGES = "modification_change_types_v4.jsonl"
CLAIMS = "real_claims_matched_to_provisions_558.jsonl.gz"
WATER = "EPA-HQ-OW-"
COLUMNS = [
    "docket_id", "agency_id", "title", "epa_water", "has_proposed", "has_final", "rule_source",
    "final_posted", "comments", "copies", "change_rows", "claim_links", "response_document",
]  # fmt: skip


def count_dockets(path: Path) -> Counter:
    """Rows per docket_id in a JSON-lines file, gzipped or not."""
    opener = gzip.open if path.suffix == ".gz" else open
    with opener(path, "rt", encoding="utf-8") as f:
        return Counter(json.loads(line)["docket_id"] for line in f if line.strip())


def build(index: pd.DataFrame, changes: Counter, claims: Counter | None) -> pd.DataFrame:
    index = index[index.docket_id.fillna("") != ""]
    public = index[index.document_type == PUBLIC_SUBMISSION].groupby("docket_id")
    comments, copies = public.size(), public.duplicate_comments.sum()
    proposed = set(index[index.document_type == "Proposed Rule"].docket_id)
    finals = index[index.document_type == "Rule"].sort_values("posted_date")
    first_final = finals.drop_duplicates("docket_id").set_index("docket_id")
    named = index[index.document_type.isin(["Rule", "Proposed Rule"])]
    titles = named.sort_values("posted_date").drop_duplicates("docket_id", keep="last")
    titles = titles.set_index("docket_id").title
    agency = index.drop_duplicates("docket_id").set_index("docket_id").agency_id

    in_bulk = proposed & set(first_final.index)
    rows = []
    for docket in sorted(in_bulk | set(changes)):
        rows.append(
            {
                "docket_id": docket,
                "agency_id": agency.get(docket) or docket.split("-")[0],
                "title": titles.get(docket),
                "epa_water": docket.startswith(WATER),
                "has_proposed": True,
                "has_final": True,
                "rule_source": "both"
                if docket in in_bulk and docket in changes
                else "bulk_file"
                if docket in in_bulk
                else "change_labels",
                "final_posted": first_final.posted_date.get(docket, "")[:10] or None,
                "comments": int(comments.get(docket, 0)),
                "copies": int(copies.get(docket, 0)),
                "change_rows": changes.get(docket, 0),
                "claim_links": None if claims is None else claims.get(docket, 0),
                "response_document": "unknown",
            }
        )
    out = pd.DataFrame(rows, columns=COLUMNS).astype({"claim_links": "Int64"})
    return out.sort_values(
        ["epa_water", "comments", "claim_links", "change_rows", "docket_id"],
        ascending=[False, False, False, False, True],
        ignore_index=True,
    )


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    ap.add_argument("--index", type=Path, default=EXTERNAL / "_index" / "documents.parquet")
    ap.add_argument("--changes", type=Path, default=DOWNLOADS / CHANGES)
    ap.add_argument("--claims", type=Path, default=EXTERNAL / "_benchmark" / CLAIMS)
    ap.add_argument("--out", type=Path, default=DERIVED / "catalog.parquet")
    args = ap.parse_args(argv)
    if not args.index.exists():
        print(f"no index at {args.index}; run snapshot.py --index", file=sys.stderr)
        return 1
    claims = count_dockets(args.claims) if args.claims.exists() else None
    catalog = build(pd.read_parquet(args.index), count_dockets(args.changes), claims)
    args.out.parent.mkdir(parents=True, exist_ok=True)
    catalog.to_parquet(args.out, index=False)
    water = catalog[catalog.epa_water]
    print(
        f"{len(catalog)} rules, {len(water)} from EPA's Office of Water; "
        f"{int((catalog.comments > 0).sum())} have comment text in the bulk file "
        f"({int((water.comments > 0).sum())} of the water rules)"
    )
    return 0


if __name__ == "__main__":
    sys.exit(main())
