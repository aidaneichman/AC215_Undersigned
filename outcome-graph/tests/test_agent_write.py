"""agent.write: one reply with no tools, on the API and on the command line."""

from __future__ import annotations

import asyncio
import json
from types import SimpleNamespace as NS

import pytest

import agent
import config


async def collect(**kw):
    return [e async for e in agent.write(system="s", prompt="p", **kw)]


class Proc:
    def __init__(self, lines):
        self.returncode, self.killed = None, False
        self.stdin = NS(write=lambda b: setattr(self, "sent", b), drain=self._none, close=lambda: None)
        self.stdout, self.stderr = asyncio.StreamReader(), asyncio.StreamReader()
        for x in lines:
            self.stdout.feed_data((json.dumps(x) + "\n").encode())
        self.stdout.feed_eof()
        self.stderr.feed_eof()

    async def _none(self):
        return None

    async def wait(self):
        self.returncode = 0

    def kill(self):
        self.killed = True


def cli(monkeypatch, lines):
    seen = {}

    async def start(*cmd, **kw):
        seen.update(cmd=cmd, env=kw["env"], proc=Proc(lines))
        return seen["proc"]

    monkeypatch.setattr(config, "LLM_BACKEND", "cli")
    monkeypatch.setenv("ANTHROPIC_API_KEY", "not-for-the-cli")
    monkeypatch.setattr(asyncio, "create_subprocess_exec", start)
    return seen


def test_the_command_line_gets_no_tools_and_no_key(monkeypatch):
    seen = cli(monkeypatch, [{"type": "result", "result": "Hello.", "total_cost_usd": 0.02}])
    out = asyncio.run(collect())
    assert out[-1]["type"] == "done" and out[-1]["usd"] == 0.02 and "".join(e.get("delta", "") for e in out if e["type"] == "text") == "Hello."
    cmd = seen["cmd"]
    assert "--mcp-config" not in cmd and "--allowedTools" not in cmd and cmd[cmd.index("--tools") + 1] == ""
    assert "ANTHROPIC_API_KEY" not in seen["env"] and seen["proc"].sent == b"p"


def test_an_error_from_the_command_line_is_not_an_answer(monkeypatch):
    cli(monkeypatch, [{"type": "result", "is_error": True, "result": "Credit balance is too low"}])
    with pytest.raises(RuntimeError, match="Credit balance"):
        asyncio.run(collect())


def test_the_api_gets_one_message_and_no_tools(monkeypatch):
    seen = {}

    class Stream:
        async def __aenter__(self):
            return self

        async def __aexit__(self, *a):
            return False

        async def __aiter__(self):
            for t in ("Hel", "lo."):
                yield NS(type="text", text=t)

        async def get_final_message(self):
            return NS(content=[NS(type="text", text="Hello.")], usage=NS(), stop_reason="end_turn")

    monkeypatch.setattr(config, "LLM_BACKEND", "vertex")
    monkeypatch.setattr(agent, "vertex", lambda: NS(messages=NS(stream=lambda **kw: (seen.update(kw), Stream())[1])))
    monkeypatch.setattr(agent, "_cost", lambda model, usage: 0.01)
    out = asyncio.run(collect())
    assert [e.get("delta") for e in out[:2]] == ["Hel", "lo."] and out[-1]["text"] == "Hello." and out[-1]["usd"] == 0.01
    assert "tools" not in seen and seen["messages"] == [{"role": "user", "content": "p"}]
