"""One letters layer for a docket, from DOCKET and from our own collector.

    uv run python src/merge.py --docket EPA-HQ-OW-2022-0801      # after letters.py and route.py

For each record, the first that applies:

  1. route.py sent it to our collector and we have it:   our letter(s)       collector
  2. route.py says its DOCKET text is ok:                the DOCKET letter   docket
  3. we have it:                                         our letter(s)       collector
  4. otherwise it is dropped, and merge_report.json lists it with the reason

A record's letters all come from one side. Text is never joined across sides.

Names, emails, phone numbers, street addresses and sign-offs are masked first (people.py), in the
letters of both sides, because letters straight from data-processor are not masked. text_sha1 and
n_tokens are those of the masked text. If a known name or an email survives, nothing is written and
the run fails. --must-not-survive adds names of your own to that check, one per line.

Writes data/derived_docket/merged/<docket>/. letters, records and signers have exactly the columns
of schema.md. Where a letter came from is in sources.parquet (letter_id, record_id, source, reason).
It is not a column of letters.parquet: campaign-builder and passage-stage would ignore one, but
schema.md fixes the list, and passage-stage's links already have a `source` with another meaning.
commenters.parquet has one more column than data-processor's, `method`.
"""

from __future__ import annotations

import argparse
import hashlib
import json
import sys
import time
from collections import Counter
from collections.abc import Callable
from pathlib import Path

import pandas as pd
import pyarrow as pa
import pyarrow.parquet as pq

import commenters_out
from letters import TOKENIZER, load_rows, records
from paths import DATA, DERIVED, EXTERNAL, borrow
from people import Masker, holds_email, is_full, names_by_record
from snapshot import PUBLIC_SUBMISSION

TABLES = {
    "letters": records.LETTER_SCHEMA,
    "records": records.RECORD_SCHEMA,
    "signers": records.SIGNER_SCHEMA,
}
SOURCES = pa.schema([(c, pa.string()) for c in ("letter_id", "record_id", "source", "reason")])
# Where our own letters may be, best first: what route.py --fetch collected, the committed
# masked letters, a normal pipeline run, and what this disk's raw records gave.
# Each is a derived/ folder.
OURS = (
    DERIVED / "fallback" / "derived",
    DERIVED / "ours" / "derived",
    DATA / "derived",
    DERIVED / "ours_local" / "derived",
)


class NameSurvived(ValueError):
    pass


def load(folder: Path) -> dict[str, pd.DataFrame] | None:
    if not (folder / "letters.parquet").exists():
        return None
    return {
        name: pd.read_parquet(folder / f"{name}.parquet")
        if (folder / f"{name}.parquet").exists()
        else pd.DataFrame(columns=schema.names)
        for name, schema in TABLES.items()
    }


def join(sides: list[dict[str, pd.DataFrame]]) -> dict[str, pd.DataFrame]:
    """Several folders of our own letters as one. Each record comes whole from the first with it."""
    out: dict[str, list[pd.DataFrame]] = {name: [] for name in TABLES}
    seen: set[str] = set()
    for side in sides:
        new = set(side["letters"].record_id) - seen
        for name in TABLES:
            part = side[name][side[name].record_id.isin(new)]
            if len(part):
                out[name].append(part)
        seen |= new
    return {
        name: pd.concat(parts, ignore_index=True)
        if parts
        else pd.DataFrame(columns=TABLES[name].names)
        for name, parts in out.items()
    }


def decide(routes: pd.DataFrame, docket: set[str], ours: set[str]) -> pd.DataFrame:
    """One row per record: record_id, source (null when dropped), reason."""
    known = set(routes.record_id)
    table = list(routes.itertuples(index=False))
    out = []
    for r in table:
        if r.route != "ok" and r.record_id in ours:
            source, reason = "collector", f"{r.route}: {r.reason}"
        elif r.route == "ok" and r.record_id in docket:
            source, reason = "docket", "ok"
        elif r.record_id in ours:
            source, reason = "collector", "no_docket_letter"
        else:
            why = "no_letter_in_the_text" if r.route == "ok" else f"{r.route}: {r.reason}"
            source, reason = None, f"{why}, not collected"
        out.append({"record_id": r.record_id, "source": source, "reason": reason})
    out += [
        {"record_id": i, "source": "collector", "reason": "not_routed"}
        for i in sorted(ours - known)
    ]
    return pd.DataFrame(out, columns=["record_id", "source", "reason"])


def combine(
    choice: pd.DataFrame, theirs: dict[str, pd.DataFrame], ours: dict[str, pd.DataFrame]
) -> dict[str, pd.DataFrame]:
    """Each table with every record's rows from the side it was given."""
    side = {"docket": theirs, "collector": ours}
    out = {}
    for name, schema in TABLES.items():
        parts = []
        for source, tables in side.items():
            wanted = set(choice.record_id[choice.source == source])
            part = tables[name][tables[name].record_id.isin(wanted)]
            if len(part):
                parts.append(part)
        table = pd.concat(parts, ignore_index=True) if parts else pd.DataFrame(columns=schema.names)
        key = "letter_id" if name == "letters" else "record_id"
        out[name] = table.sort_values(key, kind="stable", ignore_index=True)[schema.names]
    return out


def mask_tables(
    tables: dict[str, pd.DataFrame],
    masker: Masker,
    own: dict[str, set[str]],
    count: Callable[[str], int],
) -> None:
    """Mask letters and campaign titles in place, and recount what depends on the text. `own` is the
    names in each record's own title. Names of organizations are left alone."""
    letters = tables["letters"]
    before = letters.text
    after = [
        masker.mask(t, own.get(i, ()), sign_off=True)
        for i, t in zip(letters.record_id, before, strict=True)
    ]
    letters["text"] = after
    letters["text_sha1"] = [hashlib.sha1(t.encode()).hexdigest() for t in after]
    letters["n_tokens"] = [
        n if a == b else count(a) for n, a, b in zip(letters.n_tokens, after, before, strict=True)
    ]
    nobody = Masker(())
    campaigns = tables["records"]
    campaigns["title"] = [
        nobody.mask(t, own.get(i, ()))
        for i, t in zip(campaigns.record_id, campaigns.title, strict=True)
    ]
    for table, column in (("records", "sponsor_epa"), ("commenters", "organization")):
        tables[table][column] = [nobody.mask(t) for t in tables[table][column]]


def check_names(
    tables: dict[str, pd.DataFrame],
    masker: Masker,
    own: dict[str, set[str]],
    extra: set[str] = frozenset(),
) -> None:
    """Stop the run if a known name or an email is still in anything about to be written. `extra`
    names must be nowhere at all, organizations' names included."""
    letters, campaigns, senders = (tables[t] for t in ("letters", "records", "commenters"))
    nobody = Masker(())
    found = {}
    for where, ids, column, known, theirs in (
        ("letters.text", letters.record_id, letters.text, masker, own),
        ("records.title", campaigns.record_id, campaigns.title, nobody, own),
        ("records.sponsor_epa", campaigns.record_id, campaigns.sponsor_epa, nobody, {}),
        ("commenters.organization", senders.record_id, senders.organization, nobody, {}),
    ):
        bad = sum(
            bool(known.present(t, {*theirs.get(i, ()), *extra})) or holds_email(t)
            for i, t in zip(ids, column, strict=True)
            if isinstance(t, str)
        )
        if bad:
            found[where] = bad
    if found:  # counts only: the message must not repeat the name
        raise NameSurvived(f"a known name or an email survived masking: {found}")


def write(folder: Path, name: str, table: pd.DataFrame, schema: pa.Schema) -> None:
    rows = table.astype(object).where(table.notna(), None).to_dict("records")
    pq.write_table(pa.Table.from_pylist(rows, schema=schema), folder / f"{name}.parquet")


def build(
    docket: str,
    rows: pd.DataFrame,
    routes: pd.DataFrame,
    theirs: dict[str, pd.DataFrame],
    sides: list[dict[str, pd.DataFrame]],
    out: Path,
    count: Callable[[str], int],
    also_check: set[str] = frozenset(),
    masker: Masker | None = None,
    filed_as: bool = True,
) -> dict:
    ours = join(sides)
    choice = decide(routes, set(theirs["letters"].record_id), set(ours["letters"].record_id))
    tables = combine(choice, theirs, ours)
    comments = rows[rows["Document Type"] == PUBLIC_SUBMISSION].to_dict("records")
    own = names_by_record(comments)
    masker = masker or Masker(n for names in own.values() for n in names if is_full(n))
    tables["commenters"] = pd.DataFrame(
        commenters_out.commenter_rows(comments, filed_as), columns=commenters_out.SCHEMA.names
    )
    mask_tables(tables, masker, own, count)
    check_names(tables, masker, own, also_check)

    tables["sources"] = tables["letters"][["letter_id", "record_id"]].merge(choice, on="record_id")
    folder = out / docket
    folder.mkdir(parents=True, exist_ok=True)
    schemas = TABLES | {"commenters": commenters_out.SCHEMA, "sources": SOURCES}
    for name, schema in schemas.items():
        write(folder, name, tables[name], schema)
    dropped = choice[choice.source.isna()]
    kept = choice[choice.source.notna()]
    has_text = set(theirs["letters"].record_id)
    report = {
        "docket_id": docket,
        "records": len(choice),
        "letters": len(tables["letters"]),
        "records_by_source": dict(Counter(kept.source).most_common()),
        "reasons": {s: dict(Counter(g.reason).most_common()) for s, g in kept.groupby("source")},
        "dropped": [
            {**r, "docket_has_some_text": r["record_id"] in has_text}
            for r in dropped[["record_id", "reason"]].to_dict("records")
        ],
        "commenters_by_method": dict(Counter(tables["commenters"].method).most_common()),
        "commenters_by_kind": dict(Counter(tables["commenters"].kind).most_common()),
        "records_whose_title_names_a_person": len(own),
        "names_or_emails_surviving": 0,
        "built_at": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
    }
    (folder / "merge_report.json").write_text(json.dumps(report, indent=2) + "\n")
    print(
        f"[{docket}] {report['letters']} letters, {report['records_by_source']}, "
        f"{len(dropped)} records dropped"
    )
    return report


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    ap.add_argument("--docket", action="append", required=True)
    ap.add_argument("--snapshot", type=Path, default=EXTERNAL)
    ap.add_argument("--letters", type=Path, default=DERIVED / "letters")
    ap.add_argument("--route", type=Path, default=DERIVED / "route")
    ap.add_argument("--ours", type=Path, action="append", help="a derived/ folder; repeatable")
    ap.add_argument("--out", type=Path, default=DERIVED / "merged")
    ap.add_argument("--tokenizer", type=Path, default=TOKENIZER)
    ap.add_argument("--must-not-survive", type=Path, help="names to check for, one per line")
    ap.add_argument(
        "--filed-as",
        action=argparse.BooleanOptionalAction,
        default=True,
        help="also name senders the agency filed as organizations",
    )
    args = ap.parse_args(argv)
    if not args.tokenizer.exists():
        print(f"no tokenizer at {args.tokenizer}", file=sys.stderr)
        return 1
    count = borrow("data-processor", "tokenization").load_token_counter(args.tokenizer)
    also = args.must_not_survive.read_text().splitlines() if args.must_not_survive else []
    for docket in args.docket:
        rows = load_rows(args.snapshot, docket)
        theirs = load(args.letters / docket)
        routed = args.route / docket / "route.parquet"
        if rows is None or theirs is None or not routed.exists():
            print(f"[{docket}] run release.py, letters.py and route.py first", file=sys.stderr)
            return 1
        found = [load(root / "letters" / docket) for root in args.ours or OURS]
        try:
            build(
                docket,
                rows,
                pd.read_parquet(routed),
                theirs,
                [s for s in found if s is not None],
                args.out,
                count,
                {n.strip() for n in also if n.strip()},
                filed_as=args.filed_as,
            )
        except NameSurvived as error:
            print(f"[{docket}] nothing written: {error}", file=sys.stderr)
            return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
