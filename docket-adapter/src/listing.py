"""Every comment id Regulations.gov lists for a docket, next to DOCKET's.

    uv run python src/listing.py --docket EPA-HQ-OW-2022-0114           # says what it would request
    uv run python src/listing.py --docket EPA-HQ-OW-2022-0114 --fetch   # requests it

Metadata only: it runs data-collector's index stage, with the collector's client, keys (from .env)
and rate limits, and no other stage. No comment text or attachment is requested. A docket stops at
MOST requests, so a listing that loops cannot use up the hour's allowance.

Writes data/derived_docket/listing/<docket>/: comments_index.jsonl, the collector's own index file,
which route.py reads to find missing records, and listing.json with the counts and the ids that only
one side has.
"""

from __future__ import annotations

import argparse
import json
import logging
import math
import os
import sys
import time
from pathlib import Path

from dotenv import load_dotenv

from letters import load_rows
from paths import DERIVED, EXTERNAL, borrow
from snapshot import PUBLIC_SUBMISSION

LISTING = DERIVED / "listing"
MOST = 300  # requests per docket; our largest needs about 110


def client():
    """data-collector's client, with keys read as its own main() reads them."""
    collector = borrow("data-collector", "main")
    load_dotenv()
    raw = os.getenv("API_DATA_GOV_KEYS") or os.getenv("API_DATA_GOV_KEY") or ""
    keys = [k.strip() for k in raw.split(",") if k.strip()]
    if not keys:
        raise SystemExit("no API keys: set API_DATA_GOV_KEY in .env")
    return collector, collector.Client(collector.KeyPool(keys), MOST)


def compare(listed: set[str], docket: set[str]) -> dict:
    return {
        "listed_by_regulations_gov": len(listed),
        "in_docket_dataset": len(docket),
        "in_both": len(listed & docket),
        "missing_from_docket_dataset": sorted(listed - docket),
        "no_longer_listed": sorted(docket - listed),
    }


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    ap.add_argument("--docket", action="append", required=True)
    ap.add_argument("--fetch", action="store_true", help="ask Regulations.gov; off by default")
    ap.add_argument("--snapshot", type=Path, default=EXTERNAL)
    ap.add_argument("--out", type=Path, default=LISTING)
    args = ap.parse_args(argv)
    logging.basicConfig(level=logging.INFO, format="%(message)s", stream=sys.stdout)
    logging.getLogger("httpx").setLevel(logging.WARNING)
    for docket in args.docket:
        rows = load_rows(args.snapshot, docket)
        if rows is None:
            print(f"[{docket}] no snapshot; run release.py first", file=sys.stderr)
            return 1
        ours = set(rows["Document ID"][rows["Document Type"] == PUBLIC_SUBMISSION])
        folder = args.out / docket
        index = folder / "comments_index.jsonl"
        if args.fetch:
            folder.mkdir(parents=True, exist_ok=True)
            collector, api = client()
            problem = None
            try:
                collector.build_index(api, docket, folder, None)
            except (RuntimeError, collector.OutOfRequests) as error:  # keep and report what came
                problem = f"{type(error).__name__}: {error}"
        elif not index.exists():
            print(
                f"[{docket}] dry run: about {math.ceil(len(ours) / 250)} requests to "
                f"GET /v4/comments?filter[docketId]={docket}, 250 ids a page"
            )
            continue
        else:
            api, problem = None, None
        listed = {json.loads(line)["id"] for line in index.read_text().splitlines() if line}
        old = folder / "listing.json"
        before = json.loads(old.read_text()) if old.exists() else {}
        report = {
            "docket_id": docket,
            **compare(listed, ours),
            "problem": problem if api else before.get("problem"),
            "requests": before.get("requests", 0) + (api.calls if api else 0),
            "listed_at": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime())
            if api
            else before.get("listed_at"),
        }
        old.write_text(json.dumps(report, indent=2) + "\n")
        short = {k: len(v) if isinstance(v, list) else v for k, v in report.items()}
        print(json.dumps(short))
    return 0


if __name__ == "__main__":
    sys.exit(main())
