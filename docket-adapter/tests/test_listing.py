import json
import types

import pytest

import listing
from conftest import WATER


@pytest.fixture
def run(released, tmp_path):
    def go(*extra):
        args = ["--docket", WATER, "--snapshot", released, "--out", tmp_path / "listing", *extra]
        return listing.main([str(a) for a in args])

    return go


def test_nothing_is_asked_without_fetch(run, tmp_path, monkeypatch, capsys):
    monkeypatch.setattr(listing, "client", lambda: pytest.fail("asked for a client"))
    assert run() == 0
    assert "dry run: about 1 requests" in capsys.readouterr().out
    assert not (tmp_path / "listing").exists()


def test_fetch_lists_ids_only_and_compares(run, tmp_path, monkeypatch):
    def build_index(api, docket, folder, cap):
        api.calls += 2
        ids = [f"{WATER}-0002", f"{WATER}-0888"]
        (folder / "comments_index.jsonl").write_text(
            "".join(json.dumps({"id": i}) + "\n" for i in ids)
        )

    collector = types.SimpleNamespace(build_index=build_index, OutOfRequests=RuntimeError)
    monkeypatch.setattr(listing, "client", lambda: (collector, types.SimpleNamespace(calls=0)))
    assert run("--fetch") == 0
    report = json.loads((tmp_path / "listing" / WATER / "listing.json").read_text())
    assert report["missing_from_docket_dataset"] == [f"{WATER}-0888"]
    assert f"{WATER}-0003" in report["no_longer_listed"]
    assert report["requests"] == 2 and report["problem"] is None


def test_no_key_stops_before_any_request(monkeypatch):
    monkeypatch.setattr(listing, "load_dotenv", lambda: None)
    monkeypatch.delenv("API_DATA_GOV_KEY", raising=False)
    monkeypatch.delenv("API_DATA_GOV_KEYS", raising=False)
    with pytest.raises(SystemExit, match="no API keys"):
        listing.client()
