"""Rule watcher: keeps the `rules` table in step with the Federal Register.

Runs on a schedule (Cloud Scheduler -> Cloud Run Job in production; the `watcher` service in
compose.yaml locally). Each run:

1. Marks every rule with a built bundle `ready`, with its ask counts.
2. Asks the Federal Register API (public, no key) for the rules in federal_register.WATCH (EPA
   drinking water, 40 CFR 141, for now), groups them by docket, and drops meeting notices,
   corrections and test-method approvals. Then looks up, by docket, every other rule already in the
   table (rules people requested from any agency), so their followers hear when they change.
3. Gives every other docket a status:
     final rule out, no bundle                      awaiting_rtc (the response document is needed)
     proposed, comment period still open            open_for_comment
     proposed, comment period closed                proposed
   An awaiting_rtc rule whose response document is on disk is listed as ready to build; with
   --build the pipeline runs for it (parse, extract, match, build), with the per-rule spend caps
   the pipeline already has.

    uv run python src/jobs/watch_rules.py            # one pass
    uv run python src/jobs/watch_rules.py --loop 86400
"""

from __future__ import annotations

import argparse
import datetime as dt
import os
import sys
import time
from collections import Counter
from html import escape
from pathlib import Path

import httpx

sys.path[:0] = [str(Path(__file__).resolve().parents[1]), str(Path(__file__).resolve().parent)]
import pipeline

import config
import db
import federal_register as fr
import publish
from store import available

ROOT = Path(__file__).resolve().parents[3]
REFRESH_LIMIT = 50  # requested dockets looked up per run, to stay polite to the API


def watched(today: dt.date, built: dict[str, dict], known: list[str], log: list[str]) -> tuple[int, list[dict]]:
    """Rows for every watched rule, then for every other known docket not built yet."""
    docs: list[dict] = []
    for w in fr.WATCH:
        try:
            docs += fr.fetch(w["conditions"])
        except fr.SearchFailed as e:
            log.append(f"{w['name']}: {e}")
    rows = fr.rules_from(docs, today, skip=set(built))
    seen = {r["docket"] for r in rows} | set(built)
    for docket in [d for d in known if d not in seen][:REFRESH_LIMIT]:
        try:
            r = fr.lookup(docket, today)
        except fr.SearchFailed as e:
            log.append(f"{docket}: {e}")
            continue
        if r:
            rows.append(r)
    return len(docs), rows


def keep_final(row: dict, source: str | None) -> dict:
    """A rule listed from DOCKET has a final rule. The Federal Register search can miss it (an old
    document filed under no docket), so a look-up that finds only the proposal does not undo that."""
    if source == "docket" and row["status"] in ("proposed", "open_for_comment"):
        return row | {"status": "awaiting_rtc"}
    return row


def ready_rows(built: dict[str, dict]) -> list[dict]:
    rows = []
    for docket, m in built.items():
        g = (config.DATA_ROOT or ROOT / "data/derived") / "outcomes" / docket / "graph.json"
        rows.append({"docket": docket, "short": m.get("short"), "title": m.get("title") or docket, "status": "ready",
                     "proposed_on": None, "final_on": None, "comments_close": None, "fr_url": None,
                     "bundle_version": dt.datetime.fromtimestamp(g.stat().st_mtime).strftime("%Y%m%d%H%M"),
                     "asks": m.get("asks"), "changed": m.get("changed")})  # fmt: skip
    return rows


def once(build: bool = False) -> dict:
    db.migrate()
    run = db.one("INSERT INTO ingest_runs DEFAULT VALUES RETURNING id")["id"]
    log = []
    built = available(config.DATA_ROOT)
    have = db.rules()
    prev = {r["docket"]: r["status"] for r in have}
    source = {r["docket"]: r.get("source") for r in have}
    if live := publish.publish_built():
        log.append(f"now live: {', '.join(live)}")
    for r in ready_rows(built):
        db.upsert_rule(r)
    before = set(prev)
    known = [d for d, status in prev.items() if status not in ("ready", "processing", "built")]
    known.sort(key=lambda d: source.get(d) == "docket")  # so they never push a requested rule past REFRESH_LIMIT
    seen, rows = watched(dt.date.today(), built, known, log)
    rows = [keep_final(r, source.get(r["docket"])) for r in rows]
    for r in rows:
        db.upsert_rule(r)
        if r["status"] == "awaiting_rtc" and (ROOT / f"data/raw/{r['docket']}/rtc/rtc.pdf").exists():
            log.append(f"{r['docket']}: response document on disk, ready to build")
            if build:
                built, say = _build(r["docket"])
                log.append(f"{r['docket']}: {'built' if built else 'build failed'}, {say}")
    new = [r["docket"] for r in rows if r["docket"] not in before]
    try:
        log.append(notify(prev, rows + ready_rows(built), dt.date.today()))
        log.append(email_digest())
    except Exception as e:  # noqa: BLE001  (the inbox must never stop the watcher)
        log.append(f"notifications failed: {e}")
    log.append(f"{seen} Federal Register documents, {len(rows)} unbuilt dockets, new: {', '.join(new) or 'none'}")
    db.q("UPDATE ingest_runs SET finished_at = now(), seen = %s, new = %s, log = %s WHERE id = %s",
         seen, len(new), "\n".join(log), run)  # fmt: skip
    return {"seen": seen, "new": new, "log": log}


LABEL = {"open_for_comment": "Open for comment", "proposed": "Comment period closed", "awaiting_rtc": "Final rule published",
         "ready": "Mapped: see what the agency did with every comment", "processing": "Being mapped", "built": "Mapped, going live soon",
         "failed": "Couldn't be mapped yet"}  # fmt: skip


def _push(user_ids, kind: str, title: str, body: str, url: str, key: str) -> int:
    n = 0
    for uid in user_ids:
        n += len(db.q("""INSERT INTO notifications (user_id, kind, title, body, url, dedupe_key) VALUES (%s, %s, %s, %s, %s, %s)
                         ON CONFLICT (user_id, dedupe_key) DO NOTHING RETURNING id""", uid, kind, title, body, url, key))  # fmt: skip
    return n


def notify(prev: dict[str, str], rows: list[dict], today: dt.date) -> str:
    """Write inbox items: a rule opens for comment (everyone), a followed rule changes status or is a
    week from its deadline, and a rule an organization you follow commented on gets mapped."""
    everyone = [u["id"] for u in db.q("SELECT id FROM users")]
    followers = lambda d: [r["user_id"] for r in db.q("SELECT user_id FROM rule_follows WHERE docket = %s", d)]
    sent = 0
    for r in rows:
        d, status, title = r["docket"], r["status"], r["title"][:140]
        close = dt.date.fromisoformat(str(r["comments_close"])) if r.get("comments_close") else None
        if status == "open_for_comment" and prev.get(d) != "open_for_comment":
            sent += _push(everyone, "open", f"Open for comment: {title}",
                          f"Comments close {close:%b %-d, %Y}." if close else "", f"/prepare/{d}", f"open:{d}")  # fmt: skip
        if prev.get(d) and prev[d] != status:
            sent += _push(followers(d), "status", f"{LABEL.get(status, status)}: {title}", "", f"/prepare/{d}" if status != "ready"
                          else f"/rule/{r.get('short') or d}", f"status:{d}:{status}")  # fmt: skip
        if status == "open_for_comment" and close and 0 <= (close - today).days <= 7:
            sent += _push(followers(d), "deadline", f"{(close - today).days} days left to comment: {title}", f"Closes {close:%b %-d}.",
                          f"/prepare/{d}", f"deadline7:{d}")  # fmt: skip
    newly_ready = [r for r in rows if r["status"] == "ready" and prev.get(r["docket"]) not in (None, "ready")]
    if newly_ready:  # tell people following an organization that its record on the new rule is in
        import hub
        from store import Store
        if not getattr(hub, "_S", None):  # the site has set it up already, with its own stores and coach
            hub.setup(lambda dk: Store(dk, data_root=config.DATA_ROOT), None)
        ix = hub.org_index()["orgs"]
        for f in db.q("SELECT user_id, org_key FROM org_follows"):
            o = ix.get(f["org_key"])
            for r in newly_ready:
                rr = o and o["rules"].get(r.get("short") or "")
                if rr:
                    rec = rr["record"]
                    sent += _push([f["user_id"]], "outcome", f"{o['name']} on {r['short']}: {rec['won']} won, {rec['lost']} lost",
                                  "EPA's response to comments is mapped. See each ask and EPA's answer.", f"/org/{o['slug']}",
                                  f"outcome:{f['org_key']}:{r['docket']}")  # fmt: skip
    return f"notifications: {sent} new"


EMAIL_DAYS = 7  # turning email on must not send everyone their whole inbox


def email_digest() -> str:
    """Email unread, unsent inbox items, if an email provider is configured (RESEND_API_KEY, EMAIL_FROM).
    Without one the inbox in the app is the only channel. EMAIL_FROM has to be at a domain verified in
    Resend: from resend.dev it answers 403 for every address but the account owner's."""
    key, sender, base = os.environ.get("RESEND_API_KEY"), os.environ.get("EMAIL_FROM"), os.environ.get("PUBLIC_URL", "")
    if not (key and sender):
        return "email: not configured"
    rows = db.q("""SELECT n.id, n.title, n.body, n.url, u.email FROM notifications n JOIN users u ON u.id = n.user_id
                   WHERE n.emailed_at IS NULL AND n.read_at IS NULL AND n.kind <> 'welcome' AND u.email IS NOT NULL
                     AND n.created_at > now() - make_interval(days => %s)
                   ORDER BY u.email, n.created_at""", EMAIL_DAYS)  # fmt: skip
    by: dict[str, list[dict]] = {}
    for r in rows:
        by.setdefault(r["email"], []).append(r)
    sent, refused = 0, Counter()
    for to, items in by.items():
        html = "".join(f'<p><a href="{base}{escape(i["url"] or "")}"><b>{escape(i["title"])}</b></a><br>{escape(i["body"] or "")}</p>' for i in items)
        try:
            r = httpx.post("https://api.resend.com/emails", timeout=20, headers={"Authorization": f"Bearer {key}"},
                           json={"from": sender, "to": [to], "subject": items[0]["title"] if len(items) == 1 else f"{len(items)} updates from Oversight",
                                 "html": html + f'<p style="color:#888">From Oversight. <a href="{base}/#yours">Manage what you follow</a>.</p>'})  # fmt: skip
        except httpx.HTTPError as e:
            refused[type(e).__name__] += 1
            continue
        if r.status_code < 300:
            db.q("UPDATE notifications SET emailed_at = now() WHERE id = ANY(%s)", [i["id"] for i in items])
            sent += 1
        else:  # left unsent, so the next run tries again
            refused[r.status_code] += 1
    return f"email: {sent} sent" + "".join(f", {n} refused ({why})" for why, n in refused.items())


def _build(docket: str, save=lambda: None) -> tuple[bool, str]:
    """Run the pipeline for one rule (jobs/pipeline.py). Works without a database: a laptop run, or the
    job on a docket nobody requested, just builds."""
    if db.enabled():
        db.q("UPDATE rules SET status = 'processing', updated_at = now() WHERE docket = %s", docket)
    built, say = pipeline.build(docket, save)
    if not built and db.enabled():
        db.q("UPDATE rules SET status = 'failed', error = %s WHERE docket = %s", say, docket)
    return built, say


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--loop", type=int, help="seconds between runs; omit for one pass")
    ap.add_argument("--build", action="store_true", help="run the pipeline for rules whose response document is on disk")
    a = ap.parse_args()
    while True:
        out = once(a.build)
        print("\n".join(out["log"]), flush=True)
        if not a.loop:
            db.close()
            return 0
        time.sleep(a.loop)


if __name__ == "__main__":
    raise SystemExit(main())
