"""Unpack our own results, for comparing against. Reads git, not the bucket.

The full LCRI letters, passages, campaigns and linker output, and the outcome graphs, are committed
as the demo bundles in outcome-graph/demo/*.tgz (names and contact details masked by scrub.py). They
are copied to data/derived_docket/ours/, laid out like data/, so nothing under data/raw/ or
data/derived/ is touched. Existing files are kept.

    uv run python src/eval/ours.py
"""

from __future__ import annotations

import sys
import tarfile
from pathlib import Path

from paths import DERIVED, REPO, borrow

DEMO = REPO / "outcome-graph" / "demo"
OURS = DERIVED / "ours"
# Dockets whose letters are not committed but whose raw records are on this disk: data-processor was
# run on them into this root (the command is in docs/docket-evaluation.md). Nothing in it is masked.
OURS_LOCAL = DERIVED / "ours_local"
# bundle -> how a member's name maps onto the data/ layout
BUNDLES = {
    "extras.tgz": lambda n: n.replace("data/", "derived/", 1) if n.startswith("data/") else n,
    "outcomes.tgz": lambda n: f"derived/outcomes/{n}",
    "model_links.tgz": lambda n: f"derived/model_links/{n}",
    "analysis.tgz": lambda n: f"derived/analysis/{n}",
}


def masked_like_ours(text: str) -> str:
    """DOCKET text with emails, phones, street addresses and sign-offs blanked by the function that
    blanked ours, so masking does not read as a difference. Names in mid-sentence stay: the list of
    names used on ours was not kept."""
    return borrow("outcome-graph", "privacy").mask_text(text, sign_off=True)


def root_of(docket: str) -> tuple[Path, bool]:
    """(the data root with our letters of a docket, whether their contact details are masked)."""
    if (OURS / "derived" / "letters" / docket / "letters.parquet").exists():
        return OURS, True
    return OURS_LOCAL, False


def unpack(demo: Path = DEMO, out: Path = OURS) -> int:
    written = 0
    for bundle, place in BUNDLES.items():
        with tarfile.open(demo / bundle) as tar:
            for member in tar.getmembers():
                target = (out / place(member.name)).resolve()
                if not member.isfile() or "/._" in f"/{member.name}" or target.exists():
                    continue
                if not target.is_relative_to(out.resolve()):
                    raise ValueError(f"{bundle} holds a path outside its folder")
                target.parent.mkdir(parents=True, exist_ok=True)
                target.write_bytes(tar.extractfile(member).read())
                written += 1
    return written


if __name__ == "__main__":
    print(f"{unpack()} files unpacked to {OURS}")
    sys.exit(0)
