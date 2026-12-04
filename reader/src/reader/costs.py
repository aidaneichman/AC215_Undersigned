"""Dollar cost of one call, from its token counts.

Anthropic first-party list prices per million tokens (input, output, cache write, cache read), as of
Dec 2026. Vertex AI bills Claude at its own rates, so a cost reported for a Vertex run uses these
numbers as an estimate only. Thinking tokens are billed as output and are included in output_tokens.
"""

from __future__ import annotations

PRICE = {
    "claude-haiku-5-5": (0.10, 0.50, 0.125, 0.01),
    "claude-sonnet-5-5": (2.00, 10.00, 2.50, 0.10),
}


def cost_usd(model: str, inp: int, out: int, cache_write: int = 0, cache_read: int = 0) -> float:
    if model not in PRICE:
        return 0.0
    i, o, w, r = PRICE[model]
    return (inp * i + out * o + cache_write * w + cache_read * r) / 1e6
