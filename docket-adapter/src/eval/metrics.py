"""The small measurements the evaluation reports, kept apart so they can be tested on toy inputs."""

from __future__ import annotations

import re
from collections.abc import Sequence

WORD = re.compile(r"[a-z0-9]+")


def words(text: str | None) -> list[str]:
    """Lowercase words and numbers. Punctuation, and the blocks that mask names, are dropped."""
    return WORD.findall((text or "").lower())


def jaccard(a: str | None, b: str | None) -> float:
    """Shared distinct words over all distinct words. Two empty texts agree fully."""
    x, y = set(words(a)), set(words(b))
    return len(x & y) / len(x | y) if x | y else 1.0


def coverage(ours: str | None, theirs: str | None) -> float:
    """Share of our distinct words that the other text also has. 1.0 when ours is empty."""
    x, y = set(words(ours)), set(words(theirs))
    return len(x & y) / len(x) if x else 1.0


def length_ratio(ours: str | None, theirs: str | None) -> float | None:
    """Their word count over ours. None when ours has no words."""
    n = len(words(ours))
    return len(words(theirs)) / n if n else None


def rank_of(label: str, ranked: Sequence[str]) -> int | None:
    """1-based place of the label in a ranked list, None when it is not there."""
    return ranked.index(label) + 1 if label in ranked else None


def top_k(ranks: Sequence[int | None], k: int) -> float | None:
    """Share of items ranked k or better. A missing rank is a miss; None for no items."""
    if not ranks:
        return None
    return sum(r is not None and r <= k for r in ranks) / len(ranks)
