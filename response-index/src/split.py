"""A general reader for response-to-comments documents whose layout parse.py (the LCRI layout) does
not know.

Every EPA response document we sampled (air, water, waste and chemicals; 78 to 1,157 pages) has the
same skeleton, whatever its wording:

    4.2.2.8 NOx Emissions Reduction Assumptions      a topic heading
    Comment:                                         a comment: the commenter's own words, or EPA's
    Commenter (0295) states the proposed FIP ...     summary of one or more comments
    Response:                                        EPA's answer, up to the next comment or heading
    The EPA was not required to ...

So the text is split at its response markers ("Response:", "EPA Response:"). The comment a response
answers is the text before it, back to the previous response or the heading. A heading with
"Response" in its title ("24.1.9 EPA's General Response: Market Impacts") opens a response too,
answering the excerpts listed before it. A response ends at the
next heading or comment marker ("Comment:", "Comment 4.4.1.3-02:", "Excerpt from Public Comment",
"Public Comment Summary:"). Some documents have no comment markers at all; there a comment also
starts at a line such as "Several commenters ..." or "An industry trade organization (0139) ...".

Commenters are found by their document numbers in the docket, which every sampled document gives in
one of these forms: "(0360)", "(0128, 0129, 0133)", "Commenters -0192 and -0200", "(Doc. #1118" or
the full "EPA-HQ-OW-2021-0736-0858". Full IDs count only in the comment: in a response they are
usually EPA's own supporting documents ("the screening memorandum, EPA-HQ-OAR-2021-0668-0150").
"""

from __future__ import annotations

import re
from collections import Counter
from dataclasses import dataclass, field

RESPONSE = re.compile(r"^(?:The\s+)?(?:EPA|Agency)?(?:['’]s)?\s*Responses?\s*:\s*", re.IGNORECASE)
COMMENT = re.compile(
    r"^(?:(?:Public\s+)?Comments?(?:\s+Summary)?(?:\s+[\d.]+(?:[-‐‑–]\d+)?)?\s*:"
    r"|Excerpt\s+from\s+(?:Public\s+)?Comment\b)\s*",
    re.IGNORECASE,
)
ENTRY_HEADER = re.compile(
    r"\(Doc\.\s*#\s*\d"
)  # the LCRI layout: "Organization (Doc. #1118, SBC-...)"
# Where a document has no comment markers: a line naming commenters, after a response.
COMMENT_START = re.compile(
    r"^(?:One|Some|Several|Many|Most|Two|Three|Four|Five|A few|A number of|Multiple|Numerous|Other|"
    r"Another|An?)\b[^.]{0,80}(?:\bcommenters?\b|\(\d{4})"
)
NUMBERED = re.compile(r"^(\d{1,2}(?:\.\d{1,2}){0,5})\.?\s+([A-Z].{2,150}?)\s*$")
SECTION = re.compile(
    r"^Section\s+(\d{1,2}(?:\.\d{1,2}){0,5})\s*(?:[–—-]\s*)?([A-Z0-9].{2,150}?)\s*$"
)
CODE_HEADING = re.compile(r"^EPA Response to Comment Code\s+(\d{1,2}(?:\.\d+){0,4})\s*$")
CITATION = re.compile(
    r"(?:Fed\.|F\.?\s?R\.?|C\.?F\.?R\.?|U\.?\s?S\.?\s?C?\.?|F\.\s?\d|S\.\s?Ct)(?:\s|$)"
)
TOC = re.compile(r"\.{5,}")
PAGE_ONLY = re.compile(
    r"^(?:\d{1,4}|[ivxlc]{1,7}|\d{1,2}-\d{1,4}|Page \d+(?: of \d+)?)$", re.IGNORECASE
)

FULL_ID = re.compile(r"\b([A-Z]{2,6}-(?:HQ-)?[A-Z]{2,6}-\d{4}-\d{4})-(\d{4,5})\b")
DOC_NUMBER = re.compile(r"\(Doc\.\s*#\s*(\d{1,5})")
IN_PARENS = re.compile(r"\(\s*(\d{4}(?:\s*(?:,|;|and|&)\s*\d{4})*)\s*\)")
AFTER_DASH = re.compile(
    r"\b[Cc]ommenters?\s+((?:[-‐‑–]\s?\d{4}(?:\s*(?:,\s*and|,|and|&)\s*)?)+)"
)
YEARS = range(1950, 2040)  # "(2020)" is a year, not document 2020
# "EPA-HQ-OW-2021-0736-0677-A1, Excerpt 2(Aaron Poplack):", after "Excerpt from Public Comment"
ORGANIZATION = re.compile(r"^[A-Z]{2,6}-[\w-]+(?:,\s*Excerpt\s*\d+)?\s*\(([^)]{2,120})\)")
# "24.1.9 EPA's General Response: Market Impacts" answers the excerpts listed before it.
RESPONSE_TITLE = re.compile(r"\bResponses?\b", re.IGNORECASE)
LCRI_ORGANIZATION = re.compile(r"^(.*?)\s*\(Doc\.\s*#")


@dataclass
class Item:
    """One response and the comment it answers."""

    section: str  # "4.2.2.8", or "" before the first heading
    title: str
    page: int  # page of the response marker, counting from 1
    comment_start: str  # "marked", "inferred" (a "Several commenters ..." line) or "heading"
    comment_lines: list[str] = field(default_factory=list)
    response_lines: list[str] = field(default_factory=list)

    @property
    def comment(self) -> str:
        return " ".join(" ".join(self.comment_lines).split())

    @property
    def response(self) -> str:
        return " ".join(" ".join(self.response_lines).split())

    def record_ids(self, docket: str) -> list[str]:
        """Commenters cited in the comment, then any more the response names ("the comment (0131)")."""
        found = record_ids(self.comment, docket) + record_ids(self.response, docket, full_ids=False)
        return list(dict.fromkeys(found))

    def organization(self) -> str | None:
        first = self.comment_lines[0] if self.comment_lines else ""
        m = ORGANIZATION.match(first) or LCRI_ORGANIZATION.match(first)
        return " ".join(m.group(1).split()) or None if m else None


def record_ids(text: str, docket: str, full_ids: bool = True) -> list[str]:
    """Docket documents the text cites as comments, in order: "EPA-HQ-OW-2021-0736-0858"."""
    numbers: list[str] = []
    if full_ids:
        numbers += [n for d, n in FULL_ID.findall(text) if d == docket]
    numbers += DOC_NUMBER.findall(text)
    for group in IN_PARENS.findall(text):
        found = re.findall(r"\d{4}", group)
        if not all(int(n) in YEARS for n in found):
            numbers += found
    for group in AFTER_DASH.findall(text):
        numbers += re.findall(r"\d{4}", group)
    return list(dict.fromkeys(f"{docket}-{int(n):04d}" for n in numbers))


def said_by(text: str, docket: str) -> dict[str, str]:
    """record_id -> the sentences about that commenter, where the agency summarised several at once.
    "Commenter -0134 stated ... The commenter added ... Commenter -0105 asked ...": a sentence with no
    number belongs to whoever was named last. "Several commenters ..." belongs to everyone."""
    everyone = record_ids(text, docket)
    out: dict[str, list[str]] = {r: [] for r in everyone}
    current = everyone
    for sentence in re.split(r"(?<=[.?!])\s+(?=[A-Z])", text):
        named = record_ids(sentence, docket)
        if named:
            current = named
        elif re.match(
            r"(?:Several|Some|Many|Numerous|Other|These|Multiple)\s+commenters", sentence
        ):
            current = everyone
        for r in current:
            out[r].append(sentence)
    return {r: " ".join(s) or text for r, s in out.items()}


def heading(line: str) -> tuple[str, str] | None:
    """("4.2.2.8", "NOx Emissions Reduction Assumptions") for a topic heading, else None."""
    m = CODE_HEADING.match(line)
    if m:
        return m.group(1), ""
    m = SECTION.match(line) or NUMBERED.match(line)
    if not m or TOC.search(line) or line.rstrip()[-1] in ".,;:":
        return None
    number, title = m.group(1), m.group(2)
    if CITATION.match(title):  # "85 Fed. Reg. 42074", wrapped to the start of a line
        return None
    if "." not in number and not line.startswith("Section"):
        # "1 General Matters" is a heading; "12 Commenters argued that" is a wrapped sentence.
        words = re.findall(r"[A-Za-z]+", title)
        small = {"a", "an", "and", "the", "of", "for", "to", "in", "on", "or", "by", "with"}
        if len(title) > 80 or sum(w[0].isupper() for w in words if w not in small) < len(words) / 2:
            return None
    return number, title


def furniture(pages: list[str]) -> set[str]:
    """Running heads and footers: among each page's first and last three lines, those repeated on at
    least a fifth of the pages. (Only there: "Comments document." repeats in the body too.)"""
    counts: Counter[str] = Counter()
    for page in pages:
        lines = [line.strip() for line in page.split("\n") if line.strip()]
        counts.update(set(lines[:3] + lines[-3:]))
    least = max(3, len(pages) // 5)
    return {
        line for line, n in counts.items()
        if n >= least and line and len(line) < 200 and not RESPONSE.match(line) and not COMMENT.match(line)
    }  # fmt: skip


def split(text: str) -> list[Item]:
    """Every response in the document, with the comment before it. Pages are separated by form
    feeds, as pdftotext writes them."""
    pages = text.split("\f")
    skip = furniture(pages)
    items: list[Item] = []
    section, title = "", ""
    comment: list[str] = []
    start = "heading"
    open_item: Item | None = None  # the response being read, until a comment or heading ends it
    for page_number, page in enumerate(pages, 1):
        for raw in page.split("\n"):
            line = raw.strip()
            if not line or line in skip or PAGE_ONLY.match(line) or TOC.search(line):
                continue
            h = heading(line)
            if h:
                section, title = h
                if RESPONSE_TITLE.search(title):  # the heading itself opens a response
                    open_item = Item(section, title, page_number, start, comment)
                    items.append(open_item)
                else:
                    open_item = None
                comment, start = [], "heading"
                continue
            m = RESPONSE.match(line)
            if m:
                open_item = Item(section, title, page_number, start, comment)
                if line[m.end() :]:
                    open_item.response_lines.append(line[m.end() :])
                items.append(open_item)
                comment, start = [], "heading"
                continue
            marked = COMMENT.match(line)
            if marked or ENTRY_HEADER.search(line):
                if open_item is not None:  # a new comment; several in a row share one response
                    open_item, comment = None, []
                start = "marked"
                rest = line[marked.end() :] if marked else line
                if rest:
                    comment.append(rest)
                continue
            if open_item is not None and COMMENT_START.match(line):
                open_item, comment, start = None, [line], "inferred"
                continue
            if open_item is not None:
                open_item.response_lines.append(line)
            else:
                comment.append(line)
    return [it for it in items if it.comment_lines or it.response_lines]
