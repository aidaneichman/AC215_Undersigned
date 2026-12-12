"""The scheduled intake job against a real Postgres (pgserver, a private copy in a temp folder): what it
picks up, what it leaves alone, and that a rule is only called ready once the site serves it. The
pipeline's own steps are stubbed: no network, no model."""

from __future__ import annotations

import sys
from datetime import timedelta
from pathlib import Path

import fakedata
import pytest

SRC = Path(__file__).resolve().parents[1] / "src"
sys.path.insert(0, str(SRC / "jobs"))

import pipeline
import process_request

import config
import db
import intake
import platform_api
import publish
import request_queue

NEW = "TST-2030-0009"


@pytest.fixture(scope="module")
def postgres(tmp_path_factory):
    pgserver = pytest.importorskip("pgserver")  # has no build for Python 3.13 yet

    pg = pgserver.get_server(tmp_path_factory.mktemp("pg"), cleanup_mode="delete")
    yield pg.get_uri()
    db.close()
    pg.cleanup()


@pytest.fixture
def database(postgres, monkeypatch):
    monkeypatch.setattr(config, "DATABASE_URL", postgres)
    # pgserver ships without pgcrypto; Postgres 13 and later have gen_random_uuid() built in.
    schema = (SRC / "schema.sql").read_text().replace("CREATE EXTENSION IF NOT EXISTS pgcrypto;", "")
    with db.pool().connection() as c:
        c.execute(schema)
    platform_api.migrate()
    request_queue.migrate()
    db.q("TRUNCATE users, rules, platform_items, job_runs, notifications, rule_follows CASCADE")
    yield
    db.close()


@pytest.fixture
def steps(monkeypatch):
    """Stub the network and the pipeline; what each run did is in the returned list."""
    did = []

    def prepare(docket, raw, find_only=False):
        did.append(("find", docket))
        return {"result": "downloaded", "note": f"Downloaded {docket}-0001."}

    def build(docket, save, log=print):
        did.append(("build", docket))
        save()
        return True, "$1.00 spent"

    monkeypatch.setattr(intake, "prepare", prepare)
    monkeypatch.setattr(pipeline, "build", build)
    monkeypatch.setattr(process_request.federal_register, "save_rule_texts", lambda *a: [])
    return did


def put(docket: str, *history: dict, state: str = "collect") -> None:
    at = request_queue.now().isoformat()
    db.upsert_rule({"docket": docket, "title": f"Rule {docket}", "status": "awaiting_rtc"})
    platform_api._put("request", docket, {"title": f"Rule {docket}", "state": state, "requesters": [],
                                          "history": [{"state": state, "at": at, "by": "Aidan", **h} for h in history or [{}]]})  # fmt: skip


def follower(docket: str) -> str:
    uid = db.upsert_user("u1", "ana@example.test", "Ana")["id"]
    db.follow(uid, docket, True)
    return uid


def titles() -> list[str]:
    return [r["title"] for r in db.q("SELECT title FROM notifications ORDER BY id")]


def status(docket: str) -> str:
    return db.one("SELECT status FROM rules WHERE docket = %s", docket)["status"]


def work(tmp_path, build_all=False, cap=3):
    return process_request.work_approved(tmp_path / "raw", build_all, cap, None)


def test_a_second_run_does_not_repeat_a_request(database, steps, tmp_path):
    put(NEW)
    work(tmp_path)
    assert steps == [("find", NEW)]  # found and downloaded; nothing built without a second approval
    assert platform_api._get("request", NEW)["history"][-1]["by"] == "pipeline"
    assert work(tmp_path) == "0 checked, 0 built, 0 waiting for the next hour"
    assert steps == [("find", NEW)]


def test_an_approved_build_runs_once(database, steps, tmp_path, monkeypatch):
    put(NEW, {}, {"build": True})
    monkeypatch.setattr(config, "DATA_ROOT", tmp_path / "derived")  # the job's disk, not the site's
    fakedata_rule(tmp_path / "derived", NEW)
    assert work(tmp_path).startswith("1 checked, 1 built")
    assert work(tmp_path).startswith("0 checked")
    assert steps == [("find", NEW), ("build", NEW)]


def test_builds_are_capped_per_hour_across_runs(database, steps, tmp_path):
    for i in range(5):
        put(f"TST-2030-000{i}", {"build": True})
    assert work(tmp_path) == "3 checked, 3 built, 2 waiting for the next hour"
    assert work(tmp_path) == "0 checked, 0 built, 2 waiting for the next hour"
    later = request_queue.now() + timedelta(minutes=61)
    monkey = request_queue.now
    request_queue.now = lambda: later
    try:
        assert work(tmp_path).startswith("2 checked, 2 built")
    finally:
        request_queue.now = monkey


def test_a_build_that_was_cut_off_is_failed_not_repeated(database, steps, tmp_path):
    old = (request_queue.now() - timedelta(hours=3)).isoformat()
    put(NEW, {"build": True}, {"by": "pipeline", "building": True, "at": old})
    uid = follower(NEW)
    work(tmp_path)
    q = platform_api._get("request", NEW)
    assert q["state"] == "failed" and steps == []
    assert db.q("SELECT 1 FROM notifications WHERE user_id = %s", uid)


def test_one_broken_build_does_not_stop_the_queue(database, steps, tmp_path, monkeypatch):
    put("TST-2030-0001", {"build": True})
    put("TST-2030-0002", {"build": True})

    def build(docket, save, log=print):
        if docket.endswith("1"):
            raise OSError("disk full")
        return True, "$0.10 spent"

    monkeypatch.setattr(pipeline, "build", build)
    assert work(tmp_path).startswith("2 checked, 1 built")
    assert platform_api._get("request", "TST-2030-0001")["state"] == "failed"


def fakedata_rule(root: Path, docket: str) -> None:
    """A built rule on disk under another docket id."""
    import shutil

    fakedata.write(root)
    shutil.copytree(root / "outcomes" / fakedata.MAIN, root / "outcomes" / docket)
    shutil.copytree(root / "responses" / fakedata.MAIN, root / "responses" / docket)


def test_followers_hear_only_once_the_site_serves_the_map(database, steps, tmp_path, monkeypatch):
    put(NEW, {"build": True})
    follower(NEW)
    site = config.DATA_ROOT
    job = tmp_path / "job" / "derived"
    fakedata_rule(job, NEW)
    monkeypatch.setattr(config, "DATA_ROOT", job)
    work(tmp_path)
    assert status(NEW) == "built" and titles() == []
    q = platform_api._get("request", NEW)
    assert q["state"] == "link" and platform_api._pipe_label(q) == request_queue.BUILT_LABEL

    monkeypatch.setattr(config, "DATA_ROOT", site)  # the site, which does not have the files yet
    assert publish.publish_built() == []
    db.upsert_rule({"docket": NEW, "title": "t", "status": "awaiting_rtc"})  # the daily watcher
    assert status(NEW) == "built" and titles() == []

    monkeypatch.setattr(config, "DATA_ROOT", job)  # deployed
    assert publish.publish_built() == [NEW]
    assert status(NEW) == "ready" and len(titles()) == 1 and titles()[0].startswith("Mapped")
    assert platform_api._get("request", NEW)["state"] == "ready"
    assert publish.publish_built() == []  # another copy of the site says nothing more
    assert len(titles()) == 1


def test_the_admin_page_shows_the_last_run(database, steps, tmp_path, monkeypatch):
    assert request_queue.schedule() == {"max_builds": 3, "last_run": None, "summary": None}
    monkeypatch.setattr(sys, "argv", ["process_request.py", "--approved", "--data-dir", str(tmp_path)])
    monkeypatch.setattr(config, "DATA_ROOT", config.DATA_ROOT)
    monkeypatch.setattr(pipeline, "DATA", pipeline.DATA)
    assert process_request.main() == 0
    s = request_queue.schedule()
    assert s["last_run"] and s["summary"] == "0 checked, 0 built, 0 waiting for the next hour"


def test_a_build_needs_no_database(monkeypatch, steps, tmp_path):
    assert not db.enabled()
    monkeypatch.setattr(sys, "argv", ["process_request.py", "--docket", NEW, "--build", "--data-dir", str(tmp_path)])  # fmt: skip
    monkeypatch.setattr(config, "DATA_ROOT", config.DATA_ROOT)
    monkeypatch.setattr(pipeline, "DATA", pipeline.DATA)
    assert process_request.main() == 0 and steps == [("find", NEW), ("build", NEW)]
    assert request_queue.schedule() is None


def test_approve_build_is_a_second_yes():
    q = {"state": "collect", "history": [{"state": "collect", "at": "", "by": "Aidan"}]}
    assert request_queue.is_new(q) and request_queue.can_approve_build(q)
    q["history"].append({"by": "pipeline", "note": "Downloaded"})
    assert not request_queue.is_new(q) and request_queue.can_approve_build(q)
    q["history"].append({"by": "Aidan", "build": True})
    assert request_queue.is_new(q) and request_queue.build_approved(q)
    assert not request_queue.can_approve_build(q)
