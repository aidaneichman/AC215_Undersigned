"""Turn a DOCKET snapshot into our letters layer (schema.md, section 2).

Reads data/external/docket/<docket>/rows.parquet and writes data/derived_docket/letters/<docket>/:
letters.parquet, records.parquet, signers.parquet (always empty) and processing_report.json, with
the schemas data-processor itself uses.

    uv run python src/letters.py --docket EPA-HQ-OW-2022-0801

What `canonical_text` looks like, and what is taken from it:

    <<COMMENT 1>>      the web form's text, after two header lines ("false" and the copy count)
    <<COMMENT 2>>      attachment 1, with a <<PAGE n>> line before each page
    <<COMMENT 3>> ...  the next attachments, in number order

One letter per record. `--text primary` (the default) keeps the form text and the first attachment,
the closest match to data-processor, which reads one attachment per record. `--text full` keeps
every attachment; on some records that is millions of characters of exhibits.

A campaign record (a copy count over 1, or a title that says "Mass Comment Campaign", the same test
data-processor uses) becomes one `campaign_sample` letter, and one row of records.parquet with
attachment_kind `sample_letter`. When its attachment has a page for every copy, only page 1 is kept.

DOCKET cannot fill some columns. They are left null and listed in processing_report.json.
"""

from __future__ import annotations

import argparse
import json
import re
import sys
import time
from collections import Counter
from collections.abc import Callable
from pathlib import Path

import pandas as pd
import pyarrow as pa
import pyarrow.parquet as pq

from paths import DATA, DERIVED, EXTERNAL, borrow
from snapshot import PUBLIC_SUBMISSION, copies, sha256_of

records = borrow("data-processor", "records")
extract = borrow("data-processor", "extract")

# The pinned bge-small tokenizer, as shipped with the promoted linker (same sha256 as the one
# data-processor downloads).
TOKENIZER = DATA / "serving" / "linker" / "tokenizer.json"

SEGMENT = re.compile(r"<<COMMENT \d+>>\n?")
PAGE = re.compile(r"<<PAGE \d+>>\n?")
# "false", blank line, "1": the withdrawn flag and the copy count, ahead of the form text. The count
# is matched inside the group so that the blank lines before it cannot be taken by the flag alone.
HEADER = re.compile(r"^(?:true|false)\b(?:\s*\n\s*\d+[ \t]*(?=\n|$))?", re.IGNORECASE)

CANNOT_FILL = {
    "signer_hash": "null: First Name and Last Name are blank in the rows seen so far, and names "
    "are not hashed here because the adapter has no key",
    "city, state, zip": "null when blank in DOCKET, which is every LCRI row",
    "text_source": "null: DOCKET does not say whether text came from the form, a DOCX, a PDF or "
    "OCR",
    "attachment_id": "null: DOCKET lists attachment URLs, not Regulations.gov attachment ids",
    "epa_campaign_id": "null: the letters inside a campaign attachment are not split, so B-cubed "
    "has nothing to score against",
    "sponsor_attachment": "null: filled by the sponsor audit, not by any source file",
    "signers.parquet": "empty: signer lists inside attachments are not parsed",
}


def segments(canonical: str | None) -> tuple[str, list[str]]:
    """(form text, [attachment text, ...]) with DOCKET's wrapper lines removed."""
    parts = SEGMENT.split(canonical or "")
    if len(parts) == 1:  # no wrapper at all: the whole value is the text
        return parts[0].strip(), []
    return HEADER.sub("", parts[1], count=1).strip(), [p.strip() for p in parts[2:]]


def pages(segment: str) -> list[str]:
    return [p for p in PAGE.split(segment) if p.strip()]


def is_campaign(row: dict) -> bool:
    title = (row.get("Title") or "").casefold()
    return copies(row.get("Duplicate Comments")) > 1 or "mass comment campaign" in title


def letter_text(row: dict, policy: str = "primary") -> str | None:
    """The record's letter, or None when nothing readable is left."""
    form, attached = segments(row.get("canonical_text"))
    body = extract.extract_body(form)  # None for "See attached"
    n = copies(row.get("Duplicate Comments"))
    chosen = attached if policy == "full" else attached[:1]
    texts = []
    for segment in chosen:
        leaves = pages(segment)
        if policy == "primary" and n > 1 and len(leaves) >= n:
            leaves = leaves[:1]  # a page per copy: page 1 is the sample
        text = extract.clean_text(" ".join(leaves))
        if text and not extract.is_attachment_pointer(text):
            texts.append(text)
    joined = "\n\n".join(texts)
    if body and body.casefold() not in joined.casefold():
        joined = f"{body}\n\n{joined}".strip()
    return joined or body


def convert(
    rows: pd.DataFrame, docket: str, count_tokens: Callable[[str], int], policy: str = "primary"
) -> tuple[list[dict], list[dict], list[dict]]:
    """(letter rows, campaign record rows, events) for the docket's public submissions."""
    letters, campaigns, events = [], [], []
    for row in rows.sort_values("Document ID").to_dict("records"):
        if row["Document Type"] != PUBLIC_SUBMISSION:
            continue
        rid = row["Document ID"]
        text = letter_text(row, policy)
        campaign = is_campaign(row)
        if text is None:
            events.append({"record_id": rid, "status": "record_failed", "reason": "no_text"})
        else:
            attrs = {  # the names never leave this row: make_letter would hash them, with a key
                "receiveDate": row.get("Received Date"),
                "city": row.get("City") or None,
                "stateProvinceRegion": row.get("State/Province") or None,
                "zip": row.get("Zip/Postal Code") or None,
            }
            kind = "campaign_sample" if campaign else "individual"
            letters.append(
                records.make_letter(rid, docket, attrs, text, None, None, count_tokens, kind=kind)
            )
            events.append({"record_id": rid, "status": "extracted", "letter_id": rid})
        if campaign:
            campaigns.append(
                {
                    "record_id": rid,
                    "title": row.get("Title") or "",
                    "copies_claimed": copies(row.get("Duplicate Comments")),
                    "sponsor_epa": records.sponsor_from_title(row.get("Title") or ""),
                    "sponsor_attachment": None,
                    "attachment_kind": "sample_letter",
                    "n_letters": int(text is not None),
                    "n_signers": 0,
                    "receive_date": records.utc_date(row.get("Received Date")),
                }
            )
    return letters, campaigns, events


def build(
    docket: str,
    source: Path,
    out: Path,
    count_tokens: Callable[[str], int],
    policy: str = "primary",
) -> dict:
    """Write the four files for one docket and return the report."""
    rows_path = source / docket / "rows.parquet"
    letters, campaigns, events = convert(pd.read_parquet(rows_path), docket, count_tokens, policy)
    folder = out / docket
    folder.mkdir(parents=True, exist_ok=True)
    for name, data, schema in (
        ("letters", letters, records.LETTER_SCHEMA),
        ("records", campaigns, records.RECORD_SCHEMA),
        ("signers", [], records.SIGNER_SCHEMA),
    ):
        pq.write_table(pa.Table.from_pylist(data, schema=schema), folder / f"{name}.parquet")
    report = {
        "docket_id": docket,
        "source": "DOCKET",
        "text_policy": policy,
        "records_attempted": len(events),
        "records_failed": Counter(e["status"] for e in events)["record_failed"],
        "letters": len(letters),
        "campaign_records": len(campaigns),
        "signers": 0,
        "cannot_fill": CANNOT_FILL,
        "rows_sha256": sha256_of(rows_path),
        "built_at": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
        "events": events,
    }
    (folder / "processing_report.json").write_text(json.dumps(report, indent=2) + "\n")
    print(
        f"[{docket}] {len(letters)} letters ({policy} text), {len(campaigns)} campaign records, "
        f"{report['records_failed']} records with no text"
    )
    return report


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    ap.add_argument("--docket", action="append", required=True)
    ap.add_argument("--snapshot", type=Path, default=EXTERNAL)
    ap.add_argument("--out", type=Path, default=DERIVED / "letters")
    ap.add_argument("--text", choices=("primary", "full"), default="primary")
    ap.add_argument("--tokenizer", type=Path, default=TOKENIZER)
    args = ap.parse_args(argv)
    if not args.tokenizer.exists():
        print(f"no tokenizer at {args.tokenizer}", file=sys.stderr)
        return 1
    count = borrow("data-processor", "tokenization").load_token_counter(args.tokenizer)
    for docket in args.docket:
        if not (args.snapshot / docket / "rows.parquet").exists():
            print(f"[{docket}] no snapshot; run snapshot.py first", file=sys.stderr)
            return 1
        build(docket, args.snapshot, args.out, count, args.text)
    return 0


if __name__ == "__main__":
    sys.exit(main())
