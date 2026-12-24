"""Rules someone could ask for, listed from DOCKET alone.

A docket is a candidate when DOCKET has both a proposed and a final rule for it. Reads the release's
one-row-per-docket table, which counts everything else DOCKET has on the docket.

    uv run python src/catalog.py

Writes data/derived_docket/catalog.parquet, best candidates first:

  docket_id, agency, title, epa_water, proposals, final_rules, first_comment, last_comment
  proposed_on, final_on   when Regulations.gov posted the first proposed and the first final rule
  comments          public comments with text
  full_pipeline     DOCKET ran its claim and provision matching on it
  response_document always "unknown": DOCKET holds no supporting documents, and this makes no
                    request to find out
Order: EPA Office of Water first, then by comments. outcome-graph/src/jobs/docket_catalog.py loads
the top of this list into the site's catalog.
"""

from __future__ import annotations

import argparse
import sys
from pathlib import Path

import pandas as pd

from paths import DERIVED
from release import CACHE

WATER = "EPA-HQ-OW-"
RENAME = {
    "n_proposals": "proposals",
    "n_final_rules": "final_rules",
    "n_comments": "comments",
    "has_full_pipeline": "full_pipeline",
}
COLUMNS = [
    "docket_id", "agency", "title", "epa_water", "proposals", "final_rules", "comments",
    "full_pipeline", "first_comment", "last_comment", "proposed_on", "final_on",
    "response_document",
]  # fmt: skip


def build(dockets: pd.DataFrame) -> pd.DataFrame:
    d = dockets.rename(columns=RENAME)
    d = d[(d.proposals > 0) & (d.final_rules > 0)]
    d = d.assign(
        epa_water=d.docket_id.str.startswith(WATER),
        first_comment=d.first_comment_date.str[:10],
        last_comment=d.last_comment_date.str[:10],
        proposed_on=d.first_proposals_posted_date.str[:10],
        final_on=d.first_final_rules_posted_date.str[:10],
        response_document="unknown",
    )
    return d.sort_values(
        ["epa_water", "comments", "docket_id"], ascending=[False, False, True], ignore_index=True
    )[COLUMNS]


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    ap.add_argument("--dockets", type=Path, default=CACHE / "dockets" / "dockets.parquet")
    ap.add_argument("--out", type=Path, default=DERIVED / "catalog.parquet")
    args = ap.parse_args(argv)
    if not args.dockets.exists():
        print(f"no table at {args.dockets}; run release.py --fetch", file=sys.stderr)
        return 1
    catalog = build(pd.read_parquet(args.dockets))
    args.out.parent.mkdir(parents=True, exist_ok=True)
    catalog.to_parquet(args.out, index=False)
    water = catalog[catalog.epa_water]
    for name, c in (("all agencies", catalog), ("EPA Office of Water", water)):
        print(
            f"{name}: {len(c)} rules, {int((c.comments > 0).sum())} with comments, "
            f"{int((c.comments >= 100).sum())} with 100 or more"
        )
    return 0


if __name__ == "__main__":
    sys.exit(main())
