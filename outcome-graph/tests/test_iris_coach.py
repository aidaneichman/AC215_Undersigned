"""Iris, the comment coach and the voice endpoint, with the model replaced by scripted events."""

import asyncio
import json
from types import SimpleNamespace as NS

import pytest
from conftest import AUTH
from fakedata import MAIN


def events(r) -> list[dict]:
    return [json.loads(line[6:]) for line in r.text.splitlines() if line.startswith("data: ")]


@pytest.fixture
def agent_on(server, monkeypatch):
    """AGENT=1 with agent.run replaced by a script. Returns a dict the test fills with events."""
    import agent
    import config

    script = {"events": [], "error": None, "calls": []}

    async def run(**kw):
        script["calls"].append(kw)
        for ev in script["events"]:
            yield ev
        if script["error"]:
            raise script["error"]

    monkeypatch.setattr(config, "AGENT", True)
    monkeypatch.setattr(agent, "run", run)
    monkeypatch.setattr(server, "_offline_until", 0.0)
    return script


def test_ask_and_coach_off_without_agent(client):
    assert client.post("/api/ask", json={"question": "hi"}).status_code == 503
    assert client.post("/api/coach", json={"draft": "x" * 50}).status_code == 503


def test_ask_streams_answer_with_tab_history(client, agent_on):
    assert client.post("/api/ask", json={"question": "   "}).status_code == 400
    agent_on["events"] = [{"type": "text", "delta": "Denver Water won one."},
                          {"type": "done", "text": "Denver Water won one.", "trace": []}]  # fmt: skip
    hist = [{"role": "user", "content": "before"}, {"role": "system", "content": "drop me"}]
    r = client.post("/api/ask", json={"question": "Who won?", "history": hist})
    assert [e["type"] for e in events(r)] == ["text", "done"]
    call = agent_on["calls"][0]
    assert (
        call["history"] == [{"role": "user", "content": "before"}] and call["prompt"] == "Who won?"
    )
    assert call["docket"] == MAIN and call["history_search"] is None
    assert call["ui"] is True  # the map page: Iris can light up nodes


def test_ask_from_a_page_without_the_map_has_no_show_on_graph(client, agent_on, monkeypatch):
    import config

    monkeypatch.setattr(config, "LLM_BACKEND", "vertex")
    agent_on["events"] = [{"type": "done", "text": "Answer.", "trace": []}]
    client.post("/api/ask", json={"question": "Q?", "graph": False})
    call = agent_on["calls"][0]
    assert call["ui"] is False
    assert "show_on_graph" not in call["system"]


def test_ask_saves_signed_in_chat(client, agent_on, signed_in, monkeypatch):
    import db

    saved = []
    monkeypatch.setattr(db, "new_conversation", lambda uid, d, q: {"id": "c9", "title": q})
    monkeypatch.setattr(db, "add_message", lambda cid, role, text, *a: saved.append((role, text)))
    agent_on["events"] = [{"type": "done", "text": "Answer.", "trace": [], "usd": 0.01}]
    evs = events(client.post("/api/ask", json={"question": "Q?"}, headers=AUTH))
    assert evs[0] == {"type": "conversation", "id": "c9", "title": "Q?"}
    assert saved == [("user", "Q?"), ("assistant", "Answer.")]


def test_quota_error_takes_iris_offline(client, agent_on):
    agent_on["error"] = RuntimeError("429 Quota exceeded for aiplatform")
    evs = events(client.post("/api/ask", json={"question": "Q?"}))
    assert evs[-1]["type"] == "error" and evs[-1]["code"] == "offline"
    r = client.post("/api/ask", json={"question": "again"})
    assert r.status_code == 503 and r.json()["detail"]["code"] == "offline"
    assert client.get("/api/left").json()["offline"] is True


def test_friendly_errors(server):
    assert server._friendly(PermissionError("403 denied"))["code"] == "offline"
    assert server._friendly(ValueError("boom"))["code"] == "error"


def test_coach_validates_and_keeps_only_checked_ids(client, agent_on):
    assert client.post("/api/coach", json={"draft": "short"}).status_code == 400
    reply = {"overall": "Be specific.", "improved": "Use {{X}} here.", "points": [{
        "draft": "Use an average.", "ask": "average rate", "outlook": "likely_adopted",
        "similar": ["ask:9.7:0", "OLD/ask:6.2:1", "ask:9.7:1"], "why": "EPA agreed.",
    }]}  # fmt: skip
    agent_on["events"] = [
        {"type": "tool", "name": "find_similar_asks", "input": {"text": "average"}},
        {
            "type": "visit",
            "tool": "find_similar_asks",
            "ids": ["ask:9.7:0", "OLD/ask:6.2:1", "org:0"],
        },
        {"type": "error", "message": "one tool failed"},
        {
            "type": "done",
            "text": "Here: " + json.dumps(reply),
            "trace": [{}, {}],
            "usd": 0.2,
            "ms": 9,
        },
    ]
    evs = events(client.post("/api/coach", json={"draft": "Please use an average rate. " * 3}))
    assert [e["type"] for e in evs] == ["phase", "tool", "visit", "error", "result"]
    assert evs[2]["ids"] == ["ask:9.7:0", "OLD/ask:6.2:1"]  # only ask ids are forwarded
    res = evs[-1]
    p = res["points"][0]
    assert p["similar"] == ["ask:9.7:0", "OLD/ask:6.2:1"]  # ask:9.7:1 was never returned by a tool
    assert p["mix"] == {"adopted": 2} and res["improved"] == "Use [your data] here."
    assert p["backers"][0]["name"] == "Texas Commission on Environmental Quality (TCEQ)"
    assert res["tools"] == 2 and res["asks"]["OLD/ask:6.2:1"]["rule"] == "OLD"
    assert "WORD LIMIT" in agent_on["calls"][0]["prompt"]


def test_coach_garbled_reply_and_saved_draft(client, agent_on, signed_in, monkeypatch):
    import db

    runs = []
    monkeypatch.setattr(
        db, "save_draft", lambda uid, d, text, did: {"id": "d7", "title": text[:20]}
    )
    monkeypatch.setattr(db, "add_coach_run", lambda *a: runs.append(a))
    agent_on["events"] = [{"type": "done", "text": "not json at all"}]
    evs = events(client.post("/api/coach", json={"draft": "y" * 60}, headers=AUTH))
    assert evs[0]["type"] == "draft" and evs[-1]["message"].startswith(
        "The coach's reply came back"
    )
    agent_on["events"] = [{"type": "done", "text": '{"overall": "ok", "points": []}', "trace": []}]
    evs = events(client.post("/api/coach", json={"draft": "y" * 60}, headers=AUTH))
    assert evs[-1]["type"] == "result" and runs and runs[0][0] == "d7"


def test_speak_uses_cache_and_reports_voice_errors(client, server, monkeypatch):
    assert client.post("/api/speak", json={"text": "  "}).status_code == 400

    class TTS:
        def synthesize_speech(self, input, voice, audio_config):
            if "fail" in input.text:
                raise RuntimeError("down")
            return NS(audio_content=b"mp3:" + input.text.encode())

    monkeypatch.setattr(server, "_tts", TTS())
    monkeypatch.setattr(server, "_voice_cache", {})
    r = client.post("/api/speak", json={"text": "Hello   there"})
    assert r.content == b"mp3:Hello there" and r.headers["content-type"] == "audio/mpeg"
    assert server._voice_cache["Hello there"] == b"mp3:Hello there"
    assert client.post("/api/speak", json={"text": "Hello there"}).content == b"mp3:Hello there"
    assert client.post("/api/speak", json={"text": "please fail"}).status_code == 503


# ------------------------------------------------------------------ the agent loop itself
class FakeStream:
    def __init__(self, final):
        self.final = final

    async def __aenter__(self):
        return self

    async def __aexit__(self, *a):
        return False

    def __aiter__(self):
        async def gen():
            for b in self.final.content:
                if b.type == "text":
                    yield NS(type="text", text=b.text)

        return gen()

    async def get_final_message(self):
        return self.final


def test_agent_loop_calls_tools_then_answers(server, monkeypatch):
    import agent
    import config

    usage = NS(input_tokens=1000, output_tokens=100, cache_read_input_tokens=0)
    turns = [
        NS(stop_reason="tool_use", usage=usage, content=[
            NS(type="text", text="Looking."),
            NS(type="tool_use", id="t1", name="search", input={"query": "cumulative"}),
            NS(type="tool_use", id="t2", name="show_on_graph", input={"ids": ["ask:9.7:0"], "focus": "ask:9.7:0"}),
            NS(type="tool_use", id="t3", name="my_history", input={"query": "draft"}),
            NS(type="tool_use", id="t4", name="no_such_tool", input={}),
        ]),
        NS(stop_reason="end_turn", usage=usage, content=[NS(type="text", text="EPA adopted [[ask:9.7:0]].")]),
    ]  # fmt: skip
    sent = []

    class Messages:
        def stream(self, **kw):
            sent.append(kw)
            return FakeStream(turns[len(sent) - 1])

    monkeypatch.setattr(agent, "_client", NS(messages=Messages()))
    monkeypatch.setattr(config, "LLM_BACKEND", "vertex")

    async def collect():
        return [ev async for ev in agent.run(
            system="s", history=[{"role": "user", "content": "x"}], prompt="Which asks won?",
            srv=server.tools(MAIN), docket=MAIN, history_search=lambda q: [{"title": "My draft"}],
        )]  # fmt: skip

    evs = asyncio.run(collect())
    kinds = [e["type"] for e in evs]
    assert kinds.count("tool") == 4 and "show" in kinds
    visit = next(e for e in evs if e["type"] == "visit")
    assert visit["tool"] == "search" and "ask:9.7:0" in visit["ids"]
    done = evs[-1]
    assert done["text"] == "EPA adopted [[ask:9.7:0]]." and done["turns"] == 2
    assert done["usd"] == pytest.approx(2 * (1000 * 2.0 + 100 * 10.0) / 1e6)
    assert [t["tool"] for t in done["trace"]] == ["search", "show_on_graph", "my_history"]
    results = sent[1]["messages"][-1]["content"]
    assert results[-1]["is_error"] is True  # an unknown tool comes back as an error, not a crash
    names = {t["name"] for t in sent[0]["tools"]}
    assert {"search", "get_node", "show_on_graph", "my_history"} <= names


def test_agent_helpers():
    import agent

    assert agent._ids("see ask:9.7:0, OLD/ask:6.2:1 and ask:9.7:0 again") == [
        "ask:9.7:0",
        "OLD/ask:6.2:1",
    ]
    assert agent._tool_text(({"a": 1}, None)) == '{"a": 1}'
    assert agent._tool_text([NS(text="one"), NS(text="two")]) == "one\ntwo"
    assert agent._cost("unknown-model", NS(input_tokens=10, output_tokens=0)) == pytest.approx(3e-5)
