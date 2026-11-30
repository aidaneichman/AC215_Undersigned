"""Cross-rule features: organization scorecards, allies, methods, review, prepare, calendar, inbox."""

from datetime import date, timedelta
from types import SimpleNamespace as NS

import pytest
from conftest import AUTH
from fakedata import MAIN

AWWA = "american-water-works-association"


def test_org_index_merges_rules_and_acronyms(client):
    hits = client.get("/api/orgs", params={"q": "awwa"}).json()
    assert hits[0]["slug"] == AWWA and hits[0]["acronym"] == "AWWA"
    assert hits[0]["rules"] == ["OLD", "TST"]  # "AWWA" alone in OLD is folded into the full name
    assert hits[0]["record"] == {"won": 0, "partly": 0, "lost": 2, "no_change": 0}
    top = client.get("/api/orgs").json()
    assert top[0]["slug"] == AWWA  # most excerpts first
    assert all(o["slug"] != "jane-smith" for o in top)  # people get no scorecard


def test_org_scorecard(client):
    o = client.get("/api/org/denver-water").json()
    assert o["record"] == {"won": 2, "partly": 0, "lost": 1, "no_change": 0}
    assert o["share"] == pytest.approx(2 / 3) and o["group_label"] == "Utilities"
    tst = next(r for r in o["rule_list"] if r["short"] == "TST")
    assert [a["outcome"] for a in tst["asks"]] == ["won", "lost"]
    assert tst["asks"][0]["page"] == 12 and tst["asks"][0]["with"] == 2
    assert client.get("/api/org/AWWA").json()["slug"] == AWWA  # acronym lookup
    assert client.get("/api/org/nobody").status_code == 404


def test_allies_opponents_and_who_to_bring(client):
    a = client.get("/api/org/denver-water/allies").json()
    assert {x["slug"] for x in a["allies"]} == {AWWA, "texas-commission-on-environmental-quality"}
    assert [x["slug"] for x in a["opponents"]] == ["unleaded-kids"]
    assert a["lost_for"] == 1
    bring = a["bring"]
    assert [b["slug"] for b in bring] == ["texas-commission-on-environmental-quality"]
    assert bring[0]["example"]["won"] == "Use a cumulative average replacement rate"
    assert client.get("/api/org/nobody/allies").status_code == 404


def test_share_card_png(client):
    r = client.get(f"/og/org/{AWWA}.png")
    assert r.status_code == 200 and r.content[:8] == b"\x89PNG\r\n\x1a\n"


def test_find_across_rules(client):
    short = client.get("/api/find", params={"q": "a"}).json()
    assert short["rules"] == [] and short["items"] == [] and short["orgs"]
    f = client.get("/api/find", params={"q": "lead rule"}).json()
    assert {r["short"] for r in f["rules"]} == {"TST", "OLD"}
    items = client.get("/api/find", params={"q": "inventory"}).json()["items"]
    assert [i["id"] for i in items] == ["topic:6.2", "ask:6.2:1", "ask:6.2:0"]  # exact label first
    assert {i["rule"] for i in items} == {"OLD"} and items[0]["url"] == "/rule/OLD?n=topic:6.2"


def test_methods_without_and_with_reviews(client, signed_in, monkeypatch):
    import db

    monkeypatch.setattr(db, "enabled", lambda: False)
    m = client.get("/api/methods").json()
    tst = next(r for r in m["rules"] if r["short"] == "TST")
    assert tst["asks"] == 3 and tst["quotes_verified"] == 2 and tst["cited"] == 1
    assert tst["named"] == 3 and tst["tagged"] == 5 and tst["usd"] == 1.75
    assert m["review"] == {"n": 0}
    monkeypatch.setattr(db, "enabled", lambda: True)
    monkeypatch.setattr(db, "one", lambda sql, *a: {"n": 10, "v": 9, "a": 8, "people": 3})
    rev = client.get("/api/methods").json()["review"]
    assert rev["verdict"]["rate"] == 0.9 and rev["verdict"]["ci"] == [0.596, 0.982]


def test_review_flow(client, signed_in, monkeypatch):
    import db

    monkeypatch.setattr(db, "q", lambda sql, *a: [{"docket": MAIN, "ask_id": "ask:9.7:0", "user_id": "u1"}]
                        if sql.startswith("SELECT") else signed_in.sql.append(sql) or [])  # fmt: skip
    nxt = client.get("/api/review/next", headers=AUTH).json()
    assert nxt["reviewed_by_you"] == 1 and nxt["id"] != "ask:9.7:0"
    body = {"docket": MAIN, "ask_id": "ask:9.7:1", "verdict_ok": True, "ask_ok": False}
    assert client.post("/api/review", json=body, headers=AUTH).json() == {"ok": True}
    assert "INSERT INTO reviews" in signed_in.sql[-1]
    assert (
        client.post("/api/review", json={**body, "ask_id": "ask:0:0"}, headers=AUTH).status_code
        == 404
    )


def test_reports_need_db_and_are_rate_limited(client, signed_in, monkeypatch):
    import db

    body = {"problem": "wrong verdict", "node_id": "ask:9.7:1"}
    monkeypatch.setattr(db, "enabled", lambda: False)
    assert client.post("/api/report", json=body).status_code == 503
    monkeypatch.setattr(db, "enabled", lambda: True)
    assert client.post("/api/report", json=body, headers=AUTH).json() == {"ok": True}
    assert any("INSERT INTO reports" in s for s in signed_in.sql)
    signed_in.taken["u1"] = 20
    assert client.post("/api/report", json=body, headers=AUTH).status_code == 429


def test_prepare_matches_abstract_to_past_asks(client, signed_in, monkeypatch):
    import db
    import hub

    close = date.today() + timedelta(days=10)
    row = {"docket": "EPA-NEW-1", "title": "New lead proposal", "status": "proposed", "proposed_on": None,
           "final_on": None, "comments_close": close, "fr_url": None}  # fmt: skip
    monkeypatch.setattr(db, "one", lambda sql, *a: row if a[0] == "EPA-NEW-1" else None)
    abstract = "Use a cumulative average replacement rate for all water systems nationwide. Short."
    got = {}

    def fake_get(url, **kw):
        got.update(kw)
        return NS(
            status_code=200,
            json=lambda: {"results": [{"abstract": abstract, "html_url": "https://fr"}]},
        )

    monkeypatch.setattr(hub.httpx, "get", fake_get)
    monkeypatch.setattr(hub, "_FR_CACHE", {})
    p = client.get("/api/prepare/EPA-NEW-1").json()
    assert ("conditions[docket_id]", "EPA-NEW-1") in got["params"]
    assert p["days_left"] == 10 and p["fr_url"] == "https://fr"
    assert p["related"][0]["id"] == "ask:9.7:0" and p["related"][0]["rule_short"] == "TST"
    assert p["tally"]["adopted"] >= 1
    assert client.get("/api/prepare/EPA-NONE").status_code == 404

    def broken(url, **kw):
        raise OSError("offline")

    monkeypatch.setattr(hub.httpx, "get", broken)
    assert hub.fr_doc("EPA-OTHER") == {}  # the page still works without the abstract


def test_calendar_feed(client, monkeypatch):
    import db

    rules = [
        {"docket": "EPA-A", "title": "Lead, copper; and more", "comments_close": date(2026, 3, 1),
         "final_on": date(2026, 12, 31)},
        {"docket": "EPA-B", "title": "Old", "comments_close": date(2010, 1, 1), "final_on": None},
    ]  # fmt: skip
    import platform_api

    made_up = {r["docket"] for r in platform_api.catalog() if r.get("demo_close")}
    no_db = client.get("/calendar.ics").text  # without a database: only the catalog's real dates
    assert not any(d in no_db for d in made_up)
    monkeypatch.setattr(db, "enabled", lambda: True)
    monkeypatch.setattr(db, "rules", lambda: rules)
    r = client.get("/calendar.ics")
    assert r.headers["content-type"].startswith("text/calendar")
    lines = r.text.split("\r\n")
    assert lines.count("BEGIN:VEVENT") == 2  # the pre-2019 deadline is left out
    assert "DTSTART;VALUE=DATE:20260301" in lines and "DTEND;VALUE=DATE:20270101" in lines
    assert "SUMMARY:Comments close: Lead\\, copper\\; and more" in lines
    assert "URL:http://testserver/prepare/EPA-A" in lines


def test_inbox_metrics_events_and_org_follows(client, signed_in, monkeypatch):
    import db

    rows = [{"id": 1, "read_at": None}, {"id": 2, "read_at": "2026-01-01"}]
    monkeypatch.setattr(
        db,
        "q",
        lambda sql, *a: signed_in.sql.append(sql) or (rows if "FROM notifications" in sql else []),
    )
    assert client.get("/api/notifications", headers=AUTH).json()["unread"] == 1
    assert client.post("/api/notifications/read", headers=AUTH).json() == {"ok": True}
    assert client.post("/api/follow-org", json={"slug": "nobody"}, headers=AUTH).status_code == 404
    assert client.post("/api/follow-org", json={"slug": AWWA}, headers=AUTH).json() == {
        "org_follows": []
    }
    client.post("/api/follow-org", json={"slug": AWWA, "on": False}, headers=AUTH)
    assert any("DELETE FROM org_follows" in s for s in signed_in.sql)
    r = client.post("/api/e", json={"name": "view:rule", "props": {"k": 1}}, headers=AUTH)
    assert r.status_code == 204 and any("INSERT INTO events" in s for s in signed_in.sql)
    m = client.get("/api/metrics", params={"days": 999}, headers=AUTH).json()
    assert m["days"] == 90 and len(m["funnel"]) == 8
    signed_in.user["email"] = "someone@example.test"
    assert client.get("/api/metrics", headers=AUTH).status_code == 403
