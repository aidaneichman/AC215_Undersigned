"""Keep our own copy of the DOCKET rows for the dockets we care about.

DOCKET (arXiv 2611.17914) ships every comment as one 1.18 GB gzip CSV, a Regulations.gov bulk export
plus `canonical_text`. This reads it once, line by line, and writes for each docket asked for:

  data/external/docket/<docket>/rows.parquet    the rows as they came, every column a string
  data/external/docket/<docket>/manifest.json   source URL, revision, file sha256, counts, date

With --index it also writes data/external/docket/_index/documents.parquet: one short row per
document of the whole file (no text, no submitter names), which catalog.py reads.

    uv run python src/snapshot.py --docket EPA-HQ-OW-2022-0801 --docket EPA-HQ-OW-2017-0300 --index

The file has NUL bytes, which Python's csv module refuses, so they are removed from every line
first. No network: the file is read from disk (--csv).
"""

from __future__ import annotations

import argparse
import csv
import gzip
import hashlib
import json
import sys
import time
from collections import Counter
from collections.abc import Iterable, Iterator
from pathlib import Path

import pyarrow as pa
import pyarrow.parquet as pq

from paths import DOWNLOADS, EXTERNAL, HF_REPO, HF_REVISION, hf_url

BULK_FILE = "bulk_downloads_all_text.csv.gz"
BATCH = 500
PUBLIC_SUBMISSION = "Public Submission"

INDEX_SCHEMA = pa.schema(
    [
        ("document_id", pa.string()),
        ("docket_id", pa.string()),
        ("agency_id", pa.string()),
        ("document_type", pa.string()),
        ("document_subtype", pa.string()),
        ("fr_number", pa.string()),
        ("title", pa.string()),  # null for a public submission: those titles name people
        ("posted_date", pa.string()),
        ("comment_on", pa.string()),
        ("duplicate_comments", pa.int64()),
        ("text_chars", pa.int64()),
    ]
)


def clean_lines(stream: Iterable[str]) -> Iterator[str]:
    """The file's lines without NUL bytes, which csv cannot read."""
    for line in stream:
        yield line.replace("\0", "") if "\0" in line else line


def read_rows(path: Path) -> Iterator[dict[str, str]]:
    """Every row of the bulk file, one at a time."""
    csv.field_size_limit(10**9)  # one letter with its attachments can pass 800,000 characters
    with gzip.open(path, "rt", encoding="utf-8", errors="replace", newline="") as stream:
        yield from csv.DictReader(clean_lines(stream))


def copies(value: str | None) -> int:
    """ "Duplicate Comments" as a number. Blank or unreadable means one copy."""
    try:
        return max(int(float(value or 1)), 1)
    except ValueError:
        return 1


def index_row(row: dict[str, str]) -> dict:
    public = row.get("Document Type") == PUBLIC_SUBMISSION
    return {
        "document_id": row.get("Document ID"),
        "docket_id": row.get("Docket ID"),
        "agency_id": row.get("Agency ID"),
        "document_type": row.get("Document Type"),
        "document_subtype": row.get("Document Subtype"),
        "fr_number": row.get("Federal Register Number"),
        "title": None if public else row.get("Title"),
        "posted_date": row.get("Posted Date"),
        "comment_on": row.get("Comment on Document ID"),
        "duplicate_comments": copies(row.get("Duplicate Comments")),
        "text_chars": len((row.get("canonical_text") or "").strip()),
    }


class Writer:
    """A parquet file written in batches, moved into place only when it is whole."""

    def __init__(self, path: Path, schema: pa.Schema):
        path.parent.mkdir(parents=True, exist_ok=True)
        self.path, self.schema, self.rows = path, schema, []
        self.part = path.with_suffix(".part")
        self.writer = pq.ParquetWriter(self.part, schema, compression="zstd")

    def add(self, row: dict) -> None:
        self.rows.append(row)
        if len(self.rows) >= BATCH * (1 if len(self.schema) > 20 else 100):
            self.flush()

    def flush(self) -> None:
        if self.rows:
            self.writer.write_table(pa.Table.from_pylist(self.rows, schema=self.schema))
            self.rows = []

    def close(self) -> None:
        self.flush()
        self.writer.close()
        self.part.replace(self.path)


def sha256_of(path: Path) -> str:
    with path.open("rb") as f:
        return hashlib.file_digest(f, "sha256").hexdigest()


def snapshot(source: Path, dockets: list[str], out: Path, index: bool = False) -> dict[str, dict]:
    """Write the snapshot of each docket and return their manifests, keyed by docket."""
    source_sha = sha256_of(source)
    writers: dict[str, Writer] = {}
    types: dict[str, Counter] = {d: Counter() for d in dockets}
    with_text: Counter = Counter()
    index_writer = Writer(out / "_index" / "documents.parquet", INDEX_SCHEMA) if index else None
    total = 0
    for row in read_rows(source):
        total += 1
        if index_writer:
            index_writer.add(index_row(row))
        docket = row.get("Docket ID")
        if docket not in types:
            continue
        # A row with more cells than the header has them under None; keep only named columns.
        named = {k: v for k, v in row.items() if k is not None}
        if docket not in writers:
            schema = pa.schema([(c, pa.string()) for c in named])
            writers[docket] = Writer(out / docket / "rows.parquet", schema)
        writers[docket].add(named)
        types[docket][row.get("Document Type") or ""] += 1
        with_text[docket] += bool((row.get("canonical_text") or "").strip())
    if index_writer:
        index_writer.close()

    manifests = {}
    for docket in dockets:
        if docket not in writers:
            print(f"[{docket}] not in {source.name}", file=sys.stderr)
            continue
        writers[docket].close()
        manifests[docket] = {
            "docket_id": docket,
            "source_repo": HF_REPO,
            "source_url": hf_url(source.name),
            "source_url_note": "built from the repo and revision; its path inside the repo was not "
            "checked online",
            "hf_revision": HF_REVISION,
            "source_file": source.name,
            "source_sha256": source_sha,
            "source_rows": total,
            "rows": sum(types[docket].values()),
            "rows_with_text": with_text[docket],
            "rows_by_document_type": dict(types[docket].most_common()),
            "license": "none stated by the authors; local use only",
            "built_at": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
        }
        path = out / docket / "manifest.json"
        path.write_text(json.dumps(manifests[docket], indent=2) + "\n")
        print(f"[{docket}] {manifests[docket]['rows']} rows {dict(types[docket])}")
    print(f"{total} rows read from {source.name}")
    return manifests


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    ap.add_argument("--docket", action="append", required=True, help="repeat for several")
    ap.add_argument("--csv", type=Path, default=DOWNLOADS / BULK_FILE)
    ap.add_argument("--out", type=Path, default=EXTERNAL)
    ap.add_argument("--index", action="store_true", help="also index the whole file for catalog.py")
    args = ap.parse_args(argv)
    if not args.csv.exists():
        print(f"no bulk file at {args.csv}", file=sys.stderr)
        return 1
    done = snapshot(args.csv, args.docket, args.out, args.index)
    return 0 if len(done) == len(args.docket) else 1


if __name__ == "__main__":
    sys.exit(main())
