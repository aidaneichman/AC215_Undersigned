import json
from unittest.mock import MagicMock

import pandas as pd
import pytest

import gaps
import letters
from conftest import WATER


@pytest.fixture
def args(released, tmp_path):
    letters.build(WATER, released, tmp_path / "letters", lambda t: len(t.split()))
    ours = tmp_path / "ours" / "derived"
    folder = ours / "letters" / WATER
    folder.mkdir(parents=True)
    ids = [f"{WATER}-{n:04d}" for n in (2, 3, 4, 5, 9)]
    (folder / "processing_report.json").write_text(
        json.dumps({"events": [{"record_id": i} for i in ids]})
    )
    dates = pd.to_datetime(["2098-12-30"] * 5, utc=True)
    pd.DataFrame({"record_id": ids, "receive_date": dates}).to_parquet(folder / "letters.parquet")
    responses = ours / "responses" / WATER
    responses.mkdir(parents=True)
    pd.DataFrame(
        {
            "record_id": [f"{WATER}-0002", f"{WATER}-0003", f"{WATER}-0005"],
            "organization": ["Individual commenter 1", "Toy Water Works Association", "Unknown"],
        }
    ).to_parquet(responses / "entries.parquet")
    names = ("snapshot", "letters", "ours", "raw", "rules", "out")
    folders = {"snapshot": released, "letters": tmp_path / "letters", "ours": tmp_path / "ours"}
    return [part for n in names for part in (f"--{n}", str(folders.get(n, tmp_path / n)))]


def read(tmp_path):
    return json.loads((tmp_path / "out" / WATER / "gaps.json").read_text())


def test_dry_run_makes_no_call_and_prints_what_it_would_fetch(args, tmp_path, monkeypatch, capsys):
    api = MagicMock()
    monkeypatch.setattr(gaps, "client", lambda: api)
    assert gaps.main(["--docket", WATER, *args]) == 0
    assert api.mock_calls == []
    out = read(tmp_path)
    assert out["fetched"] is False
    assert out["response_document"]["status"] == "not_checked"
    assert out["response_document"]["in_docket"] is False
    assert out["response_document"]["docket_responses"] == {"rows": 4, "distinct": 2}
    assert "dry run, response_document: GET /v4/documents" in capsys.readouterr().out


def test_fetch_asks_the_existing_client_and_downloads_nothing(args, tmp_path, monkeypatch):
    api = MagicMock()
    picked = {"id": f"{WATER}-0099", "title": "Response to Comments", "posted": "2099-06-01"}
    api.supporting_documents.return_value = [picked]
    api.pick_response_document.return_value = picked
    api.pdf_url.return_value = "https://example.test/x.pdf"
    monkeypatch.setattr(gaps, "client", lambda: api)
    gaps.main(["--docket", WATER, "--fetch", *args])
    api.supporting_documents.assert_called_once_with(WATER)
    title, final_on = api.pick_response_document.call_args.args[1:]
    assert (title, final_on) == ("Toy Pipe Rule: Improvements", "2099-06-01")
    api.download.assert_not_called()
    assert read(tmp_path)["response_document"]["document"]["id"] == picked["id"]


def test_missing_records_and_records_without_text(args, tmp_path):
    gaps.main(["--docket", WATER, *args])
    m = read(tmp_path)["missing_records"]
    assert m["missing_from_docket"] == [f"{WATER}-0009"]
    assert m["in_docket_without_text"] == [f"{WATER}-0005"]
    assert m["missing_received_between"] == ["2098-12-30", "2098-12-30"]


def test_rules_without_text_and_rules_on_disk_are_told_apart(args, tmp_path):
    folder = tmp_path / "rules" / WATER
    folder.mkdir(parents=True)
    (folder / "2099-00001.json").write_text(
        json.dumps({"document_number": "2099-00001", "type": "Proposed Rule"})
    )
    gaps.main(["--docket", WATER, *args])
    r = read(tmp_path)["rule_text"]
    assert len(r["listed_in_docket"]) == 2 and r["with_text_in_docket"] == 1
    assert r["missing_types"] == ["Rule"] and r["would_fetch"]


def test_commenter_coverage_uses_the_title_and_skips_people(args, tmp_path):
    gaps.main(["--docket", WATER, *args])
    c = read(tmp_path)["commenters"]
    assert c["organization_name_filled_in_docket"] == 0
    assert c["kinds"] == {"individual": 1, "organization": 1, "campaign": 1, "anonymous": 1}
    # the person and "Unknown" are not organizations, so one name is left to find
    assert c["measured_against"]["records_with_a_named_organization"] == 1
    assert c["measured_against"]["share_of_those_in_docket"] == 1.0


def test_a_docket_docket_does_not_have(args, tmp_path):
    gaps.main(["--docket", "NOPE-1", *args])
    out = json.loads((tmp_path / "out" / "NOPE-1" / "gaps.json").read_text())
    assert out["in_docket"] is False
    assert out["missing_records"]["missing_from_docket"] is None


def test_the_real_client_has_the_functions_gaps_calls():
    api = gaps.client()
    for name in ("supporting_documents", "pick_response_document", "pdf_url"):
        assert callable(getattr(api, name))
