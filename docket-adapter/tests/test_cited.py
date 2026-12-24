"""cited.py reads what merge.py writes.

The build step around it is tested in outcome-graph/tests/test_cited_comments.py."""

import ast
from pathlib import Path

import pyarrow.parquet as pq
import pytest

import cited
import commenters_out
import merge
from conftest import WATER


def test_columns_are_data_processors():
    for name, schema in merge.TABLES.items():
        assert cited.COLUMNS[name] == schema.names
    assert cited.COLUMNS["commenters"] == commenters_out.rules.COMMENTER_SCHEMA.names


def test_it_imports_nothing_from_this_folder():
    tree = ast.parse(Path(cited.__file__).read_text())
    imports = [n for n in ast.walk(tree) if isinstance(n, ast.Import | ast.ImportFrom)]
    names = {(getattr(n, "module", None) or n.names[0].name).split(".")[0] for n in imports}
    here = {p.stem for p in Path(cited.__file__).parent.glob("*.py")}
    assert not names & here


def merged(tmp_path) -> Path:
    """merge.py's files, written by merge.py's own writer, for two made-up records."""
    folder = tmp_path / "merged" / WATER
    folder.mkdir(parents=True)
    base = dict.fromkeys(merge.TABLES["letters"].names)
    ids = {f"{WATER}-0001": "docket", f"{WATER}-0002": "collector"}
    rows = {
        "letters": [base | {"letter_id": i, "record_id": i, "text": "Toy pipes."} for i in ids],
        "records": [],
        "signers": [],
        "commenters": [
            {"record_id": i, "organization": "Toy Farms", "kind": "organization", "method": m}
            for i, m in zip(ids, ("filed_as", "title_rules"), strict=True)
        ],
        "sources": [
            {"letter_id": i, "record_id": i, "source": s, "reason": "ok"} for i, s in ids.items()
        ],
    }
    schemas = merge.TABLES | {"commenters": commenters_out.SCHEMA, "sources": merge.SOURCES}
    for name, schema in schemas.items():
        table = merge.pd.DataFrame(rows[name], columns=schema.names)
        merge.write(folder, name, table, schema)
    return tmp_path


def test_reads_what_merge_writes_and_writes_what_data_processor_does(tmp_path):
    ids = [f"{WATER}-0003", f"{WATER}-0002", f"{WATER}-0001"]
    found = cited.read(merged(tmp_path), WATER, ids)
    assert found.rest == ids[:2]  # the missing one and the weak one, in the order given
    out = tmp_path / "letters"
    n = cited.write(found, out, None)
    assert n == {"cited": 3, "docket": 1, "collector": 1, "missing": 1}
    for name, schema in merge.TABLES.items():
        assert pq.read_schema(out / f"{name}.parquet").equals(schema)
    assert not list(out.glob("*.tmp"))
    assert cited.load(out)["letters"]["record_id"].to_pylist() == [f"{WATER}-0002"]


def test_a_docket_that_is_not_there(tmp_path):
    with pytest.raises(cited.NotUsable, match="it has no"):
        cited.read(merged(tmp_path), "EPA-HQ-OW-2099-0009", [])
