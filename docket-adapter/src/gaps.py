"""What DOCKET does not give us for a docket, and which of our own steps would.

    uv run python src/gaps.py --docket EPA-HQ-OW-2022-0801          # dry run, no network
    uv run python src/gaps.py --docket EPA-HQ-OW-2022-0801 --fetch  # finds the response document

Writes data/derived_docket/gaps/<docket>/gaps.json with four parts:

  response_document   the agency's response to comments. DOCKET's bulk file has no supporting
                      documents at all. outcome-graph's regulations_gov.py finds it.
  rule_text           the proposed and final rules. DOCKET lists them with no text. rule-passages'
                      collector (Federal Register API) has them.
  commenters          who sent each letter. "Organization Name" is blank, but the title names the
                      sender, so data-processor's commenters.py, plain rules and no model, runs on
                      it. Its coverage is measured against the names in the agency's response
                      document.
  missing_records     records we collected that DOCKET does not have, and records it has without
                      text

--fetch makes metadata requests to Regulations.gov only, through our existing client, and needs
API_DATA_GOV_KEY. It downloads no document: outcome-graph/src/jobs/process_request.py does that.
"""

from __future__ import annotations

import argparse
import json
import sys
import time
from collections import Counter
from pathlib import Path

import pandas as pd

from paths import DATA, DERIVED, EXTERNAL, borrow
from snapshot import PUBLIC_SUBMISSION

RULES = ("Proposed Rule", "Rule")
# How response-index writes a commenter it reads as a person, and names it could not read.
NOT_NAMED = r"^(?:individual commenter|\(name illegible\)|anonymous|unknown$)"


def client():
    """The Regulations.gov client. In one place so tests can put a mock here."""
    return borrow("outcome-graph", "regulations_gov")


def final_rule(docket: str, index: pd.DataFrame, rule_dir: Path) -> tuple[str | None, str | None]:
    """(title, date) of the final rule, from DOCKET's index or the rule text on disk."""
    rows = index[(index.docket_id == docket) & (index.document_type == "Rule")]
    if len(rows):
        row = rows.sort_values("posted_date").iloc[0]
        return row.title, row.posted_date[:10]
    for path in sorted((rule_dir / docket).glob("*.json"), reverse=True):
        meta = json.loads(path.read_text(encoding="utf-8"))
        if meta["type"] == "Rule":
            return meta["title"], meta["publication_date"]
    return None, None


def response_document(
    docket: str, title: str | None, final_on: str | None, raw_dir: Path, fetch: bool
) -> dict:
    out = {
        "in_docket": False,
        "why": "the bulk file holds only notices, proposed rules, rules and public submissions",
        "how_we_get_it": "outcome-graph/src/regulations_gov.py, then jobs/process_request.py",
        "on_disk": (raw_dir / docket / "rtc" / "rtc.pdf").exists(),
        "rule_title": title,
        "final_on": final_on,
    }
    if not fetch:
        out["status"] = "not_checked"
        out["would_fetch"] = [
            f"GET /v4/documents?filter[docketId]={docket}"
            "&filter[documentType]=Supporting & Related Material (up to 20 pages of 250)",
            "GET /v4/documents/<picked id>?include=attachments",
        ]
        return out
    api = client()
    docs = api.supporting_documents(docket)
    picked = api.pick_response_document(docs, title or "", final_on)
    out["supporting_documents"] = len(docs)
    out["status"] = "found" if picked else "none_in_docket"
    if picked:
        out["document"] = {**picked, "pdf_url": api.pdf_url(picked["id"])}
    return out


def rule_text(docket: str, index: pd.DataFrame, rule_dir: Path) -> dict:
    rows = index[(index.docket_id == docket) & index.document_type.isin(RULES)]
    on_disk = []
    for path in sorted((rule_dir / docket).glob("*.json")):
        meta = json.loads(path.read_text(encoding="utf-8"))
        on_disk.append({"document_number": meta["document_number"], "type": meta["type"]})
    out = {
        "listed_in_docket": [
            {"document_id": r.document_id, "type": r.document_type, "fr_number": r.fr_number}
            for r in rows.itertuples()
        ],
        # 19 characters is the wrapper with nothing in it.
        "with_text_in_docket": int((rows.text_chars > 100).sum()),
        "on_disk": on_disk,
        "how_we_get_it": "rule-passages/src/rule_passages/collect.py (Federal Register, no key)",
    }
    have = {d["type"] for d in on_disk}
    out["missing_types"] = [t for t in RULES if t not in have]
    if out["missing_types"]:
        out["would_fetch"] = [
            "GET https://www.federalregister.gov/api/v1/documents.json"
            f"?conditions[docket_id]={docket}, then each document's raw text"
        ]
    return out


def as_record(row: dict) -> dict:
    """A DOCKET row in the shape commenters.py reads."""
    return {
        "data": {
            "id": row["Document ID"],
            "attributes": {
                "title": row.get("Title"),
                "organization": row.get("Organization Name") or None,
                "govAgency": row.get("Government Agency") or None,
                "firstName": row.get("First Name") or None,
                "lastName": row.get("Last Name") or None,
            },
        }
    }


def commenters(
    rows: pd.DataFrame, reference: pd.DataFrame | None, shown: pd.DataFrame | None = None
) -> dict:
    """Coverage of the title rules. `reference` holds record_id and organization as the agency's
    response document names them; only records it gives to an organization are counted. `shown` is
    the organization per letter our site shows today, itself read from the title."""
    found = borrow("data-processor", "commenters").commenters(
        [as_record(r) for r in rows.to_dict("records")]
    )
    kinds = Counter(r["kind"] for r in found)
    out = {
        "organization_name_filled_in_docket": int(
            (rows["Organization Name"].str.strip() != "").sum()
        ),
        "records_with_a_title": int((rows["Title"].str.strip() != "").sum()),
        "method": "data-processor/src/commenters.py on the title; rules only, no model",
        "letterhead_or_signature_parser": "none in our code",
        "kinds": dict(kinds.most_common()),
        "organizations_found": kinds["organization"],
    }
    if shown is not None:
        titles = dict(zip(rows["Document ID"], rows["Title"], strict=True))
        pairs = zip(shown.record_id, shown.organization, strict=True)
        names = [(i, o) for i, o in pairs if isinstance(o, str) and i in titles]
        out["names_we_show_today"] = {
            "letters_in_docket": len(names),
            "name_is_in_docket_title": sum(o in titles[i] for i, o in names),
        }
    if reference is None:
        out["measured_against"] = None
        return out
    named = reference[
        reference.organization.notna()
        & ~reference.organization.str.contains(NOT_NAMED, case=False, regex=True)
    ].drop_duplicates("record_id")
    by_id = {r["record_id"]: r for r in found}
    here = [i for i in named.record_id if i in by_id]
    hits = [i for i in here if by_id[i]["kind"] in ("organization", "campaign")]
    out["measured_against"] = {
        "source": "organizations named in the agency's response document",
        "records_with_a_named_organization": len(named),
        "in_docket": len(here),
        "title_rules_find_an_organization": len(hits),
        "share_of_those_in_docket": round(len(hits) / len(here), 4) if here else None,
        "left_as_gap": len(here) - len(hits),
    }
    return out


def missing_records(rows: pd.DataFrame, letters: dict | None, ours: set[str] | None,
                    received: dict[str, str] | None) -> dict:  # fmt: skip
    """Records we have and DOCKET does not. None for `ours` when we never collected the docket."""
    theirs = set(rows["Document ID"])
    no_text = [
        e["record_id"] for e in (letters or {}).get("events", []) if e["status"] == "record_failed"
    ]
    out = {"records_in_docket": len(theirs), "in_docket_without_text": sorted(no_text)}
    if ours is None:
        return out | {"collected_by_us": None, "missing_from_docket": None}
    gone = sorted(ours - theirs)
    dates = sorted(d for i in gone if (d := (received or {}).get(i)))
    return out | {
        "collected_by_us": len(ours),
        "missing_from_docket": gone,
        "missing_count": len(gone),
        "missing_received_between": [dates[0], dates[-1]] if dates else None,
        "earliest_posted_in_docket": rows["Posted Date"].min()[:10] if len(rows) else None,
        "only_in_docket": sorted(theirs - ours),
        "how_we_get_it": "data-collector with RECORD_IDS_FILE set to the missing ids",
    }


def _read(path: Path) -> pd.DataFrame | None:
    return pd.read_parquet(path) if path.exists() else None


def build(docket: str, args: argparse.Namespace) -> dict:
    index = pd.read_parquet(args.snapshot / "_index" / "documents.parquet")
    rows_path = args.snapshot / docket / "rows.parquet"
    if rows_path.exists():
        rows = pd.read_parquet(rows_path)
        rows = rows[rows["Document Type"] == PUBLIC_SUBMISSION]
    else:
        rows = pd.DataFrame(
            {c: pd.Series(dtype=str) for c in
             ("Document ID", "Title", "Organization Name", "Posted Date")}
        )  # fmt: skip
    title, final_on = final_rule(docket, index, args.rules)
    ours_dir = args.ours / "derived"
    report = ours_dir / "letters" / docket / "processing_report.json"
    ours = received = None
    if report.exists():
        ours = {e["record_id"] for e in json.loads(report.read_text())["events"]}
        mine = pd.read_parquet(report.parent / "letters.parquet")
        dates = zip(mine.record_id, mine.receive_date, strict=True)
        received = {i: str(d.date()) for i, d in dates if pd.notna(d)}
    adapted = args.letters / docket / "processing_report.json"
    return {
        "docket_id": docket,
        "in_docket_bulk_file": bool(len(rows)),
        "fetched": bool(args.fetch),
        "response_document": response_document(docket, title, final_on, args.raw, args.fetch),
        "rule_text": rule_text(docket, index, args.rules),
        "commenters": commenters(
            rows,
            _read(ours_dir / "responses" / docket / "entries.parquet"),
            _read(ours_dir / "analysis" / docket / "letters.parquet"),
        ),
        "missing_records": missing_records(
            rows, json.loads(adapted.read_text()) if adapted.exists() else None, ours, received
        ),
        "built_at": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
    }


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    ap.add_argument("--docket", action="append", required=True)
    ap.add_argument("--fetch", action="store_true", help="ask Regulations.gov; off by default")
    ap.add_argument("--snapshot", type=Path, default=EXTERNAL)
    ap.add_argument("--letters", type=Path, default=DERIVED / "letters")
    ap.add_argument("--ours", type=Path, default=DERIVED / "ours")
    ap.add_argument("--raw", type=Path, default=DATA / "raw")
    ap.add_argument("--rules", type=Path, default=DATA / "raw" / "federal_register")
    ap.add_argument("--out", type=Path, default=DERIVED / "gaps")
    args = ap.parse_args(argv)
    for docket in args.docket:
        gaps = build(docket, args)
        path = args.out / docket / "gaps.json"
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(json.dumps(gaps, indent=2) + "\n")
        print(f"[{docket}] {path}")
        for part in ("response_document", "rule_text"):
            for call in gaps[part].get("would_fetch", []):
                print(f"  dry run, {part}: {call}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
