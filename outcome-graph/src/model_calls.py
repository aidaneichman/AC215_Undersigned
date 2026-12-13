"""One model call for the batch steps (extract.py and assign.py), through either backend.

    cli     `claude -p`, the laptop's Claude Code login. Its cost is what the CLI reports.
    vertex  Gemini on Vertex AI through the google-genai SDK, as the job's service account (or a
            gcloud login on a laptop). The reply is held to a JSON schema. Its cost is computed
            from the token counts with the price table below.

Both return the reply text, so each step parses the same JSON either way.
"""

from __future__ import annotations

import datetime as dt
import json
import os
import subprocess
import threading
import time
from dataclasses import dataclass
from pathlib import Path

BACKENDS = ("cli", "vertex")
DEFAULT_MODEL = {"cli": "opus", "vertex": "gemini-3.8-flash"}
PROJECT = os.environ.get("GOOGLE_CLOUD_PROJECT", "ac215-undersigned")
LOCATION = os.environ.get("VERTEX_BATCH_REGION", "global")

# USD per million tokens on the global endpoint, standard tier, prompts under 200K tokens.
# Read from cloud.google.com/vertex-ai/generative-ai/pricing on 12 Dec 2026. Each model lists
# (first day the price applies, input, output); thinking tokens are billed as output.
PRICES_READ_ON = "2026-12-12"
PRICES: dict[str, list[tuple[str, float, float]]] = {
    "gemini-3.8-flash": [("2026-01-01", 0.75, 3.75), ("2027-01-01", 1.50, 7.50)],
    "gemini-3.7-flash": [("2026-01-01", 0.75, 3.75), ("2027-01-01", 1.50, 7.50)],
    "gemini-3.5-flash": [("2026-01-01", 1.50, 9.00)],
    "gemini-4-hydrogen": [("2026-01-01", 1.50, 7.50)],
    "gemini-4-neon": [("2026-01-01", 3.00, 15.00)],
    "gemini-4-argon": [("2026-12-01", 4.00, 20.00)],
    "gemini-4-carbon": [("2026-12-01", 4.00, 20.00)],
    "gemini-2.5-pro": [("2025-01-01", 1.25, 10.00)],
    "gemini-2.5-flash": [("2025-01-01", 0.30, 2.50)],
}
# A regional endpoint (us-central1) costs 10% more than global for the 3.x and 4 models.
REGIONAL = 1.10


@dataclass
class Reply:
    text: str
    usd: float
    tokens_in: int = 0
    tokens_out: int = 0


def price(model: str, on: dt.date | None = None) -> tuple[float, float]:
    """(input, output) USD per million tokens for the model on that day."""
    if model not in PRICES:
        raise ValueError(f"no price for {model}: add it to PRICES before running it")
    day = (on or dt.date.today()).isoformat()
    rows = [r for r in PRICES[model] if r[0] <= day] or PRICES[model][:1]
    return rows[-1][1], rows[-1][2]


def cost(model: str, tokens_in: int, tokens_out: int, location: str = LOCATION,
         on: dt.date | None = None) -> float:  # fmt: skip
    p_in, p_out = price(model, on)
    k = 1.0 if location == "global" or model.startswith("gemini-2.") else REGIONAL
    return k * (tokens_in * p_in + tokens_out * p_out) / 1e6


def call(system: str, prompt: str, *, backend: str, model: str, schema: dict | None = None,
         workdir: Path | None = None) -> Reply:  # fmt: skip
    if backend == "cli":
        return _cli(system, prompt, model, workdir or Path.cwd())
    if backend == "vertex":
        return _vertex(system, prompt, model, schema)
    raise ValueError(f"unknown backend {backend!r}; one of {BACKENDS}")


def _cli(system: str, prompt: str, model: str, workdir: Path) -> Reply:
    cmd = [
        "claude", "-p", "--model", model, "--output-format", "json",
        "--system-prompt", system, "--tools", "", "--setting-sources", "",
        "--strict-mcp-config", "--no-session-persistence",
    ]  # fmt: skip
    r = subprocess.run(
        cmd, input=prompt, capture_output=True, text=True, cwd=workdir, timeout=900, check=False
    )
    out = json.loads(r.stdout)
    if out.get("is_error"):
        raise RuntimeError(str(out)[:500])
    u = out.get("usage") or {}
    return Reply(out["result"], float(out.get("total_cost_usd") or 0),
                 int(u.get("input_tokens") or 0), int(u.get("output_tokens") or 0))  # fmt: skip


_client = None
_client_lock = threading.Lock()


def _genai():
    """One client for all worker threads. Two made at once would close each other's connection."""
    global _client
    with _client_lock:
        if _client is None:
            from google import genai

            _client = genai.Client(vertexai=True, project=PROJECT, location=LOCATION)
        return _client


def _vertex(system: str, prompt: str, model: str, schema: dict | None, tries: int = 5) -> Reply:
    from google.genai import errors, types

    price(model)  # fail before the call when the model has no price
    cfg = types.GenerateContentConfig(
        system_instruction=system,
        response_mime_type="application/json",
        response_json_schema=schema,
    )
    for attempt in range(tries):
        try:
            r = _genai().models.generate_content(model=model, contents=prompt, config=cfg)
            break
        except errors.APIError as e:  # rate limits and server errors are retried, others raised
            if e.code not in (429, 500, 502, 503, 504) or attempt == tries - 1:
                raise
            time.sleep(2 ** (attempt + 2))
    u = r.usage_metadata
    tokens_in = u.prompt_token_count or 0
    tokens_out = (u.candidates_token_count or 0) + (u.thoughts_token_count or 0)
    if not r.text:
        raise RuntimeError(f"empty reply ({r.candidates[0].finish_reason if r.candidates else '?'})")
    return Reply(r.text, cost(model, tokens_in, tokens_out), tokens_in, tokens_out)
