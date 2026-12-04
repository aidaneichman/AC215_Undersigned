"""Code checks on a reader's answer. Nothing a reader says is used until these pass.

quote_ok is outcome-graph's (src/extract.py), copied rather than imported because each service
builds as its own container. Keep the two the same.
"""

from __future__ import annotations

import re


def norm(s: str) -> str:
    s = s.replace("’", "'").replace("‘", "'").replace("“", '"').replace("”", '"')
    s = s.replace("–", "-").replace("—", "-").replace("\xad", "")
    return re.sub(r"\s+", " ", s).strip().lower()


def quote_ok(quote: str, text: str) -> bool:
    q = norm(quote).rstrip(".")
    return len(q) > 15 and q in norm(text)


def check_answer(answer: dict, candidates: dict[str, str]) -> str | None:
    """None if the answer can be used, else why not. candidates maps section ref -> rule text."""
    section = answer.get("section")
    if section == "unsure":
        return None
    if section not in candidates:
        return "section_not_a_candidate"
    if answer.get("confidence") not in {"high", "medium", "low"}:
        return "bad_confidence"
    quote = (answer.get("quote") or "").strip()
    if quote and not quote_ok(quote, candidates[section]):
        return "quote_not_in_section"
    return None
