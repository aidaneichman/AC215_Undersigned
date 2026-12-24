"""Which built rules have comment letters from the DOCKET dataset, so that their pages can credit it.

A build that took letters from DOCKET (DOCKET_DIR, jobs/pipeline.py) leaves letter_sources.json beside
letters.parquet, with the sha256 of the letters it is about. A side file left over from an earlier build
does not match, and gives no credit. Without one, everything here says nothing.
"""

from __future__ import annotations

import hashlib
import json
from functools import lru_cache
from pathlib import Path

import config
from store import ROOT

SIDE_FILE = "letter_sources.json"


def from_docket(docket: str, root: Path | None = None) -> int:
    """How many of the rule's comment records have their text from DOCKET."""
    folder = (root or config.DATA_ROOT or ROOT / "data" / "derived") / "letters" / docket
    try:
        stamps = [(folder / f).stat().st_mtime_ns for f in (SIDE_FILE, "letters.parquet")]
    except OSError:
        return 0
    return _count(str(folder), *stamps)


@lru_cache(maxsize=64)
def _count(folder: str, _side: int, _letters: int) -> int:
    try:
        side = json.loads((Path(folder) / SIDE_FILE).read_text())
        letters = hashlib.sha256((Path(folder) / "letters.parquet").read_bytes()).hexdigest()
        return int(side["records"]["docket"]) if side["letters_sha256"] == letters else 0
    except (OSError, ValueError, KeyError, TypeError):
        return 0


def mark(rule: dict) -> dict:
    """The rule as given, plus `docket_letters` when some of its letters came from DOCKET."""
    n = from_docket(rule["docket"])
    return {**rule, "docket_letters": n} if n else rule
