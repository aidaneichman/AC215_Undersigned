"""Where the readers' model calls go.

READER_BACKEND picks one:

  fake       Scripted answers, no network. Tests and dry runs of the eval.
  anthropic  The Anthropic API with ANTHROPIC_API_KEY. Used until the project has Vertex quota for
             Claude.
  vertex     Claude on Vertex AI with Google credentials (GOOGLE_CLOUD_PROJECT, VERTEX_REGION), as
             outcome-graph does. No API key. Not yet run: the project's Vertex quota for Claude is
             0.

Every backend returns a Reply with the text and the token counts, so cost and latency are logged the
same way whichever one ran.
"""

from __future__ import annotations

import json
import os
import time
from collections.abc import Callable
from dataclasses import dataclass, field
from typing import Protocol


@dataclass
class Reply:
    text: str
    model: str
    input_tokens: int = 0
    output_tokens: int = 0
    cache_write_tokens: int = 0
    cache_read_tokens: int = 0
    latency_s: float = 0.0
    stop_reason: str = "end_turn"


class Backend(Protocol):
    name: str

    def ask(self, model: str, system: str, user: str, schema: dict, effort: str) -> Reply: ...


class _SdkBackend:
    """The Anthropic SDK; the Anthropic and Vertex clients share messages.create."""

    name = "sdk"

    def __init__(self, client, max_tokens: int = 4096):
        self.client = client
        self.max_tokens = max_tokens

    def ask(self, model: str, system: str, user: str, schema: dict, effort: str) -> Reply:
        start = time.perf_counter()
        r = self.client.messages.create(
            model=model,
            max_tokens=self.max_tokens,
            system=system,
            messages=[{"role": "user", "content": user}],
            # The schema limits the answer to the candidates' refs or "unsure"; code checks again.
            output_config={"effort": effort, "format": {"type": "json_schema", "schema": schema}},
        )
        u = r.usage
        return Reply(
            text="".join(b.text for b in r.content if b.type == "text"),
            model=model,
            input_tokens=u.input_tokens or 0,
            output_tokens=u.output_tokens or 0,
            cache_write_tokens=getattr(u, "cache_creation_input_tokens", 0) or 0,
            cache_read_tokens=getattr(u, "cache_read_input_tokens", 0) or 0,
            latency_s=round(time.perf_counter() - start, 3),
            stop_reason=r.stop_reason or "",
        )


class AnthropicBackend(_SdkBackend):
    name = "anthropic"

    def __init__(self, max_tokens: int = 4096):
        import anthropic

        if not os.environ.get("ANTHROPIC_API_KEY"):
            raise RuntimeError("READER_BACKEND=anthropic needs ANTHROPIC_API_KEY")
        super().__init__(anthropic.Anthropic(), max_tokens)


class VertexBackend(_SdkBackend):
    name = "vertex"

    def __init__(self, max_tokens: int = 4096):
        from anthropic import AnthropicVertex

        client = AnthropicVertex(
            project_id=os.environ.get("GOOGLE_CLOUD_PROJECT", "ac215-undersigned"),
            region=os.environ.get("VERTEX_REGION", "global"),
        )
        super().__init__(client, max_tokens)


@dataclass
class FakeBackend:
    """Answers from a function of (model, user prompt) -> answer dict. No network.

    The default answers the first candidate listed with medium confidence, which is enough to run
    the eval end to end without spending anything.
    """

    answer: Callable[[str, str], dict] | None = None
    # Token counts to report per call. Zero by default, so a dry run costs $0 in the report too.
    tokens: tuple[int, int] = (0, 0)
    calls: list[tuple[str, str]] = field(default_factory=list)
    name: str = "fake"

    def ask(self, model: str, system: str, user: str, schema: dict, effort: str) -> Reply:
        self.calls.append((model, user))
        if self.answer is not None:
            a = self.answer(model, user)
        else:
            first = schema["properties"]["section"]["enum"][0]
            a = {"section": first, "confidence": "medium", "quote": ""}
        return Reply(json.dumps(a), model, self.tokens[0], self.tokens[1])


def make_backend(name: str | None = None) -> Backend:
    name = (name or os.environ.get("READER_BACKEND") or "fake").strip().lower()
    if name == "fake":
        return FakeBackend()
    if name == "anthropic":
        return AnthropicBackend()
    if name == "vertex":
        return VertexBackend()
    raise ValueError(f"unknown READER_BACKEND {name!r}: use fake, anthropic or vertex")
