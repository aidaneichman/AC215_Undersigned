"""Work on approved rule requests: find and download each rule's response-to-comments document, and
with --build, run the pipeline on it (response-index, then extraction and matching, which call a
model and cost money: each step has its own spend cap).

    uv run python src/jobs/process_request.py --docket EPA-HQ-OW-2022-0801 --find-only   # look, change nothing
    uv run python src/jobs/process_request.py --docket EPA-HQ-OW-2022-0801               # download
    uv run python src/jobs/process_request.py --docket EPA-HQ-OW-2022-0801 --build       # download, then build
    uv run python src/jobs/process_request.py --approved [--build]                       # every approved request

Needs API_DATA_GOV_KEY (Regulations.gov). With DATABASE_URL set, each result is added to the request's
history, which the admin page shows, and a successful build marks the request ready. --approved
needs the database, since that is where approved requests are kept.
"""

from __future__ import annotations

import argparse
import os
import sys
from datetime import UTC, datetime
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import db
import federal_register
import intake
import regulations_gov

ROOT = Path(__file__).resolve().parents[3]


def note(docket: str, text: str, state: str | None = None) -> None:
    """Add a line to the request's history (and move it to `state`), when there is a database."""
    if not db.enabled():
        return
    import platform_api

    q = platform_api._get("request", docket)
    if not q:
        return
    s = state or q["state"]
    hist = (q.get("history") or []) + [
        {"state": s, "at": datetime.now(UTC).isoformat(), "by": "pipeline", "note": text}
    ]
    platform_api._put("request", docket, {"title": q.get("title"), "state": s, "requesters": q.get("requesters") or [],
                                          "history": hist, "demo": q.get("demo")})  # fmt: skip


def run(docket: str, raw_dir: Path, build: bool, find_only: bool) -> dict:
    try:
        out = intake.prepare(docket, raw_dir, find_only=find_only)
    except (federal_register.SearchFailed, regulations_gov.RegulationsGovFailed) as e:
        out = {"result": "error", "note": str(e)}
    if not find_only:
        note(docket, out["note"])
    if build and out["result"] in ("downloaded", "already_on_disk"):
        from watch_rules import _build  # the watcher's pipeline runner, with its spend caps

        done = _build(docket)
        out["build"] = done
        built = done.endswith(": built")
        note(
            docket,
            "Built: the outcome map is ready." if built else f"Build failed: {done}",
            "ready" if built else None,
        )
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
