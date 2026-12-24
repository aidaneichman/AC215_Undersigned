"""The cited-comments step of a build, with the collector and data-processor stubbed: which record ids
each is given, with DOCKET and without it, and what the next step finds. Every letter here is made up."""

from __future__ import annotations

import json
import sys
from pathlib import Path
from types import SimpleNamespace

import pandas as pd
import pyarrow as pa
import pyarrow.parquet as pq
import pytest

SRC = Path(__file__).resolve().parents[1] / "src"
sys.path.insert(0, str(SRC / "jobs"))

import pipeline

D = "TST-2030-0009"
A, B, C = (f"{D}-000{n}" for n in (1, 2, 3))
COLUMNS = pipeline.docket_reader().COLUMNS  # docket-adapter's tests hold these against data-processor's
TYPES = {"n_tokens": pa.int64(), "copies_claimed": pa.int64(), "n_letters": pa.int64(), "n_signers": pa.int64(),
         "receive_date": pa.timestamp("us", tz="UTC")}  # fmt: skip


def table(path: Path, columns: list[str], rows: list[dict]) -> None:
    schema = pa.schema([(c, TYPES.get(c, pa.string())) for c in columns])
    pq.write_table(pa.Table.from_pylist(rows, schema=schema), path)


def letters_folder(folder: Path, letters: dict[str, str], senders: list[dict]) -> None:
    """What data-processor writes: {record_id: text}, and who sent them."""
    folder.mkdir(parents=True, exist_ok=True)
    rows = [{"letter_id": f"{r}:0", "record_id": r, "docket_id": D, "text": t} for r, t in letters.items()]
    for name, content in (("letters", rows), ("records", []), ("signers", [])):
        table(folder / f"{name}.parquet", COLUMNS[name], content)
    table(folder / "commenters.parquet", list(senders[0]), senders)


def sender(record: str, organization: str | None, method: str | None = None) -> dict:
    row = {"record_id": record, "organization": organization, "kind": "organization" if organization else "individual"}
    return row | ({"method": method} if method else {})


@pytest.fixture
def world(tmp_path, monkeypatch):
    """A rule whose document cites A twice, then B and C, with every subprocess stubbed. calls holds
    (container, ids it was given, environment) for each step that ran."""
    data = tmp_path / "data"
    entries = data / "derived/responses" / D
    entries.mkdir(parents=True)
    pd.DataFrame({"record_ids": [[A], [A, B], [C]]}).to_parquet(entries / "entries.parquet")
    monkeypatch.setattr(pipeline, "DATA", data)
    monkeypatch.setenv("API_DATA_GOV_KEY", "made-up")
    monkeypatch.setenv("SIGNER_HASH_KEY", "made-up")
    monkeypatch.delenv("DOCKET_DIR", raising=False)
    calls: list = []
    w = SimpleNamespace(data=data, calls=calls, collector=0, processor=0, letters=data / "derived/letters" / D)

    def run(cmd, **kw):
        container = cmd[3]
        ids = Path(kw["env"]["RECORD_IDS_FILE"]).read_text().split()
        calls.append((container, ids, cmd, kw["env"]))
        if container == "data-collector" and not w.collector:
            for i in ids:
                p = data / "raw" / D / "details" / f"{i}.json"
                p.parent.mkdir(parents=True, exist_ok=True)
                p.write_text("{}")
        if container == "data-processor" and not w.processor:
            letters_folder(w.letters, {i: f"collected {i}" for i in ids}, [sender(i, None) for i in ids])
        return SimpleNamespace(returncode=getattr(w, container.split("-")[1]), stdout="", stderr="")

    monkeypatch.setattr(pipeline.subprocess, "run", run)
    return w


def docket(tmp_path, monkeypatch, sources: dict[str, str], senders: list[dict] | None = None) -> Path:
    """DOCKET_DIR with merge.py's output: {record_id: "docket" or "collector"}."""
    root = tmp_path / "docket"
    folder = root / "merged" / D
    senders = senders or [sender(r, None, "unresolved") for r in sources]
    letters_folder(folder, {r: f"DOCKET {r}" for r in sources}, senders)
    rows = [{"letter_id": f"{r}:0", "record_id": r, "source": s, "reason": "ok"} for r, s in sources.items()]
    table(folder / "sources.parquet", list(rows[0]), rows)
    monkeypatch.setenv("DOCKET_DIR", str(root))
    return root


def texts(w) -> dict[str, str]:
    t = pd.read_parquet(w.letters / "letters.parquet")
    return dict(zip(t.record_id, t.text, strict=True))


def given(w) -> list[tuple[str, list[str]]]:
    return [(c[0], c[1]) for c in w.calls]


BOTH = lambda ids: [("data-collector", ids), ("data-processor", ids)]


# ------------------------------------------------------------------ DOCKET_DIR unset: as before
def test_without_docket_the_collector_is_called_as_before(world, monkeypatch):
    monkeypatch.setattr(pipeline, "docket_first", lambda *a: pytest.fail("DOCKET was looked at"))
    monkeypatch.setenv("BGE_TOKENIZER_PATH", "/models/tokenizer.json")
    assert pipeline.collect_cited(D) == "cited comments: 3 of 3 fetched"
    assert given(world) == BOTH([A, B, C])  # the most cited first
    listed = str(world.data / "raw" / D / "cited_ids.txt")
    (_, _, collect, env), (_, _, process, env2) = world.calls
    assert collect == ["uv", "run", "--project", "data-collector", "python", "data-collector/src/main.py"]
    assert process == ["uv", "run", "--project", "data-processor", "python", "data-processor/src/main.py",
                       "--data-root", str(world.data), "--tokenizer", "/models/tokenizer.json"]  # fmt: skip
    assert env["MAX_REQUESTS"] == str(pipeline.CITED_REQUESTS) and "MAX_REQUESTS" not in env2
    for e in (env, env2):
        assert (e["RECORD_IDS_FILE"], e["MAX_RECORDS"], e["DOCKET_IDS"]) == (listed, "", D)
    assert not (world.letters / "letter_sources.json").exists()


def test_without_docket_the_other_summaries_are_as_before(world, monkeypatch):
    world.processor = 2
    assert pipeline.collect_cited(D) == "cited comments: 3 of 3 fetched, not processed (exit 2)"
    world.collector = 1
    assert pipeline.collect_cited(D) == "cited comments: 3 cited, the collector stopped (exit 1)"
    monkeypatch.delenv("API_DATA_GOV_KEY")
    monkeypatch.delenv("API_DATA_GOV_KEYS", raising=False)
    monkeypatch.setenv("DOCKET_DIR", "")  # set but empty is off
    assert pipeline.collect_cited(D) == "cited comments: 3 cited, not fetched (no API_DATA_GOV_KEY)"


# ------------------------------------------------------------------ DOCKET first
def test_docket_with_every_cited_id_needs_no_collector_and_no_key(world, tmp_path, monkeypatch):
    docket(tmp_path, monkeypatch, {A: "docket", B: "docket", C: "docket", f"{D}-0099": "docket"})
    monkeypatch.delenv("API_DATA_GOV_KEY")
    said = pipeline.collect_cited(D)
    assert said == "cited comments: 3 cited, 3 from DOCKET, 0 from the collector, 0 still missing"
    assert world.calls == []
    assert texts(world) == {i: f"DOCKET {i}" for i in (A, B, C)}  # only what is cited


def test_missing_and_weak_records_go_to_the_collector_under_the_same_cap(world, tmp_path, monkeypatch):
    docket(tmp_path, monkeypatch, {A: "docket", B: "collector"})  # B is weak in DOCKET, C is not there
    said = pipeline.collect_cited(D)
    assert said == "cited comments: 3 cited, 1 from DOCKET, 2 from the collector, 0 still missing"
    assert given(world) == BOTH([B, C])
    assert world.calls[0][3]["MAX_REQUESTS"] == str(pipeline.CITED_REQUESTS)
    assert texts(world) == {A: f"DOCKET {A}", B: f"collected {B}", C: f"collected {C}"}
    side = json.loads((world.letters / "letter_sources.json").read_text())
    assert {x["record_id"]: x["source"] for x in side["letters"]} == {A: "docket", B: "collector", C: "collector"}
    assert side["dataset"]["license"] == "CC BY 4.0"


def test_when_the_collector_stops_docket_letters_are_kept(world, tmp_path, monkeypatch):
    docket(tmp_path, monkeypatch, {A: "docket", B: "collector"})
    world.collector = 1
    assert pipeline.collect_cited(D) == (
        "cited comments: 3 cited, 1 from DOCKET, 1 from the collector, 1 still missing; "
        "for the rest: 2 cited, the collector stopped (exit 1)")  # fmt: skip
    assert texts(world) == {A: f"DOCKET {A}", B: f"DOCKET {B}"}  # B: our own letter, merged earlier


def test_a_second_run_keeps_what_the_first_one_collected(world, tmp_path, monkeypatch):
    docket(tmp_path, monkeypatch, {A: "docket"})
    pipeline.collect_cited(D)
    world.collector = 1
    assert "1 from DOCKET, 2 from the collector, 0 still missing" in pipeline.collect_cited(D)
    assert texts(world)[C] == f"collected {C}"


def test_the_next_step_reads_the_same_files_with_people_unnamed(world, tmp_path, monkeypatch):
    docket(tmp_path, monkeypatch, {A: "docket", B: "docket", C: "docket"},
           [sender(A, "Toy Rivers", "filed_as"), sender(B, "Toy Water Association", "title_rules"),
            sender(C, "Pat Sample", "unresolved")])  # fmt: skip
    pipeline.collect_cited(D)
    c = pq.read_table(world.letters / "commenters.parquet")
    assert c.column_names == ["record_id", "organization", "kind"]
    assert {r["record_id"]: r["organization"] for r in c.to_pylist()} == {
        A: "Toy Rivers", B: "Toy Water Association", C: None}  # fmt: skip
    side = (world.letters / "letter_sources.json").read_text()
    assert "Pat Sample" not in side and '"filed_as"' in side and '"title_rules"' in side
    cols = list(pd.read_parquet(world.letters / "letters.parquet").columns)
    assert cols[:3] == ["letter_id", "text_sha1", "record_id"] and "source" not in cols


# ------------------------------------------------------------------ DOCKET cannot be used: as before, and said
def test_a_docket_that_is_not_there(world, tmp_path, monkeypatch):
    root = docket(tmp_path, monkeypatch, {A: "docket"})
    (root / "merged" / D).rename(root / "merged" / "TST-2030-0001")
    assert pipeline.collect_cited(D) == f"cited comments: 3 of 3 fetched; DOCKET not used: it has no {D}"
    assert given(world) == BOTH([A, B, C])


def test_an_unreadable_snapshot(world, tmp_path, monkeypatch):
    root = docket(tmp_path, monkeypatch, {A: "docket"})
    (root / "merged" / D / "letters.parquet").write_bytes(b"not parquet")
    said = pipeline.collect_cited(D)
    assert said.startswith("cited comments: 3 of 3 fetched; DOCKET not used: its files cannot be read")
    monkeypatch.setenv("DOCKET_DIR", str(tmp_path / "nowhere"))
    assert pipeline.collect_cited(D).endswith("DOCKET not used: DOCKET_DIR is not a folder")
    assert given(world) == BOTH([A, B, C]) * 2


def test_a_failed_write(world, tmp_path, monkeypatch):
    docket(tmp_path, monkeypatch, {A: "docket"})
    real = pipeline.docket_reader()
    broken = SimpleNamespace(read=real.read, load=real.load, write=lambda *a: 1 / 0)
    monkeypatch.setattr(pipeline, "docket_reader", lambda: broken)
    assert pipeline.collect_cited(D).endswith("3 of 3 fetched; DOCKET not used: ZeroDivisionError")
    assert given(world) == BOTH([B, C]) + BOTH([A, B, C])


def test_the_reader_is_missing(world, tmp_path, monkeypatch):
    docket(tmp_path, monkeypatch, {A: "docket"})
    monkeypatch.setattr(pipeline, "ROOT", tmp_path)  # an image without docket-adapter/src
    assert pipeline.collect_cited(D).endswith("3 of 3 fetched; DOCKET not used: FileNotFoundError")


def test_an_old_side_file_says_nothing_about_new_letters(world, tmp_path, monkeypatch):
    docket(tmp_path, monkeypatch, {A: "docket"})
    pipeline.collect_cited(D)
    reader = pipeline.docket_reader()
    assert reader.provenance(world.letters)["records"]["docket"] == 1
    monkeypatch.delenv("DOCKET_DIR")
    pipeline.collect_cited(D)
    assert reader.provenance(world.letters) is None
