"""Who sent each comment, by organization only: commenters.parquet.

Regulations.gov names the sender in the comment's title ("Comment submitted by Sierra Club and
Earthjustice") and, for some agencies, in an organization field that people also fill with their
own name. Personal names are never written (CONTRIBUTING.md): a name counts as an organization only
when it says so itself ("Association", "LLC", "Department of"), and anything else is an individual.
That loses an organization with a bare name ("Rio Tinto") rather than print a person's.
"""

from __future__ import annotations

import re
from collections import Counter

import pyarrow as pa

COMMENTER_SCHEMA = pa.schema(
    [
        ("record_id", pa.string()),
        ("organization", pa.string()),  # null unless kind is organization or campaign
        ("kind", pa.string()),  # organization, campaign, individual, anonymous or unknown
    ]
)

# Words that make a name an organization's. Words that are also common surnames or given names
# (Church, Power, Banks, Law, Grant, Price, Field) are left out on purpose.
MARKER = re.compile(
    r"\b(?:LLC|L\.L\.C\.|LLP|Inc|Incorporated|Corp|Corporation|Company|Co\.|Ltd|Limited|L\.P\.|"
    r"Associations?|Assoc\.|Institutes?|Council|Coalition|Alliance|Federation|Foundation|Society|"
    r"Network|Committee|Commission|Conference|League|Consortium|Partnership|Union|AFL-CIO|"
    r"Chamber of Commerce|Departments?|Dept\.?|Agency|Authority|Bureau|Board of|"
    r"Office of the|Division of|"
    r"District|Administration|Ministry|Attorneys? General|City of|Town of|Village of|Township|"
    r"County|State of|Commonwealth of|Tribes?|Tribal|Pueblo of|Rancheria|Navajo Nation|"
    r"University|Universidad|College of|School of|Hospital|Center for|Centers for|Clinic|"
    r"Sierra Club|Earthjustice|Greenpeace|Riverkeeper|Waterkeepers?|Audubon|"
    r"Defenders of|Friends of|"
    r"Citizens for|Physicians for|Moms|Action Fund|Defense Fund|Defense Council|Trust for|"
    r"Utilities|Water Works|Waterworks|Industries|Manufacturers|Technologies|Laboratories|"
    r"Services)(?!\w)"
)
# Ordinary words that show a phrase is not a person's name ("Clean Water and Air Alliance").
SUBJECT = re.compile(
    r"\b(?:water|air|clean|health|environment(?:al)?|energy|natural|resources?|public|safety|national|"
    r"american|community|parks?|wildlife|fish|forest|transportation|agriculture|commerce|economic|"
    r"science|chamber|drinking|sewer|sanitation|labor|consumer|lung|asthma|allergy)\b",
    re.IGNORECASE,
)
SUFFIX = re.compile(r",\s*(?=(?:Inc|LLC|L\.L\.C|LLP|Ltd|Corp|Co|L\.P)\b)")
ACRONYM = re.compile(r"\s*\([^)]*\)")
SUBMITTED = re.compile(r"^\s*Comments?\s+(?:submitted|sent|from)?\s*(?:by|from)?\s+(.+)$", re.I)
CAMPAIGN = re.compile(
    r"^\s*Mass (?:Comment|Mail) Campaign(?:\s+sponsor(?:ed|ing) by\s+(.+))?", re.I
)
JOINER = r"(?:and|&|of the|of|from|with|at)"
ON_BEHALF = re.compile(r"\bon behalf of\b|\bfor and on behalf of\b|\brepresenting\b", re.I)


def _like_a_person(text: str) -> bool:
    words = text.split()
    return (
        2 <= len(words) <= 4
        and all(w[:1].isupper() for w in words)
        and not MARKER.search(text)
        and not SUBJECT.search(text)
    )


def organization(name: str | None) -> str | None:
    """The organizations in a sender's name, without any person named beside them. None if there is
    none: "Jane Doe, Director, Sierra Club" is "Sierra Club", and "Jane Doe" is nobody here."""
    name = " ".join((name or "").split())
    name = ON_BEHALF.split(SUFFIX.sub(" ", ACRONYM.sub("", name)))[-1]
    kept = []
    for part in re.split(r"[,;]|\s[-–—/]\s|\bc/o\b", name):
        part = re.sub(r"^\s*and\s+", "", part).strip(" .&")
        sides = re.split(rf"\s+{JOINER}\s+", part)
        while len(sides) > 1 and _like_a_person(sides[0]):  # "Jane Doe and Sierra Club"
            part = re.sub(rf"^\s*{JOINER}\s+", "", part[len(sides.pop(0)) :])
        while len(sides) > 1 and _like_a_person(sides[-1]):  # "Sierra Club and Jane Doe"
            part = re.sub(rf"\s+{JOINER}\s*$", "", part[: -len(sides.pop())])
        if MARKER.search(part):
            kept.append(part)
    if not kept:
        return None
    return kept[0] if len(kept) == 1 else f"{', '.join(kept[:-1])} and {kept[-1]}"


def commenter(record: dict) -> dict:
    """One row: the record, the organization that sent it if any, and what kind of sender it was."""
    data = record["data"]
    a = data["attributes"]
    title = " ".join((a.get("title") or "").split())
    row = {"record_id": data["id"], "organization": None, "kind": "unknown"}
    if m := CAMPAIGN.match(title):
        sponsor = organization(m.group(1))
        return row | {"kind": "campaign", "organization": "Mass comment campaign"
                      + (f" sponsored by {sponsor}" if sponsor else "")}  # fmt: skip
    person = [str(a.get(k) or "").strip().casefold() for k in ("firstName", "lastName")]
    for field in (a.get("organization"), a.get("govAgency")):
        # people type their own name into the organization field
        if field and all(person) and all(p in field.casefold() for p in person):
            continue
        if org := organization(field):
            return row | {"organization": org, "kind": "organization"}
    if re.match(r"anonymous\b", title, re.I):
        return row | {"kind": "anonymous"}
    m = SUBMITTED.match(title)
    if m and (org := organization(m.group(1))):
        return row | {"organization": org, "kind": "organization"}
    return row | {"kind": "individual" if m or any(person) else "unknown"}


def _key(org: str) -> str:
    return re.sub(r"[^a-z0-9]+", " ", org.casefold()).strip()


def commenters(records: list[dict]) -> list[dict]:
    """Rows for every record, with one spelling per organization: the one its letters use most."""
    rows = [commenter(r) for r in records]
    spellings: dict[str, Counter] = {}
    for r in rows:
        if r["organization"]:
            spellings.setdefault(_key(r["organization"]), Counter())[r["organization"]] += 1
    for r in rows:
        if r["organization"]:
            r["organization"] = spellings[_key(r["organization"])].most_common(1)[0][0]
    return rows
