"""Integration tests: Oversight's API over HTTP, against the compose stack.

They run only when OVERSIGHT_URL is set (CI's integration job, or a developer with the stack up).
Without it every test here is skipped, and `uv run pytest` ignores this folder, so the unit run stays offline.
"""

import os

import httpx
import pytest

OVERSIGHT_URL = os.environ.get("OVERSIGHT_URL")
pytestmark = pytest.mark.skipif(not OVERSIGHT_URL, reason="OVERSIGHT_URL not set; needs a running stack")

VERDICTS = {"adopted", "partly_adopted", "already_required", "clarified", "declined"}


@pytest.fixture(scope="module")
def client():
    with httpx.Client(base_url=OVERSIGHT_URL, timeout=30) as c:
        yield c


@pytest.fixture(scope="module")
def graph(client):
    body = client.get("/api/graph").json()
    asks = [n for n in body["nodes"] if n["kind"] == "ask"]
    assert asks, "the demo map has no asks"
    return body, asks


def test_health_reports_three_rules_and_no_agent(client):
    body = client.get("/api/health").json()
    assert body["ok"] is True
    assert body["rules"] == 3
    assert body["accounts"] is True
    assert body["agent"] is False


def test_catalog_lists_the_built_rules(client):
    body = client.get("/api/catalog").json()
    ready = [r for r in body["rules"] if r["status"] == "ready"]
    assert body["counts"]["ready"] == 3
    assert len(ready) == 3
    lcri = next(r for r in ready if r["short"] == "LCRI")
    assert lcri["docket"] == "EPA-HQ-OW-2022-0801"
    assert lcri["asks"] > 0


def test_graph_is_the_lead_and_copper_map(client, graph):
    body, asks = graph
    assert body["stats"]["meta"]["short"] == "LCRI"
    assert all(a["verdict"] in VERDICTS for a in asks)


def test_node_returns_one_ask_and_its_verdict(client, graph):
    _, asks = graph
    ask = asks[0]
    body = client.get(f"/api/node/{ask['id']}").json()
    assert body["node"]["id"] == ask["id"]
    assert body["node"]["kind"] == "ask"
    assert body["node"]["verdict"] == ask["verdict"]
    assert body["quote"]


def test_rule_overview_is_lead_and_copper(client):
    body = client.get("/api/rule/LCRI").json()
    assert body["rule"]["short"] == "LCRI"
    assert body["rule"]["status"] == "ready"
    assert body["stats"]["asks"] > 0
    assert body["me"] is None


def test_unknown_rule_is_a_404(client):
    r = client.get("/api/rule/NOT-A-RULE")
    assert r.status_code == 404
    assert "No rule NOT-A-RULE" in r.json()["detail"]


def test_ask_is_off_without_a_model(client):
    r = client.post("/api/ask", json={"question": "What changed about lead service lines?"})
    assert r.status_code == 503
    assert "Iris is off" in r.json()["detail"]
