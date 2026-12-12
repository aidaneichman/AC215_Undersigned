"""Work on approved rule requests: find and download each rule's response-to-comments document, and
with --build, run the pipeline on it (response-index, then extraction and matching, which call a
model and cost money: each step has its own spend cap).

    uv run python src/jobs/process_request.py --docket EPA-HQ-OW-2022-0801 --find-only   # look, change nothing
    uv run python src/jobs/process_request.py --docket EPA-HQ-OW-2022-0801               # download
    uv run python src/jobs/process_request.py --docket EPA-HQ-OW-2022-0801 --build       # download, then build
    uv run python src/jobs/process_request.py --approved                                 # the hourly job

Needs API_DATA_GOV_KEY (Regulations.gov). --approved needs DATABASE_URL, where requests are kept, and
works only on requests the job has not reported on since an admin last acted on them. Approving a
request gets its response document found and downloaded. Building costs money, so it waits for the
admin's "Approve build" (or --build, which builds every new one), and at most --max-builds start in an
hour; the rest wait for the next run.

With a database, each result is added to the request's history (shown on the admin page). A run that
cannot go further, or a failed build, moves the request to "failed" and tells the rule's followers. A
finished build is recorded as built, not ready: the site marks it ready once it serves the map
(publish.py), so nobody is sent to a page that is not there yet.

With DATA_BUCKET set (gs://bucket/folder), the rule's files are read from and written to the bucket.
"""

from __future__ import annotations

import argparse
import os
import sys
from datetime import timedelta
from pathlib import Path

sys.path[:0] = [str(Path(__file__).resolve().parents[1]), str(Path(__file__).resolve().parent)]
import pipeline
import watch_rules
from bucket import Bucket

import config
import db
import federal_register
import intake
import regulations_gov
import request_queue
from store import available

ROOT = Path(__file__).resolve().parents[3]


def finish(docket: str, note: str, state: str | None) -> None:
    """Record the result on the request. A failure is final, so followers hear of it now; a finished
    build is announced by the site, once it serves the map. Needs the database."""
    if not db.enabled():
        return
    import platform_api

    built = state == "ready"
    # "link" is the last state before ready, which every deployed version of the site knows.
    q = platform_api.record_pipeline(docket, note, "link" if built else state, built=built)
    if built:
        for row in watch_rules.ready_rows(available(config.DATA_ROOT)):
            if row["docket"] == docket:
                db.upsert_rule(row | {"status": "built"})
    if state != "failed":
        return
    title = ((q or {}).get("title") or docket)[:140]
    followers = [
        r["user_id"] for r in db.q("SELECT user_id FROM rule_follows WHERE docket = %s", docket)
    ]
    url = f"/prepare/{docket}"
    # Same dedupe key as the watcher's status notices, so its next run does not send this twice.
    watch_rules._push(
        followers,
        "status",
        f"{watch_rules.LABEL[state]}: {title}",
        note,
        url,
        f"status:{docket}:{state}",
    )
    print(watch_rules.email_digest(), flush=True)


def run(
    docket: str, raw_dir: Path, build: bool, find_only: bool, bucket: Bucket | None = None
) -> dict:
    save = (lambda: bucket.push(docket)) if bucket and not find_only else (lambda: None)
    if bucket:
        bucket.pull(docket)
    try:
        out = intake.prepare(docket, raw_dir, find_only=find_only)
    except (federal_register.SearchFailed, regulations_gov.RegulationsGovFailed) as e:
        out = {"result": "error", "note": str(e)}
    if find_only:
        return out
    if out["result"] in ("downloaded", "already_on_disk"):
        # The proposed and final rule texts, for the proposed-vs-final diff. Without them the map is
        # still built, just without what changed in each section.
        try:
            n = len(federal_register.save_rule_texts(docket, raw_dir / "federal_register"))
            out["note"] += f" Rule texts: {n} Federal Register documents on disk."
        except federal_register.SearchFailed as e:
            out["note"] += (
                f" Rule texts not fetched ({e}); the map will have no proposed-vs-final diff."
            )
    built = None
    if build and out["result"] in ("downloaded", "already_on_disk"):
        if db.enabled():  # before the first model call: it counts toward the hour's builds
            import platform_api

            platform_api.record_pipeline(docket, "Building the map.", building=True)
        try:
            built, say = watch_rules._build(docket, save)
        except Exception as e:  # noqa: BLE001  (one rule must not stop the others in the queue)
            built, say = False, f"stopped by {type(e).__name__}"
        out["build"] = say
        out["note"] = f"Built: {say}. The map goes live at the next deploy." if built else f"Build failed: {say}."
    save()
    finish(docket, out["note"], intake.next_state(out["result"], built))
    return out


def work_approved(raw: Path, build_all: bool, max_builds: int, bucket: Bucket | None) -> str:
    """One scheduled run over the queue. Returns a line of counts for the log and the admin page."""
    import platform_api

    now = request_queue.now()
    requests = platform_api._all("request")
    for q in requests:
        if request_queue.is_stalled(q, now):
            finish(q["id"], "The build was stopped before it finished. Reopen the request to go on "
                            "from where it stopped.", "failed")  # fmt: skip
    room = max_builds - request_queue.builds_since(requests, now - timedelta(hours=1))
    done = {"checked": 0, "built": 0, "waiting for the next hour": 0}
    for q in [q for q in requests if request_queue.is_new(q)]:
        build = build_all or request_queue.build_approved(q)
        if build and room <= 0:
            done["waiting for the next hour"] += 1
            continue
        out = run(q["id"], raw, build, False, bucket)
        room -= "build" in out
        done["checked"] += 1
        done["built"] += "Built:" in out["note"]
        show(q["id"], out)
    return ", ".join(f"{n} {what}" for what, n in done.items())


def show(docket: str, out: dict) -> None:
    print(f"{docket}: {out['result']}. {out['note']}", flush=True)


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    who = ap.add_mutually_exclusive_group(required=True)
    who.add_argument("--docket", help="one docket, e.g. EPA-HQ-OW-2022-0801")
    who.add_argument("--approved", action="store_true", help="every request an admin approved")
    ap.add_argument(
        "--build",
        action="store_true",
        help="run the pipeline after downloading (model calls: costs money)",
    )
    ap.add_argument(
        "--find-only", action="store_true", help="look for the response document, download nothing"
    )
    ap.add_argument("--max-builds", type=int, default=request_queue.MAX_BUILDS_PER_HOUR,
                    help="with --approved: builds that may start within an hour")  # fmt: skip
    ap.add_argument("--bucket", default=os.environ.get("DATA_BUCKET"),
                    help="gs://bucket/folder to read the rule's files from and write them to")  # fmt: skip
    ap.add_argument(
        "--data-dir",
        default=os.environ.get("DATA_DIR", str(ROOT / "data")),
        help="holds raw/<docket>/rtc/",
    )
    a = ap.parse_args()
    raw = Path(a.data_dir) / "raw"
    pipeline.DATA = Path(a.data_dir)
    config.DATA_ROOT = Path(a.data_dir) / "derived"
    bucket = Bucket(a.bucket, raw.parent) if a.bucket else None
    if a.docket:
        docket = a.docket.strip().upper()
        out = run(docket, raw, a.build, a.find_only, bucket)
        show(docket, out)
        return 1 if a.build and "Built:" not in out["note"] else 0
    if not db.enabled():
        sys.exit("--approved needs DATABASE_URL: approved requests are kept in the database.")
    request_queue.migrate()
    this_run = request_queue.start_run()
    summary = "stopped by an error"
    try:
        summary = work_approved(raw, a.build, a.max_builds, bucket)
    finally:
        request_queue.finish_run(this_run, summary)
        print(summary, flush=True)
        db.close()
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
