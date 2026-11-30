"""Both MCP servers, called the way a client calls them, over the fixture record."""

import asyncio
import json

import pytest
from fakedata import MAIN


def call(mcp, tool: str, /, **args):
    out = asyncio.run(mcp.call_tool(tool, args))
    content = out[0] if isinstance(out, tuple) else out
    return json.loads(content[0].text)


@pytest.fixture(scope="module")
def public(server):
    return server.MCP


@pytest.fixture(scope="module")
def rule(server):
    return server.tools(MAIN)


def test_public_server_lists_rules_and_finds(public):
    rules = {r["rule"]: r for r in call(public, "list_rules")}
    assert set(rules) == {"TST", "OLD"} and rules["TST"]["asks_that_changed_the_rule"] == 1
    assert call(public, "find", query="cumulative")["items"][0]["id"] == "ask:9.7:0"


def test_public_list_and_get_ask(public):
    out = call(public, "list_asks", rule="tst", verdict="declined")
    assert out["total"] == 1 and out["asks"][0]["asked_by"] == [
        "Denver Water",
        "American Water Works Association (AWWA)",
    ]
    assert call(public, "list_asks", rule="TST", group="state")["asks"][0]["id"] == "ask:9.7:0"
    assert call(public, "list_asks", rule=MAIN, changed_rule=True)["total"] == 1
    a = call(public, "get_ask", rule="TST", ask_id="ask:9.7:1")
    assert a["argued_against_by"] == ["Unleaded Kids"] and a["quote_checked_word_for_word"] is True
    assert call(public, "get_ask", rule="TST", ask_id="ask:9.7:0")["citation"]["page"] == 12


def test_public_tools_reject_unknown_ids(public):
    from mcp.server.fastmcp.exceptions import ToolError

    with pytest.raises(ToolError, match="Unknown rule"):
        call(public, "list_asks", rule="NOPE")
    with pytest.raises(ToolError, match="No ask"):
        call(public, "get_ask", rule="TST", ask_id="org:0")
    with pytest.raises(ToolError, match="No organization"):
        call(public, "organization", name="zzz")


def test_public_organization_scoreboard_and_similar(public):
    o = call(public, "organization", name="Denver")
    assert o["slug"] == "denver-water"
    assert set(o["rule_list"][0]["asks"][0]) == {
        "id",
        "label",
        "verdict",
        "side",
        "outcome",
        "changed",
        "page",
    }
    sb = call(public, "scoreboard", rule="TST")["groups"]
    assert sb["state"]["won"] == 1 and sb["state"]["share_won"] == 1.0
    assert sb["advocacy"] == {"won": 1, "partly": 1, "lost": 0, "no_change": 0, "share_won": 0.75}
    sim = call(public, "similar_asks", text="publish the inventory online", rule="OLD", limit=1)
    assert sim[0]["id"] == "OLD/ask:6.2:1" and sim[0]["match"] > 0.9


def test_rule_server_tools(rule):
    assert call(rule, "overview")["chapters"][0]["verdicts"] == {
        "adopted": 1,
        "declined": 1,
        "partly_adopted": 1,
    }
    assert call(rule, "search", query="141.84")[0]["id"] == "sec:141.84"
    assert call(rule, "get_node", node_id="ask:9.7:1")["opponents"][0]["id"] == "org:1"
    other = call(rule, "get_node", node_id="OLD/ask:6.2:1")
    assert other["rule"]["short"] == "OLD" and other["quote"] == "Inventories must be public."
    assert "error" in call(rule, "get_node", node_id="NOPE/ask:1:1")
    assert [n["id"] for n in call(rule, "neighbors", node_id="ask:9.7:0", kind="org")] == [
        "org:0",
        "org:3",
    ]
    assert call(rule, "org_record", name="Unleaded Kids")["asks"][0]["outcome"] in ("won", "partly")
    assert "no organization" in call(rule, "org_record", name="qqq")["error"]
    assert call(rule, "compare_stakeholders", scope="topic:9.7")["scope"] == "topic:9.7"


def test_rule_server_semantic_tools(rule):
    hits = call(
        rule,
        "search_comments",
        query="please use an average",
        organization="denver",
        topic="topic:9.7",
    )
    assert hits == []  # no excerpt vectors were built for the fixture rule
    sim = call(rule, "find_similar_asks", text="fund private service line replacement", limit=2)
    assert sim[0]["id"] == "ask:9.7:2" and sim[0]["verdict"] == "partly_adopted"
    paras = call(rule, "search_rule_text", query="replace lead service lines average annual rate")
    assert paras[0]["section"] == "141.84(d)" and paras[0]["in"] == "final"
    dropped = call(rule, "search_rule_text", query="mail a notice every quarter", section="§141.85")
    assert [p["in"] for p in dropped] == ["proposed_only"]
