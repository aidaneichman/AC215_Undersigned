"""The text of a rule, paragraph by paragraph, as proposed and as final, for the Copilot and its checks.

Reads responses/<docket>/rule_diff.parquet (response-index/src/rule_diff.py), where each row is one
paragraph with its own marker, like "(ii)". `path` is the marker with its parents, like
"(a)(2)(ii)", worked out from the order of the paragraphs. Which sections and paragraphs exist comes from
cfr_sections.json (jobs/cfr_sections.py) and, for rules on other parts, from the rule's own text.
"""

from __future__ import annotations

import json
import re
from dataclasses import dataclass
from functools import lru_cache
from pathlib import Path

import analysis as A

CFR = Path(__file__).resolve().parent / "cfr_sections.json"
LEAD = re.compile(r"^\s*(?:\*\s*)*((?:\([A-Za-z0-9]{1,5}\)\s*)+)")
# "(b) Additional requirements. (1) All" and "(a) Content--(i) All": the line also opens its first child
SECOND = re.compile(r"^\s*(?:\(\w{1,5}\)\s*)+[A-Z][^.()]{2,160}(?:\([^()]{4,80}\)[^.()]{0,80})?(?:\.\s+|--\s*)\((1|i|A)\)")
ROMAN = ["i", "ii", "iii", "iv", "v", "vi", "vii", "viii", "ix", "x", "xi", "xii", "xiii", "xiv", "xv", "xvi", "xvii", "xviii", "xix", "xx"]
LETTERS = [chr(97 + i) for i in range(26)]
NUMBERS = [str(i) for i in range(1, 100)]
# 40 CFR paragraph levels: (a) (1) (i) (A) (1) (i)
LEVELS = [LETTERS, NUMBERS, ROMAN, [x.upper() for x in LETTERS], NUMBERS, ROMAN]


def _place(path: list[str], m: str, known: set[str]) -> list[str] | None:
    """The path of a paragraph marked `m` that comes after `path`. `known` holds the section's paths in
    the CFR, which settles most doubts: (i) after (h) can be the letter or the first roman numeral."""
    fits = [n for n, kind in enumerate(LEVELS) if m in kind and n <= len(path)]
    at = lambda n: LEVELS[n].index(m)
    deeper = [n for n in fits if n == len(path) and at(n) == 0]
    follows = [n for n in fits if n < len(path) and at(n) == LEVELS[n].index(path[n]) + 1]
    later = [n for n in fits if n < len(path) and at(n) > LEVELS[n].index(path[n])]  # numbers were skipped
    order = list(dict.fromkeys([*deeper, *follows[::-1], *later[::-1], *fits[::-1]]))
    here = [[*path[:n], m] for n in order]
    return next((p for p in here if _join(p) in known), here[0] if here and not known else None)


_join = lambda path: "".join(f"({p})" for p in path)


def paths(texts: list[str | None], known: set[str] = frozenset()) -> list[str | None]:
    """One path per paragraph. None for text with no marker (tables, continued lines) and where the
    notice left out so much that the place cannot be told."""
    path, out = [], []
    for t in texts:
        lead, put = LEAD.match(t or ""), None
        for m in re.findall(r"\((\w+)\)", lead[1]) if lead else []:
            put = _place(path, m, known)
            path = put or path
        out.append(_join(put) if put else None)
        child = put and SECOND.match(t)
        if child:
            path = _place(path, child[1], known) or path
    return out


@dataclass(frozen=True)
class Para:
    section: str
    title: str
    op: str  # unchanged, modified, added or removed
    proposed: str | None
    final: str | None
    path: str | None  # in the final rule, or in the proposal when the paragraph was removed
    diff: str | None  # "[-old-] {+new+}" for a modified paragraph

    @property
    def text(self) -> str:
        return self.final or self.proposed or ""

    @property
    def cite(self) -> str:
        return f"§ {self.section}{self.path or ''}"


@lru_cache(maxsize=4)
def _read(path: str, _mtime: float) -> tuple[Para, ...]:
    import pandas as pd

    d = pd.read_parquet(path)
    s = lambda v: v if isinstance(v, str) else None
    out, known = [], cfr()["sections"]
    for sec, g in d.groupby("section", sort=False):
        rows = g.to_dict("records")
        fin = paths([s(r["final"]) for r in rows], known.get(sec, set()))
        pro = paths([s(r["proposed"]) for r in rows])  # the proposal's numbering is not in the CFR
        out += [Para(sec, (s(r["title"]) or "").rstrip("."), r["op"], s(r["proposed"]), s(r["final"]), f if s(r["final"]) else p, s(r["diff"]))
                for r, f, p in zip(rows, fin, pro, strict=True)]  # fmt: skip
    return tuple(out)


def paragraphs(docket: str) -> tuple[Para, ...]:
    """Every paragraph of the rule as proposed and as final. Empty when the Federal Register did not
    print both, or when there is no final rule yet."""
    p = A.data_root() / "responses" / docket / "rule_diff.parquet"
    return _read(str(p), p.stat().st_mtime) if p.exists() else ()


@lru_cache(maxsize=1)
def cfr() -> dict:
    d = json.loads(CFR.read_text())
    return {"parts": set(d["parts"]), "sections": {k: set(v) for k, v in d["sections"].items()}}


def known_sections(docket: str) -> dict[str, set[str]]:
    """section -> its paragraph paths, from the CFR and from this rule's own text."""
    out = {k: set(v) for k, v in cfr()["sections"].items()}
    for p in paragraphs(docket):
        out.setdefault(p.section, set())
        if p.path:
            out[p.section].add(p.path)
    return out
