"""Draft the reviewed campaign plan for records whose attachments hold every letter (U-12).

The processor splits a full-letter campaign record only along page ranges in a reviewed plan
(`main.py --plan`). This writes that plan from the PDFs themselves, for a person to check against
the summary it prints before the processor runs on it.

    uv run python src/campaign_plan.py --data-root ../data --docket EPA-HQ-OW-2018-0149 \
        --out ../data/derived/plans/EPA-HQ-OW-2018-0149.json

How a record is split:
  - Candidates are records titled "Mass Comment Campaign" with more than one copy whose PDFs have at
    least one page per two copies (or the records given with --records).
  - The record's header lines are lines among the first 8 of at least half its pages: the template's
    salutation, subject or docket line, which every letter has once.
  - A page holding a header line starts a letter; a page without one continues the letter before
    (a long personalized letter runs onto a second page). A cover letter ("Attached are ...")
    ends the letter before it and is left out, and so are pages before an attachment's first
    letter. Empty pages at the end of a letter are left out of its range.
  - text_sha1 is the hash of the text the processor will build from the range, so a change in
    extraction fails the record instead of silently changing a letter. A range holding a page the
    processor would OCR gets no hash, since its text is not known here.

Plan entries use the processor's single-attachment form when a record has one PDF, and an
`attachments` list otherwise. The plan holds page numbers and hashes, never text, but stays out of
git with the rest of data/derived. Printing is counts only.
"""

from __future__ import annotations

import argparse
import hashlib
import json
import logging
import re
import sys
from collections import Counter
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path

from pypdf import PdfReader

from extract import clean_text, is_attachment_pointer, is_submission_header_only

logging.getLogger("pypdf").setLevel(logging.ERROR)

HEADER_LINES = 8  # a letter's header lines are among a page's first lines
HEADER_SHARE = 0.5  # ... and on at least this share of the record's pages
COVER = re.compile(r"Attached are|individually submitted comments", re.IGNORECASE)
REVIEW_RATIO = (0.9, 1.02)  # letters found per copy claimed, outside which a record is flagged


def normal_line(line: str) -> str:
    return " ".join(line.split())


def read_pages(path: Path) -> list[dict]:
    """Per page: the processor's unit text, the page's top lines, and whether it would be OCR'd."""
    pages = []
    for page in PdfReader(path).pages:
        try:
            raw = page.extract_text() or ""
        except Exception:  # noqa: BLE001 - a page pypdf cannot read is an empty unit
            raw = ""
        unit = clean_text(raw)
        unusable = not unit or is_attachment_pointer(unit) or is_submission_header_only(unit)
        lines = [normal_line(x) for x in raw.splitlines() if normal_line(x)]
        pages.append(
            {
                "unit": unit,
                "top": lines[:HEADER_LINES],
                "lines": set(lines),
                "ocr": bool(unusable and page.images.keys()),
                "cover": bool(COVER.search(raw)),
            }
        )
    return pages


def find_markers(attachments: list[list[dict]]) -> set[str]:
    """The template's header lines: among the first lines of at least half the record's pages.

    Every letter starts with them (salutation, subject, docket line), and a second page never does.
    Several are kept so that a sender who edited one, say the subject, still starts a letter.
    """
    pages = [p for attachment in attachments for p in attachment]
    counts = Counter(line for p in pages for line in set(p["top"]))
    return {line for line, n in counts.items() if n >= HEADER_SHARE * len(pages)}


def split_pages(pages: list[dict], markers: set[str]) -> tuple[list[tuple[int, int]], Counter]:
    """1-based inclusive page ranges of the letters in one attachment."""
    ranges: list[list[int]] = []
    stats: Counter = Counter()
    open_letter = False
    for number, page in enumerate(pages, start=1):
        if page["lines"] & markers:
            ranges.append([number, number])
            open_letter = True
        elif page["cover"]:
            stats["cover pages"] += 1
            open_letter = False
        elif open_letter:
            ranges[-1][1] = number
            stats["continuation pages"] += 1
        else:
            stats["pages before the first letter"] += 1
    for letter in ranges:  # drop empty pages at the end of a letter
        while letter[1] > letter[0] and not pages[letter[1] - 1]["unit"]:
            letter[1] -= 1
            stats["empty pages left out"] += 1
    return [tuple(r) for r in ranges], stats


def letter_entries(pages: list[dict], ranges) -> tuple[list[dict], int]:
    letters, unhashed = [], 0
    for start, end in ranges:
        span = pages[start - 1 : end]
        entry = {"start": start, "end": end}
        if any(p["ocr"] for p in span):
            unhashed += 1
        else:
            text = clean_text(" ".join(p["unit"] for p in span))
            entry["text_sha1"] = hashlib.sha1(text.encode("utf-8")).hexdigest()
        letters.append(entry)
    return letters, unhashed


def pdf_documents(raw: Path, record: dict, manifest: list[dict]) -> list[tuple[str, Path]]:
    """(attachment_id, path) for each attachment with a PDF, in the processor's document order."""
    from main import attachment_documents, safe_path

    out = []
    for document in attachment_documents(record, manifest):
        pdfs = [f for f in document["files"] if f["format"].lower() == "pdf"]
        if pdfs:
            out.append(
                (document["id"], safe_path(raw, sorted(pdfs, key=lambda f: f["path"])[0]["path"]))
            )
    return out


def page_count(path: Path) -> int:
    try:
        return len(PdfReader(path).pages)
    except Exception:  # noqa: BLE001
        return 0


def plan_record(raw: Path, record: dict, manifest: list[dict], workers: int) -> tuple[dict, dict]:
    rid = record["data"]["id"]
    copies = int(record["data"]["attributes"].get("duplicateComments") or 1)
    documents = pdf_documents(raw, record, manifest)
    with ProcessPoolExecutor(workers) as pool:
        attachments = list(pool.map(read_pages, [path for _, path in documents]))
    markers = find_markers(attachments)
    entries, stats, unhashed = [], Counter(), 0
    for (aid, _), pages in zip(documents, attachments, strict=True):
        ranges, s = split_pages(pages, markers) if markers else ([], Counter())
        stats += s
        if not ranges:
            stats["attachments without letters"] += 1
            continue
        letters, n = letter_entries(pages, ranges)
        unhashed += n
        entries.append({"attachment_id": aid, "format": "pdf", "letters": letters})
    n_letters = sum(len(e["letters"]) for e in entries)
    if len(entries) == 1:
        plan = {"attachment_kind": "every_letter", **entries[0]}
    else:
        plan = {"attachment_kind": "every_letter", "attachments": entries}
    ratio = n_letters / copies
    summary = {
        "record_id": rid,
        "copies": copies,
        "pdfs": len(documents),
        "pages": sum(len(p) for p in attachments),
        "letters": n_letters,
        "header_lines": len(markers),
        "unhashed_letters": unhashed,
        **stats,
        "review": not (REVIEW_RATIO[0] <= ratio <= REVIEW_RATIO[1]) or bool(unhashed),
    }
    return plan, summary


def candidates(raw: Path, records: dict[str, dict], manifest, workers: int) -> list[str]:
    paths = {
        rid: [p for _, p in pdf_documents(raw, r, manifest.get(rid, []))]
        for rid, r in records.items()
    }
    flat = [p for ps in paths.values() for p in ps]
    with ProcessPoolExecutor(workers) as pool:
        counts = dict(zip(flat, pool.map(page_count, flat, chunksize=4), strict=True))
    out = []
    for rid, record in records.items():
        copies = int(record["data"]["attributes"].get("duplicateComments") or 1)
        if copies > 1 and sum(counts[p] for p in paths[rid]) >= 0.5 * copies:
            out.append(rid)
    return sorted(out, key=lambda r: -int(records[r]["data"]["attributes"]["duplicateComments"]))


def main(argv=None) -> int:
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    ap.add_argument("--data-root", type=Path, default=Path("data"))
    ap.add_argument("--docket", default="EPA-HQ-OW-2018-0149")
    ap.add_argument("--records", nargs="*", help="record ids; default: every full-letter candidate")
    ap.add_argument("--out", type=Path, required=True)
    ap.add_argument("--workers", type=int, default=8)
    a = ap.parse_args(argv)

    raw = a.data_root / "raw" / a.docket
    records = {}
    for path in (raw / "details").glob("*.json"):
        record = json.loads(path.read_text())
        title = (record["data"]["attributes"].get("title") or "").casefold()
        if "mass comment campaign" in title:
            records[record["data"]["id"]] = record
    manifest: dict[str, list[dict]] = {}
    with open(raw / "attachments_manifest.jsonl") as stream:
        for line in stream:
            entry = json.loads(line)
            if entry["comment_id"] in records:
                manifest.setdefault(entry["comment_id"], []).append(entry)

    chosen = a.records or candidates(raw, records, manifest, a.workers)
    plan, rows = {}, []
    for rid in chosen:
        plan[rid], summary = plan_record(raw, records[rid], manifest.get(rid, []), a.workers)
        rows.append(summary)
        print(json.dumps(summary), file=sys.stderr, flush=True)

    a.out.parent.mkdir(parents=True, exist_ok=True)
    a.out.write_text(json.dumps(plan, indent=1) + "\n")
    print("| Record | Copies | PDFs | Pages | Letters | Letters / copies | Review |")
    print("|---|---:|---:|---:|---:|---:|---|")
    for r in rows:
        flag = "yes" if r["review"] else ""
        print(
            f"| {r['record_id'].rsplit('-', 1)[1]} | {r['copies']:,} | {r['pdfs']} "
            f"| {r['pages']:,} | {r['letters']:,} | {r['letters'] / r['copies']:.2f} | {flag} |"
        )
    total = sum(r["letters"] for r in rows)
    print(f"\n{len(rows)} records, {total:,} letters. Plan written to {a.out}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
