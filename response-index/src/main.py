"""response-index: the agency's response-to-comments document as data.

Reads `data/raw/<docket>/rtc/rtc.pdf` and, when they have been collected, the processed letters,
and writes to `data/derived/responses/<docket>/`:

- codes.parquet: one row per topic code, with its title, first page and summary response
- entries.parquet: one row per commenter entry: code, organization, record_id, the excerpt, EPA's
  response to it, the codes that response refers to, and where the excerpt sits in our letter
- rule_diff.parquet: every paragraph of the regulatory text, proposed against final, marked
  unchanged, modified, added or removed, with a word diff for modified ones
- summary.json: counts, coverage and the sha256 of the inputs

When the cited comments have been collected, commenters.parquet (data-processor) says which
organization sent each one. An entry the document leaves unnamed takes its name from there, and one that
answers several organizations becomes one entry each. A person is "Individual commenter", never named.

The span lets every link from a comment to a response be checked against the letter itself, and the
entries are the labels the comment-to-response matcher is scored on.

Two layouts. The LCRI document is read by parse.py: topic codes with EPA's summary response, then
one entry per commenter. Any other document is read by split.py: each section becomes a code with
no summary (extract.py then reads EPA's replies in it), and each response one entry, citing one or
more commenters (record_ids). Most other documents give EPA's summary of the comments rather than
the commenters' words, so their excerpts are rarely found in the letters.
"""

from __future__ import annotations

import hashlib
import json
import os
import shutil
import subprocess
import sys
import tempfile
from datetime import UTC, datetime
from pathlib import Path

import pandas as pd

from locate import locate, normalize
from parse import clean, parse, references
from rule_diff import diff, sections
from split import Item, said_by, split

VERBATIM = 0.5  # share of 8-word chunks found for an excerpt to count as located
CODE_COLUMNS = ["docket_id", "code", "title", "page", "summary_response"]
ENTRY_COLUMNS = ["entry_id", "docket_id", "code", "organization", "doc_number", "record_id", "doc_part",
                 "sbc", "page", "excerpt", "response", "response_refs", "letter_id", "has_letter",
                 "verbatim_share", "span_start", "span_end"]  # fmt: skip


def sha256(path: Path) -> str:
    h = hashlib.sha256()
    with path.open("rb") as f:
        for block in iter(lambda: f.read(1 << 20), b""):
            h.update(block)
    return h.hexdigest()


def pdf_text(pdf: Path) -> str:
    if not shutil.which("pdftotext"):
        raise RuntimeError("pdftotext (poppler-utils) is required")
    with tempfile.TemporaryDirectory(prefix="undersigned-rtc-") as d:
        out = Path(d) / "rtc.txt"
        subprocess.run(["pdftotext", "-layout", str(pdf), str(out)], check=True)
        return out.read_text(errors="replace")


def index_letters(letters: pd.DataFrame) -> dict[str, list[tuple[str, str, tuple]]]:
    """record_id -> [(letter_id, text, normalized text)]: a record can hold several letters."""
    by_record: dict[str, list[tuple[str, str, tuple]]] = {}
    for lid, rid, body in zip(
        letters["letter_id"], letters["record_id"], letters["text"], strict=True
    ):
        by_record.setdefault(rid, []).append((lid, body or "", normalize(body or "")))
    return by_record


def best_span(
    excerpt: str, record_ids: list[str], by_record: dict
) -> tuple[dict | None, str | None]:
    """Among the letters of the cited records, the one holding most of the excerpt word for word."""
    best, best_lid = None, None
    for rid in record_ids:
        for lid, body, norm in by_record.get(rid, []):
            found = locate(excerpt, body, norm)
            if best is None or found["share"] > best["share"]:
                best, best_lid = found, lid
    return best, best_lid


SENDER = {"individual": "Individual commenter", "anonymous": "Anonymous public comment"}


def commenter_names(path: Path) -> dict[str, str]:
    """record_id -> the organization that sent it, or what kind of person did. Empty when the cited
    comments have not been collected."""
    if not path.exists():
        return {}
    rows = pd.read_parquet(path)
    names = {
        r.record_id: SENDER.get(r.kind) if pd.isna(r.organization) else r.organization
        for r in rows.itertuples()
    }
    return {rid: name for rid, name in names.items() if name}


def build(
    docket: str, text: str, letters: pd.DataFrame, names: dict[str, str] | None = None
) -> tuple[pd.DataFrame, pd.DataFrame, str]:
    """Codes and entries, and which layout was read: "lcri" (parse.py) or "general" (split.py)."""
    names = names or {}
    codes, entries = parse(text)
    if not codes:
        return (*build_general(docket, text, letters, names), "general")
    code_rows = [
        {
            "docket_id": docket,
            "code": c.code,
            "title": c.title,
            "page": c.page,
            "summary_response": clean(c.summary),
        }
        for c in codes
    ]

    by_record = index_letters(letters)

    rows = []
    for k, e in enumerate(entries):
        rid = f"{docket}-{e.doc_number:04d}"
        excerpt = clean(e.excerpt)
        response = clean(e.response) if e.response is not None else None
        best, best_lid = best_span(excerpt, [rid], by_record)
        located = best is not None and best["share"] >= VERBATIM
        rows.append(
            {
                "entry_id": f"{docket}:rtc:{k:05d}",
                "docket_id": docket,
                "code": e.code,
                "organization": e.organization or names.get(rid),
                "doc_number": e.doc_number,
                "record_id": rid,
                "doc_part": e.part,
                "sbc": e.sbc,
                "page": e.page,
                "excerpt": excerpt,
                "response": response,
                "response_refs": references(response),
                "letter_id": best_lid if located else None,
                "has_letter": rid in by_record,
                "verbatim_share": best["share"] if best else None,
                "span_start": best["start"] if located else None,
                "span_end": best["end"] if located else None,
            }
        )
    return pd.DataFrame(code_rows), pd.DataFrame(rows), "lcri"


def senders(
    item: Item, record_ids: list[str], names: dict[str, str], docket: str
) -> list[tuple[str | None, list[str], str]]:
    """(organization, its records, what the agency says it said), one per sender of this comment.
    Just one, as the document has it, when the document names the sender or the records are unknown."""
    printed = item.organization()
    if printed or not any(r in names for r in record_ids):
        return [(printed, record_ids, item.comment)]
    about = said_by(item.comment, docket)
    by: dict[str | None, list[str]] = {}
    for r in record_ids:
        by.setdefault(names.get(r), []).append(r)
    return [
        (org, rids, " ".join(dict.fromkeys(about.get(r, item.comment) for r in rids)))
        for org, rids in by.items()
    ]


def build_general(
    docket: str, text: str, letters: pd.DataFrame, names: dict[str, str] | None = None
) -> tuple[pd.DataFrame, pd.DataFrame]:
    """A layout parse.py does not know: one code per section (summary left empty), one entry per
    response, with every commenter it cites in record_ids and the first in record_id. With names
    (record_id -> sender), an unnamed response becomes one entry per sender, each with the sentences
    about them."""
    names = names or {}
    by_record = index_letters(letters)
    code_rows: list[dict] = []
    rows: list[dict] = []
    for k, item in enumerate(split(text)):
        code = item.section or "0"  # "0": responses before the first heading
        if code not in {c["code"] for c in code_rows}:
            code_rows.append({"docket_id": docket, "code": code, "title": item.title,
                              "page": str(item.page), "summary_response": ""})  # fmt: skip
        record_ids = item.record_ids(docket)
        for n, (organization, rids, excerpt) in enumerate(senders(item, record_ids, names, docket)):
            first = rids[0] if rids else None
            best, best_lid = best_span(excerpt, rids, by_record)
            located = best is not None and best["share"] >= VERBATIM
            rows.append(
                {
                    "entry_id": f"{docket}:rtc:{k:05d}" + (f"-{n}" if n else ""),
                    "docket_id": docket,
                    "code": code,
                    "organization": organization,
                    "doc_number": int(first.rsplit("-", 1)[1]) if first else None,
                    "record_id": first,
                    "doc_part": None,
                    "sbc": None,
                    "page": str(item.page),
                    "excerpt": excerpt,
                    "response": item.response or None,
                    "response_refs": references(item.response),
                    "letter_id": best_lid if located else None,
                    "has_letter": any(r in by_record for r in rids),
                    "verbatim_share": best["share"] if best else None,
                    "span_start": best["start"] if located else None,
                    "span_end": best["end"] if located else None,
                    "record_ids": rids,
                    "comment_start": item.comment_start,
                }
            )
    columns = ENTRY_COLUMNS + ["record_ids", "comment_start"]
    return pd.DataFrame(code_rows, columns=CODE_COLUMNS), pd.DataFrame(rows, columns=columns)


def summarize(docket, pdf, letters_path, data_dir, letters, codes, entries) -> dict:
    with_letter = entries[entries["has_letter"]]
    located = entries["span_start"].notna()
    return {
        "docket_id": docket,
        "codes": len(codes),
        "entries": len(entries),
        "entries_with_own_response": int(entries["response"].notna().sum()),
        "entries_referring_to_other_codes": int((entries["response_refs"].str.len() > 0).sum()),
        "records_cited": int(entries["record_id"].nunique()),
        "records_cited_with_letter": int(with_letter["record_id"].nunique()),
        "letters_cited_share": round(
            entries.loc[entries["has_letter"], "record_id"].nunique() / max(1, len(letters)), 4
        ),
        "entries_with_letter": len(with_letter),
        "entries_located": int(located.sum()),
        "entries_located_share_of_with_letter": round(
            int(located.sum()) / max(1, len(with_letter)), 4
        ),
        "verbatim_threshold": VERBATIM,
        "rtc_file": str(pdf.name),
        "rtc_sha256": sha256(pdf),
        "letters_file": str(letters_path.relative_to(data_dir)) if letters_path.exists() else None,
        "letters_sha256": sha256(letters_path) if letters_path.exists() else None,
        "built_at": datetime.now(UTC).strftime("%Y-%m-%dT%H:%M:%SZ"),
    }


def rule_pair(docket: str, data_dir: Path) -> tuple[Path, Path] | None:
    """The final rule, and the last proposal before it that printed regulatory text. The final rule
    is the one that printed the most sections (latest on a tie): a docket's later rules are often
    corrections or effective-date delays that print a few sections, or none. None when either is
    missing: the map is then built without the diff."""
    rule_dir = data_dir / "raw" / "federal_register" / docket
    docs = []
    for meta_path in sorted(rule_dir.glob("*.json")):
        meta = json.loads(meta_path.read_text())
        text = meta_path.with_suffix(".txt")
        if text.exists():
            n = len(sections(text.read_text(errors="replace")))
            if n:
                docs.append((meta["publication_date"], meta["type"], text, n))
    finals = [d for d in docs if d[1] == "Rule"]
    if not finals:
        return None
    final = max(finals, key=lambda d: (d[3], d[0]))
    proposals = sorted(d for d in docs if d[1] == "Proposed Rule" and d[0] < final[0])
    return (proposals[-1][2], final[2]) if proposals else None


def write_rule_diff(docket: str, data_dir: Path, out: Path) -> dict | None:
    pair = rule_pair(docket, data_dir)
    if pair is None:
        return None
    proposed, final = pair
    rows = diff(proposed.read_text(errors="replace"), final.read_text(errors="replace"))
    frame = pd.DataFrame([vars(r) for r in rows])
    frame.insert(0, "docket_id", docket)
    frame.to_parquet(out / "rule_diff.parquet", index=False)
    return {
        "proposed": proposed.stem,
        "final": final.stem,
        "sections": int(frame["section"].nunique()),
        "paragraphs": frame["op"].value_counts().to_dict(),
    }


def run(docket: str, data_dir: Path) -> dict | None:
    pdf = data_dir / "raw" / docket / "rtc" / "rtc.pdf"
    if not pdf.exists():
        print(f"[{docket}] no response-to-comments document at {pdf}, skipping")
        return None
    letters_path = data_dir / "derived" / "letters" / docket / "letters.parquet"
    if letters_path.exists():
        letters = pd.read_parquet(letters_path, columns=["letter_id", "record_id", "text"])
    else:  # comments not collected for this rule yet: the entries are kept, just not located
        print(f"[{docket}] no letters at {letters_path}; entries will not be located in letters")
        letters = pd.DataFrame({"letter_id": [], "record_id": [], "text": []})
    names = commenter_names(letters_path.with_name("commenters.parquet"))
    codes, entries, layout = build(docket, pdf_text(pdf), letters, names)
    out = data_dir / "derived" / "responses" / docket
    out.mkdir(parents=True, exist_ok=True)
    codes.to_parquet(out / "codes.parquet", index=False)
    entries.to_parquet(out / "entries.parquet", index=False)
    summary = summarize(docket, pdf, letters_path, data_dir, letters, codes, entries)
    summary["layout"] = layout
    named = entries["organization"].dropna()
    organizations = named[~named.isin(SENDER.values())]
    summary["senders_known"] = len(names)
    summary["entries_without_a_sender"] = len(entries) - len(named)
    summary["organizations"] = int(organizations.nunique())
    summary["rule_diff"] = write_rule_diff(docket, data_dir, out)
    (out / "summary.json").write_text(json.dumps(summary, indent=2) + "\n")
    print(
        f"[{docket}] {summary['codes']} codes, {summary['entries']} entries on "
        f"{summary['records_cited']} records, {summary['entries_located']} of "
        f"{summary['entries_with_letter']} excerpts located in our letters"
    )
    return summary


def main() -> int:
    dockets = [
        d.strip() for d in os.getenv("DOCKET_IDS", "EPA-HQ-OW-2022-0801").split(",") if d.strip()
    ]
    data_dir = Path(os.getenv("DATA_DIR", "/app/data"))
    for docket in dockets:
        run(docket, data_dir)
    return 0


if __name__ == "__main__":
    sys.exit(main())
