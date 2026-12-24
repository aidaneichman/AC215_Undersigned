"""Rules listed from DOCKET, in a real Postgres: what is added, what is never touched, and that the
watcher and the request flow treat them like any other final rule. Every rule here is made up."""

from __future__ import annotations

import sys
from pathlib import Path

import pandas as pd
import pytest
import test_intake_job as job

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "src" / "jobs"))

import docket_catalog
import fakedata
import watch_rules

import config
import db
import federal_register
import intake
import platform_api

postgres, database = job.postgres, job.database
W = "EPA-HQ-OW-2030-000"
CATALOG = pd.DataFrame(
    [
        {"docket_id": f"{W}1", "agency": "epa", "title": "Toy pipes\n rule", "comments": 900, "proposed_on": "2029-01-02", "final_on": "2030-03-04"},
        {"docket_id": f"{W}2", "agency": "epa", "title": "Toy valves rule", "comments": 80, "proposed_on": None, "final_on": "2016-07-01"},
        {"docket_id": f"{W}3", "agency": "epa", "title": "Toy drains rule", "comments": 7, "proposed_on": "2029-05-01", "final_on": "2030-05-01"},
        {"docket_id": "EPA-HQ-OAR-2030-0004", "agency": "epa", "title": "Toy air rule", "comments": 5000, "proposed_on": None, "final_on": "2030-06-01"},
        {"docket_id": "FAA-2030-0005", "agency": "faa", "title": "Toy wings rule", "comments": 60, "proposed_on": None, "final_on": "2030-06-01"},
    ]
)  # fmt: skip


def row(docket: str) -> dict:
    return db.one("SELECT * FROM rules WHERE docket = %s", docket)


def ids(rows: list[dict]) -> list[str]:
    return [r["docket"] for r in rows]


# ------------------------------------------------------------------ choosing, no database
def test_water_by_default_and_the_limit_counts_from_the_top():
    assert ids(docket_catalog.candidates(CATALOG)) == [f"{W}1", f"{W}2", f"{W}3"]
    assert ids(docket_catalog.candidates(CATALOG, limit=2)) == [f"{W}1", f"{W}2"]
    assert docket_catalog.candidates(CATALOG, limit=0) == []
    assert len(docket_catalog.candidates(CATALOG, agency="epa")) == 4
    assert docket_catalog.candidates(CATALOG, agency="FAA")[0]["agency"] == "FAA"
    first = docket_catalog.candidates(CATALOG)[0]
    assert first == {"docket": f"{W}1", "title": "Toy pipes rule", "agency": "Environmental Protection Agency",
                     "proposed_on": "2029-01-02", "final_on": "2030-03-04", "comments": 900}  # fmt: skip


def test_the_program_needs_a_catalog_and_a_database(tmp_path, monkeypatch, capsys):
    monkeypatch.delenv("DOCKET_DIR", raising=False)
    assert docket_catalog.main([]) == 1 and "DOCKET_DIR" in capsys.readouterr().err
    CATALOG.to_parquet(tmp_path / "catalog.parquet")
    monkeypatch.setenv("DOCKET_DIR", str(tmp_path))
    assert docket_catalog.main([]) == 1 and "DATABASE_URL" in capsys.readouterr().err


# ------------------------------------------------------------------ the table
def test_adds_what_is_missing_once_and_never_as_ready(database, tmp_path, monkeypatch, capsys):
    CATALOG.to_parquet(tmp_path / "catalog.parquet")
    monkeypatch.setenv("DOCKET_DIR", str(tmp_path))
    monkeypatch.setattr(db, "migrate", lambda: None)  # done by the fixture, without pgcrypto
    monkeypatch.setattr(db, "close", lambda: None)
    assert docket_catalog.main(["--limit", "2", "--dry-run"]) == 0 and db.rules() == []
    assert docket_catalog.main(["--limit", "2"]) == 0
    before = db.rules()
    assert {(r["docket"], r["status"], r["source"]) for r in before} == {
        (f"{W}1", "awaiting_rtc", "docket"), (f"{W}2", "awaiting_rtc", "docket")}  # fmt: skip
    assert docket_catalog.main(["--limit", "2"]) == 0
    assert db.rules() == before  # not one field, the time of change included
    assert "0 added, 2 already listed" in capsys.readouterr().out


def test_rows_of_the_watcher_and_of_requests_are_left_alone(database):
    db.upsert_rule({"docket": f"{W}1", "title": "The watcher's title", "status": "proposed"})
    db.upsert_rule({"docket": f"{W}2", "title": "Being built", "status": "processing"})
    before = [row(f"{W}1"), row(f"{W}2")]
    assert [r["source"] for r in before] == ["federal_register"] * 2
    rows = docket_catalog.candidates(CATALOG)
    assert docket_catalog.load(rows) == [f"{W}3"]
    assert not db.add_docket_rule(rows[0])  # even when asked directly, as in a race with the watcher
    assert [row(f"{W}1"), row(f"{W}2")] == before


def test_a_rule_this_site_has_a_map_for_is_not_listed(database):
    r = {"docket": fakedata.MAIN, "title": "t", "agency": "EPA", "proposed_on": None, "final_on": "2030-01-01", "comments": 1}
    assert docket_catalog.load([r]) == [] and db.rules() == []


# ------------------------------------------------------------------ the watcher, afterwards
@pytest.fixture
def watcher(database, monkeypatch):
    """One pass of the watcher, with the Federal Register's answers given as {docket: row}."""
    monkeypatch.setattr(db, "migrate", lambda: None)
    monkeypatch.setattr(federal_register, "WATCH", [])
    monkeypatch.setattr(config, "DATA_ROOT", Path("/nowhere"))
    asked = []

    def go(answers: dict[str, dict]) -> list[str]:
        asked.clear()
        monkeypatch.setattr(federal_register, "lookup", lambda d, today=None: asked.append(d) or answers.get(d))
        watch_rules.once()
        return list(asked)

    return go


def found(docket: str, status: str, **fields) -> dict:
    return {k: None for k in ("short", "comments_close", "fr_url", "proposed_on", "final_on", "abstract", "comments")} | {
        "docket": docket, "title": "Toy pipes, as printed", "status": status, **fields}  # fmt: skip


def test_the_watcher_adds_to_a_docket_row_and_wipes_nothing(watcher):
    docket_catalog.load(docket_catalog.candidates(CATALOG, limit=1))
    watcher({})  # the Federal Register does not know it
    listed = row(f"{W}1")
    assert (listed["title"], listed["comments"]) == ("Toy pipes rule", 900)
    watcher({f"{W}1": found(f"{W}1", "awaiting_rtc", abstract="About pipes.")})
    r = row(f"{W}1")
    assert (r["source"], r["status"], r["abstract"]) == ("docket", "awaiting_rtc", "About pipes.")
    assert (r["comments"], str(r["proposed_on"]), str(r["final_on"])) == (900, "2029-01-02", "2030-03-04")


def test_a_search_that_misses_the_final_rule_does_not_undo_it(watcher):
    docket_catalog.load(docket_catalog.candidates(CATALOG, limit=1))
    db.upsert_rule({"docket": "TST-2030-0001", "title": "t", "status": "awaiting_rtc"})
    uid = job.follower(f"{W}1")
    watcher({d: found(d, "open_for_comment", comments_close="2099-01-01") for d in (f"{W}1", "TST-2030-0001")})
    assert row(f"{W}1")["status"] == "awaiting_rtc"
    assert row("TST-2030-0001")["status"] == "open_for_comment"  # any other row: as before
    told = db.q("SELECT dedupe_key FROM notifications WHERE user_id = %s", uid)
    assert not [n for n in told if f"{W}1" in n["dedupe_key"]]


def test_docket_rows_wait_behind_every_other_rule(watcher, monkeypatch):
    docket_catalog.load(docket_catalog.candidates(CATALOG))
    db.upsert_rule({"docket": "TST-2010-0001", "title": "Asked for", "status": "awaiting_rtc", "final_on": "2010-01-01"})
    monkeypatch.setattr(watch_rules, "REFRESH_LIMIT", 2)
    assert watcher({})[0] == "TST-2010-0001"


# ------------------------------------------------------------------ the site and the request flow
def test_the_catalog_shows_the_source_and_old_docket_rules(client, database):
    docket_catalog.load(docket_catalog.candidates(CATALOG))
    db.upsert_rule({"docket": "TST-2010-0001", "title": "Old toy rule", "status": "awaiting_rtc", "final_on": "2010-01-01"})
    d = client.get("/api/catalog", params={"q": "toy"}).json()
    got = {r["docket"]: r for r in d["rules"]}
    assert set(got) == {f"{W}1", f"{W}2", f"{W}3"}  # -2 is from 2016; the watcher's old rule stays hidden
    assert {r["source"] for r in got.values()} == {"docket"} and "DOCKET" in d["scope"]
    assert (got[f"{W}2"]["status"], got[f"{W}2"]["stage"]) == ("summary", "final")


def test_a_docket_rule_goes_through_the_same_request_flow(database, tmp_path, monkeypatch):
    docket_catalog.load(docket_catalog.candidates(CATALOG, limit=1))
    asked = []
    monkeypatch.setattr(intake, "prepare", lambda d, *a, **k: asked.append(d) or {"result": "downloaded", "note": "Downloaded."})
    monkeypatch.setattr(job.process_request.federal_register, "save_rule_texts", lambda *a: [])
    monkeypatch.setattr(job.pipeline, "build", lambda *a, **k: pytest.fail("built without a second approval"))
    platform_api._put("request", f"{W}1", {"title": "t", "state": "collect", "requesters": [],
                                           "history": [{"state": "collect", "at": "", "by": "Aidan"}]})  # fmt: skip
    assert job.work(tmp_path).startswith("1 checked, 0 built") and asked == [f"{W}1"]
    assert (row(f"{W}1")["status"], row(f"{W}1")["source"]) == ("awaiting_rtc", "docket")
