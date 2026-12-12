"""The checks a staff response goes through before it is marked final. Plain code, no model.

    complete   there is a response, and no "[staff: ...]" note is left in it
    comments   every cited comment ID is a letter on this rule, and that letter raises this issue
    quotes     every quotation is in the letter it is cited to, word for word
    sections   every cited CFR section, and paragraph, exists
    revisions  when there is a final rule: a sentence that says the agency revised a section matches a
               change between the proposed and the final text

check(body, facts) takes the text and a Facts and returns one row per check, each with the things it
looked at and the reason each passed or failed. A check with nothing to look at passes and says so.
"""

from __future__ import annotations

import re
from collections.abc import Callable
from dataclasses import dataclass, field

from preamble import words
from rule_text import Para

LABELS = {"complete": "Finished text", "comments": "Cited comments", "quotes": "Quotes", "sections": "Cited sections", "revisions": "Stated revisions"}
TESTS = {"complete": "No note to staff is left in the text.", "comments": "Every cited letter exists and raises this issue.",
         "quotes": "Every quote is in its letter, word for word.", "sections": "Every cited CFR section exists.",
         "revisions": "Where it says the agency changed the rule, the text did change."}  # fmt: skip

COMMENT_ID = re.compile(r"\b[A-Z]{2,10}-(?:[A-Z0-9]+-)*\d{4}-\d{4}-\d{3,6}\b")
PARAS = r"(?:\([A-Za-z0-9]{1,5}\))*"
NUM = rf"\d{{1,4}}\.\d{{1,4}}[a-z]?{PARAS}"
JOIN = rf"(?:\s*(?:,|and|or|through|to|,\s*and|,\s*or)\s*(?:§+\s*)?(?={NUM}))"
CITE = re.compile(rf"(?:§+|\b[Ss]ec(?:tion|tions|s)?\.?|\bCFR(?:\s+part)?)\s*(?:§+\s*)?({NUM}(?:{JOIN}{NUM})*)")
ONE = re.compile(rf"(\d{{1,4}}\.\d{{1,4}}[a-z]?)({PARAS})")
NOTE = re.compile(r"\[\s*(?:staff|note)\b[^\]]*\]", re.IGNORECASE)
TERM_WORDS = 4  # shorter words in quotation marks, with no comment ID after them, are a term, not a quotation


@dataclass
class Facts:
    """What the checks compare the response with. `letter_text` gives a letter's whole text with single
    spaces, or None when the letters are not on this server."""

    raises: set[str]  # every letter that raises the issue, campaign copies and hand-placed letters too
    letters: set[str]  # every letter on the rule
    letter_text: Callable[[str], str | None]
    sections: dict[str, set[str]]  # section -> paragraph paths
    paras: tuple[Para, ...] = ()
    final: bool = False  # the rule is final
    agency: str = "EPA"
    parts: set[str] = field(default_factory=lambda: {"141", "142"})


def _item(what: str, ok: bool, why: str, **more) -> dict:
    return {"what": what, "ok": ok, "why": why, **more}


def _row(key: str, items: list[dict], none: str) -> dict:
    bad = sum(not i["ok"] for i in items)
    return {"key": key, "label": LABELS[key], "test": TESTS[key], "ok": not bad, "n": len(items), "failed": bad, "items": items,
            "why": none if not items else ""}  # fmt: skip


# ------------------------------------------------------------------ comment IDs
def comments(body: str, f: Facts) -> dict:
    items = []
    for cid in dict.fromkeys(COMMENT_ID.findall(body)):
        if cid not in f.letters:
            items.append(_item(cid, False, "No letter on this rule has this ID."))
        elif cid not in f.raises:
            items.append(_item(cid, False, "This letter exists, but it does not raise this issue."))
        else:
            items.append(_item(cid, True, "The letter raises this issue."))
    return _row("comments", items, "No comment ID is cited.")


# ------------------------------------------------------------------ quotations
_flat = lambda s: " ".join(str(s or "").translate({0x2018: "'", 0x2019: "'", 0x201C: '"', 0x201D: '"', 0xA0: " "}).split())


def quotations(body: str) -> list[tuple[str, int, int]]:
    """(text, start, end) of every quotation. Curly marks may hold curly marks; straight ones pair up."""
    out, i = [], 0
    while i < len(body):
        c = body[i]
        if c == "“":
            depth, j = 1, i + 1
            while j < len(body) and depth:
                depth += {"“": 1, "”": -1}.get(body[j], 0)
                j += 1
            if depth:  # never closed: take the rest of the line, so the mistake shows
                j = body.find("\n", i) if "\n" in body[i:] else len(body)
            out.append((body[i + 1 : j - (not depth)], i, j))
            i = j
        elif c == '"' and (end := body.find('"', i + 1)) > 0:
            out.append((body[i + 1 : end], i, end + 1))
            i = end + 1
        else:
            i += 1
    return out


def _within(quote: str, text: str) -> bool:
    """Every piece of the quote, in order. "..." marks words left out, and the last mark may be the
    writer's own comma or full stop."""
    at = 0
    pieces = [p.strip() for p in re.split(r"\[?(?:\.\s?\.\s?\.|…)\]?", _flat(quote))]
    for n, p in enumerate(p for p in pieces if p):
        hit = text.find(p, at)
        if hit < 0 and n == len([p for p in pieces if p]) - 1:
            hit = text.find(p.rstrip(".,;"), at) if len(p) > 1 else -1
        if hit < 0:
            return False
        at = hit + 1
    return bool(pieces and any(pieces))


def quotes(body: str, f: Facts) -> dict:
    items, terms = [], 0
    cited = list(dict.fromkeys(COMMENT_ID.findall(body)))
    for text, _, end in quotations(body):
        after = re.match(r"[\s,.;]*\(((?:[^()]|\([^()]*\))*)\)", body[end : end + 400])
        near = COMMENT_ID.findall(after[1]) if after else []
        rule = [m for c in CITE.finditer(after[1]) for m in ONE.findall(c[1])] if after else []
        if not near and len(text.split()) < TERM_WORDS:
            terms += 1
            continue
        short = text if len(text) < 90 else text[:87].rstrip() + "..."
        if rule and not near:
            hit = any(_within(text, _flat(t)) for p in f.paras if p.section in {s for s, _ in rule} for t in (p.final, p.proposed) if t)
            items.append(_item(short, hit, f"The words are in the rule text of § {rule[0][0]}." if hit else f"These words are not in the rule text of § {rule[0][0]}."))
            continue
        look = near or cited
        texts = {c: f.letter_text(c) for c in look if c in f.letters}
        found = next((c for c, t in texts.items() if t and _within(text, _flat(t))), None)
        if found:
            items.append(_item(short, True, f"Word for word in {found}."))
        elif not look:
            items.append(_item(short, False, "No comment ID is given for this quote."))
        elif texts and all(t is None for t in texts.values()):
            items.append(_item(short, False, "The letters are not on this server, so this quote could not be checked."))
        else:
            items.append(_item(short, False, f"These words are not in {near[0] if len(near) == 1 else 'any letter cited for it' if near else 'any letter cited here'}."))
    row = _row("quotes", items, "Nothing is quoted.")
    if terms:
        row["note"] = f"{terms} short {'phrase' if terms == 1 else 'phrases'} in quotation marks with no comment ID {'was' if terms == 1 else 'were'} read as {'a term' if terms == 1 else 'terms'}, not {'a quote' if terms == 1 else 'quotes'}."
    return row


# ------------------------------------------------------------------ CFR sections
def cited_sections(text: str) -> list[tuple[str, str]]:
    """(section, paragraph path) for every CFR citation, in order, each once."""
    return list(dict.fromkeys(m for c in CITE.finditer(text) for m in ONE.findall(c[1])))


def sections(body: str, f: Facts) -> dict:
    items = []
    for sec, path in cited_sections(body):
        name = f"§ {sec}{path}"
        if sec not in f.sections:
            known = sec.split(".")[0] in f.parts
            items.append(_item(name, False, f"There is no § {sec} in 40 CFR part {sec.split('.')[0]}." if known
                               else f"40 CFR part {sec.split('.')[0]} is not loaded here. Check this section by hand."))  # fmt: skip
        elif path and path not in f.sections[sec]:
            items.append(_item(name, False, f"§ {sec} exists, but it has no paragraph {path}."))
        else:
            items.append(_item(name, True, "The paragraph exists." if path else "The section exists."))
    return _row("sections", items, "No CFR section is cited.")


# ------------------------------------------------------------------ "the agency revised ..."
DONE = r"(?:revised|amended|changed|modified|updated|added|removed|deleted|struck|replaced|lowered|raised|extended|shortened|expanded|narrowed|reworded|reduced|increased|eliminated|inserted|incorporated)"
NOW = r"(?:revises|amends|changes|modifies|updates|adds|removes|deletes|strikes|replaces|lowers|raises|extends|shortens|expands|narrows|eliminates|inserts|incorporates)"
DOING = r"(?:revising|amending|changing|modifying|updating|adding|removing|deleting|striking|replacing|lowering|raising|extending|shortening|expanding|narrowing|eliminating|inserting|incorporating)"
AUX = r"(?:\s+(?:has|have|had|is|are|also|now|therefore|accordingly|further|subsequently|then|partly|partially|accordingly,|therefore,))*"
MADE = r"(?:made|makes|is making|finalized|adopted)\s+(?:(?:a|an|the|this|that|these|two|three|several|some|corresponding|conforming|minor|further)\s+)*(?:change|revision|edit|amendment|modification)s?"
RULE = r"(?:final (?:rule|LCRI|LCRR|regulation)s?|final text|final regulatory text)"
NO = re.compile(r"\b(?:not|no|never|without|declin\w+|n't|neither|nor|rather than|instead of)\b", re.IGNORECASE)


def _claim_patterns(agency: str) -> list[re.Pattern]:
    who = rf"\b(?:{re.escape(agency)}|[Tt]he [Aa]gency|[Aa]gency|[Ww]e|{RULE})\b,?"
    thing = r"(?:§+\s*[\d.]+\S*|[Ss]ections?\s+[\d.]+\S*|paragraphs?|sections?|text|provisions?|language|requirements?|definitions?|rule)"
    return [re.compile(p) for p in (
        rf"{who}{AUX}\s+(?:{DONE}|{NOW}|{DOING}|{MADE})\b",
        rf"{thing}[^.;]{{0,60}}?\s(?:has|have|was|were|is|are)(?:\s+(?:been|being|also|now|therefore|accordingly|further))*\s+(?:{DONE}|clarified)\b",
        rf"{thing}[^.;]{{0,40}}?\s(?:now|no longer)\s+(?:requires?|includes?|contains?|states?|provides?|specif(?:y|ies)|allows?|prohibits?|reads?|says?|applies|apply)\b",
        r"\b(?:[Rr]evisions?|[Cc]hanges?|[Aa]mendments?) (?:to|in) §",
    )]  # fmt: skip


SPLIT = re.compile(r"(?<![Ss]ec\.)(?<!U\.S\.)(?<!e\.g\.)(?<!i\.e\.)(?<!No\.)(?<=[.!?])(?:\s*\([^()]*\)\.?)?\s+(?=[A-Z§“\[(])")


def claims(body: str, agency: str = "EPA") -> list[tuple[str, list[tuple[str, str]]]]:
    """Sentences that say the agency changed the rule, with the sections each one names. Quotations are
    blanked first, since those are a commenter's words. A sentence with no section takes the sections of
    the sentence before it in the same paragraph."""
    text = body
    for _, a, b in quotations(body):
        text = text[:a] + " " * (b - a) + text[b:]
    pats, out = _claim_patterns(agency), []
    for block in re.split(r"\n\s*\n", text):
        before: list[tuple[str, str]] = []
        for s in SPLIT.split(block):
            here = cited_sections(s)
            hit = next((m for p in pats if (m := p.search(s))), None)
            if hit and not NO.search(s[max(0, hit.start() - 25) : hit.end() + 12]):
                out.append((" ".join(s.split()), here or before))
            before = here or before
    return out


UNITS = {w: str(n) for n, w in enumerate(["zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten", "eleven", "twelve", "thirteen", "fourteen", "fifteen", "sixteen", "seventeen", "eighteen", "nineteen", "twenty"])}  # fmt: skip
DULL = set(words("revised revise amended amend changed change modified added add removed remove final text paragraph subpart part cfr agency now also "
                 "response commenter request made new provide provided include including specify clarify clarified update updated"))  # fmt: skip


def _bag(text: str) -> set[str]:
    return {UNITS.get(w, w) for w in words(re.sub(r"(?<=\d),(?=\d)", "", text))} - DULL


def _changed(p: Para) -> set[str]:
    """The words that differ between the proposed and the final paragraph."""
    if p.op == "modified" and p.diff:
        return _bag(" ".join(a or b for a, b in re.findall(r"\[-(.*?)-\]|\{\+(.*?)\+\}", p.diff, re.DOTALL)))
    return _bag(p.text)


def _match(claim: str, rows: list[Para]) -> tuple[Para | None, float, set[str]]:
    """The changed paragraph that says most of what the claim says, the share it covers, and the words of
    the claim that no changed paragraph has."""
    want = _bag(COMMENT_ID.sub(" ", CITE.sub(" ", claim)))
    if not want:
        return (rows[0] if rows else None), 1.0, set()
    best = max(rows, key=lambda p: (len(want & _bag(p.text)) + 2 * len(want & _changed(p)), -len(p.text)), default=None)
    if not best:
        return None, 0.0, want
    return best, len(want & (_bag(best.text) | _changed(best))) / len(want), want - set().union(*(_bag(p.text) | _changed(p) for p in rows))


COVER = 0.34  # the share of a claim's words that the changed paragraph has to hold


_REMOVED = re.compile(r"\b(?:remov(?:ed|es|ing)|delet(?:ed|es|ing)|eliminat(?:ed|es|ing)|struck|strik(?:es|ing))\b", re.IGNORECASE)


def revisions(body: str, f: Facts) -> dict:
    if not f.final:
        return _row("revisions", [], "There is no final rule yet, so there is no change to compare with.")
    items = []
    for text, where in claims(body, f.agency):
        short = text if len(text) < 170 else text[:167].rstrip() + "..."
        if not f.paras:
            items.append(_item(short, False, "The proposed and final text of this rule are not on this server, so this could not be checked."))
            continue
        if not where:
            items.append(_item(short, False, "It names no section, so there is no change to compare it with."))
            continue
        names = ", ".join(f"§ {s}{p}" for s, p in where)
        rows = [p for p in f.paras if p.op != "unchanged" and any(
            p.section == s and (not path or (p.path or "").startswith(path) or (p.path and path.startswith(p.path) and p.op == "modified")) for s, path in where)]  # fmt: skip
        if not rows:
            whole = [s for s, path in where if path and any(p.section == s and p.op != "unchanged" for p in f.paras)]
            items.append(_item(short, False, f"{names} reads the same in the proposed and the final rule." + (f" Other paragraphs of § {whole[0]} did change." if whole else "")))
            continue
        # "The EPA removed § 141.90(e)(13)(i)": the paragraph it names is gone, whatever words describe it
        gone = [p for p in rows if p.op == "removed" and _REMOVED.search(text) and any(p.section == s and path and p.path == path for s, path in where)]
        if gone:
            items.append(_item(short, True, f"{gone[0].cite} was removed between the proposed and the final rule.", change={"cite": gone[0].cite, "op": "removed", "diff": gone[0].text}))
            continue
        best, share, missing = _match(text, rows)
        wrong = sorted(w for w in missing if w[0].isdigit())
        ok = share >= COVER and not wrong
        change = {"cite": best.cite, "op": best.op, "diff": best.diff if best.op == "modified" and best.diff else best.text}
        if ok:
            items.append(_item(short, True, f"{best.cite} was {best.op} between the proposed and the final rule.", change=change))
        elif wrong:
            items.append(_item(short, False, f"{names} did change, but no changed paragraph there says {', '.join(wrong[:3])}.", change=change))
        else:
            items.append(_item(short, False, f"{names} did change, but not in a way that matches this sentence. The closest change is in {best.cite}.", change=change))
    return _row("revisions", items, "The response does not say that the agency revised the rule.")


# ------------------------------------------------------------------ all of them
def complete(body: str) -> dict:
    items = [_item(" ".join(m.split())[:200], False, "A note to staff is still in the text. Replace it or take it out.") for m in NOTE.findall(body)]
    if not body.strip():
        items = [_item("No text", False, "No response has been written.")]
    return _row("complete", items or [_item(f"{len(body.split()):,} words", True, "Nothing is left to fill in.")], "")


def check(body: str, f: Facts) -> list[dict]:
    if not body.strip():
        return [complete(body)]
    return [complete(body), comments(body, f), quotes(body, f), sections(body, f), revisions(body, f)]


def failed(rows: list[dict]) -> list[str]:
    return [r["label"] for r in rows if not r["ok"]]
