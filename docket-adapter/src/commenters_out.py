"""commenters.parquet from DOCKET's titles, in data-processor's columns plus `method`.

`method` says what a row rests on:

  title_rules     data-processor/src/commenters.py, plain rules and no model: the title names an
                  organization or a campaign in so many words, or says the comment is anonymous
  filed_as        the rules found nothing, but the agency filed the comment as an organization's or
                  a government's, and the title names no person or job beside it. The name in the
                  title is written. On by default: eval/merged.py checks it against the names the
                  agency gives in its response documents. merge.py --no-filed-as turns it off
  unresolved      neither: a person, or an organization whose name does not say so. organization is
                  null, never guessed

data-processor and the published analysis do not use `filed_as`. The analysis (outcome-graph's
analysis.commenter_type) reads the sender's name alone, with a longer list of words.
"""

from __future__ import annotations

import re

import pyarrow as pa

from paths import borrow
from people import JOB, SPLIT, is_name

rules = borrow("data-processor", "commenters")

SCHEMA = rules.COMMENTER_SCHEMA.append(pa.field("method", pa.string()))
FILED_AS = re.compile(r"^(?:Company/Organization Comment|Government \w+)$")
INITIAL = re.compile(r"\b[A-Z]\.\s")  # "P. Q. Sample": a person, whatever the comment is filed as
ET_AL = re.compile(r",?\s+et\.? al\b\.?", re.IGNORECASE)


def as_record(row: dict) -> dict:
    """A DOCKET row in the shape commenters.py reads."""
    return {
        "data": {
            "id": row["Document ID"],
            "attributes": {
                "title": row.get("Title"),
                "organization": row.get("Organization Name") or None,
                "govAgency": row.get("Government Agency") or None,
                "firstName": row.get("First Name") or None,
                "lastName": row.get("Last Name") or None,
            },
        }
    }


def _key(name: str) -> str:
    return re.sub(r"\W+", " ", name.casefold().replace("&", "and")).strip()


def senders(rows: list[dict]) -> set[str]:
    """Each part of each title's sender, to recognize an organization named on its own elsewhere."""
    found = (rules.SUBMITTED.match(" ".join((r.get("Title") or "").split())) for r in rows)
    return {_key(p) for m in found if m for p in rules.ACRONYM.sub("", m[1]).split(",")}


def filed_as_organization(row: dict, known: frozenset | set = frozenset()) -> str | None:
    """The name in the title of a comment the agency filed as an organization's. None when it comes
    with a person or a job ("Jane Doe, Toy Farms"), or when two words run into an organization that
    another title names ("Jane Doe Toy Rivers Center"). A name alone is taken as the agency filed
    it."""
    title = " ".join((row.get("Title") or "").split())
    m = rules.SUBMITTED.match(title)
    if not m or not FILED_AS.match(row.get("Document Subtype") or ""):
        return None
    name = ET_AL.sub("", rules.ACRONYM.sub("", m[1])).strip(" .")
    parts = [p.strip() for p in SPLIT.split(name)]
    if not name or INITIAL.search(name):
        return None
    if "," in name and any(is_name(p) or JOB.search(p) for p in parts):
        return None
    words = name.split()
    if is_name(" ".join(words[:2])) and len(words) > 3 and _key(" ".join(words[2:])) in known:
        return None
    return name


def commenter_rows(rows: list[dict], filed_as: bool = True) -> list[dict]:
    out = []
    known = senders(rows) if filed_as else set()
    for row, found in zip(rows, rules.commenters([as_record(r) for r in rows]), strict=True):
        if found["organization"] or found["kind"] == "anonymous":
            out.append(found | {"method": "title_rules"})
        elif filed_as and (name := filed_as_organization(row, known)):
            out.append(found | {"organization": name, "kind": "organization", "method": "filed_as"})
        else:
            out.append(found | {"method": "unresolved"})
    return out
