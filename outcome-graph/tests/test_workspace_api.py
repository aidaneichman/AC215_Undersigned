"""The response workspace: assignments by section and issue, statuses, the deadline, the queue, the
evidence for one issue, saved responses and staff edits.

Runs on the in-memory store, and also on a real Postgres when TEST_DATABASE_URL is set."""

from __future__ import annotations

import os
import shutil

import fakedata
import fakegraph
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
    return out


@pytest.fixture(scope="module", autouse=True)
def bundle(tmp_path_factory):
    out = build(tmp_path_factory.mktemp("graph"))
    yield out
    shutil.rmtree(out.parent)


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
