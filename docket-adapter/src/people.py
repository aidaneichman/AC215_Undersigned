"""Names of private people, taken out of everything merge.py writes.

The masking is outcome-graph's privacy.mask_text, the function that masked our published letters:
emails, phone numbers, street addresses, known names, and what follows "Sincerely". scrub.py gets
its known names from the response documents' commenter lists. DOCKET has none, so they come from the
titles ("Comment submitted by Jane Doe").

Telling a person from an organization that looks like one ("Trout Unlimited"):

  - DOCKET's document subtype says who a comment is from. In a "Public Comment" the sender is a
    person. In an organization's comment a person is only somebody followed by a job ("Jane Doe,
    Director, Toy Rivers").
  - A name after "My name is" or "Sincerely" is masked wherever it stands.
  - A full name is masked in every letter of the docket. A name with only an initial
    is masked in that person's own letter: anywhere else it could hit the end of "U.S. Something".
"""

from __future__ import annotations

import re
from collections.abc import Iterable

from paths import borrow

privacy = borrow("outcome-graph", "privacy")
senders = borrow("data-processor", "commenters")

FROM_PEOPLE = {
    "",
    "Public Comment",
    "Late Comment",
    "Early Comment",
    "Mass Mail Campaign",  # an organization's says "sponsored by", not "submitted by"
    "Late Mass Mail Campaign",
}
TOKEN = re.compile(r"[^\W\d_]+\.?(?:['’\-][^\W\d_]+\.?)*")
JOB = re.compile(
    r"\b(?:director|president|manager|counsels?|attorney|officer|chair\w*|secretary|treasurer|"
    r"member|professor|engineer|analyst|advis[eo]r|associate|assistant|commissioner|mayor|governor|"
    r"senator|representative|supervisor|superintendent|coordinator|specialist|scientist|partner|"
    r"campaigner|principal|founder|owner|fellow|candidate|chief|administrator|lead|ceo|vp|ph\.?d|"
    r"j\.?d|m\.?d|esq|m\.?s|p\.?e)\b",
    re.IGNORECASE,
)
# Other words that show a two-to-four word phrase is not a name.
NOT_A_NAME = re.compile(
    r"\b(?:the|of|for|on|we|public|comments?|unknown|anonymous|illegible|surname|name|provided|et|al|"
    r"citizens?|concerned|residents?|mother|father|family|taxpayer|voter|pipes?|copper|rule|vice|"
    r"management|senior|executive|general|policy|legislative|congress\w*|staff|student|board|city|"
    r"state|house|north|south|east|west|new|united|states|climate|change|great|lakes|justice|"
    r"affairs|unlimited|practices|church|catholic|inc|llc)\b",
    re.IGNORECASE,
)
# Words no person has for a name. They settle it only for a comment the agency filed as an
# organization's. Words that are also surnames (Rivers, Branch, Stone, Mills) are left out.
OF_A_FIRM = re.compile(
    r"\b(?:nation|village|colony|ranch|farms|consult\w+|group|cent(?:er|re)|products|engineering|"
    r"plumbing|labs?|laborator\w+|cooperatives?|government|conservancy|advocates|logistics|"
    r"cattlemen|manor|fisheries|technology|organization|international|electric|power|realtors|"
    r"real estate|associates|trust|awwa|epa|club|partners|solutions|collaborative|meats|"
    r"contractors|infrastructure|college|parish|watermaster|sequestration|agronomy|communities|"
    r"commodities|capital|future|voters|anglers|kids|assistance|transit|livestock|tours|charters|"
    r"analytical|companies|exchange|project|initiative|campaign|system|research|app)\b",
    re.IGNORECASE,
)
FROM = re.compile(r"\b(?:submitted|sent)\s+(?:by\s+)?(.+)$", re.IGNORECASE)
SPLIT = re.compile(r"[,;/\n]|\s+(?:and|&)\s+|\s+[-–—]\s+")
# What privacy.mask_text leaves, found by eval/privacy_gap.py. Used here only: privacy.py also
# serves the app, and is not changed.
MORE_CONTACTS = re.compile(
    r"[\w.+\-]+\s?@\s?[\w\-]+\s?\.\s?\w{2,}|"  # an email with a stray space in it
    r"(?<![\d.\-/])\(?\d{3}\)?\s?/\s?\d{3}\s?[.\-]\s?\d{4}(?!\d)"  # 555/010-1234
)
# privacy.mask_text masks a sign-off only at the end of a letter.
GIVES_NAME = re.compile(
    r"\b(?i:my name is|sincerely|regards|respectfully(?: submitted)?|yours truly)\b[\s,.:]*"
    r"((?:(?:[A-Z][\w'’\-]+|[A-Z]\.)\s+){1,3}[A-Z][\w'’\-]+)"
)
# Older dockets end a title with the number of the paper filing: "submitted by Pat Sample [W-99-1]".
# Some lack the closing bracket.
FILING_CODE = re.compile(r"\s*\[\(?(?=[^\]]*\d)[A-Z\d .\-]+\]?\s*$")
SUFFIX = {"jr", "sr", "ii", "iii", "iv"}


def is_name(part: str) -> bool:
    words = part.split()
    return (
        2 <= len(words) <= 4
        and all(TOKEN.fullmatch(w) for w in words)
        and any(len(w.strip(".")) >= 3 for w in words)
        and not any(rx.search(part) for rx in (JOB, NOT_A_NAME, senders.MARKER, senders.SUBJECT))
        and privacy.organization_kind(part) is None
    )


def could_be_a_person(name: str) -> bool:
    """Whether a name the agency filed as an organization's may be a person's all the same."""
    return is_name(name) and not OF_A_FIRM.search(name)


def title_of(row: dict) -> str:
    return FILING_CODE.sub("", " ".join((row.get("Title") or "").split()))


def in_title(row: dict) -> set[str]:
    """The people a record's title names. A name alone that could be a person's counts as one,
    whatever the agency filed the comment as."""
    m = FROM.search(title_of(row))
    if not m:
        return set()
    parts = [p.strip() for p in SPLIT.split(senders.ACRONYM.sub("", m[1])) if p.strip()]
    if (row.get("Document Subtype") or "") in FROM_PEOPLE:
        return {p for p in parts if is_name(p)}
    if len(parts) == 1 and could_be_a_person(parts[0]):
        return set(parts)
    after = [*parts[1:], ""]
    return {p for p, job in zip(parts, after, strict=True) if JOB.search(job) and is_name(p)}


def is_full(name: str) -> bool:
    """Both ends are whole words, not initials."""
    words = name.replace(",", "").split()
    return min(len(words[0].strip(".")), len(words[-1].strip("."))) > 1


def spellings(name: str) -> set[str]:
    """A name as letters and email headers write it: "Jane Q. Doe", "Jane Doe", "Doe, Jane"."""
    words = [w for w in name.split() if w.strip(".").casefold() not in SUFFIX]
    if len(words) < 2:
        return {name}
    out = {name, " ".join(words), f"{words[0]} {words[-1]}"}
    if is_full(" ".join(words)):  # "P. Washington" must not turn into "Washington, P."
        out.add(f"{words[-1]}, {words[0]}")
    return out


def names_by_record(rows: Iterable[dict]) -> dict[str, set[str]]:
    return {
        row["Document ID"]: {s for name in found for s in spellings(name)}
        for row in rows
        if (found := in_title(row))
    }


def _flat(text: str) -> str:
    return " ".join(text.casefold().split())


class Masker:
    """mask_text with a docket's names. A docket can name ten thousand people, so each text is tried
    only against the names whose longest word it contains; the result is the same."""

    def __init__(self, names: Iterable[str]):
        self.names = {n for n in names if len(n.split()) >= 2 and len(n) > 5}
        self.by_word: dict[str, list[str]] = {}
        for n in self.names:
            longest = max(re.findall(r"\w+", n.casefold()), key=len)
            self.by_word.setdefault(longest, []).append(n)

    def present(self, text: str, own: Iterable[str] = ()) -> list[str]:
        """The docket's names, and the sender's `own`, that the text holds as whole words."""
        flat = _flat(text)
        words = set(re.findall(r"\w+", flat))
        tried = [n for w in words & self.by_word.keys() for n in self.by_word[w]]
        return [
            n
            for n in [*tried, *own]
            if (f := _flat(n)) in flat and re.search(rf"(?<!\w){re.escape(f)}(?!\w)", flat)
        ]

    def mask(self, text: str | None, own: Iterable[str] = (), sign_off: bool = False):
        if not isinstance(text, str) or not text:
            return text
        # one call, in scrub.py's order: emails, phones, streets, names, then the sign-off
        own = list(own)
        text = privacy.mask_text(
            text, privacy.names_pattern(self.present(text, own)), sign_off=sign_off
        )
        text = MORE_CONTACTS.sub(lambda m: privacy._blank(m[0]), text)
        text = GIVES_NAME.sub(
            lambda m: (
                m[0][: m.start(1) - m.start()] + privacy._blank(m[1]) if is_name(m[1]) else m[0]
            ),
            text,
        )
        for _ in range(3):  # overlaps ("Doe, Jane Roe") need a second look
            names = self.present(text, own)
            if not names and not holds_email(text):
                break
            text = privacy.mask_text(text, privacy.names_pattern(names))
            for n in (n for n in names if len(n) <= 5):  # "Pat S": names_pattern skips these
                text = re.sub(re.escape(n), lambda m: privacy._blank(m[0]), text, flags=re.I)
        return text


def holds_email(text: str | None) -> bool:
    return isinstance(text, str) and bool(privacy._EMAIL.search(text))
