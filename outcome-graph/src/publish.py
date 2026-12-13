"""Mark a rule ready only once this site serves it.

The build job records a finished map as "built" (rules.status) and leaves its files in the bucket. The
site gets them at its next deploy. This module runs inside the site: when a rule the database lists as
built is also in the site's own data, it marks the rule ready, moves its request to Ready and tells
the followers.
"""

from __future__ import annotations

import datetime as dt
import logging
import threading
import time

import config
import db
from store import available

log = logging.getLogger("oversight.publish")
NOTE = "The map is live."
EVERY = 300  # seconds between looks; the data only changes with a deploy or a mounted bucket
SETTLE = 60  # seconds after startup before the first look, so the new version is taking requests


def publish_built() -> list[str]:
    """Publish every built rule this site now serves. Returns their dockets. Safe to run from several
    copies of the site at once: the status change is the claim, so only one copy goes on to notify."""
    if not db.enabled():
        return []
    import platform_api
    from jobs import watch_rules

    waiting = {r["docket"] for r in db.q("SELECT docket FROM rules WHERE status = 'built'")}
    served = {d: m for d, m in available(config.DATA_ROOT).items() if d in waiting}
    done = []
    for row in watch_rules.ready_rows(served):
        docket = row["docket"]
        if not db.q("UPDATE rules SET status = 'ready', error = NULL, updated_at = now() "
                    "WHERE docket = %s AND status = 'built' RETURNING docket", docket):  # fmt: skip
            continue
        db.upsert_rule(row)
        platform_api.record_pipeline(docket, NOTE, "ready")
        watch_rules.notify({docket: "built"}, [row], dt.date.today())
        done.append(docket)
    if done:
        log.info("published %s; %s", ", ".join(done), watch_rules.email_digest())
    return done


def watch() -> None:
    """Look shortly after startup, then every few minutes, in the background."""

    def loop() -> None:
        time.sleep(SETTLE)
        while True:
            try:
                publish_built()
            except Exception:  # a failed look is tried again at the next one
                log.exception("could not publish built rules")
            time.sleep(EVERY)

    threading.Thread(target=loop, daemon=True, name="publish-built").start()
