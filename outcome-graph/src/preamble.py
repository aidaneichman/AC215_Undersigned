"""What the agency wrote when it proposed the rule, searched by words.

The proposed rule's preamble (raw/federal_register/<docket>/*.txt) is the agency's own reasoning at the
time staff answer the comments, so the Copilot can cite it. The final rule's preamble is never read: it
holds the answers staff are here to write. BM25 over paragraphs, no model.
"""

from __future__ import annotations

import json
import math
import re
from collections import Counter
from dataclasses import dataclass
from functools import lru_cache
from pathlib import Path

import analysis as A

PAGE = re.compile(r"\[\[Page (\d+)\]\]")
WORD = re.compile(r"[a-z0-9]+(?:\.\d+)?")
STOP = set("""a an the of to in for on and or that this these those be is are was were by with as at from it its their they not no
all any more than such which who will would should could may must can has have had do does about into under other epa
agency rule rules proposed proposal propose proposing requirement requirements require requires lcri water system
systems section comment comments commenter commenters lead public drinking regulation regulations""".split())  # noqa: SIM905
MIN_WORDS, MAX_WORDS = 25, 260


def words(text: str) -> list[str]:
    """Lower-case words with plain endings cut, so "replacing" meets "replacement"."""
    out = []
    for w in WORD.findall(text.lower()):
        if w not in STOP and (len(w) > 2 or w.isdigit()):
            out.append(w if w[0].isdigit() else re.sub(r"(ements?|ing|ions?|ies|ers?|ed|es|s|e|y)$", "", w) if len(w) > 4 else w.rstrip("s"))
    return out


class Words:
    """BM25 over a list of texts."""

    def __init__(self, texts: list[str]):
        self.bags = [Counter(words(t)) for t in texts]
        self.size = [sum(b.values()) for b in self.bags]
        self.mean = sum(self.size) / len(self.size) if self.size else 1.0
        self.df = Counter(w for b in self.bags for w in b)

    def search(self, query: str, n: int) -> list[int]:
        """Places of the texts nearest the query. Those that share fewer than two of its words are left out."""
        q, total, scored = Counter(words(query)), len(self.bags), []
        for i, (bag, size) in enumerate(zip(self.bags, self.size, strict=True)):
            hit = [w for w in q if w in bag]
            if not hit or len(hit) < min(2, len(q)):
                continue
            s = sum(math.log(1 + (total - self.df[w] + 0.5) / (self.df[w] + 0.5)) * min(q[w], 3)
                    * bag[w] * 2.2 / (bag[w] + 1.2 * (0.25 + 0.75 * size / self.mean)) for w in hit)  # fmt: skip
            scored.append((-s, i))
        return [i for _, i in sorted(scored)[:n]]


@dataclass(frozen=True)
class Chunk:
    page: int | None
    text: str


class Preamble:
    def __init__(self, cite: str, url: str, text: str):
        self.cite, self.url, self.chunks = cite, url, split(text)
        self.index = Words([c.text for c in self.chunks])

    def search(self, query: str, n: int = 3) -> list[Chunk]:
        return [self.chunks[i] for i in self.index.search(query, n)]


def split(text: str) -> list[Chunk]:
    """Paragraphs of the preamble with the page each starts on. Stops where the regulatory text begins."""
    end = re.search(r"^List of Subjects", text, re.MULTILINE)
    out, page = [], None
    for block in re.split(r"\n\s*\n|\n(?= {4}\S)", text[: end.start()] if end else text):
        here = PAGE.findall(block)
        body = " ".join(PAGE.sub(" ", block).replace("<bullet>", "").split()).replace("``", "“").replace("''", "”")
        n = len(body.split())
        if n >= MIN_WORDS and not body.startswith(("\\", "---", "[[")) and "....." not in body and "Retrieved " not in body:
            w = body.split()
            out.append(Chunk(page or (int(here[0]) - 1 if here else None), " ".join(w[:MAX_WORDS]) + (" ..." if n > MAX_WORDS else "")))
        if here:
            page = int(here[-1])
    return out


@lru_cache(maxsize=2)
def _load(folder: str) -> Preamble | None:
    best = None
    for j in Path(folder).glob("*.json"):
        meta, txt = json.loads(j.read_text()), j.with_suffix(".txt")
        if meta.get("type") == "Proposed Rule" and txt.exists():
            t = txt.read_text(errors="ignore")
            if best is None or len(t) > len(best[1]):  # the proposal itself, not a meeting notice or a correction
                best = (meta, t)
    return Preamble(best[0].get("citation") or "", best[0].get("html_url") or "", best[1]) if best else None


def load(docket: str) -> Preamble | None:
    folder = A.data_root().parent / "raw" / "federal_register" / docket
    return _load(str(folder)) if folder.exists() else None
