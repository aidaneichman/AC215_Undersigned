"""Pick the attachment that is the comment, from its text alone.

data-processor picks by attachment title: it skips "Cover page" and the like, then takes the one
titled "Comment". DOCKET has no titles, so the opening of each attachment stands in for them:

    empty     fewer than SHORT characters, only a pointer ("See attached"), or only a date stamp
    signers   a table of who signed a mass mailing: names, cities, zip codes. Never read: it is not
              a letter, and masking could not clean it
    cover     a forwarded email or a transmittal: From, Sent, To and Subject at the top
    exhibit   opens with "Exhibit", "Appendix", "Attachments to", "Figure"
    letter    opens like a comment: names the docket, or is addressed to the agency
    other     anything else, often a study or a report

Which one is taken, in order:

    1. the only one that is not empty, signers, a cover or an exhibit
    2. a letter. Of several, the one that shares most words with the form text, then the longest
    3. none, when the form text is itself a comment, or says anything at all and the attachments are
       only covers and exhibits: they are supporting material
    4. the longest `other`, then the longest cover, then the longest exhibit

When every attachment is empty and there is no form text, the longest scrap is kept.

Longest means the longest under CAP characters, when any is under it.
"""

from __future__ import annotations

import re

from paths import borrow

extract = borrow("data-processor", "extract")

SHORT = 100  # characters; blank scans leave 0 to 40, the shortest real letters have more
CAP = 200_000  # characters; our longest single letter has 164,015
OPENING = 1500
FORM_WORDS = 40  # a form text this long is a comment, not "attached are our comments"

PAGE = re.compile(r"<<PAGE \d+>>\n?")
MAIL = re.compile(r"\b(?:From|Sent|To|Subject|Date)\s*:")
EXHIBIT = re.compile(
    r"^\W*(?:exhibits?|appendix|appendices|figure|table|"
    r"attachments? (?:to|volume|[a-z0-9]{1,2}\b))\b",
    re.IGNORECASE,
)
SIGNERS = re.compile(
    r"\b(?:first|last)[ _]name\b.*\b(?:first|last)[ _]name\b|\bcity\W+state\W+(?:zip|postal)|"
    r"^\W*(?:date submitted|(?:first|last)[ _]name)\b",
    re.IGNORECASE,
)
ADDRESSED = re.compile(
    r"\bdocket\b|\bEPA-HQ-|\bdear\b|\badministrator\b|\bre:|to whom it may concern|"
    r"\bsubmitted (?:via|electronically|by)\b|\bcomments? (?:of|on|from|regarding)\b",
    re.IGNORECASE,
)


def plain(segment: str) -> str:
    return extract.clean_text(PAGE.sub(" ", segment))


def kind_of(segment: str) -> str:
    text = plain(segment)
    if (
        len(text) < SHORT
        or extract.is_attachment_pointer(text)
        or extract.is_submission_header_only(text)
    ):
        return "empty"
    if SIGNERS.search(text[:200]):
        return "signers"
    if len(set(MAIL.findall(text[:400]))) >= 3:
        return "cover"
    if EXHIBIT.match(text):
        return "exhibit"
    return "letter" if ADDRESSED.search(text[:OPENING]) else "other"


def _words(text: str) -> set[str]:
    return set(re.findall(r"[a-z]{4,}", text.casefold()))


def _longest(numbers: list[int], size: dict[int, int]) -> int:
    fits = [i for i in numbers if size[i] <= CAP]
    return max(fits, key=lambda i: (size[i], -i)) if fits else min(numbers, key=size.__getitem__)


def choose(body: str | None, attached: list[str]) -> tuple[int | None, str]:
    """(index of the attachment to read, or None for the form text alone, why)."""
    kinds = [kind_of(a) for a in attached]
    of = {k: [i for i, x in enumerate(kinds) if x == k] for k in ("letter", "other")}
    size = {i: len(plain(a)) for i, a in enumerate(attached)}
    usable = [i for i, k in enumerate(kinds) if k not in ("empty", "signers")]
    if not usable:
        scraps = [
            i
            for i in size
            if size[i]
            and kinds[i] == "empty"
            and not extract.is_attachment_pointer(plain(attached[i]))
        ]
        if scraps and not body:  # better than no letter; route.py sends the record to our collector
            return _longest(scraps, size), "only_scraps"
        return None, "no_attachment_text" if attached else "form_only"
    if len(usable) == 1:
        return usable[0], f"only_{kinds[usable[0]]}"
    if len(of["letter"] + of["other"]) == 1:
        return (of["letter"] + of["other"])[0], "only_one_not_cover_or_exhibit"
    if of["letter"]:
        subject = _words(body or "")
        shared = {i: len(subject & _words(plain(attached[i])[:OPENING])) for i in of["letter"]}
        top = max(shared.values())
        return _longest([i for i in of["letter"] if shared[i] == top], size), "letter"
    if body and (not of["other"] or len(body.split()) >= FORM_WORDS):
        return None, "form_is_the_comment"
    for kind in ("other", "cover", "exhibit"):
        if found := [i for i, k in enumerate(kinds) if k == kind]:
            return _longest(found, size), f"longest_{kind}"
    raise AssertionError("a usable attachment has one of the four kinds")
