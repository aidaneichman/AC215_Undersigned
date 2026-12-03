"""The pages behind a rule: the ask page and grid, the organization report and inbox, the joint
draft, and a person's or team's own work (watchlist, comments, assignments).

Everything runs on the two rules in fakedata. `rule_files` adds what the later pipeline steps write
for TEST-0001: four passages that cite sections, one form-letter campaign of three letters, the
letters themselves, and the section linker's answer for one excerpt.
"""

from __future__ import annotations

import csv
import io
import json
import shutil
from datetime import date, timedelta

import fakedata
import pandas as pd
import pytest

import asks_api
import config
import hub
import platform_api
import report_api

ANA = {"X-Dev-User": "Ana"}
BEN = {"X-Dev-User": "Ben"}
MAIN = fakedata.MAIN
CLOSES = date.today() + timedelta(days=5)
OPEN = "TST-2026-0002"

SNAPSHOT = {
    "fetched_on": "2026-11-30",
    "built": {
        MAIN: [
            {"type": "Proposed Rule", "publication_date": "2023-12-06", "comments_close_on": "2024-02-05",
             "title": "Lead Rule Improvements", "citation": "88 FR 1", "html_url": "https://example.test/p"},
            {"type": "Proposed Rule", "publication_date": "2023-12-20", "comments_close_on": "2030-01-01",
             "title": "Notice of public meeting", "citation": "88 FR 2", "html_url": "https://example.test/m"},
            {"type": "Rule", "publication_date": "2024-10-30", "comments_close_on": None,
             "title": "Lead Rule Improvements", "citation": "89 FR 1", "html_url": "https://example.test/f"},
        ]
    },
    "rules": [
        {"docket": OPEN, "title": "Revisions to the lead service line inventory",
         "proposed_on": str(date.today() - timedelta(days=30)), "final_on": None,
         "comments_close": str(CLOSES), "abstract": "How systems report lines.", "fr_url": None},
    ],
}  # fmt: skip

EXCERPT = "Please use a cumulative average replacement rate, as 40 CFR 141.84 should allow."
LETTER = f"We serve a large city. {EXCERPT} It would save our crews time."


def _clear():
    for f in (asks_api._index, asks_api._linker, asks_api._letters, asks_api._find_index,
              platform_api._sections, platform_api._passages, platform_api._campaigns):  # fmt: skip
        f.cache_clear()


@pytest.fixture(autouse=True)
def _platform(monkeypatch):
    """Fixed Federal Register rows, and an empty platform store."""
    monkeypatch.setattr(platform_api, "_fr_snapshot", lambda: SNAPSHOT)
    saved = {k: dict(v) for k, v in platform_api._M.items()}
    platform_api._M.clear()
    _clear()
    yield
    platform_api._M.clear()
    platform_api._M.update(saved)
    _clear()


@pytest.fixture
def excerpts(server, monkeypatch):
    """Denver Water's own words on ask 9.7:0, as the organization records carry them."""
    entry = {"ask": "ask:9.7:0", "side": "for", "record_id": "L1", "excerpt": EXCERPT}
    monkeypatch.setitem(hub._S(MAIN).details["org:0"], "entries", [entry])


@pytest.fixture
def rule_files(excerpts):
    root = config.DATA_ROOT
    dirs = {k: root / k / MAIN for k in ("passages", "campaigns", "letters")}
    for d in dirs.values():
        d.mkdir(parents=True)
    link = lambda p, letter, sec, raw: {"passage_id": p, "letter_id": letter, "section_ref": sec,
                                        "citation_raw": raw, "source": "regex"}  # fmt: skip
    pd.DataFrame([
        link("p1", "L1", "PART 141/§ 141.84", "40 CFR 141.84"),
        link("p1", "L1", "PART 141/§ 141.84", "§ 141.84"),
        link("p2", "L2", "PART 141/§ 141.84", "141.84(d)"),
        link("p3", "L2", "PART 141/§ 141.9", "141.9"),
        link("p4", "L3", None, "141.999"),
    ]).to_parquet(dirs["passages"] / "links.parquet")  # fmt: skip
    pd.DataFrame({"passage_id": ["p1", "p2", "p3", "p4"], "n_words": [12, 200, 3, 3],
                  "text": [EXCERPT, "word " * 200, "Third passage.", "Fourth."]}
                 ).to_parquet(dirs["passages"] / "passages.parquet")  # fmt: skip
    (dirs["passages"] / "summary.json").write_text(
        json.dumps({"links_resolved": 4, "letters_read": 3})
    )
    pd.DataFrame({"letter_id": ["L1", "L2", "L3"], "text": [LETTER, "Form letter.", "Form letter."],
                  "receive_date": pd.to_datetime(["2024-01-05", "2024-01-09", "2024-01-07"])}
                 ).to_parquet(dirs["letters"] / "letters.parquet")  # fmt: skip
    pd.DataFrame({"campaign_id": ["c1"], "n_letters": [3], "representative_letter_id": ["L2"]}
                 ).to_parquet(dirs["campaigns"] / "campaigns.parquet")  # fmt: skip
    pd.DataFrame({"representative_letter_id": ["L2"], "text": ["Form letter."]}
                 ).to_parquet(dirs["campaigns"] / "representatives.parquet")  # fmt: skip
    pd.DataFrame({"letter_id": ["L1", "L2", "L3"], "campaign_id": ["c1", "c1", "c1"],
                  "similarity": [0.8, None, 0.9]}
                 ).to_parquet(dirs["campaigns"] / "assignments.parquet")  # fmt: skip
    (dirs["campaigns"] / "summary.json").write_text(
        json.dumps({"letters": 10, "letters_grouped": 3, "groups": 1})
    )
    linker = root / "outcomes" / MAIN / "linker.json"
    linker.write_text(json.dumps({
        "model": {"run": "test-run", "margin_cutoff": 0.05, "test_acc@1": [0.6]}, "sections": 2,
        "excerpts": {asks_api._ekey(EXCERPT): {
            "org": "org:0", "asks": ["ask:9.7:0"], "margin": 0.2, "top": [["141.84", 0.7], ["141.85", 0.5]],
            "cited": [{"sec": "141.84", "raw": "40 CFR 141.84"}]}},
    }))  # fmt: skip
    _clear()
    yield
    for d in dirs.values():
        shutil.rmtree(d)
    linker.unlink()


def rows_of(response) -> list[dict]:
    assert response.headers["content-type"].startswith("text/csv")
    return list(csv.DictReader(io.StringIO(response.text)))


# ------------------------------------------------------------------ the ask page and the rule grid
def test_grid_lists_every_ask_with_its_section_and_outcome(client):
    d = client.get("/api/grid/tst").json()
    rows = {r["id"]: r for r in d["rows"]}
    assert list(rows) == ["TST-9.7-0", "TST-9.7-1", "TST-9.7-2"]
    assert d["changed"] == 1  # only 9.7:0 was adopted and has a change summary
    assert rows["TST-9.7-0"]["backers"] == 2 and rows["TST-9.7-0"]["sec"] == "141.84"
    assert rows["TST-9.7-1"]["tstate"] == "none"
    assert d["linked"] == {"model": None, "sections": {}}  # the linker has not run
    assert client.get("/api/grid/NOPE").status_code == 404


def test_ask_page_shows_backers_answer_and_the_text_change(client):
    a = client.get("/api/asks/TST-9.7-0").json()
    assert a["verdict"] == "adopted" and a["tstate"] == "changed"
    assert a["backers"]["n"] == 2 and a["backers"]["named"][0]["name"] == "Denver Water"
    assert a["answer"]["quote"] == "The EPA has adopted the cumulative average approach."
    assert a["answer"]["page"] == 12
    assert a["final"]["state"] == "changed" and a["final"]["edits"][0]["marker"] == "(d)"
    assert {s["id"] for s in a["similar"]} == {"TST-9.7-1", "TST-9.7-2"}
    assert a["asked"]["kind"] == "ask"  # no excerpt is tied to it without the organization records
    declined = client.get("/api/asks/TST-9.7-1").json()
    assert declined["final"]["state"] == "unchanged" and declined["backers"]["opposed"] == 1


@pytest.mark.parametrize("pid", ["nonsense", "TST-9.7-99", "NOPE-9.7-0"])
def test_unknown_asks_are_404(client, pid):
    assert client.get(f"/api/asks/{pid}").status_code == 404


def test_ask_page_quotes_the_letter_and_the_linker(client, rule_files):
    a = client.get("/api/asks/TST-9.7-0").json()["asked"]
    assert a["kind"] == "context" and a["text"] == EXCERPT
    assert a["before"] == "We serve a large city. " and a["after"].startswith(" It would save")
    assert a["date"] == "2024-01-05" and a["org"] == "Denver Water"
    assert a["link"]["cited"][0]["raw"] == "40 CFR 141.84"
    model = a["link"]["model"]
    assert model["sec"] == "141.84" and model["sure"] and model["agrees"]
    grid = client.get("/api/grid/TST").json()
    assert grid["linked"]["sections"]["141.84"]["n"] == 1
    assert grid["has_campaigns"] and grid["rows"][0]["campaign"] == 3


def test_confirm_flag_and_clear_a_link(client):
    url = "/api/asks/TST-9.7-0/verify"
    assert client.post(url, json={"action": "confirm"}).status_code == 401
    assert client.post(url, json={"action": "confirm"}, headers=ANA).json()["confirm"] == 1
    flagged = client.post(url, json={"action": "flag", "reason": "Wrong page"}, headers=BEN).json()
    assert (flagged["confirm"], flagged["flag"], flagged["mine"]) == (1, 1, "flag")
    # a second answer from the same person replaces the first
    assert client.post(url, json={"action": "flag"}, headers=ANA).json()["confirm"] == 0
    assert client.get("/api/asks/TST-9.7-0", headers=ANA).json()["verify"]["mine"] == "flag"
    assert client.post(url, json={"action": "clear"}, headers=ANA).json()["flag"] == 1
    assert client.post(url, json={"action": "maybe"}, headers=ANA).status_code == 400
    missing = client.post("/api/asks/TST-9.7-9/verify", json={"action": "flag"}, headers=ANA)
    assert missing.status_code == 404


def test_watching_an_ask_toggles(client):
    url = "/api/asks/TST-9.7-1/watch"
    assert client.post(url, headers=ANA).json() == {"watching": True}
    assert client.get("/api/asks/TST-9.7-1", headers=ANA).json()["watching"] is True
    assert client.get("/api/asks/TST-9.7-1", headers=BEN).json()["watching"] is False
    assert client.post(url, headers=ANA).json() == {"watching": False}
    assert client.post("/api/asks/TST-9.7-9/watch", headers=ANA).status_code == 404


def test_saved_views_belong_to_one_person(client):
    body = {"name": " Declined ", "key": "tst", "qs": "?verdict=declined"}
    v = client.post("/api/views", json=body, headers=ANA).json()
    assert v["views"][0]["name"] == "Declined"
    assert v["views"][0]["href"] == f"/rules/TST?verdict=declined&view={v['id']}"
    assert client.post("/api/views", json={**body, "name": " "}, headers=ANA).status_code == 400
    assert client.delete(f"/api/views/{v['id']}", headers=BEN).status_code == 404
    assert client.get("/api/chrome", headers=ANA).json()["views"][0]["id"] == v["id"]
    assert client.delete(f"/api/views/{v['id']}", headers=ANA).json() == {"views": []}


def test_jump_finds_rules_sections_organizations_and_asks(client):
    groups = lambda q: {
        g["kind"]: g for g in client.get("/api/jump", params={"q": q}).json()["groups"]
    }
    assert groups("141.84")["section"]["items"][0]["href"] == "/rules/TST?sec=141.84"
    assert groups("denver")["org"]["items"][0]["label"] == "Denver Water"
    assert groups("cumulative average")["ask"]["items"][0]["href"] == "/ask/TST-9.7-0"
    assert groups("improvements")["rule"]["total"] == 1
    assert groups("") == {} and groups("zebra") == {}


# ------------------------------------------------------------------ one rule: overview, sections, campaigns
def test_rule_overview_counts_and_documents(client, rule_files):
    d = client.get("/api/rule/TST", headers=ANA).json()
    assert d["stats"]["chapters"] == [
        {"chapter": "9", "label": "Service line replacement", "asks": 3, "moved": 2, "changed": 1}
    ]
    assert (
        d["rule"]["comments_close"] == "2024-02-05"
    )  # the public meeting notice is not the deadline
    assert d["rule"]["final_on"] == "2024-10-30" and len(d["documents"]) == 3
    assert d["sections"] == {"sections": 2, "links": 4, "letters": 3}
    assert d["campaigns"]["groups"] == 1 and d["me"]["watching"] is False
    assert client.get("/api/rule/NOPE").status_code == 404


def test_ring_scales_the_map_to_one(client):
    d = client.get("/api/rule/TST/ring").json()
    assert d["asks"] == 3 and max(x * x + y * y for x, y, *_ in d["dots"]) == pytest.approx(
        1, abs=1e-3
    )
    assert client.get("/api/rule/OLD/ring").status_code == 404  # that graph has no layout
    assert client.get(f"/api/rule/{OPEN}/ring").status_code == 404  # not built


def test_sections_and_their_passages(client, rule_files):
    d = client.get("/api/rule/TST/sections").json()
    assert [s["num"] for s in d["sections"]] == ["141.9", "141.84"]  # by number, not as text
    s = d["sections"][1]
    assert (s["links"], s["passages"], s["letters"]) == (3, 2, 2) and d["unresolved"] == 1
    ref = {"ref": "PART 141/§ 141.84"}
    p = client.get("/api/rule/TST/passages", params=ref).json()
    assert p["total"] == 2 and p["items"][0]["cites"] == ["40 CFR 141.84", "§ 141.84"]
    assert p["items"][1]["text"].endswith("…")  # long passages are cut
    page = client.get("/api/rule/TST/passages", params={**ref, "offset": 1, "limit": 1}).json()
    assert [x["passage_id"] for x in page["items"]] == ["p2"]


def test_campaigns_and_one_campaign(client, rule_files):
    c = client.get("/api/rule/TST/campaigns").json()["campaigns"][0]
    assert (c["n_letters"], c["first"], c["last"]) == (3, "2024-01-05", "2024-01-09")
    assert c["similarity"] == 0.85 and c["sections"][0]["label"] == "§ 141.84"
    one = client.get("/api/rule/TST/campaigns/c1").json()
    assert one["text"] == "Form letter." and one["truncated"] is False
    assert [x["id"] for x in one["letters"]] == ["L3", "L1", "L2"]  # closest to the form first
    assert client.get("/api/rule/TST/campaigns/nope").status_code == 404


def test_pages_that_are_not_built_say_so(client):
    for path in ("sections", "campaigns", "passages?ref=x"):
        r = client.get(f"/api/rule/TST/{path}")
        assert r.status_code == 404 and "not built" in r.json()["detail"]


def test_csv_exports(client, rule_files):
    asks = rows_of(client.get("/api/export/TST/asks.csv"))
    assert [a["epa_verdict"] for a in asks] == ["adopted", "declined", "partly_adopted"]
    assert asks[0]["response_page"] == "12" and asks[0]["changed_final_rule"] == "yes"
    assert rows_of(client.get("/api/export/TST/sections.csv"))[1]["citing_letters"] == "2"
    assert rows_of(client.get("/api/export/TST/campaigns.csv"))[0]["letters"] == "3"
    assert client.get(f"/api/export/{OPEN}/asks.csv").status_code == 404
    listed = {e["href"] for e in client.get("/api/developers").json()["exports"]}
    assert (
        "/api/export/TST/campaigns.csv" in listed and "/api/export/OLD/campaigns.csv" not in listed
    )


# ------------------------------------------------------------------ organization report and inbox
def test_report_splits_backed_and_opposed(client):
    d = client.get("/api/report/denver-water/rule/TST").json()
    assert [a["id"] for a in d["asks"]] == ["TST-9.7-1", "TST-9.7-0"]  # declined before adopted
    assert (d["counts"]["asked"], d["counts"]["adopted"], d["counts"]["declined"]) == (2, 1, 1)
    assert d["counts"]["changed"] == 1 and d["other_rules"] == ["OLD"]
    kids = client.get("/api/report/unleaded-kids/rule/TST").json()
    assert [a["id"] for a in kids["opposed"]] == ["TST-9.7-1"]
    # an acronym finds the same organization as its full name
    assert client.get("/api/report/tceq/rule/TST").json()["org"]["acronym"] == "TCEQ"
    assert client.get("/api/report/nobody-at-all/rule/TST").status_code == 404


def test_report_csv_has_one_row_per_position(client, excerpts):
    r = client.get("/api/report/denver-water/rule/TST/csv")
    rows = {x["ask_id"]: x for x in rows_of(r)}
    assert "denver-water-tst-outcomes.csv" in r.headers["content-disposition"]
    assert (
        rows["TST-9.7-0"]["outcome"] == "Adopted" and rows["TST-9.7-0"]["your_excerpt"] == EXCERPT
    )
    assert rows["TST-9.7-1"]["position"] == "backed"


def test_organization_lists_its_rules_newest_first(client):
    d = client.get("/api/report/denver-water", headers=ANA).json()
    assert {r["key"] for r in d["rules"]} == {"TST", "OLD"} and d["rules"][0]["key"] == "TST"
    assert d["claimed"] is False
    client.post("/api/org-claim", json={"slug": "denver-water"}, headers=ANA)
    assert client.get("/api/report/denver-water", headers=ANA).json()["claimed"] is True


def test_petition_window_is_45_days():
    p = report_api.petition("2024-10-30", today=date(2024, 12, 14))
    assert p["closes"] == "2024-12-14" and p["open"] and p["days_left"] == 0
    late = report_api.petition("2024-10-30", today=date(2024, 12, 15))
    assert not late["open"] and late["closed_days_ago"] == 1
    assert report_api.petition(None) is None


def test_inbox_collects_outcomes_deadlines_campaigns_and_checks(client, rule_files):
    assert client.get("/api/inbox").json() == {"me": None, "rows": []}
    assert client.get("/api/inbox", headers=ANA).json()["rows"] == []
    for key in ("TST", OPEN):
        client.post("/api/watch", json={"kind": "rule", "key": key}, headers=ANA)
    client.post("/api/org-claim", json={"slug": "denver-water"}, headers=ANA)
    client.post("/api/comments", json={"docket": OPEN, "title": "Ours"}, headers=ANA)
    flag = {"action": "flag", "reason": "Wrong page"}
    client.post("/api/asks/TST-9.7-0/verify", json=flag, headers=BEN)

    d = client.get("/api/inbox", headers=ANA).json()
    rows = {r["kind"]: r for r in d["rows"]}
    assert d["rows"][0]["kind"] == "close"  # a deadline within a week goes first
    assert (
        "close in 5 days" in rows["close"]["text"] and "not submitted yet" in rows["close"]["text"]
    )
    assert "1 of Denver Water's 2 asks adopted" in rows["final"]["text"]
    assert rows["campaign"]["text"] == "A 3-letter campaign on § 141.84 appeared on TST."
    assert rows["flag"]["text"].startswith("Ben flagged the response link on one of your asks")
    assert "Wrong page" in rows["flag"]["sub"] and d["unread"] == 4

    mark = lambda action: client.post(
        "/api/inbox/mark", json={"id": rows["flag"]["id"], "action": action}, headers=ANA
    )
    assert mark("done").json()["read"] is True
    assert client.get("/api/inbox", headers=ANA).json()["unread"] == 3
    assert mark("undone").json() | {"at": 0} == {
        "id": rows["flag"]["id"],
        "read": True,
        "done": False,
        "at": 0,
    }
    assert mark("unread").json()["read"] is False and mark("read").json()["read"] is True
    assert mark("shred").status_code == 400


def test_inbox_for_a_watched_rule_without_an_organization(client):
    client.post("/api/watch", json={"kind": "rule", "key": "TST"}, headers=ANA)
    row = client.get("/api/inbox", headers=ANA).json()["rows"][0]
    assert row["text"] == "EPA finalized TST. 1 of 3 asks changed the rule text."


# ------------------------------------------------------------------ the joint draft
def test_draft_one_ask_per_section_with_evidence(client):
    url = "/api/draft/TST"
    assert [s["num"] for s in client.get(url).json()["outline"]] == ["141.84"]
    assert client.post(f"{url}/asks", json={"sec": "141.84"}).status_code == 401
    assert client.post(f"{url}/asks", json={"sec": "999.1"}, headers=ANA).status_code == 400
    a = client.post(f"{url}/asks", json={"sec": "141.84"}, headers=ANA).json()
    again = client.post(f"{url}/asks", json={"sec": "141.84"}, headers=BEN).json()
    assert again["id"] == a["id"] and len(again["asks"]) == 1
    ask = f"{url}/asks/{a['id']}"
    assert client.patch(ask, json={"text": "Use an average rate."}, headers=ANA).json()["rev"] == 2

    assert client.post(f"{ask}/evidence", json={"text": " "}, headers=ANA).status_code == 400
    client.post(f"{ask}/evidence", json={"text": "41 systems surveyed"}, headers=ANA)
    d = client.post(f"{ask}/evidence", json={"text": "https://example.test/s"}, headers=ANA).json()
    note, link = d["asks"][0]["evidence"]
    assert (note["kind"], link["kind"]) == ("text", "link")
    d = client.delete(f"{ask}/evidence/{note['id']}", headers=ANA).json()
    assert [e["id"] for e in d["asks"][0]["evidence"]] == [link["id"]]

    record = client.get(f"{ask}/record").json()
    assert record["sec"] == "141.84" and record["similar"][0]["id"] == "TST-9.7-0"
    assert {t["what"]: t["done"] for t in record["coach"]["todo"]}["data"] is True
    assert client.delete(ask, headers=BEN).status_code == 403  # only the author can remove it
    assert client.delete(ask, headers=ANA).json()["asks"] == []
    assert client.get(f"{ask}/record").status_code == 404


def test_cosigner_invite_join_and_withdraw(client):
    url = "/api/draft/TST"
    aid = client.post(f"{url}/asks", json={"sec": "141.84"}, headers=ANA).json()["id"]
    inv = client.post(f"{url}/asks/{aid}/invite", headers=ANA).json()
    assert inv["path"] == f"/rule/TST/draft?invite={inv['token']}"
    info = lambda who: client.get(f"/api/draft/invite/{inv['token']}", headers=who).json()
    assert info(BEN)["by"] == "Ana" and info(BEN)["signed"] is False
    assert client.get("/api/draft/invite/bogus").status_code == 404
    assert client.post(f"{url}/join", json={"token": "bogus"}, headers=BEN).status_code == 404
    # the invite is for one rule's draft
    other = client.post("/api/draft/OLD/join", json={"token": inv["token"]}, headers=BEN)
    assert other.status_code == 404
    for _ in range(2):  # accepting twice signs once
        d = client.post(f"{url}/join", json={"token": inv["token"]}, headers=BEN).json()
    assert [s["name"] for s in d["asks"][0]["signers"]] == ["Ana", "Ben"] and d["signers"] == 2
    assert info(BEN)["signed"] is True

    letter = client.get(f"{url}/letter").json()
    assert letter["filename"] == "TST-joint-comments" and letter["signers"] == 2
    assert "**Signed:** Ana, Ben" in letter["md"] and "Signed: Ana, Ben" in letter["txt"]

    assert client.delete(f"{url}/asks/{aid}/sign", headers=ANA).status_code == 400
    assert client.delete(f"{url}/asks/{aid}/sign", headers=BEN).json()["signers"] == 1
    client.delete(f"{url}/asks/{aid}", headers=ANA)
    assert client.get(f"/api/draft/invite/{inv['token']}").status_code == 404


# ------------------------------------------------------------------ watchlist
def test_watchlist_kinds_and_removal(client):
    add = lambda kind, key, **kw: client.post(
        "/api/watch", json={"kind": kind, "key": key, **kw}, headers=ANA
    )
    assert client.get("/api/watch").status_code == 401
    assert add("planet", "x").status_code == 400 and add("topic", " ").status_code == 400
    assert add("rule", "NOPE").status_code == 404
    assert add("rule", "TST", scope="team").status_code == 400  # no team yet
    for kind, key in (
        ("rule", "tst"),
        ("topic", "inventory"),
        ("agency", "EPA"),
        ("org", "denver-water"),
    ):
        add(kind, key)
    mine = {w["kind"]: w for w in client.get("/api/watch", headers=ANA).json()["mine"]}
    assert mine["rule"]["key"] == MAIN and mine["rule"]["label"] == "Lead Rule Improvements"
    assert [m["key"] for m in mine["topic"]["matches"]] == [OPEN]
    assert mine["agency"]["matches_n"] == 3 and mine["org"]["org"]["rules"] == ["OLD", "TST"]
    wid = mine["rule"]["id"]
    client.delete(f"/api/watch/{wid}", headers=BEN)  # someone else's, so nothing happens
    assert client.get("/api/rule/TST", headers=ANA).json()["me"]["watching"] is True
    left = client.delete(f"/api/watch/{wid}", headers=ANA).json()["mine"]
    assert {w["kind"] for w in left} == {"topic", "agency", "org"}


# ------------------------------------------------------------------ my comments
def test_comment_from_draft_to_outcome(client):
    assert client.post("/api/comments", json={"title": "x"}, headers=ANA).status_code == 400
    points = [{"label": "Rate", "done": True}, {"label": "Cost"}, {"label": "  "}]
    body = {"docket": "TST", "title": " Our comment ", "body": "Use an average.", "points": points}
    c = client.post("/api/comments", json=body, headers=ANA).json()
    assert c["title"] == "Our comment" and c["status"] == "draft" and c["words"] == 3
    assert c["points"] == {"done": 1, "total": 2} and c["outcome"] is None
    url = f"/api/comments/{c['id']}"
    assert client.get(url, headers=BEN).status_code == 404
    assert client.put(url, json={"org_slug": "nobody"}, headers=ANA).status_code == 404

    done = {"status": "submitted", "tracking": "abc-123", "org_slug": "denver-water"}
    c = client.put(url, json=done, headers=ANA).json()
    assert c["submitted_on"] == str(date.today()) and c["tracking"] == "abc-123"
    assert c["org"]["name"] == "Denver Water" and c["body"] == "Use an average."
    assert (c["outcome"]["won"], c["outcome"]["lost"], c["outcome"]["share"]) == (1, 1, 0.5)
    only = client.put(url, json={"ask_ids": ["ask:9.7:0"]}, headers=ANA).json()
    assert only["outcome"]["total"] == 1 and only["outcome"]["share"] == 1

    record = client.get("/api/comments", headers=ANA).json()["record"]
    assert (record["submitted"], record["drafts"], record["won"]) == (1, 0, 1)
    assert client.delete(url, headers=BEN).status_code == 404
    assert client.delete(url, headers=ANA).json() == {"ok": True}
    assert client.get("/api/comments", headers=ANA).json()["comments"] == []


def test_claiming_an_organization(client):
    claim = lambda slug, **kw: client.post("/api/org-claim", json={"slug": slug, **kw}, headers=ANA)
    assert claim("nobody").status_code == 404
    assert claim("denver-water").json()["claim"]["name"] == "Denver Water"
    seen = lambda who: client.get("/api/org-claimed/denver-water", headers=who).json()
    assert seen(ANA)["mine"] is True and seen(BEN)["mine"] is False and seen(BEN)["claims"] == 1
    assert claim("denver-water", on=False).json()["claim"] is None


# ------------------------------------------------------------------ the team's work, the home feed and the map
@pytest.fixture
def team(client):
    """Ana owns a team and Ben has joined it."""
    client.post("/api/team", json={"name": "Water Watchers"}, headers=ANA)
    token = client.post("/api/team/invite", json={}, headers=ANA).json()["token"]
    client.post("/api/team/join", json={"token": token}, headers=BEN)


def test_team_work_needs_a_team(client):
    assert client.get("/api/team/workspace", headers=ANA).json()["team"] is None
    assert client.put("/api/team/memo", json={"body": "x"}, headers=ANA).status_code == 400


def test_assignments_memo_and_shared_watchlist(client, team, rule_files):
    post = lambda **kw: client.post("/api/team/assignments", json=kw, headers=ANA)
    assert post(docket="TST").status_code == 400
    post(docket="TST", section="§ 141.9", due="2026-12-20")
    w = post(
        docket="TST", section="§ 141.84", owner_id="dev:ben", due="2026-12-10", status="bogus"
    ).json()
    first, second = w["assignments"]
    assert (first["section"], second["section"]) == ("§ 141.84", "§ 141.9")  # by due date
    assert first["owner"] == "Ben" and first["status"] == "Not started" and first["passages"] == 2
    assert first["href"] == "/rule/TST/sections?ref=141.84"

    url = f"/api/team/assignments/{first['id']}"
    w = client.put(url, json={"status": "Drafting", "due": "2026-12-11"}, headers=BEN).json()
    assert (w["assignments"][0]["status"], w["assignments"][0]["due"]) == ("Drafting", "2026-12-11")
    assert client.put("/api/team/assignments/nope", json={}, headers=BEN).status_code == 404

    client.put("/api/team/memo", json={"body": "Read § 141.84 first."}, headers=BEN)
    client.post("/api/watch", json={"kind": "rule", "key": "TST", "scope": "team"}, headers=ANA)
    client.post("/api/comments", json={"docket": "TST", "title": "First pass"}, headers=BEN)
    w = client.get("/api/team/workspace", params={"docket": "TST"}, headers=ANA).json()
    assert w["memo"]["body"] == "Read § 141.84 first." and w["memo"]["by"] == "Ben"
    assert w["watch"][0]["key"] == MAIN and w["drafts"][0]["by"] == "Ben"
    rule = client.get("/api/rule/TST", headers=BEN).json()["me"]["team"]
    assert rule == {"name": "Water Watchers", "assignments": 2, "watching": True}
    assert client.get("/api/chrome", headers=BEN).json()["watched"][0]["docket"] == MAIN

    outsider = client.delete(url, headers={"X-Dev-User": "Cy"})
    assert outsider.status_code == 400
    assert len(client.delete(url, headers=ANA).json()["assignments"]) == 1


def test_home_feed_orders_deadlines_outcomes_and_assignments(client, team):
    assert client.get("/api/home").status_code == 401
    points = [{"label": "Cost", "done": True}, {"label": "Dates"}]
    client.post(
        "/api/comments", json={"docket": OPEN, "title": "Ours", "points": points}, headers=BEN
    )
    sent = {"docket": "TST", "title": "Sent", "status": "submitted", "org_slug": "denver-water"}
    client.post("/api/comments", json=sent, headers=BEN)
    client.post("/api/comments", json={"docket": OPEN, "status": "submitted"}, headers=BEN)
    client.post("/api/watch", json={"kind": "topic", "key": "inventory"}, headers=BEN)
    work = {"docket": "TST", "section": "§ 141.84", "owner_id": "dev:ben", "due": "2026-12-10"}
    client.post("/api/team/assignments", json=work, headers=ANA)

    d = client.get("/api/home", headers=BEN).json()
    feed = {f["kind"]: f for f in d["feed"]}
    assert [f["kind"] for f in d["feed"]] == [
        "deadline",
        "outcome",
        "new_rule",
        "assignment",
        "waiting",
    ]
    assert feed["deadline"]["title"].startswith("Comments close in 5 days")
    assert feed["deadline"]["body"] == "Your draft has 1 of 2 points written (50%)."
    assert "1 of 2 asks you took a side on went your way" in feed["outcome"]["title"]
    assert feed["assignment"]["body"] == "TST · Not started · due Dec 10, 2026"
    assert d["counts"] == {"watch": 1, "comments": 3, "assignments": 1}
    assert d["deadlines"][0]["days_left"] == 5


def test_map_links_rules_and_shows_teammates(client, team):
    d = client.get("/api/map").json()
    assert {x["subject"] for x in d["links"]} == {"lead"}  # all three rules are about lead
    assert {k for x in d["links"] for k in (x["a"], x["b"])} == {"OLD", "TST", OPEN}
    assert {o["slug"] for o in d["orgs"]} >= {"denver-water"} and d["me"] is None
    client.post("/api/watch", json={"kind": "rule", "key": "TST"}, headers=ANA)
    client.post("/api/watch", json={"kind": "org", "key": "denver-water"}, headers=ANA)
    client.post("/api/comments", json={"docket": OPEN, "title": "Ours"}, headers=ANA)
    sent = {"docket": "TST", "status": "submitted", "org_slug": "denver-water"}
    client.post("/api/comments", json=sent, headers=ANA)
    here = {"page": "map", "label": "§ 141.84", "detail": "sec:141.84", "href": "/rule/TST"}
    client.post("/api/team/beat", json=here, headers=BEN)
    me = client.get("/api/map", headers=ANA).json()["me"]
    assert list(me["follow"]) == ["TST"] and list(me["follow_orgs"]) == ["denver-water"]
    assert me["asks"]["TST"] == {"ask:9.7:0": "won", "ask:9.7:1": "lost"} and list(
        me["drafts"]
    ) == [OPEN]
    assert me["presence"][0] | {"demo": False} == {
        "name": "Ben", "rule": "TST", "node": "sec:141.84", "label": "§ 141.84", "demo": False,
    }  # fmt: skip


@pytest.mark.parametrize(
    ("title", "label"),
    [
        ("Drinking Water Contaminant Candidate List 5 (CCL 5)", "CCL 5"),
        ("Review of the Lead and Copper Rule Revisions (LCRR)", "Review of LCRR"),
        ("Announcement of Final Regulatory Determinations", "Regulatory Determinations 2021"),
        ("National Primary Drinking Water Regulation for Perchlorate", "Perchlorate"),
        ("Use of lead free pipes, fittings, fixtures, solder, and flux", "Lead free pipes, fittings…"),
    ],
)  # fmt: skip
def test_map_labels_are_short(title, label):
    assert platform_api._short_title({"title": title, "final_on": "2021-03-03"}) == label
