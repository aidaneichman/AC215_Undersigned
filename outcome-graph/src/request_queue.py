"""What the hourly job (jobs/process_request.py) may work on next, read from each request's history.

A history entry is {state, at, by, note}. The job signs its entries "pipeline" and marks them:
    building  a build started (written before the first model call)
    built     the map is built, and waits for the site to serve it (publish.py)
An admin's "build" action leaves an entry marked build. No other state is kept, so anything that can
read a request can tell where it is.
"""

from __future__ import annotations

from datetime import UTC, datetime, timedelta

import db

MAX_BUILDS_PER_HOUR = 3
STALLED = timedelta(hours=2)  # the job's own time limit is one hour
BUILT_LABEL = "Built, goes live at the next deploy"

SCHEMA = """
CREATE TABLE IF NOT EXISTS job_runs (
    id bigserial PRIMARY KEY, job text NOT NULL, started_at timestamptz NOT NULL DEFAULT now(),
    finished_at timestamptz, summary text);
CREATE INDEX IF NOT EXISTS job_runs_job ON job_runs (job, started_at DESC);
"""


def _last(q: dict) -> dict:
    return (q.get("history") or [{}])[-1]


def _by_pipeline(entry: dict) -> bool:
    return entry.get("by") == "pipeline"


def is_new(q: dict) -> bool:
    """Approved, and the job has not reported on it since a person last acted on it."""
    return q["state"] == "collect" and not q.get("demo") and not _by_pipeline(_last(q))


def build_approved(q: dict) -> bool:
    people = [h for h in q.get("history") or [] if not _by_pipeline(h)]
    return bool(people and people[-1].get("build"))


def can_approve_build(q: dict) -> bool:
    return q["state"] == "collect" and not build_approved(q)


def is_built(q: dict) -> bool:
    return q["state"] == "link" and bool(_last(q).get("built"))


def _at(entry: dict) -> datetime:
    return datetime.fromisoformat(entry["at"])


def builds_since(requests: list[dict], since: datetime) -> int:
    return sum(1 for q in requests for h in q.get("history") or []
               if h.get("building") and _at(h) >= since)  # fmt: skip


def is_stalled(q: dict, now: datetime) -> bool:
    """A build that started and never reported: the job was stopped, for example by its time limit."""
    h = _last(q)
    return q["state"] == "collect" and bool(h.get("building")) and now - _at(h) > STALLED


# ------------------------------------------------------------------ the job's runs, for the admin page
def migrate() -> None:
    db.q(SCHEMA)


def start_run(job: str = "process_request") -> int:
    return db.one("INSERT INTO job_runs (job) VALUES (%s) RETURNING id", job)["id"]


def finish_run(run: int, summary: str) -> None:
    db.q("UPDATE job_runs SET finished_at = now(), summary = %s WHERE id = %s", summary, run)


def schedule(job: str = "process_request") -> dict | None:
    """When the job last started, for the admin page. None without a database: no job runs then."""
    if not db.enabled():
        return None
    r = db.one("SELECT started_at, finished_at, summary FROM job_runs WHERE job = %s "
               "ORDER BY started_at DESC LIMIT 1", job)  # fmt: skip
    return {"max_builds": MAX_BUILDS_PER_HOUR, "last_run": r and r["started_at"].isoformat(),
            "summary": r and r["summary"]}  # fmt: skip


def now() -> datetime:
    return datetime.now(UTC)
