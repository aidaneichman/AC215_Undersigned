"""The Federal Register API (public, no key): search any rule, look one up by docket, and group
documents into one row per rulemaking docket.

A rulemaking is identified by its Regulations.gov docket. The API gives it in
`regulations_dot_gov_info.docket_id`; documents filed outside a rulemaking get a catch-all docket
like `ED_FRDOC_0001`, which is skipped. Older entries only list free text in `docket_ids`
("Docket ID ED-2021-OCR-0166", "FRL-5423.2-01-OW"), so the docket is parsed from there instead.

save_rule_texts() saves a docket's proposed and final rules as text, for the proposed-vs-final diff
(response-index/src/rule_diff.py), in the same files rule-passages writes.

Statuses, from the docket's documents:
    final rule published                         awaiting_rtc
    proposed, comment period still open          open_for_comment
    proposed, comment period closed              proposed
"""

from __future__ import annotations

import datetime as dt
import json
import re
from pathlib import Path

import httpx

URL = "https://www.federalregister.gov/api/v1/documents.json"
FIELDS = ("title", "type", "publication_date", "document_number", "docket_ids", "comments_close_on",
          "html_url", "abstract", "agencies", "regulations_dot_gov_info")  # fmt: skip
ORDERS = {"relevance": "relevance", "date": "newest"}
# Notices filed under a rule's docket that are not the rule itself.
SKIP = re.compile(r"public meeting|virtual engagement|expedited approval|correction|methods request|webinar|"
                  r"advisory council|delay of effective|extension of comment", re.IGNORECASE)  # fmt: skip
# The rules the watcher follows every day. Add an entry to follow another agency or CFR part.
WATCH = [
    {"name": "EPA drinking water (40 CFR 141)",
     "conditions": [("conditions[agencies][]", "environmental-protection-agency"),
                    ("conditions[cfr][title]", "40"), ("conditions[cfr][part]", "141")]},
]  # fmt: skip
DOCKET = re.compile(r"\b[A-Z][A-Z0-9]*(?:-[A-Z0-9]+)*-(?:19|20)\d\d(?:-[A-Z0-9]+)+\b")


class SearchFailed(RuntimeError):
    """The Federal Register did not answer, or answered with an error."""


def docket_of(doc: dict) -> str | None:
    """The rulemaking docket a Federal Register document belongs to, or None."""
    info = doc.get("regulations_dot_gov_info") or {}
    d = info.get("docket_id")
    if d and "_FRDOC_" not in d:
        return d
    for raw in doc.get("docket_ids") or []:
        for m in DOCKET.finditer(raw):
            if not m.group(0).startswith("FRL-"):
                return m.group(0).replace("EPA-OW-", "EPA-HQ-OW-")
    return None


def agency_of(doc: dict) -> str | None:
    """The first named agency on the document (sub-offices without a name are skipped)."""
    for a in doc.get("agencies") or []:
        if a.get("name"):
            return a["name"]
    return None


def rules_from(docs: list[dict], today: dt.date, skip: set[str] = frozenset()) -> list[dict]:
    """One row per docket, in the order dockets first appear in `docs` (so a relevance search keeps
    its order). Dockets in `skip` (already built, or already listed) are left out."""
    by: dict[str, list[dict]] = {}
    for doc in docs:
        k = docket_of(doc)
        if k and k not in skip and not SKIP.search(doc.get("title") or ""):
            by.setdefault(k, []).append(doc)
    rows = []
    for docket, ds in by.items():
        ds = sorted(ds, key=lambda d: d["publication_date"])
        finals = [d for d in ds if d["type"] == "Rule"]
        props = [d for d in ds if d["type"] == "Proposed Rule"]
        if not finals and not props:
            continue
        latest = (finals or props)[-1]
        # The newest document can lack an abstract (a short amendment, say), so take the newest one that has it.
        with_abstract = [d for d in finals or props if d.get("abstract")]
        abstract = with_abstract[-1]["abstract"] if with_abstract else None
        close = props[-1].get("comments_close_on") if props else None
        if finals:
            status = "awaiting_rtc"
        elif close and dt.date.fromisoformat(close) >= today:
            status = "open_for_comment"
        else:
            status = "proposed"
        counts = [(d.get("regulations_dot_gov_info") or {}).get("comments_count") for d in ds]
        rows.append({"docket": docket, "title": latest["title"], "agency": agency_of(latest), "status": status,
                     "proposed_on": props[0]["publication_date"] if props else None,
                     "final_on": finals[0]["publication_date"] if finals else None, "comments_close": close,
                     "fr_url": latest.get("html_url"), "abstract": abstract,
                     "comments": max((c for c in counts if c is not None), default=None),
                     "short": None, "bundle_version": None, "asks": None, "changed": None})  # fmt: skip
    return rows


def params(
    conditions: list[tuple[str, str]], order: str = "newest", per_page: int = 100, page: int = 1
) -> list[tuple[str, str]]:
    """Query parameters for one page: rules and proposed rules only, with the fields rules_from needs."""
    return [*conditions, ("conditions[type][]", "RULE"), ("conditions[type][]", "PRORULE"),
            ("order", order), ("per_page", str(per_page)), ("page", str(page)),
            *[("fields[]", f) for f in FIELDS]]  # fmt: skip


def _client() -> httpx.Client:
    return httpx.Client(timeout=20, headers={"User-Agent": "undersigned-rule-intake"})


def fetch(
    conditions: list[tuple[str, str]], order: str = "newest", pages: int = 3, per_page: int = 100
) -> list[dict]:
    """Every document matching the conditions, up to `pages` pages."""
    out: list[dict] = []
    try:
        with _client() as c:
            for page in range(1, pages + 1):
                r = c.get(URL, params=params(conditions, order, per_page, page))
                r.raise_for_status()
                d = r.json()
                out += d.get("results") or []
                if page >= (d.get("total_pages") or 1):
                    break
    except (httpx.HTTPError, ValueError) as e:
        raise SearchFailed(f"Federal Register request failed: {e}") from e
    return out


def search(
    term: str, sort: str = "relevance", today: dt.date | None = None, skip: set[str] = frozenset()
) -> list[dict]:
    """Rules matching a search term, one row per docket, best match (or newest) first."""
    docs = fetch([("conditions[term]", term)], order=ORDERS[sort], pages=1, per_page=50)
    return rules_from(docs, today or dt.date.today(), skip)


def lookup(docket: str, today: dt.date | None = None) -> dict | None:
    """The row for one docket, from all its documents, or None if the Federal Register has none."""
    docs = fetch([("conditions[docket_id]", docket)], pages=1)
    rows = [r for r in rules_from(docs, today or dt.date.today()) if r["docket"] == docket]
    return rows[0] if rows else None


def has_documents(docket: str) -> bool:
    """True when the Federal Register has any document under this docket. lookup() only asks for
    proposed and final rules, so a docket of notices looks empty until this check."""
    query = [("conditions[docket_id]", docket), ("per_page", "1"), ("fields[]", "document_number")]
    try:
        with _client() as c:
            r = c.get(URL, params=query)
            r.raise_for_status()
            return bool(r.json().get("results"))
    except (httpx.HTTPError, ValueError) as e:
        raise SearchFailed(f"Federal Register request failed: {e}") from e


# What rule-passages keeps next to each text (rule-passages/src/rule_passages/collect.py).
TEXT_FIELDS = ("document_number", "title", "type", "publication_date", "citation", "html_url",
               "raw_text_url", "docket_ids", "action", "dates", "abstract")  # fmt: skip


def save_rule_texts(docket: str, out_dir: Path) -> list[str]:
    """Save the docket's proposed and final rules under out_dir/<docket>/: <number>.txt, the raw
    text as served, and <number>.json, its fields. Files already there are not fetched again.
    Returns the document numbers on disk."""
    folder = out_dir / docket
    folder.mkdir(parents=True, exist_ok=True)
    query: list[tuple[str, str]] | None = [
        ("conditions[docket_id]", docket), ("conditions[type][]", "RULE"),
        ("conditions[type][]", "PRORULE"), ("order", "oldest"), ("per_page", "100"),
        *[("fields[]", f) for f in TEXT_FIELDS],
    ]  # fmt: skip
    url: str | None = URL
    saved = []
    try:
        with _client() as c:
            docs: list[dict] = []
            while url:  # next_page_url carries the query on
                r = c.get(url, params=query)
                r.raise_for_status()
                page = r.json()
                docs += page.get("results") or []
                url, query = page.get("next_page_url"), None
            for doc in docs:
                number = doc["document_number"]
                text, meta = folder / f"{number}.txt", folder / f"{number}.json"
                if not text.exists() and doc.get("raw_text_url"):
                    t = c.get(doc["raw_text_url"], timeout=120)
                    t.raise_for_status()
                    text.write_text(t.text, encoding="utf-8")
                if not meta.exists():
                    meta.write_text(json.dumps({k: doc.get(k) for k in TEXT_FIELDS}, indent=2))
                saved.append(number)
    except (httpx.HTTPError, ValueError) as e:
        raise SearchFailed(f"Federal Register request failed: {e}") from e
    return saved
