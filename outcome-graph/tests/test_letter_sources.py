"""The credit for letters that came from the DOCKET dataset: shown for those rules, and only those."""

from __future__ import annotations

import hashlib
import json

import pytest
from fakedata import MAIN, OLD

import letter_sources


@pytest.fixture
def folder(tmp_path, monkeypatch):
    """The letters folder of MAIN, in a data root of its own."""
    monkeypatch.setattr(letter_sources.config, "DATA_ROOT", tmp_path)
    out = tmp_path / "letters" / MAIN
    out.mkdir(parents=True)
    (out / "letters.parquet").write_bytes(b"stand-in for a parquet file")
    return out


def side(folder, docket=2, sha=None):
    sha = sha or hashlib.sha256((folder / "letters.parquet").read_bytes()).hexdigest()
    (folder / letter_sources.SIDE_FILE).write_text(json.dumps({"letters_sha256": sha, "records": {"docket": docket}}))


def test_counts_records_from_docket(folder):
    side(folder)
    assert letter_sources.from_docket(MAIN) == 2
    assert letter_sources.mark({"docket": MAIN}) == {"docket": MAIN, "docket_letters": 2}


def test_no_side_file_changes_nothing(folder):
    rule = {"docket": MAIN, "title": "A rule"}
    assert letter_sources.mark(rule) is rule
    assert letter_sources.mark({"docket": OLD}) == {"docket": OLD}  # not even a letters folder


def test_no_credit_when_every_letter_came_from_the_collector(folder):
    side(folder, docket=0)
    assert letter_sources.mark({"docket": MAIN}) == {"docket": MAIN}


def test_a_side_file_about_other_letters_gives_no_credit(folder):
    side(folder, sha="0" * 64)
    assert letter_sources.from_docket(MAIN) == 0


@pytest.mark.parametrize("text", ["", "not json", "[]", "{}", '{"letters_sha256": 1}'])
def test_a_broken_side_file_gives_no_credit(folder, text):
    (folder / letter_sources.SIDE_FILE).write_text(text)
    assert letter_sources.from_docket(MAIN) == 0


def test_rebuilt_letters_drop_the_credit(folder):
    side(folder)
    assert letter_sources.from_docket(MAIN) == 2
    (folder / "letters.parquet").write_bytes(b"letters from a later build")
    assert letter_sources.from_docket(MAIN) == 0


def test_same_side_file_name_as_the_adapter():
    text = (letter_sources.ROOT / "docket-adapter" / "src" / "cited.py").read_text()
    assert f'SIDE_FILE = "{letter_sources.SIDE_FILE}"' in text


def test_api_marks_only_the_rule_with_letters_from_docket(client, monkeypatch):
    before = {u: client.get(u).json() for u in ("/api/dockets", f"/api/grid/{MAIN}")}
    assert "docket_letters" not in json.dumps(before)
    monkeypatch.setattr(letter_sources, "from_docket", lambda docket, root=None: 4 if docket == MAIN else 0)
    dockets = client.get("/api/dockets").json()["dockets"]
    assert dockets[MAIN]["docket_letters"] == 4 and "docket_letters" not in dockets[OLD]
    assert client.get(f"/api/grid/{MAIN}").json()["rule"]["docket_letters"] == 4
