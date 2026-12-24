"""The letters a response document cites, from merge.py's output, for outcome-graph's build.

outcome-graph/src/jobs/pipeline.py loads this one file by its path when DOCKET_DIR is set, inside
outcome-graph's environment. So it imports nothing from this folder, only pyarrow.

DOCKET_DIR is a folder laid out like data/derived_docket/, with merged/<docket>/ in it. A cited
record is taken from DOCKET only when merge.py took it from there, which means route.py called its
text ok. Every other id goes to our own collector. If the collector does not get one, and
merge.py already had our own letter for it, that letter is used.

write() leaves the folder as data-processor would: letters, records, signers and commenters, with
its columns and no others. Where each letter came from goes in letter_sources.json, with the sha256
of the letters.parquet it is about, so that an old side file is never taken for a new letters file.
"""

from __future__ import annotations

import hashlib
import json
from pathlib import Path

import pyarrow as pa
import pyarrow.compute as pc
import pyarrow.parquet as pq

SIDE_FILE = "letter_sources.json"
DATASET = {
    "name": "DOCKET",
    "url": "https://huggingface.co/datasets/docket-dataset-bench/docket-bench",
    "paper": "arXiv 2611.17914",
    "license": "CC BY 4.0",
}
# data-processor's columns (tests/test_cited.py holds them against its schemas).
COLUMNS = {
    "letters": [
        "letter_id", "text_sha1", "record_id", "docket_id", "kind", "text", "text_source",
        "attachment_id", "n_tokens", "receive_date", "signer_hash", "city", "state", "zip",
        "epa_campaign_id",
    ],
    "records": [
        "record_id", "title", "copies_claimed", "sponsor_epa", "sponsor_attachment",
        "attachment_kind", "n_letters", "n_signers", "receive_date",
    ],
    "signers": ["record_id", "signer_hash", "city", "state", "zip"],
    "commenters": ["record_id", "organization", "kind"],
}  # fmt: skip
NAMED_BY = ("filed_as", "title_rules")  # the methods of commenters_out.py that give a name

Tables = dict[str, pa.Table]


class NotUsable(Exception):
    """DOCKET cannot serve this docket. The message is safe to log."""


class Cited:
    """The cited records of one docket, as merge.py has them."""

    def __init__(self, docket: str, ids: list[str], tables: Tables, source: dict, method: dict):
        self.docket, self.ids, self.tables = docket, ids, tables
        self.source, self.method = (
            source,
            method,
        )  # record_id -> merge.py's source, commenter method
        with_text = {r for r, _ in _texts(tables["letters"])}
        self.from_docket = {i for i in ids if source.get(i) == "docket" and i in with_text}

    @property
    def rest(self) -> list[str]:
        """The ids for our collector, in the order given."""
        return [i for i in self.ids if i not in self.from_docket]


def _texts(letters: pa.Table) -> list[tuple[str, str]]:
    pairs = zip(letters["record_id"].to_pylist(), letters["text"].to_pylist(), strict=True)
    return [(r, t) for r, t in pairs if (t or "").strip()]


def _only(table: pa.Table, ids: set[str]) -> pa.Table:
    return table.filter(pc.is_in(table["record_id"], value_set=pa.array(sorted(ids), pa.string())))


def read(root: Path, docket: str, ids: list[str]) -> Cited:
    """The cited part of merge.py's output. NotUsable when there is none, or it cannot be read."""
    folder = root / "merged" / docket
    if not root.is_dir():
        raise NotUsable("DOCKET_DIR is not a folder")
    if not folder.is_dir():
        raise NotUsable(f"it has no {docket}")
    try:
        wanted = [("record_id", "in", list(ids))]
        tables = {n: pq.read_table(folder / f"{n}.parquet", filters=wanted) for n in COLUMNS}
        sources = pq.read_table(folder / "sources.parquet", filters=wanted)
        source = dict(
            zip(sources["record_id"].to_pylist(), sources["source"].to_pylist(), strict=True)
        )
        senders = tables["commenters"].to_pylist()
        method = {r["record_id"]: r["method"] for r in senders}
        tables = {n: t.select(COLUMNS[n]) for n, t in tables.items()}
    except (OSError, KeyError, ValueError, pa.ArrowException) as error:
        raise NotUsable(f"its files cannot be read, {type(error).__name__}") from error
    return Cited(docket, list(ids), tables, source, method)


def load(folder: Path) -> Tables | None:
    """A letters folder data-processor wrote, or None. Letters an earlier write() took from DOCKET
    are left out: this run has its own."""
    if not all((folder / f"{n}.parquet").exists() for n in COLUMNS):
        return None
    tables = {n: pq.read_table(folder / f"{n}.parquet").select(COLUMNS[n]) for n in COLUMNS}
    side = provenance(folder)
    if side:
        theirs = {x["record_id"] for x in side["letters"] if x["source"] == "docket"}
        tables = {n: _only(t, set(t["record_id"].to_pylist()) - theirs) for n, t in tables.items()}
    return tables


def _commenters(cited: Cited, collected: Tables | None) -> list[dict]:
    """One row per cited record. The name DOCKET's title gives, else the one data-processor found,
    else none: a person's row says only that it is a person."""
    mine = {}
    for r in cited.tables["commenters"].to_pylist():
        named = cited.method.get(r["record_id"]) in NAMED_BY
        mine[r["record_id"]] = r if named else r | {"organization": None}
    ours = {r["record_id"]: r for r in collected["commenters"].to_pylist()} if collected else {}
    out = []
    for i in cited.ids:
        both = [r for r in (mine.get(i), ours.get(i)) if r]
        out += [r for r in both if r["organization"]][:1] or both[:1]
    return out


def write(cited: Cited, folder: Path, collected: Tables | None) -> dict[str, int]:
    """Put the cited letters together in folder. Returns how many cited records have a letter from
    each side, and how many have none."""
    rest = set(cited.rest)
    got = {r for r, _ in _texts(collected["letters"])} & rest if collected else set()
    earlier = {i for i in rest - got if cited.source.get(i) == "collector"}
    out: Tables = {}
    for name in ("letters", "records", "signers"):
        parts = [_only(cited.tables[name], cited.from_docket | earlier)]
        if collected:
            schema = collected[name].schema
            parts = [parts[0].cast(schema), _only(collected[name], got)]
        table = pa.concat_tables(parts)
        key = "letter_id" if name == "letters" else "record_id"
        out[name] = table.sort_by([(key, "ascending")])
    schema = cited.tables["commenters"].schema
    out["commenters"] = pa.Table.from_pylist(_commenters(cited, collected), schema=schema)

    folder.mkdir(parents=True, exist_ok=True)
    for name, table in out.items():
        temporary = folder / f"{name}.parquet.tmp"
        pq.write_table(table.replace_schema_metadata(None), temporary)
        temporary.replace(folder / f"{name}.parquet")
    letters = out["letters"]
    have = set(letters["record_id"].to_pylist())
    counts = {
        "cited": len(cited.ids),
        "docket": len(cited.from_docket),
        "collector": len(have - cited.from_docket),
        "missing": len(set(cited.ids) - have),
    }
    rows = zip(letters["letter_id"].to_pylist(), letters["record_id"].to_pylist(), strict=True)
    side = {
        "dataset": DATASET,
        "letters_sha256": sha256(folder / "letters.parquet"),
        "records": counts,
        "letters": [
            {
                "letter_id": letter,
                "record_id": record,
                "source": "docket" if record in cited.from_docket else "collector",
                "sender_method": cited.method.get(record),
            }
            for letter, record in rows
        ],
    }
    (folder / SIDE_FILE).write_text(json.dumps(side, indent=1) + "\n")
    return counts


def sha256(path: Path) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest()


def provenance(folder: Path) -> dict | None:
    """The side file, when it is about the letters now in the folder."""
    try:
        side = json.loads((folder / SIDE_FILE).read_text())
        return side if side["letters_sha256"] == sha256(folder / "letters.parquet") else None
    except (OSError, ValueError, KeyError):
        return None
