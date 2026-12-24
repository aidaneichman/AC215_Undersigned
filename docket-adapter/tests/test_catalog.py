from collections import Counter

import pandas as pd

import catalog
from conftest import FIXTURES, WATER, WINGS


def run(snap, claims=True):
    index = pd.read_parquet(snap / "_index" / "documents.parquet")
    changes = catalog.count_dockets(FIXTURES / "changes.jsonl")
    matched = catalog.count_dockets(FIXTURES / "claims.jsonl") if claims else None
    return catalog.build(index, changes, matched)


def test_water_first_then_comments_then_links(snap):
    c = run(snap)
    assert c.docket_id.tolist() == [WATER, WINGS, "DOT-2098-0009"]  # the notice docket is out
    assert c.epa_water.tolist() == [True, False, False]
    assert c.comments.tolist() == [4, 1, 0]
    assert c.copies.tolist() == [6, 40, 0]
    assert c.change_rows.tolist() == [0, 2, 1]
    assert c.claim_links.tolist() == [0, 4, 0]
    assert c.rule_source.tolist() == ["bulk_file", "both", "change_labels"]


def test_more_comments_rank_higher_within_an_agency_group():
    rows = []
    for docket, n in (("FAA-1", 1), ("FAA-2", 3)):
        for kind in ["Proposed Rule", "Rule"] + ["Public Submission"] * n:
            rows.append({"docket_id": docket, "agency_id": "FAA", "document_type": kind,
                         "title": "t", "posted_date": "2099-01-01",
                         "duplicate_comments": 1})  # fmt: skip
    c = catalog.build(pd.DataFrame(rows), Counter(), Counter())
    assert c.docket_id.tolist() == ["FAA-2", "FAA-1"]


def test_response_document_is_unknown_and_links_null_without_the_file(snap):
    c = run(snap, claims=False)
    assert set(c.response_document) == {"unknown"}
    assert c.claim_links.isna().all()


def test_main_writes_the_file(snap, tmp_path, capsys):
    out = tmp_path / "catalog.parquet"
    index = snap / "_index" / "documents.parquet"
    args = ["--index", str(index), "--changes", str(FIXTURES / "changes.jsonl"),
            "--claims", str(FIXTURES / "claims.jsonl"), "--out", str(out)]  # fmt: skip
    assert catalog.main(args) == 0
    assert list(pd.read_parquet(out).columns) == catalog.COLUMNS
    assert "3 rules, 1 from EPA's Office of Water" in capsys.readouterr().out
    assert catalog.main(["--index", str(tmp_path / "none")]) == 1
