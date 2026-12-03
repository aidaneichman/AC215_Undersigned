"""Work on approved rule requests: find and download each rule's response-to-comments document, and
with --build, run the pipeline on it (response-index, then extraction and matching, which call a
model and cost money: each step has its own spend cap).

    uv run python src/jobs/process_request.py --docket EPA-HQ-OW-2022-0801 --find-only   # look, change nothing
    uv run python src/jobs/process_request.py --docket EPA-HQ-OW-2022-0801               # download
    uv run python src/jobs/process_request.py --docket EPA-HQ-OW-2022-0801 --build       # download, then build
    uv run python src/jobs/process_request.py --approved [--build]                       # every approved request

Needs API_DATA_GOV_KEY (Regulations.gov). With DATABASE_URL set, each result is added to the request's
history (shown on the admin page). A run that cannot go further, or a failed build, moves the request
to "failed"; a successful build moves it to "ready" and marks the rule ready. Either way everyone
following the rule (requesting a rule follows it) gets a notification, and the email digest goes out.
--approved needs the database, since that is where approved requests are kept.
"""

from __future__ import annotations

import argparse
import os
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import watch_rules

import config
import db
import federal_register
import intake
import regulations_gov
from store import available

ROOT = Path(__file__).resolve().parents[3]


def finish(docket: str, note: str, state: str | None) -> None:
    """Record the result on the request, and when it ends (ready or failed), tell the rule's followers.
    Needs the database: requests, followers and notifications all live there."""
    if not db.enabled():
        return
    import platform_api

    q = platform_api.record_pipeline(docket, note, state)
    if state not in ("ready", "failed"):
        return
    if state == "ready":  # the rule is built: mark it now rather than on the watcher's next run
        for row in watch_rules.ready_rows(available(config.DATA_ROOT)):
            if row["docket"] == docket:
                db.upsert_rule(row)
    title = ((q or {}).get("title") or docket)[:140]
    followers = [
        r["user_id"] for r in db.q("SELECT user_id FROM rule_follows WHERE docket = %s", docket)
    ]
    url = f"/rule/{docket}" if state == "ready" else f"/prepare/{docket}"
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


def run(docket: str, raw_dir: Path, build: bool, find_only: bool) -> dict:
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
        done = watch_rules._build(docket)  # the watcher's pipeline runner, with its spend caps
        out["build"] = done
        built = done.endswith(": built")
        out["note"] = "Built: the outcome map is ready." if built else f"Build failed: {done}"
    finish(docket, out["note"], intake.next_state(out["result"], built))
    return out


def approved() -> list[str]:
    if not db.enabled():
        sys.exit("--approved needs DATABASE_URL: approved requests are kept in the database.")
    import platform_api

    return [q["id"] for q in platform_api._all("request") if q["state"] == "collect"]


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
    ap.add_argument(
        "--data-dir",
        default=os.environ.get("DATA_DIR", str(ROOT / "data")),
        help="holds raw/<docket>/rtc/",
    )
    a = ap.parse_args()
    raw = Path(a.data_dir) / "raw"
    for docket in [a.docket.strip().upper()] if a.docket else approved():
        out = run(docket, raw, a.build, a.find_only)
        print(
            f"{docket}: {out['result']}. {out['note']}"
            + (f" Build: {out['build']}" if out.get("build") else ""),
            flush=True,
        )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
