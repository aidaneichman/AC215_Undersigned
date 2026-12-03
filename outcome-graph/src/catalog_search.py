"""Search and sort for the rules catalog. Plain word matching, no model.

A rule matches when every word of the query appears in its title, docket, short name, agency or
abstract. Relevance ranks an exact docket or short name first, then title words above docket words
above abstract words. Date ranks the most recent of the rule's three dates first: final rule,
comment deadline, proposal.
"""

from __future__ import annotations

import re

SORTS = ("relevance", "date")
STATUS_ORDER = {"ready": 0, "requested": 1, "summary": 2}
WORD = re.compile(r"[a-z0-9]+")


def words(text: str | None) -> list[str]:
    return WORD.findall((text or "").lower())


def latest_date(row: dict) -> str:
    """The most recent of the rule's dates, as an ISO string ("" when it has none)."""
    dates = [str(row[k])[:10] for k in ("final_on", "comments_close", "proposed_on") if row.get(k)]
    return max(dates, default="")


def score(row: dict, query: str) -> int:
    """How well a rule matches the query. 0 means it does not match."""
    terms = words(query)
    if not terms:
        return 0
    wanted = " ".join(terms)
    if wanted in {" ".join(words(row.get("docket"))), " ".join(words(row.get("short")))}:
        return 1000
    title = set(words(row.get("title")))
    ids = set(words(row.get("docket"))) | set(words(row.get("short")))
    rest = set(words(row.get("abstract"))) | set(words(row.get("agency")))
    total = 0
    for t in terms:
        if t in title:
            total += 3
        elif t in ids:
            total += 2
        elif t in rest:
            total += 1
        else:
            return 0  # every word must appear somewhere
    return total


def rank(rows: list[dict], query: str = "", sort: str = "relevance") -> list[dict]:
    """The rows that match the query, in the requested order. An empty query keeps every row."""
    if sort not in SORTS:
        raise ValueError(f"sort must be one of {', '.join(SORTS)}")
    if words(query):
        scored = [(score(r, query), r) for r in rows]
        rows = [r for s, r in scored if s > 0]
        scores = {id(r): s for s, r in scored}
    else:
        scores = {}
    by_date = sorted(rows, key=latest_date, reverse=True)
    if sort == "date":
        return by_date
    # relevance: best match first; ties (and an empty query) keep ready, requested, summary, newest first
    return sorted(
        by_date, key=lambda r: (-scores.get(id(r), 0), STATUS_ORDER.get(r.get("status"), 9))
    )
