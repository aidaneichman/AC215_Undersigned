"""Regulations.gov (API key in API_DATA_GOV_KEY): find a final rule's response-to-comments document
in its docket, and download it.

A docket's supporting documents often include other rules' response documents, cited as references
(the lead and copper docket holds EPA's PFAS and 2020 lead rule responses too). So a title has to
say "response(s) to comments" AND share the rule's distinctive words: "Lead and Copper Rule
Improvements" matches the rule "...Lead and Copper: Improvements (LCRI)", while "PFAS National
Primary Drinking Water Regulation" does not, once generic words like "national", "drinking" and
"regulation" are set aside. A title naming the final rule's year scores one point more.

Three more rules, from measuring significant EPA final rules since 2019:
- Drafts are not the response: the versions sent for OMB review under Executive Order 12866, their
  transmittals and redlines, and comment letters that quote "response to comments" are left out.
- The response is posted near the final rule, so documents posted more than a year before or after
  it are left out. This drops another rule's response in a shared docket (the 2019 "waters of the
  United States" response, for the 2023 rule).
- When no title shares the rule's words, a plain title such as "Response to Comments Document"
  (at most one word that is not in the rule's title) is taken, the one posted nearest the rule.

Many rules have no such document: the agency answers comments in the final rule's preamble. Then
nothing is picked, and the caller says so.
"""

from __future__ import annotations

import datetime as dt
import os
import re
from pathlib import Path

import httpx

API = "https://api.regulations.gov/v4"
RESPONSE = re.compile(
    r"respon\w*\s+to\s+(?:the\s+)?(?:public\s+)?comments?|comments?\s+(?:and\s+)?response",
    re.IGNORECASE,
)
GENERIC = {"national", "primary", "drinking", "water", "regulation", "regulations", "rule", "rules", "final", "proposed",
           "public", "comment", "comments", "response", "responses", "document", "report", "usepa", "epa", "the", "and",
           "for", "of", "on", "to", "in", "a", "an", "program", "programs", "standards", "standard", "requirements"}  # fmt: skip
NOT_THE_RESPONSE = re.compile(
    r"\bdraft\s+(?:\w+\s+)?respon|\be\.?\s?o\.?\s?12866\b|executive order 12866|\bomb review\b|\btransmittal\b"
    r"|\bpassback\b|\brlso\b|\bredline\b|\bletter from\b",
    re.IGNORECASE,
)
MIN_SHARED = 2  # distinctive words a title must share with the rule's title
MAX_OTHER_WORDS = 1  # a plain title may have this many distinctive words not in the rule's title
WINDOW_DAYS = 365  # how far from the final rule the response may be posted
MAX_PAGES = 20  # 250 documents a page


class RegulationsGovFailed(RuntimeError):
    """No key, or Regulations.gov did not answer."""


def distinctive(title: str | None) -> set[str]:
    """The title's words that say which rule it is: no generic words, no numbers, no short words."""
    return {
        w for w in re.findall(r"[a-z]+", (title or "").lower()) if len(w) > 2 and w not in GENERIC
    }


def is_response(title: str) -> bool:
    """A response-to-comments title that is not a draft, an OMB-review version or a comment letter."""
    return bool(RESPONSE.search(title)) and not NOT_THE_RESPONSE.search(title)


def score(doc_title: str, rule_title: str, final_year: str | None) -> int:
    """0 when the title is not a response-to-comments document for this rule."""
    if not is_response(doc_title):
        return 0
    shared = len(distinctive(doc_title) & distinctive(rule_title))
    if shared < MIN_SHARED:
        return 0
    return shared + (1 if final_year and final_year in doc_title else 0)


def is_plain(doc_title: str, rule_title: str) -> bool:
    """A title that names no other rule: "Response to Comments Document", "Response to Comments on NPRM"."""
    return len(distinctive(doc_title) - distinctive(rule_title)) <= MAX_OTHER_WORDS


def days_apart(posted: str | None, final_on: str | None) -> int:
    """Days between the document's posting and the final rule; 0 when either date is missing."""
    if not posted or not final_on:
        return 0
    return abs((dt.date.fromisoformat(posted[:10]) - dt.date.fromisoformat(final_on[:10])).days)


def pick_response_document(docs: list[dict], rule_title: str, final_on: str | None) -> dict | None:
    """The supporting document most likely to be this rule's response to comments, or None.
    Highest score first, ties to the most recently posted; failing that, the plain-titled response
    posted nearest the rule."""
    year = (final_on or "")[:4] or None
    near = [
        d
        for d in docs
        if is_response(d["title"]) and days_apart(d.get("posted"), final_on) <= WINDOW_DAYS
    ]
    scored = [(score(d["title"], rule_title, year), d.get("posted") or "", d) for d in near]
    scored = [s for s in scored if s[0] > 0]
    if scored:
        return max(scored, key=lambda s: (s[0], s[1]))[2]
    plain = [d for d in near if is_plain(d["title"], rule_title)]
    if not plain:
        return None
    return min(plain, key=lambda d: (days_apart(d.get("posted"), final_on), d.get("posted") or ""))


def _key() -> str:
    key = os.environ.get("API_DATA_GOV_KEY", "")
    if not key:
        raise RegulationsGovFailed("API_DATA_GOV_KEY is not set")
    return key


# downloads.regulations.gov answers 403 to clients that do not look like a browser; this is the
# header data-collector uses for the same files, and it still names the project.
USER_AGENT = (
    "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) "
    "Chrome/124.0 Safari/537.36 Undersigned-AC215/0.1"
)


def _client() -> httpx.Client:
    return httpx.Client(timeout=60, headers={"User-Agent": USER_AGENT}, follow_redirects=True)


def _get(c: httpx.Client, path: str, params: dict) -> dict:
    try:
        r = c.get(f"{API}/{path}", params={**params, "api_key": _key()})
        r.raise_for_status()
        return r.json()
    except (httpx.HTTPError, ValueError) as e:
        raise RegulationsGovFailed(
            f"Regulations.gov request failed: {type(e).__name__}"
        ) from e  # no URL: it holds the key


def supporting_documents(docket: str) -> list[dict]:
    """Every "Supporting & Related Material" document in the docket: id, title, posted date."""
    out: list[dict] = []
    with _client() as c:
        for page in range(1, MAX_PAGES + 1):
            d = _get(c, "documents", {"filter[docketId]": docket, "filter[documentType]": "Supporting & Related Material",
                                      "page[size]": 250, "page[number]": page})  # fmt: skip
            out += [{"id": x["id"], "title": x["attributes"].get("title") or "", "posted": (x["attributes"].get("postedDate") or "")[:10]}
                    for x in d.get("data") or []]  # fmt: skip
            if not (d.get("meta") or {}).get("hasNextPage"):
                break
    return out


def pdf_url(document_id: str) -> str | None:
    """The document's PDF: its own file, or else its first PDF attachment."""
    with _client() as c:
        d = _get(c, f"documents/{document_id}", {"include": "attachments"})
    files = list((d.get("data") or {}).get("attributes", {}).get("fileFormats") or [])
    for att in d.get("included") or []:
        files += att.get("attributes", {}).get("fileFormats") or []
    for f in files:
        if (f.get("format") or "").lower() == "pdf" and f.get("fileUrl"):
            return f["fileUrl"]
    return None


def download(url: str, path: Path) -> int:
    """Save the file at url to path (written whole or not at all). Returns its size in bytes."""
    path.parent.mkdir(parents=True, exist_ok=True)
    part = path.with_suffix(path.suffix + ".part")
    try:
        with _client() as c, c.stream("GET", url) as r:
            r.raise_for_status()
            with part.open("wb") as f:
                for chunk in r.iter_bytes():
                    f.write(chunk)
    except httpx.HTTPError as e:
        part.unlink(missing_ok=True)
        raise RegulationsGovFailed(f"Download failed: {type(e).__name__}") from e
    part.replace(path)
    return path.stat().st_size
