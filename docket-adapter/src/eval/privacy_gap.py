"""Are names and contact details as well hidden in the merged letters as in our published ones?

    PYTHONPATH=src uv run python src/eval/privacy_gap.py        # LCRI, after merge.py

The same detector reads both sides. It is not the masker: it is looser, so that it can find what the
masker leaves. No model is used.

  emails, phones, streets   looser patterns than privacy.py's: "name at place dot org", seven-digit
                            and spaced numbers, any-case street names, PO boxes
  names                     a given name then a surname, both taken from the senders named in the
                            titles of every docket on disk (people.py), with nothing that makes the
                            words an organization's or a place's

Each name found gets one type, from the words around it. Counts are per 1,000 letters, for all
letters and for the records both sides have. Only counts are written or printed, never a name.
Writes data/derived_docket/eval/privacy_<docket>.json.
"""

from __future__ import annotations

import argparse
import json
import re
import sys
from collections import Counter

import pandas as pd

from letters import load_rows
from paths import DERIVED, EXTERNAL, LCRI
from people import JOB, NOT_A_NAME, in_title, is_name, senders

CONTACT = {
    "email": re.compile(r"[\w.+\-]+\s?@\s?[\w\-]+\s?\.\s?\w{2,}|\b\w+ (?:\[at\]|\(at\)) \w+", re.I),
    "phone": re.compile(
        r"(?<![\d.\-/])(?:\+?1[ .\-]*)?(?:\(\d{3}\)|\d{3})[ .\-/]*\d{3}[ .\-]+\d{4}(?![\d\-/])|"
        r"\b(?:tel|phone|cell|fax|call)\b\W{0,4}\d{3}[ .\-]\d{4}\b",
        re.I,
    ),
    "street": re.compile(
        r"\b\d{1,6}\s+(?:[NSEW]\.?\s+)?(?:[A-Z][\w.]*\s+){1,4}"
        r"(?:Street|St|Avenue|Ave|Road|Rd|Drive|Dr|Lane|Ln|Blvd|Boulevard|Court|Ct|Way|Place|Pl|"
        r"Circle|Cir|Terrace|Highway|Hwy|Parkway|Pkwy)\b|\bP\.?\s?O\.? Box \d+",
        re.I,
    ),
}
WORD = r"[A-Z][a-z]+(?:[-'’][A-Z]?[a-z]+)?"
PAIR = re.compile(rf"\b({WORD})\s+(?:[A-Z]\.?\s+)?({WORD})\b")
AFTER = 60  # characters around a name that say what it is


def lexicon(folder) -> tuple[set[str], set[str]]:
    """(given names, surnames) of the people in the titles of every docket on disk."""
    given, family = set(), set()
    for path in sorted(folder.iterdir()):
        rows = load_rows(folder, path.name) if path.is_dir() else None
        for row in [] if rows is None else rows[["Title", "Document Subtype"]].to_dict("records"):
            for name in in_title(row):
                words = [w.strip(".,").casefold() for w in name.split()]
                given.add(words[0])
                family.add(words[-1])
    short = {w for w in given | family if len(w) < 3}
    return given - short, family - short


def type_of(text: str, start: int, end: int, own: set[str]) -> str:
    """What a name in a letter is, from the words next to it."""
    name = " ".join(text[start:end].casefold().split())
    before, after = text[max(0, start - AFTER) : start], text[end : end + AFTER]
    if any(name.split()[-1] == o.casefold().split()[-1] for o in own):
        return "the sender, from the title"
    if re.search(r"\b(?:From|To|Cc|Sent|Subject)\s*:[^:]*$", before):
        return "email header"
    if re.search(r"\b(?:my name is|I am|I'm|signed|sincerely|regards|thank you)\W*$", before, re.I):
        return "introduces or signs"
    if re.search(r"^\W{0,3}(?:et al|\(?(?:19|20)\d\d|v\.)|^,? [A-Z]\.", after) or re.search(
        r"(?:et al\.?|\d{4}|&|;|\bv\.?)\W*$", before
    ):
        return "citation"
    if JOB.search(after[:40]) or re.search(
        r"\b(?:Mr|Ms|Mrs|Dr|Administrator|Governor|Senator|President|Professor|Mayor)\.?\s*$",
        before,
    ):
        return "has a title or a job"
    return "other"


def names_in(text: str, given: set[str], family: set[str]) -> list[tuple[int, int]]:
    out = []
    for m in PAIR.finditer(text):
        whole = m[0]
        if m[1].casefold() not in given or m[2].casefold() not in family:
            continue
        if NOT_A_NAME.search(whole) or senders.MARKER.search(whole) or not is_name(whole):
            continue
        if re.match(r"\s+(?:Street|St|Ave|Road|River|County|Creek|University|Foundation|Act)\b",
                    text[m.end() : m.end() + 14]):  # fmt: skip
            continue
        out.append(m.span())
    return out


def scan(texts: dict[str, str], own: dict[str, set[str]], words) -> dict:
    found, letters, kinds = Counter(), Counter(), Counter()
    for i, text in texts.items():
        for what, rx in CONTACT.items():
            n = sum("█" not in m[0] for m in rx.finditer(text))
            found[what] += n
            letters[what] += bool(n)
        spans = names_in(text, *words)
        found["name"] += len(spans)
        letters["name"] += bool(spans)
        kinds.update(type_of(text, a, b, own.get(i, set())) for a, b in spans)
    n = max(1, len(texts))
    return {
        "letters": len(texts),
        "per_1000": {k: round(1000 * found[k] / n, 1) for k in (*CONTACT, "name")},
        "letters_with_one_per_1000": {
            k: round(1000 * letters[k] / n, 1) for k in (*CONTACT, "name")
        },
        "found": {k: found[k] for k in (*CONTACT, "name")},
        "names_by_type": dict(kinds.most_common()),
    }


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    ap.add_argument("--docket", default=LCRI)
    d = ap.parse_args(argv).docket
    published = pd.read_parquet(DERIVED / "ours" / "derived" / "letters" / d / "letters.parquet")
    merged = pd.read_parquet(DERIVED / "merged" / d / "letters.parquet")
    source = pd.read_parquet(DERIVED / "merged" / d / "sources.parquet")
    from_docket = set(source.letter_id[source.source == "docket"])
    raw = pd.read_parquet(DERIVED / "letters" / d / "letters.parquet")
    own = {r["Document ID"]: in_title(r) for r in load_rows(EXTERNAL, d).to_dict("records")}
    words = lexicon(EXTERNAL)
    side = {
        "published": dict(zip(published.letter_id, published.text, strict=True)),
        "merged": dict(zip(merged.letter_id, merged.text, strict=True)),
        "docket_unmasked": dict(zip(raw.letter_id, raw.text, strict=True)),
    }
    both = from_docket & side["published"].keys() & side["docket_unmasked"].keys()
    alike = {
        i for i in both if 0.5 <= len(side["merged"][i]) / max(1, len(side["published"][i])) <= 2
    }
    result = {
        "docket_id": d,
        "all_letters": {k: scan(v, own, words) for k, v in side.items() if k != "docket_unmasked"},
        # without letters where one side holds under half of the other: our copy is often only the
        # form text, and DOCKET's is the letter with its letterhead
        "same_text": {k: scan({i: v[i] for i in alike}, own, words) for k, v in side.items()},
        "same_records": {k: scan({i: v[i] for i in both}, own, words) for k, v in side.items()},
    }
    (DERIVED / "eval" / f"privacy_{d}.json").write_text(json.dumps(result, indent=2) + "\n")
    print(json.dumps(result, indent=2))
    return 0


if __name__ == "__main__":
    sys.exit(main())
