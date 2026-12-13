"""The response workspace: assignments by section and issue, statuses, the deadline, the queue, the
evidence for one issue, saved responses and staff edits.

Runs on the in-memory store, and also on a real Postgres when TEST_DATABASE_URL is set."""

from __future__ import annotations

import os
import shutil
from pathlib import Path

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
    import analysis_api
    import db
    import platform_api
    import teams

    if request.param == "memory":
        monkeypatch.setattr(platform_api, "_M", {})
        monkeypatch.setattr(analysis_api, "_M", [])
        yield request.param
        return
    url = os.environ.get("TEST_DATABASE_URL")
    if not url:
        pytest.skip("TEST_DATABASE_URL is not set")
    monkeypatch.setattr(config, "DATABASE_URL", url)
    schema = (Path(db.__file__).parent / "schema.sql").read_text()
    db.q(schema.replace("CREATE EXTENSION IF NOT EXISTS pgcrypto;", ""))  # built in since Postgres 13; small local builds lack it
    teams.migrate()
    platform_api.migrate()
    analysis_api.migrate()
    db.q("TRUNCATE analysis_moves, platform_items, teams, team_members, team_invites, team_status, team_feed CASCADE")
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

    c = lambda i, kind, unit, copies=1, side="for", checked=True, text="": {
        "claim_id": f"C{i}", "side": side, "type": kind, "unit": unit, "copies": copies, "checked": checked, "fit": 1 - i / 100,
        "quote": text or f"Quote {i}"}
    got = W.representative([c(1, "individual", "a"), c(2, "individual", "b"), c(3, "individual", "K", 50), c(4, "individual", "K", 50),
                            c(5, "state", "d"), c(6, "utility", "e", side="against"), c(7, "state", "f", checked=False)], 4)  # fmt: skip
    assert [x["claim_id"] for x in got] == ["C3", "C5", "C1", "C6"]
    got = W.representative([c(1, "state", "a", text="Ban it."), c(2, "state", "b", text="ban it"), c(3, "state", "c", text="Keep it.")])
    assert [x["claim_id"] for x in got] == ["C1", "C3"]  # two letters with the same words are quoted once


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


# ------------------------------------------------------------------ rename, merge and split
def edit(c, who=ANA, ok=200, **body):
    r = c.post(URL + "/edits", json=body, headers=who)
    assert r.status_code == ok, r.text
    return r.json()


def undo(c, eid, who=ANA, ok=200):
    r = c.delete(f"{URL}/edits/{eid}", headers=who)
    assert r.status_code == ok, r.text
    return r.json()


def by_id(c, who=ANA):
    return {i["issue_id"]: i for i in get(c, "/queue", who)["items"]}


def test_merge_issues_everywhere_and_undo(team):
    before = get(team, "/queue")
    put(team, f"/issue/{YEARS}/response", body="On years", version=0)
    put(team, f"/issue/{LINES}/response", who=BEN, body="On lines", version=0)
    e = edit(team, kind="merge_issues", issue=YEARS, issues=[LINES, YEARS], label="Time and money")
    assert e["issue"] == YEARS and e["summary"] == "Merged “Fund replacement of private lines” into “Time and money”"
    q = by_id(team)
    assert set(q) == {YEARS, NOTICES}
    m = q[YEARS]
    # L1 and L2 and the campaign for it, L3 against; six letters counting the campaign's copies
    assert (m["label"], m["backers"], m["opponents"], m["independent"], m["n_letters_incl_copies"]) == ("Time and money", 3, 1, 4, 6)
    assert section(get(team), S84)["n_issues"] == 1
    r = one(team, LINES)  # an old link opens the merged issue, with both drafts
    assert r["issue"]["issue_id"] == YEARS and r["issue"]["n_claims"] == 6 and r["letters"]["letters"] == 6
    assert r["response"]["body"] == "On years" and [o["body"] for o in r["others"]] == ["On lines"]
    assert ids(get(team, "/queue?kind=section&id=141.84")) == [YEARS]
    out = undo(team, e["id"])
    assert out["edits"][0]["undone_by"] == "Ana"
    after = get(team, "/queue")
    assert [(i["issue_id"], i["backers"]) for i in after["items"]] == [(i["issue_id"], i["backers"]) for i in before["items"]]
    assert one(team, LINES)["response"]["body"] == "On lines"


def test_split_an_issue(team):
    r = get(team, f"/issue/{YEARS}/claims")
    assert r["named_by"] == "C1" and {c["claim_id"] for c in r["claims"]} == {"C1", "C2", "C3"}
    put(team, "/issues", issue_ids=[YEARS], assignee="dev:ben", status="in review")
    e = edit(team, kind="split_issue", issue=YEARS, claims=["C3"], label="Keep ten years")
    q = by_id(team)
    assert e["issue"] == "I3" and set(q) == {YEARS, "I3", LINES, NOTICES}
    assert (q["I3"]["label"], q["I3"]["backers"], q["I3"]["opponents"]) == ("Keep ten years", 1, 0)  # its own side now
    assert q["I3"]["ask"] is None and q["I3"]["status"] == "unassigned"
    assert (q[YEARS]["backers"], q[YEARS]["opponents"], q[YEARS]["status"]) == (2, 0, "in review")
    edit(team, ok=400, kind="split_issue", issue=YEARS, claims=["C1"], label="x")  # the claim it is named by stays


def test_edit_requests_are_checked(team):
    edit(team, ok=400, kind="rename_issue", issue=YEARS, label="  ")
    edit(team, ok=404, kind="rename_issue", issue="I999", label="x")
    edit(team, ok=400, kind="delete_issue", issue=YEARS, label="x")
    edit(team, ok=400, kind="merge_issues", issue=YEARS, issues=[YEARS])
    edit(team, ok=400, kind="split_issue", issue=YEARS, claims=["C1", "C2", "C3"], label="x")
    edit(team, ok=400, kind="split_issue", issue=YEARS, claims=["C4"], label="x")
    edit(team, ok=404, kind="rename_theme", theme="T99", label="x")
    edit(team, ok=409, kind="rename_theme", theme="T01", label="x", built_at="2020-01-01")
    assert get(team, "/edits")["edits"] == []


def test_themes(team):
    t = get(team, "/themes")
    theme_of = lambda i: by_id(team)[i]["theme_id"]
    a, c = theme_of(YEARS), theme_of(NOTICES)
    assert a != c and len(t["themes"]) == 3
    edit(team, kind="rename_theme", theme=a, label="Deadlines", built_at=t["built_at"])
    name = lambda tid: next(x for x in get(team, "/themes")["themes"] if x["theme_id"] == tid)
    assert name(a)["name"] == "Deadlines"
    e = edit(team, kind="merge_themes", theme=a, themes=[c, a], label="")
    assert len(get(team, "/themes")["themes"]) == 2
    assert (name(a)["name"], name(a)["n_issues"], name(a)["independent"]) == ("Deadlines", 2, 4)
    assert set(ids(get(team, f"/queue?kind=theme&id={a}"))) == {YEARS, NOTICES}
    edit(team, ok=400, kind="split_theme", issues=[YEARS, NOTICES], label="x")  # the whole theme
    edit(team, kind="split_theme", issues=[NOTICES], label="Languages")
    new = theme_of(NOTICES)
    assert name(new)["name"] == "Languages" and name(a)["n_issues"] == 1
    assert one(team, NOTICES)["issue"]["theme"]["name"] == "Languages"
    undo(team, e["id"])  # an earlier edit can be undone under a later one
    assert name(new)["name"] == "Languages" and name(a)["n_issues"] == 1


def test_edits_belong_to_one_team(team):
    e = edit(team, kind="rename_issue", issue=YEARS, label="Ours")
    assert by_id(team, BEN)[YEARS]["label"] == "Ours"
    assert by_id(team, CY)[YEARS]["label"] != "Ours" and get(team, "/edits", who=CY)["edits"] == []
    undo(team, e["id"], who=CY, ok=404)
    undo(team, e["id"], who=BEN)
    assert by_id(team)[YEARS]["label"] != "Ours"
    assert A.EDITS.get() is None  # nothing leaks out of a request


# ---- the log after a rebuild, on the bundle itself
def rebuilt(b, groups: dict[str, str], themes: dict[str, str] | None = None):
    """The same claims, with claims moved to other issues and themes renumbered, as a rebuild would."""
    from dataclasses import replace

    claims = b.claims.assign(issue_id=[groups.get(c, i) for c, i in zip(b.claims["claim_id"], b.claims["issue_id"], strict=True)])
    issues = b.issues[b.issues["issue_id"].isin(set(claims["issue_id"]))].copy()
    tables = {"claims": claims, "issues": issues}
    if themes:
        issues["theme_id"] = issues["theme_id"].map(themes)
        tables["themes"] = b.themes.assign(theme_id=b.themes["theme_id"].map(themes))
    return replace(b, **tables)


def test_edits_survive_renumbered_themes():
    import issue_edits as E

    b = A.built(D)
    t = b.issues.set_index("issue_id")["theme_id"]
    log = [{"id": "e1", "kind": "rename_theme", "members": [YEARS], "label": "Deadlines"},
           {"id": "e2", "kind": "merge_themes", "members": [YEARS], "others": [[LINES]], "label": None}]  # fmt: skip
    swap = dict(zip(sorted(t), sorted(t, reverse=True), strict=True))
    out, skipped = E.apply(rebuilt(b, {}, swap), log)
    assert skipped == {} and len(out.themes) == 2
    now = out.issues.set_index("issue_id")["theme_id"]
    assert now[YEARS] == now[LINES] == swap[t[YEARS]]
    assert out.themes.set_index("theme_id").loc[now[YEARS], "name"] == "Deadlines"


def test_edits_that_no_longer_fit_are_skipped_and_say_why():
    import issue_edits as E

    b = A.built(D)
    log = [{"id": "e1", "kind": "rename_issue", "issue": LINES, "label": "Pay for it"},
           {"id": "e2", "kind": "split_issue", "issue": YEARS, "claims": ["C3"], "label": "Keep ten years"},
           {"id": "e3", "kind": "merge_issues", "issue": NOTICES, "issues": ["I77"], "label": None}]  # fmt: skip
    _, skipped = E.apply(b, log)
    assert skipped == {"e3": E.GONE}
    # the rebuild puts the private-line claims in issue 1 and takes C3 out of it
    moved = rebuilt(b, {"C4": YEARS, "C5": YEARS, "C7": YEARS, "C3": NOTICES})
    out, skipped = E.apply(moved, log)
    assert skipped == {"e1": E.MOVED, "e2": E.APART, "e3": E.GONE}
    assert "Pay for it" not in set(out.issues["label"])


def test_recounting_matches_the_builder():
    """Every issue and theme counted again from its claims gives the numbers the builder wrote."""
    import issue_edits as E

    b = A.built(D)
    r = E.Replay(b)
    r.dirty = set(r.members)
    out = E._rebuild(r)
    cols = ["n_claims", "n_letters", "n_letters_incl_copies", "n_campaigns", "backers", "opponents", "independent", "stances"]
    key = lambda d: d.sort_values("issue_id").set_index("issue_id")[cols].to_dict()
    assert key(out.issues) == key(b.issues)
    tcols = ["theme_id", "name", "n_issues", "n_claims", "independent", "n_letters"]
    assert out.themes[tcols].to_dict("records") == b.themes[tcols].to_dict("records")


# ------------------------------------------------------------------ with the analysis pages
def test_the_analysis_pages_show_the_teams_edits_and_the_public_page_does_not(team):
    AN, RAISED = f"/api/analysis/{D}", f"/api/raised/{D}"
    read = lambda path, who=None: team.get(path, headers=who or {}).json()
    edit(team, kind="merge_issues", issue=YEARS, issues=[LINES], label="Time and money")
    edit(team, kind="rename_theme", theme=by_id(team)[YEARS]["theme_id"], label="Deadlines")
    assert read(AN, ANA)["counts"]["issues"] == 2
    assert read(f"{AN}/issues", ANA)["total"] == 2
    assert "Deadlines" in [t["name"] for t in read(f"{AN}/themes", ANA)]
    assert next(s for s in read(f"{AN}/sections", ANA) if s["section_ref"] == S84)["n_issues"] == 1
    assert next(o for o in read(f"{AN}/organizations", ANA) if o["name"] == "Denver Water")["n_issues"] == 1
    assert next(t for t in read(f"{AN}/types", ANA) if t["type"] == "individual")["n_issues"] == 1
    g = read(f"{AN}/item/issue/{LINES}", ANA)["graph"]
    assert g["center"]["id"] == YEARS and g["center"]["label"] == "Time and money"
    # another team, and everybody on the public page, see the analysis as it was built
    assert read(f"{AN}/issues", CY)["total"] == 3
    assert read(f"{RAISED}/issues", ANA)["total"] == read(f"{RAISED}/issues")["total"] == 3
    assert team.get(AN).status_code == 401 and team.get(AN, headers=OUT).status_code == 403


def test_letters_placed_by_hand_are_listed(team):
    assert team.post(f"/api/analysis/{D}/moves", json={"letter_id": "L8", "issue_id": NOTICES}, headers=ANA).status_code == 200
    r = one(team, NOTICES)["letters"]
    assert {(x["letter_id"], x["how"]) for x in r["items"]} == {("L7", "claim"), ("L8", "manual")}
    assert one(team, NOTICES, who=CY)["letters"]["letters"] == 1


# ------------------------------------------------------------------ the Word download
def words(r) -> list[tuple[str, str]]:
    """(style, text) per paragraph of a .docx, read back with an XML parser."""
    import io
    import zipfile
    from xml.etree import ElementTree

    w = "{http://schemas.openxmlformats.org/wordprocessingml/2006/main}"
    z = zipfile.ZipFile(io.BytesIO(r.content))
    assert z.testzip() is None
    for name in z.namelist():
        ElementTree.fromstring(z.read(name))
    body = ElementTree.fromstring(z.read("word/document.xml"))
    return [(p.find(f".//{w}pStyle").get(f"{w}val"), "".join(t.text or "" for t in p.iter(f"{w}t"))) for p in body.iter(f"{w}p")]


def test_word_download_of_one_response(team):
    put(team, f"/issue/{LINES}/response", body="EPA agrees <in part> & will\x0b act.\n\nSecond paragraph.", option="partly_adopt", version=0)
    r = team.get(f"{URL}/issue/{LINES}/response.docx", headers=ANA)
    assert r.status_code == 200 and 'filename="TST-I4-response.docx"' in r.headers["content-disposition"]
    p = words(r)
    assert p[0] == ("Title", "Fund replacement of private lines")
    assert ("Normal", "EPA agrees <in part> & will act.") in p and ("Normal", "Second paragraph.") in p
    assert any(s == "Note" and "Decision: partly adopt. Status: drafting." in t for s, t in p)
    assert ("Heading1", "Comments that raise this issue (4)") in p and ("Normal", "L1, L4, L5, L6") in p
    assert any(s == "Quote" and t.endswith("(L4)") for s, t in p)
    assert "EPA agrees" not in str(words(team.get(f"{URL}/issue/{LINES}/response.docx", headers=CY)))


def test_word_download_of_every_response(team):
    assert team.get(f"{URL}/responses.docx", headers=ANA).status_code == 404
    put(team, f"/issue/{NOTICES}/response", body="On notices", version=0)
    put(team, f"/issue/{YEARS}/response", body="On years", version=0)
    put(team, f"/issue/{LINES}/response", body="On lines", version=0)
    put(team, "/issues", issue_ids=[NOTICES], status="final")
    edit(team, kind="merge_issues", issue=YEARS, issues=[LINES])
    p = words(team.get(f"{URL}/responses.docx", headers=ANA))
    assert next(t for s, t in p if s == "Heading1").startswith("\u00a7 141.84")
    assert [t for s, t in p if s == "Heading2"] == ["Allow twenty years for small systems", "Translate notices into Spanish"]
    texts = [t for _, t in p]
    assert "On years" in texts and "On lines" in texts  # the merged issue's other draft is in the file too
    p = words(team.get(f"{URL}/responses.docx?status=final", headers=ANA))
    assert [t for s, t in p if s == "Heading2"] == ["Translate notices into Spanish"]
