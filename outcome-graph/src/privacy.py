"""Keep private commenters' names and contact details out of what the app serves and the repo ships.

EPA's response documents name every commenter, people included. CONTRIBUTING.md says people's names are
never published, so a person becomes "Individual commenter 12" wherever the app loads its data
(store.py). Text masks keep the length of the text, because excerpts point into letters by position.
"""

from __future__ import annotations

import re

BLANK = "█"
_PSEUDONYM = re.compile(r"^individual commenter \d+$", re.IGNORECASE)
# surnames that an organization pattern would catch: "Jo Chambers" is not a chamber of commerce
_SURNAME = re.compile(r"^[a-z'\-]+( [a-z]\.?)? (chambers|councilman|[a-z]+mayor)$", re.IGNORECASE)
# EPA's own note on a partial name: "Pat (no surname provided)"
_NO_SURNAME = re.compile(r"\b(no surname|surname not) provided", re.IGNORECASE)
# labels the classifier could not place: two or three plain words ("pat example"), or a couple ("Pat and Jo Example")
_PLAIN = re.compile(r"^[a-z'\-]+\.?( [a-z]\.| van| von| de| la){0,2} [a-z'\-]+$", re.IGNORECASE)
_COUPLE = re.compile(r"^[a-z'\-]+( [a-z'\-]+\.?)? and [a-z'\-]+( [a-z'\-]+){1,2}$", re.IGNORECASE)
_NOT_A_NAME = re.compile(r"\b(the|of|for|on|we|public|comment|unknown)\b", re.IGNORECASE)

# organizations whose names look like a person's (two to four capitalized words), with their real group
ORGANIZATIONS = {
    "aft pennsylvania": "labor",
    "beyond plastics": "advocacy",
    "children's wisconsin": "other",
    "clarksburg water board": "utility",
    "consumer reports": "advocacy",
    "dade branch": "advocacy",
    "defend our health": "advocacy",
    "duck river utility commission": "utility",
    "ecology center": "advocacy",
    "environment america": "advocacy",
    "flint community lab": "advocacy",
    "flint rising": "advocacy",
    "flow-liner systems": "industry",
    "gfl environmental": "industry",
    "green america": "advocacy",
    "gujarat fluorochemicals limited": "industry",
    "hnoj laudato si' circle": "advocacy",
    "michigan farm bureau": "trade",
    "milwaukee water commons": "advocacy",
    "occupational knowledge international": "advocacy",
    "pfas project lab": "academic",
    "rti international": "academic",
    "us army": "federal",
    "virginia health catalyst": "advocacy",
}

_EMAIL = re.compile(r"[\w.+-]+@[\w-]+\.[\w.-]+")
_PHONE = re.compile(r"(?<!\d)(?:\+?1[ .-]?)?\(?\d{3}\)?[ .-]{0,2}\d{3}[ .-]\d{4}(?!\d)")
_STREET = re.compile(
    r"\b\d{1,6} (?:[NSEW]\.? )?(?:[A-Z][\w.]+ ){1,3}"
    r"(?:Street|St|Avenue|Ave|Road|Rd|Drive|Dr|Lane|Ln|Blvd|Boulevard|Court|Ct|Way|Place|Pl)\b"
)
_SIGN_OFF = re.compile(
    r"\b(?:sincerely|regards|respectfully(?: submitted)?|yours truly)\b[\s,.]*(?P<name>.{1,300})$",
    re.IGNORECASE | re.DOTALL,
)


def organization_kind(label: str | None) -> str | None:
    """The group of an organization whose name looks like a person's, or None."""
    return ORGANIZATIONS.get((label or "").strip().lower().replace("\u2019", "'"))


def is_person(label: str | None, stakeholder: str | None = None) -> bool:
    """`stakeholder` is the classifier's group. "other" means no group matched, so the name's shape decides."""
    s = (label or "").strip()
    if organization_kind(s):
        return False
    if (
        stakeholder == "individual"
        or _PSEUDONYM.match(s)
        or _SURNAME.match(s)
        or _NO_SURNAME.search(s)
    ):
        return True
    if stakeholder != "other" or _NOT_A_NAME.search(s):
        return False
    s = re.sub(r"\s+[-\u2013]\s.*$", "", s)  # "Pat Example - resident"
    return bool(_PLAIN.match(s) or _COUPLE.match(s))


def pseudonym(org_id: str) -> str:
    """One stable label per person, from the node id: org:12 -> "Individual commenter 12"."""
    return f"Individual commenter {org_id.rsplit(':', 1)[-1]}"


def _blank(s: str) -> str:
    return re.sub(r"\w", BLANK, s)


def names_pattern(names) -> re.Pattern | None:
    """Full names only: a lone surname or initial would blank ordinary words."""
    full = sorted(
        {n.strip() for n in names if len(n.split()) >= 2 and len(n.strip()) > 5},
        key=len,
        reverse=True,
    )
    return (
        re.compile(r"(?<!\w)(?:" + "|".join(map(re.escape, full)) + r")(?!\w)", re.IGNORECASE)
        if full
        else None
    )


def mask_text(
    text: str | None, names: re.Pattern | None = None, sign_off: bool = False
) -> str | None:
    """Blank emails, phone numbers, street addresses, known names and sign-offs. Same length out."""
    if not isinstance(text, str) or not text:
        return text
    for rx in (_EMAIL, _PHONE, _STREET):
        text = rx.sub(lambda m: _blank(m.group(0)), text)
    if names:
        text = names.sub(lambda m: _blank(m.group(0)), text)
    if sign_off and (m := _SIGN_OFF.search(text)):
        text = text[: m.start("name")] + _blank(m.group("name"))
    return text


def hide_people(nodes: list[dict]) -> dict[str, str]:
    """Relabel every person among the commenter nodes in place. Returns real label -> new label."""
    renamed = {}
    for n in nodes:
        if n.get("kind") == "org" and (kind := organization_kind(n.get("label"))):
            n["stakeholder"] = kind
        elif n.get("kind") == "org" and is_person(n.get("label"), n.get("stakeholder")):
            n["stakeholder"] = "individual"
            if not _PSEUDONYM.match(n["label"].strip()):
                real, n["label"] = n["label"], pseudonym(n["id"])
                renamed[real] = n["label"]
    return renamed
