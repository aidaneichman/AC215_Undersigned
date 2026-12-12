"""The response workspace: assignments by section and issue, statuses, the deadline, the queue, the
evidence for one issue, saved responses and staff edits.

Runs on the in-memory store, and also on a real Postgres when TEST_DATABASE_URL is set."""

from __future__ import annotations

import os
import shutil

import fakedata
import fakegraph
import pandas as pd
import pytest

import analysis as A
import config

D = fakegraph.DOCKET
URL = f"/api/workspace/{D}"
ANA, BEN, CY, OUT = ({"X-Dev-User": n} for n in ("Ana", "Ben", "Cy", "Dee"))
S84, S85 = fakegraph.S84, fakegraph.S85
YEARS, LINES, NOTICES = "I1", "I4", "I6"  # issues are named by their lowest claim


def build(tmp):
    out = config.DATA_ROOT / "analysis" / D
    fakegraph.build_bundle(tmp, out, config.DATA_ROOT / "outcomes" / fakedata.MAIN)
    # the letters' text, with every quote in it except L7's
    said = {c[1]: [x[3] for x in fakegraph.CLAIMS if x[1] == c[1]] for c in fakegraph.CLAIMS}
    said["L7"] = ["Translate notices into French"]
    text = pd.DataFrame([{"passage_id": f"{lid}:p000", "letter_id": lid, "text": "Dear EPA.\n" + " ".join(f"We ask:\n {a}." for a in asks)}
                         for lid, asks in said.items()])  # fmt: skip
    (config.DATA_ROOT / "passages" / D).mkdir(parents=True, exist_ok=True)
    text.to_parquet(config.DATA_ROOT / "passages" / D / "passages.parquet")
    return out


@pytest.fixture(scope="module", autouse=True)
def bundle(tmp_path_factory):
    out = build(tmp_path_factory.mktemp("graph"))
    yield out
    shutil.rmtree(out.parent)
    shutil.rmtree(config.DATA_ROOT / "passages")


@pytest.fixture(params=["memory", "postgres"], autouse=True)
def storage(request, monkeypatch):
    import db
    import platform_api
    import teams

    if request.param == "memory":
        monkeypatch.setattr(platform_api, "_M", {})
        yield request.param
        return
    url = os.environ.get("TEST_DATABASE_URL")
    if not url:
        pytest.skip("TEST_DATABASE_URL is not set")
    monkeypatch.setattr(config, "DATABASE_URL", url)
    teams.migrate()
    platform_api.migrate()
    db.q("TRUNCATE platform_items, teams, team_members, team_invites, team_status, team_feed CASCADE")
    yield request.param
    db.close()


@pytest.fixture
def team(client):
    """Ana and Ben on one team, Cy on another, Dee on none."""
    client.post("/api/team", json={"name": "Office of Water"}, headers=ANA)
    tok = client.post("/api/team/invite", json={}, headers=ANA).json()["token"]
    client.post("/api/team/join", json={"token": tok}, headers=BEN)
    client.post("/api/team", json={"name": "Someone else"}, headers=CY)
    return client


def put(c, path, who=ANA, ok=200, **body):
    r = c.put(URL + path, json=body, headers=who)
    assert r.status_code == ok, r.text
    return r.json()


def get(c, path="", who=ANA, ok=200):
    r = c.get(URL + path, headers=who)
    assert r.status_code == ok, r.text
    return r.json()


def section(plan, ref):
    return next(s for s in plan["sections"] if s["section_ref"] == ref)


# ------------------------------------------------------------------ assignments and the deadline
def test_signed_out_and_teamless_callers_are_refused(team, server):
    """Every workspace route, so a new one cannot be added without the check."""
    import workspace_api

    seen = 0
    for route in workspace_api.router.routes:
        path = route.path.replace("{key}", D).replace("{issue_id}", YEARS).replace("{eid}", "e1")
        for method in route.methods:
            assert team.request(method, path, json={}).status_code == 401, (method, path)
            assert team.request(method, path, json={}, headers=OUT).status_code == 403, (method, path)
            seen += 1
    assert seen >= 5
    put(team, "/issues", who=OUT, ok=403, issue_ids=[YEARS], status="final")
    put(team, "/deadline", who=OUT, ok=403, date="2026-12-15")


def test_section_assignment_covers_its_issues(team):
    p = put(team, "/section", section_ref=S84, assignee="dev:ben")
    assert section(p, S84)["assignee"] == {"id": "dev:ben", "name": "Ben", "left": False}
    assert section(p, S84)["progress"] == {"unassigned": 0, "drafting": 2, "in review": 0, "final": 0}
    assert section(p, S85)["assignee"] is None and p["progress"]["unassigned"] == 1
    # an issue given to someone else leaves the section's owner, and can be handed back
    r = put(team, "/issues", issue_ids=[YEARS], assignee="dev:ana", status="in review")["items"][0]
    assert (r["assignee"]["name"], r["status"], r["by_section"]) == ("Ana", "in review", False)
    r = put(team, "/issues", issue_ids=[YEARS], assignee="")["items"][0]
    assert (r["assignee"]["name"], r["status"], r["by_section"]) == ("Ben", "in review", True)
    feed = team.get("/api/team", headers=BEN).json()["feed"]
    assert any(f["item"]["label"] == "gave § 141.84 on TST to Ben" for f in feed)
    p = put(team, "/section", section_ref=S84, assignee=None)
    assert p["progress"]["unassigned"] == 3


def test_status_changes(team):
    r = put(team, "/issues", issue_ids=[NOTICES], status="drafting")["items"][0]
    assert r["assignee"]["name"] == "Ana"  # starting an unassigned issue takes it
    r = put(team, "/issues", issue_ids=[NOTICES], status="unassigned")["items"][0]
    assert r["assignee"] is None and r["status"] == "unassigned"
    put(team, "/issues", ok=400, issue_ids=[NOTICES], status="done")
    put(team, "/issues", ok=400, issue_ids=[], status="final")
    put(team, "/issues", ok=404, issue_ids=["I999"], status="final")
    put(team, "/issues", ok=400, issue_ids=[NOTICES], assignee="dev:cy")  # Cy is on another team
    put(team, "/section", ok=400, section_ref=S84, assignee="dev:cy")
    put(team, "/section", ok=404, section_ref="PART 1/§ 1", assignee="dev:ben")


def test_deadline(team):
    assert get(team)["deadline"] is None
    assert put(team, "/deadline", date="2026-12-15")["deadline"] == {"date": "2026-12-15", "by": "Ana"}
    assert get(team, who=BEN)["deadline"]["date"] == "2026-12-15"
    put(team, "/deadline", ok=400, date="next week")
    assert put(team, "/deadline", date=None)["deadline"] is None


def test_another_team_sees_none_of_it(team):
    put(team, "/section", section_ref=S84, assignee="dev:ben")
    put(team, "/issues", issue_ids=[NOTICES], status="final")
    put(team, "/deadline", date="2026-12-15")
    p = get(team, who=CY)
    assert p["deadline"] is None and p["progress"]["unassigned"] == 3
    assert [m["name"] for m in p["members"]] == ["Cy"]
    put(team, "/issues", who=CY, issue_ids=[NOTICES], status="drafting")
    assert get(team)["progress"]["final"] == 1


def test_rules_list_and_short_names(team):
    r = team.get("/api/workspace", headers=ANA).json()["rules"][0]
    assert (r["docket"], r["key"]) == (D, "TST") and sum(r["progress"].values()) == 3
    assert team.get("/api/workspace/tst", headers=ANA).status_code == 200
    assert team.get("/api/workspace/NOPE", headers=ANA).status_code == 404


def test_someone_who_left_the_team(team):
    put(team, "/issues", issue_ids=[YEARS], assignee="dev:ben", status="in review")
    team.post("/api/team/leave", headers=BEN)
    import workspace_api as W

    t = {"id": get(team)["team"]["id"]}
    assert W.Work(t, D).of(YEARS, S84)["assignee"] == {"id": "dev:ben", "name": "Ben", "left": True}


def test_rows_saved_before_a_rebuild_merged_two_issues(team, monkeypatch):
    """Both rows stay. The merged issue takes the least advanced status until someone sets it."""
    put(team, "/issues", issue_ids=[YEARS], assignee="dev:ana", status="final")
    put(team, "/issues", issue_ids=[NOTICES], assignee="dev:ben", status="drafting")
    real = A.resolve_issue
    with monkeypatch.context() as m:
        m.setattr(A, "resolve_issue", lambda d, i: YEARS if i == NOTICES else real(d, i))
        r = put(team, "/issues", issue_ids=[YEARS], assignee="dev:ana")["items"][0]
        assert (r["status"], r["assignee"]["name"]) == ("drafting", "Ana")
        assert put(team, "/issues", issue_ids=[NOTICES], status="final")["items"][0]["status"] == "final"
    import workspace_api as W

    t = {"id": get(team)["team"]["id"]}
    assert W.Work(t, D).of(NOTICES, S85)["assignee"]["name"] == "Ben"  # split again: the old row is intact


# ------------------------------------------------------------------ the queue
def ids(r):
    return [i["issue_id"] for i in r["items"]]


def test_queue_ranks_by_backers_with_status_and_assignee(team):
    put(team, "/issues", issue_ids=[LINES], assignee="dev:ben", status="in review")
    r = get(team, "/queue")
    assert ids(r) == [YEARS, LINES, NOTICES] and [i["rank"] for i in r["items"]] == [1, 2, 3]
    assert [i["backers"] for i in r["items"]] == [2, 2, 1]
    assert [(i["status"], i["assignee"] and i["assignee"]["name"]) for i in r["items"]] == [
        ("unassigned", None), ("in review", "Ben"), ("unassigned", None)]  # fmt: skip
    assert r["counts"] == {"unassigned": 2, "drafting": 0, "in review": 1, "final": 0}


def test_queue_sorts_filters_and_pages(team):
    put(team, "/issues", issue_ids=[NOTICES], status="final")
    assert ids(get(team, "/queue?sort=status")) == [YEARS, LINES, NOTICES]
    assert ids(get(team, "/queue?sort=status&reverse=true")) == [NOTICES, YEARS, LINES]
    assert ids(get(team, "/queue?sort=assignee")) == [NOTICES, YEARS, LINES]
    assert ids(get(team, "/queue?sort=section&reverse=true")) == [NOTICES, YEARS, LINES]
    assert ids(get(team, "/queue?sort=copies")) == [LINES, YEARS, NOTICES]
    assert ids(get(team, "/queue?sort=backers&reverse=true"))[0] == NOTICES
    assert ids(get(team, "/queue?assignee=me")) == [NOTICES]
    assert ids(get(team, "/queue?assignee=none")) == [YEARS, LINES]
    assert ids(get(team, "/queue?status=final")) == [NOTICES]
    assert ids(get(team, "/queue?q=SPANISH")) == [NOTICES]
    assert ids(get(team, "/queue?q=(")) == []
    r = get(team, "/queue?limit=1&offset=1")
    assert ids(r) == [LINES] and r["total"] == 3 and r["items"][0]["rank"] == 2
    get(team, "/queue?sort=luck", ok=400)


def test_queue_under_one_item(team):
    assert ids(get(team, "/queue?kind=section&id=141.85")) == [NOTICES]
    assert set(ids(get(team, "/queue?kind=type&id=individual"))) == {YEARS, LINES}
    theme = A.load(D).issues.set_index("issue_id")["theme_id"][NOTICES]
    assert NOTICES in ids(get(team, f"/queue?kind=theme&id={theme}"))
    org = next(o["org_key"] for o in A.organizations(D) if o["name"] == "Denver Water")
    assert set(ids(get(team, f"/queue?kind=organization&id={org}"))) == {YEARS, LINES}
    get(team, "/queue?kind=campaign&id=K1", ok=400)


# ------------------------------------------------------------------ one issue: evidence and the response
def one(c, iid, who=ANA, ok=200):
    return get(c, f"/issue/{iid}", who, ok)


def test_quotes_are_checked_against_the_letters(team):
    r = one(team, YEARS)
    assert all(q["checked"] for q in r["quotes"]) and r["quotes_failed"] == 0
    assert [q["side"] for q in r["quotes"]] == ["for", "for", "against"]  # both sides, backers first
    r = one(team, NOTICES)  # its letter says something else: the quote is not shown as one
    assert r["quotes"] == [] and r["quotes_failed"] == 1 and r["claims"] == 1


def test_quote_check():
    import workspace_api as W

    ok = lambda q, p="L1:p000": W.quote_check(D, p, q)
    assert ok("We ask: Allow twenty years for small systems.")  # the letter has a line break there
    assert not ok("We ask: allow twenty years for small systems.")
    assert not ok("") and not ok("We ask", "gone")
    assert W.quote_check("NO-RULE", "L1:p000", "We ask") is None


def test_every_comment_id_and_what_was_offered(team):
    r = one(team, LINES)
    groups = {tuple(x["ids"]) for x in r["letters"]["items"]}
    assert groups == {("L4", "L5", "L6"), ("L1",)}  # every copy of the campaign is listed
    assert r["letters"]["letters"] == 4 and r["letters"]["independent"] == 2
    assert [(o["kind"], len(o["items"])) for o in r["offers"]] == [("cost", 1)]  # the campaign's copies offer it once
    assert len(r["quotes"]) == 2


def test_precedent_comes_from_other_rules_only(team, monkeypatch):
    import workspace_api as W

    monkeypatch.setattr(W, "PRECEDENT_FLOOR", -1)
    r = one(team, YEARS)
    assert r["precedent"] and all(p["rule"] != "TST" for p in r["precedent"])
    p = r["precedent"][0]
    assert p["verdict"] and p["ask"] and p["href"].startswith(f"/ask/{p['rule']}-")
    monkeypatch.setattr(W, "PRECEDENT_FLOOR", 2)
    assert one(team, YEARS)["precedent"] == []


def test_representative_quotes_mix_commenters():
    import workspace_api as W

    c = lambda i, kind, unit, copies=1, side="for", checked=True: {
        "claim_id": f"C{i}", "side": side, "type": kind, "unit": unit, "copies": copies, "checked": checked, "evidence_type": [], "quote": "x" * 200}
    got = W.representative([c(1, "individual", "a"), c(2, "individual", "b"), c(3, "individual", "K", 50), c(4, "individual", "K", 50),
                            c(5, "state", "d"), c(6, "utility", "e", side="against"), c(7, "state", "f", checked=False)], 4)  # fmt: skip
    assert [x["claim_id"] for x in got] == ["C3", "C5", "C1", "C6"]


def test_response_is_saved_and_never_overwritten_blindly(team):
    assert one(team, YEARS)["response"]["version"] == 0
    r = put(team, f"/issue/{YEARS}/response", body="EPA agrees.", option="adopt", version=0)
    assert r["response"]["version"] == 1 and r["response"]["by"] == "Ana"
    assert (r["work"]["status"], r["work"]["assignee"]["name"]) == ("drafting", "Ana")  # writing takes the issue
    r = put(team, f"/issue/{YEARS}/response", who=BEN, body="EPA agrees in part.", option="partly_adopt", version=1)
    assert r["response"]["version"] == 2 and r["work"]["assignee"]["name"] == "Ana"
    for stale in (0, 1):
        r = put(team, f"/issue/{YEARS}/response", ok=409, body="Mine", version=stale)
        assert r["detail"]["saved"]["body"] == "EPA agrees in part." and "Ben" in r["detail"]["message"]
    assert one(team, YEARS)["response"]["option"] == "partly_adopt"
    assert next(i for i in get(team, "/queue")["items"] if i["issue_id"] == YEARS)["has_response"]
    put(team, f"/issue/{YEARS}/response", ok=400, body="x", option="maybe", version=2)
    put(team, f"/issue/{YEARS}/response", ok=400, body="x" * 100_001, version=2)
    put(team, "/issue/I999/response", ok=404, body="x")


def test_another_team_cannot_read_or_overwrite_a_response(team):
    put(team, f"/issue/{YEARS}/response", body="Ours", version=0)
    assert one(team, YEARS, who=CY)["response"]["body"] == ""
    assert put(team, f"/issue/{YEARS}/response", who=CY, body="Theirs", version=0)["response"]["version"] == 1
    assert one(team, YEARS)["response"]["body"] == "Ours"


def test_drafts_of_merged_issues_are_both_kept(team, monkeypatch):
    put(team, f"/issue/{YEARS}/response", body="On years", version=0)
    put(team, f"/issue/{NOTICES}/response", body="On notices", version=0)
    real = A.resolve_issue
    monkeypatch.setattr(A, "resolve_issue", lambda d, i: YEARS if i == NOTICES else real(d, i))
    r = one(team, YEARS)
    assert r["response"]["body"] == "On years" and [o["body"] for o in r["others"]] == ["On notices"]
    r = put(team, f"/issue/{YEARS}/response", body="On years. On notices", version=1, covers=[NOTICES])
    assert r["others"] == []
    monkeypatch.setattr(A, "resolve_issue", real)
    assert one(team, NOTICES)["response"]["body"] == "On notices"  # split again: the first draft is still there


def test_a_merged_issue_shows_the_only_draft_there_is(team, monkeypatch):
    put(team, f"/issue/{NOTICES}/response", body="On notices", version=0)
    real = A.resolve_issue
    monkeypatch.setattr(A, "resolve_issue", lambda d, i: YEARS if i == NOTICES else real(d, i))
    r = one(team, YEARS)
    assert (r["response"]["body"], r["response"]["version"]) == ("On notices", 0)
    r = put(team, f"/issue/{YEARS}/response", body="On notices, longer", version=0)
    assert r["response"]["version"] == 1 and r["others"] == []
