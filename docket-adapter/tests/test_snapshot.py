import gzip
import hashlib
import json

import pandas as pd
import pytest

import snapshot
from conftest import WATER, WINGS


def test_nul_bytes_are_dropped_and_the_rest_of_the_text_kept(bulk):
    rows = {r["Document ID"]: r for r in snapshot.read_rows(bulk)}
    assert len(rows) == 10
    text = rows[f"{WATER}-0002"]["canonical_text"]
    assert text.endswith("Pipes should be replaced within ten years.")
    assert not any("\0" in v for r in rows.values() for v in r.values())


def test_quoted_newlines_do_not_split_a_row(bulk):
    text = {r["Document ID"]: r for r in snapshot.read_rows(bulk)}[f"{WATER}-0003"]
    assert text["canonical_text"].count("<<PAGE") == 3


def test_a_field_longer_than_csv_allows_by_default_is_read(tmp_path):
    path = tmp_path / "long.csv.gz"
    path.write_bytes(gzip.compress(b"Document ID,canonical_text\nx," + b"a" * 200_000 + b"\n"))
    assert len(next(snapshot.read_rows(path))["canonical_text"]) == 200_000


def test_only_the_docket_asked_for_is_kept_with_its_counts(snap, bulk):
    rows = pd.read_parquet(snap / WATER / "rows.parquet")
    assert set(rows["Docket ID"]) == {WATER} and len(rows) == 6
    assert not (snap / WINGS).exists()
    m = json.loads((snap / WATER / "manifest.json").read_text())
    assert m["rows_by_document_type"] == {"Public Submission": 4, "Proposed Rule": 1, "Rule": 1}
    assert (m["rows"], m["source_rows"]) == (6, 10)
    assert m["source_sha256"] == hashlib.sha256(bulk.read_bytes()).hexdigest()
    assert m["hf_revision"] in m["source_url"]


def test_index_covers_the_whole_file_and_holds_no_submitter_titles(snap):
    index = pd.read_parquet(snap / "_index" / "documents.parquet")
    assert len(index) == 10 and index.docket_id.nunique() == 3
    public = index[index.document_type == "Public Submission"]
    assert public.title.isna().all()
    assert index[index.document_type != "Public Submission"].title.notna().all()
    assert public.duplicate_comments.tolist() == [1, 1, 3, 1, 40]


def test_a_docket_not_in_the_file_is_reported_not_written(bulk, tmp_path, capsys):
    out = tmp_path / "out"
    code = snapshot.main(["--docket", "NOPE-1", "--csv", str(bulk), "--out", str(out)])
    assert code == 1 and "not in" in capsys.readouterr().err
    assert not (out / "NOPE-1").exists()


def test_a_missing_bulk_file_is_an_error(tmp_path):
    assert snapshot.main(["--docket", WATER, "--csv", str(tmp_path / "none.gz")]) == 1


@pytest.mark.parametrize("value, n", [("3", 3), ("", 1), (None, 1), ("0", 1), ("2.0", 2), ("x", 1)])
def test_copies(value, n):
    assert snapshot.copies(value) == n
