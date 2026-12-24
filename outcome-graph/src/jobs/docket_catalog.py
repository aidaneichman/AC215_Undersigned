"""List final rules from the DOCKET dataset in the site's catalog, so that people can request them.

Reads the catalog.parquet that docket-adapter/src/catalog.py writes: dockets with both a proposed and a
final rule, EPA Office of Water first, then the most commented. Adds those the `rules` table does not
have, with source 'docket' and the status the watcher gives a final rule that is not built,
awaiting_rtc. Nothing is built: a person still has to request the rule, and an admin to approve it.

    uv run python src/jobs/docket_catalog.py --dry-run              # say what would be added
    uv run python src/jobs/docket_catalog.py                        # the first 50 of EPA's Office of Water
    uv run python src/jobs/docket_catalog.py --agency EPA --limit 100

Needs DATABASE_URL, and DOCKET_DIR (the folder with catalog.parquet) or --catalog. No schedule runs it.

--limit counts from the top of the list, rules already in the table included, so running it again adds
nothing. A row that is there already is never changed, whoever made it.
"""

from __future__ import annotations

import argparse
import os
import sys
from pathlib import Path

import pandas as pd

sys.path[:0] = [str(Path(__file__).resolve().parents[1])]
import config
import db
from store import available

WATER = "EPA-HQ-OW"  # EPA's Office of Water: its dockets are EPA-HQ-OW-<year>-<number>
LIMIT = 50
AGENCY = {"epa": "Environmental Protection Agency"}  # as the Federal Register writes it


def day(value: object) -> str | None:
    return str(value)[:10] if isinstance(value, str) and value.strip() else None


def candidates(catalog: pd.DataFrame, agency: str = WATER, limit: int = LIMIT) -> list[dict]:
    """The first `limit` rules whose docket id starts with `agency`, as rows for the rules table."""
    prefix = agency.strip().upper().rstrip("-") + "-"
    rows = []
    for r in catalog[catalog["docket_id"].str.startswith(prefix)].to_dict("records"):
        title, final_on = " ".join(str(r["title"] or "").split()), day(r["final_on"])
        if not title or not final_on:  # nothing to show, or no final rule after all
            continue
        rows.append({"docket": r["docket_id"], "title": title, "final_on": final_on,
                     "proposed_on": day(r.get("proposed_on")), "comments": int(r["comments"]),
                     "agency": AGENCY.get(r["agency"], str(r["agency"]).upper())})  # fmt: skip
    return rows[: max(limit, 0)]


def load(rows: list[dict], dry_run: bool = False) -> list[str]:
    """Add the rules that are not listed yet. Returns their dockets. A rule whose map this site already
    has is left to the watcher, which lists it as ready."""
    known = {r["docket"] for r in db.rules()} | set(available(config.DATA_ROOT))
    new = [r for r in rows if r["docket"] not in known]
    return [r["docket"] for r in new if dry_run or db.add_docket_rule(r)]


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    ap.add_argument("--catalog", type=Path, help="default: catalog.parquet in DOCKET_DIR")
    ap.add_argument("--agency", default=WATER, help="start of the docket ids, e.g. EPA or EPA-HQ-OAR")
    ap.add_argument("--limit", type=int, default=LIMIT, help="rules from the top of the list")
    ap.add_argument("--dry-run", action="store_true", help="add nothing")
    a = ap.parse_args(argv)
    folder = os.environ.get("DOCKET_DIR")
    path = a.catalog or (Path(folder) / "catalog.parquet" if folder else None)
    if path is None or not path.exists():
        print("no catalog.parquet: set DOCKET_DIR or --catalog", file=sys.stderr)
        return 1
    if not db.enabled():
        print("needs DATABASE_URL: the catalog is kept in the database", file=sys.stderr)
        return 1
    if not a.dry_run:
        db.migrate()
    rows = candidates(pd.read_parquet(path), a.agency, a.limit)
    new = load(rows, a.dry_run)
    print(f"{len(rows)} rules from DOCKET for {a.agency}: {len(new)} {'to add' if a.dry_run else 'added'}, "
          f"{len(rows) - len(new)} already listed")  # fmt: skip
    db.close()
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
