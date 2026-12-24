"""Find the records whose DOCKET text is not good enough, and list them for our own collector.

    uv run python src/route.py --docket EPA-HQ-OW-2022-0801           # prints the commands
    uv run python src/route.py --docket EPA-HQ-OW-2022-0801 --fetch   # runs them: Regulations.gov
    uv run python src/route.py --docket ... --dropped [--fetch]       # only what merge.py dropped

Each record gets one class, and a reason:

  ok             the letter can be used
  weak           no_text                 nothing to read, and nothing attached
                 attachment_blank        an attachment is listed and none has readable text, however
                                         long the form text is: it is usually a cover note
                 signer_list_only        the only attachment is a table of who signed
                 only_a_cover            a cover email was read, the attachment beside it is blank
                 oversized_beside_blank  what was read is far too long for a letter, and the
                                         attachment beside it is blank
  unparsed_type  an attachment exists only in a format DOCKET did not read (Word, Excel, images)
  missing        in our index of the docket, or in listing.py's, and not in DOCKET

An image or spreadsheet beside a form text or a letter is left `ok`, with a note: data-processor
reads only .docx and .pdf, so our collector would add nothing.

"Readable" is attachments.SHORT, 100 characters. On LCRI, 71 attachments have 100 or fewer, 70 of
them none, and the next shortest has over 500.

Writes data/derived_docket/route/<docket>/: fallback_ids.txt, every record that is not ok, in the
format data-collector's RECORD_IDS_FILE reads, and route.json with counts and reasons. --dropped
writes dropped_ids.txt instead, from the last merge_report.json: the records no side has a letter
for. The two lists differ, since merge.py may already have our letter for a weak record, and an ok
record can still give no letter. Fetched records go to data/derived_docket/fallback/, never to
data/raw/.
"""

from __future__ import annotations

import argparse
import json
import os
import re
import shlex
import subprocess
import sys
import time
from collections import Counter
from pathlib import Path

import pandas as pd

from attachments import CAP, choose, extract, kind_of, plain
from letters import TOKENIZER, load_rows, segments
from listing import LISTING
from paths import DATA, DERIVED, EXTERNAL, REPO
from snapshot import PUBLIC_SUBMISSION

FALLBACK = DERIVED / "fallback"  # a data root of its own, laid out like data/
WE_READ = {"doc", "docx"}  # of the formats DOCKET skips; .doc is listed so that a person sees it
DOCKET_READS = {"pdf", "txt"}
NUMBERED = re.compile(r"attachment_(\d+)\.\w+$")
LOW = 0.5


def attachment_formats(listed: str) -> list[set[str]]:
    """The formats of each attachment. attachment_1.docx and attachment_1.pdf are one attachment."""
    out: dict[str, set[str]] = {}
    for url in filter(None, (u.strip() for u in listed.split(","))):
        name = url.rsplit("/", 1)[-1]
        number = NUMBERED.search(name)
        key = number[1] if number else name
        out.setdefault(key, set()).add(name.rsplit(".", 1)[-1].lower())
    return list(out.values())


def classify(row: dict) -> tuple[str, str]:
    """(class, reason) of one DOCKET row."""
    form, attached = segments(row.get("canonical_text"))
    body = extract.extract_body(form)
    formats = attachment_formats(row.get("Attachment Files") or "")
    skipped = [f for f in formats if not f & DOCKET_READS]
    if len(attached) >= len(formats):  # every listed attachment has a segment: DOCKET read them all
        skipped = []
    kinds = [kind_of(a) for a in attached]
    chosen, why = choose(body, attached)
    blank = "empty" in kinds
    if "signers" in kinds and set(kinds) <= {"signers", "empty"} and not body:
        return "weak", "signer_list_only"
    if not any(k not in ("empty", "signers") for k in kinds):  # nothing readable in any attachment
        if any(f & WE_READ for f in skipped):
            return "unparsed_type", "word_file_not_read"
        if attached or len(skipped) < len(formats):
            return "weak", "attachment_blank"
        if skipped:
            return ("ok", "image_or_sheet_not_read") if body else (
                "unparsed_type", "image_or_sheet_is_the_comment")  # fmt: skip
        return ("ok", "form_only") if body else ("weak", "no_text")
    if any(f & WE_READ for f in skipped):
        return "unparsed_type", "word_file_not_read"
    if blank and chosen is not None and kinds[chosen] == "cover":
        return "weak", "only_a_cover"
    if blank and chosen is not None and len(plain(attached[chosen])) > CAP:
        return "weak", "oversized_beside_blank"
    return "ok", why


def expected_ids(docket: str, roots: list[Path], reports: list[Path]) -> set[str]:
    """Every record we know the docket has: the indexes on disk, and what we ever processed."""
    found: set[str] = set()
    for root in roots:
        index = root / docket / "comments_index.jsonl"
        if index.exists():
            found |= {json.loads(line)["id"] for line in index.read_text().splitlines() if line}
    for report in reports:
        path = report / docket / "processing_report.json"
        if path.exists():
            found |= {e["record_id"] for e in json.loads(path.read_text())["events"]}
    return found


def route(rows: pd.DataFrame, expected: set[str]) -> pd.DataFrame:
    """One row per record: record_id, route, reason."""
    comments = rows[rows["Document Type"] == PUBLIC_SUBMISSION]
    out = [
        {"record_id": r["Document ID"], **dict(zip(("route", "reason"), classify(r), strict=True))}
        for r in comments.to_dict("records")
    ]
    out += [
        {"record_id": i, "route": "missing", "reason": "in_our_index_only"}
        for i in expected - set(rows["Document ID"])
    ]
    table = pd.DataFrame(out, columns=["record_id", "route", "reason"])
    return table.sort_values("record_id", ignore_index=True)


def slipped(table: pd.DataFrame, agreement: Path) -> list[dict] | None:
    """`ok` records whose text is under half ours, from eval/text_agreement.py. None if not run."""
    if not agreement.exists():
        return None
    t = pd.read_parquet(agreement).merge(table[table.route == "ok"], on="record_id")
    columns = ["record_id", "text_source", "reason", "jaccard", "words_ours", "words_docket"]
    return t[t.jaccard < LOW].sort_values("jaccard")[columns].round(3).to_dict("records")


def commands(docket: str, ids: Path, root: Path) -> list[tuple[dict[str, str], list[str], Path]]:
    """(settings, command, folder) for the collector, then the processor, on the listed records."""
    ids, root = ids.resolve(), root.resolve()
    shared = {"RECORD_IDS_FILE": str(ids), "DOCKET_IDS": docket}
    return [
        (
            shared | {"DATA_DIR": str(root)},
            ["uv", "run", "python", "src/main.py"],
            REPO / "data-collector",
        ),
        (
            shared,
            ["uv", "run", "python", "src/main.py", "--docket", docket, "--data-root", str(root),
             "--tokenizer", str(TOKENIZER)],
            REPO / "data-processor",
        ),
    ]  # fmt: skip


def id_file(path: Path, docket: str, what: str, rows: list[tuple[str, str]]) -> Path:
    """A list in RECORD_IDS_FILE's format, each id with why it is there."""
    lines = [f"# {docket}: {what} (docket-adapter/route.py)\n"]
    path.write_text("".join(lines + [f"{i}  # {why}\n" for i, why in rows]))
    return path


def shown(settings: dict[str, str], command: list[str], folder: Path) -> str:
    env = " ".join(f"{k}={shlex.quote(v)}" for k, v in settings.items())
    return f"(cd {shlex.quote(str(folder))} && {env} {shlex.join(command)})"


def fetch(docket: str, ids: Path, root: Path) -> None:
    for settings, command, folder in commands(docket, ids, root):
        env = {k: v for k, v in os.environ.items() if k not in ("PYTHONPATH", "VIRTUAL_ENV")}
        subprocess.run(command, cwd=folder, env=env | settings, check=True)


def collect(docket: str, ids: Path, root: Path, really: bool) -> None:
    if really:
        fetch(docket, ids, root)
        return
    print("  dry run, nothing fetched. To collect and process them:")
    for step in commands(docket, ids, root):
        print(f"  {shown(*step)}")


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    ap.add_argument("--docket", action="append", required=True)
    ap.add_argument("--fetch", action="store_true", help="run the collector; off by default")
    ap.add_argument("--dropped", action="store_true", help="only the records merge.py dropped")
    ap.add_argument("--merged", type=Path, default=DERIVED / "merged")
    ap.add_argument("--listing", type=Path, default=LISTING, help="what listing.py wrote")
    ap.add_argument("--snapshot", type=Path, default=EXTERNAL)
    ap.add_argument("--raw", type=Path, default=DATA / "raw")
    ap.add_argument("--ours", type=Path, action="append", help="data roots with our own results")
    ap.add_argument("--eval", type=Path, default=DERIVED / "eval")
    ap.add_argument("--out", type=Path, default=DERIVED / "route")
    ap.add_argument("--root", type=Path, default=FALLBACK, help="where fetched records go")
    args = ap.parse_args(argv)
    roots = args.ours or [DERIVED / "ours", DERIVED / "ours_local"]
    for docket in args.docket:
        if args.dropped:
            path = args.merged / docket / "merge_report.json"
            if not path.exists():
                print(f"[{docket}] no merge report; run merge.py first", file=sys.stderr)
                return 1
            gone = [(r["record_id"], r["reason"]) for r in json.loads(path.read_text())["dropped"]]
            (args.out / docket).mkdir(parents=True, exist_ok=True)
            ids = args.out / docket / "dropped_ids.txt"
            id_file(ids, docket, "records merge.py dropped", gone)
            print(f"[{docket}] {len(gone)} dropped ids in {ids}")
            if gone:
                collect(docket, ids, args.root, args.fetch)
            continue
        rows = load_rows(args.snapshot, docket)
        if rows is None:
            print(f"[{docket}] no snapshot; run release.py first", file=sys.stderr)
            return 1
        expected = expected_ids(
            docket, [args.raw, args.listing], [r / "derived" / "letters" for r in roots]
        )
        table = route(rows, expected)
        folder = args.out / docket
        folder.mkdir(parents=True, exist_ok=True)
        table.to_parquet(folder / "route.parquet", index=False)
        bad = table[table.route != "ok"]
        ids = id_file(
            folder / "fallback_ids.txt",
            docket,
            "records whose DOCKET text is missing or weak",
            [(r.record_id, f"{r.route}: {r.reason}") for r in bad.itertuples()],
        )
        counts = dict(Counter(table.route).most_common())
        report = {
            "docket_id": docket,
            "records": len(table),
            "counts": counts,
            "reasons": {
                k: dict(Counter(g.reason).most_common()) for k, g in table.groupby("route")
            },
            "missing_checked_against": len(expected) or None,
            "ok_but_under_half_of_ours": slipped(
                table, args.eval / f"text_agreement_{docket}.parquet"
            ),
            "built_at": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
        }
        (folder / "route.json").write_text(json.dumps(report, indent=2) + "\n")
        print(f"[{docket}] {counts}, {len(bad)} ids in {ids}")
        if len(bad):
            collect(docket, ids, args.root, args.fetch)
    return 0


if __name__ == "__main__":
    sys.exit(main())
