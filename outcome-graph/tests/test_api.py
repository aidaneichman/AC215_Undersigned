"""Public read-only endpoints over the fixture record: no accounts, no model."""

from fakedata import MAIN, OLD


def test_config_and_health_report_accounts_and_agent_off(client):
    cfg = client.get("/api/config").json()
    assert cfg["accounts"] is False and cfg["agent"] is False
    assert cfg["model"] is None and cfg["authEmulator"] is None
    assert cfg["limits"]["anon_ask"] == 5
    assert client.get("/api/health").json() == {
        "ok": True,
        "agent": False,
        "accounts": False,
        "rules": 2,
    }


def test_left_counts_full_quota_for_anonymous(client):
    r = client.get("/api/left").json()
    assert r["signed_in"] is False and r["offline"] is False
    assert r["left"] == r["limit"] == {"ask": 5, "coach": 2}


def test_dockets_and_rules_list_both_rules(client):
    d = client.get("/api/dockets").json()
    assert d["default"] == MAIN and set(d["dockets"]) == {MAIN, OLD}
    assert d["dockets"][MAIN]["short"] == "TST" and d["dockets"][MAIN]["changed"] == 1
    rules = client.get("/api/rules").json()
    assert {r["short"] for r in rules} == {"TST", "OLD"}
    assert all(r["status"] == "ready" for r in rules)
    assert client.get("/api/watcher").json() == {"last": None}


def test_graph_by_docket_or_short_name(client):
    g = client.get("/api/graph").json()
    assert {n["id"] for n in g["nodes"]} >= {"ask:9.7:0", "org:4"}
    # campaigns are regrouped, organizations get a slug, people do not
    old = {n["id"]: n for n in client.get("/api/graph", params={"docket": "old"}).json()["nodes"]}
    assert old["org:2"]["stakeholder"] == "campaign" and "slug" not in old["org:2"]
    assert old["org:1"]["slug"] == "denver-water"
    assert client.get("/api/graph", params={"docket": "NOPE"}).status_code == 404


def test_node_endpoint_per_kind(client):
    ask = client.get("/api/node/ask:9.7:0").json()
    assert ask["quote"].startswith("The EPA has adopted")
    assert {o["id"] for o in ask["supporters"]} == {"org:0", "org:3"}
    assert ask["cite"] == {
        "page": 12,
        "context": "EPA adopted the cumulative average.",
        "pdf": False,
    }
    org = client.get("/api/node/org:0").json()
    assert org["ask_record"] == {"won": 1, "partly": 0, "lost": 1, "no_change": 0}
    assert org["excerpt_count"] == 1 and org["excerpts"][0]["response"] == "Adopted."
    # a missing EPA response (NaN in the table) is an empty string, not a 500
    r = client.get("/api/node/org:2")
    assert r.status_code == 200 and r.json()["excerpts"][0]["response"] == ""
    sec = client.get("/api/node/sec:141.84").json()
    assert sec["change_count"] == 1 and sec["changes"][0]["op"] == "modified"
    ch = client.get("/api/node/ch:9").json()
    assert [t["id"] for t in ch["topics"]] == ["topic:9.7"]
    topic = client.get("/api/node/topic:9.7", params={"offset": 4}).json()
    assert topic["epa_summary"].startswith("EPA has adopted") and topic["summary_chars"] == 52
    # an unknown id falls back to search, and nothing at all is a 404
    assert client.get("/api/node/twenty years").json()["node"]["id"] == "ask:9.7:1"
    assert client.get("/api/node/zzzz").status_code == 404


def test_search_and_stakeholders(client):
    hits = client.get("/api/search", params={"q": "cumulative average"}).json()
    assert hits[0]["id"] == "ask:9.7:0"
    assert [
        h["id"] for h in client.get("/api/search", params={"q": "water", "kind": "org"}).json()
    ][:2] == [
        "org:2",
        "org:0",
    ]
    rows = {r["stakeholder"]: r for r in client.get("/api/stakeholders").json()["rows"]}
    assert rows["state"]["won"] == 1 and rows["trade"]["lost"] == 1
    assert rows["advocacy"] == {
        **rows["advocacy"],
        "won": 1,
        "partly": 1,
        "won_share_of_decided": 0.75,
    }


def test_asks_list_filters(client):
    all_ = client.get("/api/asks").json()
    assert all_["total"] == 3
    a0 = next(a for a in all_["asks"] if a["id"] == "ask:9.7:0")
    assert a0["page"] == 12 and a0["changed"] is True and a0["asked_by_n"] == 2
    assert [
        a["id"] for a in client.get("/api/asks", params={"verdict": "declined"}).json()["asks"]
    ] == ["ask:9.7:1"]
    assert client.get("/api/asks", params={"changed": True}).json()["total"] == 1
    adv = {a["id"]: a for a in client.get("/api/asks", params={"group": "advocacy"}).json()["asks"]}
    assert adv["ask:9.7:1"]["side"] == "against" and adv["ask:9.7:1"]["outcome"] == "won"
    assert adv["ask:9.7:1"]["asked_by"] == ["Unleaded Kids"]
    assert adv["ask:9.7:2"]["outcome"] == "partly"
    assert client.get("/api/asks", params={"ids": "ask:9.7:2"}).json()["total"] == 1


def test_similar_matches_points_without_the_model(client):
    assert client.post("/api/similar", json={"draft": "too short"}).status_code == 400
    draft = (
        "Please use a cumulative average replacement rate for every system.\n\n"
        "Nothing in this paragraph resembles any ask in the fixture record at all."
    )
    pts = client.post("/api/similar", json={"draft": draft}).json()["points"]
    assert len(pts) == 2
    assert pts[0]["asks"][0]["id"] == "ask:9.7:0" and pts[0]["asks"][0]["verdict"] == "adopted"
    assert pts[1]["asks"] == []


def test_unknown_api_path_is_json_404(client):
    r = client.get("/api/nothing-here")
    assert r.status_code == 404 and r.json() == {"detail": "Not Found"}
    page = client.get("/no-such-page")
    assert page.status_code == 404 and "/rule/TST" in page.text


def test_startup_lifespan_runs_without_a_database(server):
    from fastapi.testclient import TestClient

    with TestClient(server.app) as c:
        assert c.get("/api/health").json()["ok"] is True


def test_page_routes_take_no_query_parameters(server, monkeypatch):
    # /rewrite?t=0 once served page "0": a lambda's default arguments are query parameters
    from fastapi import FastAPI
    from fastapi.testclient import TestClient

    # web/dist is not built in tests, so _page is a stand-in that echoes what it was asked for
    monkeypatch.setattr(server, "_page", lambda *a: list(a), raising=False)
    app = FastAPI()
    app.add_api_route("/rewrite", server._page_route("rewrite", "The rewrite · Oversight", "d"))
    r = TestClient(app).get("/rewrite", params={"t": "0", "ti": "x", "d": "y", "name": "z"})
    assert r.status_code == 200 and r.json() == ["rewrite", "The rewrite · Oversight", "d"]
