"""Where things live, and how to import another container's code without copying it.

DOCKET files are read from DOWNLOADS. Snapshots go to data/external/docket/, everything built from
them to data/derived_docket/. Nothing here writes to data/raw/ or data/derived/.
"""

from __future__ import annotations

import importlib
import os
import sys
from collections.abc import Iterator
from contextlib import contextmanager
from pathlib import Path
from types import ModuleType

REPO = Path(__file__).resolve().parents[2]
DATA = Path(os.environ.get("DATA_DIR") or REPO / "data")
EXTERNAL = DATA / "external" / "docket"
DERIVED = DATA / "derived_docket"
DOWNLOADS = Path(os.environ.get("DOCKET_DOWNLOADS") or Path.home() / "Downloads")

HF_REPO = "docket-dataset-bench/docket-bench"
HF_REVISION = "96904485f20fd7a22b1c798448cdb449ce8a7db2"

LCRI = "EPA-HQ-OW-2022-0801"
LCRR = "EPA-HQ-OW-2017-0300"
PFAS = "EPA-HQ-OW-2022-0114"
WOTUS = "EPA-HQ-OW-2018-0149"


def hf_url(path: str) -> str:
    return f"https://huggingface.co/datasets/{HF_REPO}/resolve/{HF_REVISION}/{path}"


@contextmanager
def _on_path(*folders: Path) -> Iterator[None]:
    before = list(sys.path)
    sys.path[:0] = [str(f) for f in folders]
    try:
        yield
    finally:
        sys.path[:] = before


def borrow(container: str, module: str, *also: str) -> ModuleType:
    """Import `module` from another container's src/ folder.

    Every container has its own src/main.py and flat module names, so two of them cannot stay on
    sys.path together. The container's modules are imported, then taken out of sys.modules under
    their short names, so the next container's `main` is a fresh import. `also` lists further src
    folders the module needs (passage-stage reads rule-passages' chunker)."""
    folders = [REPO / container / "src", *(REPO / c / "src" for c in also)]
    mine = {p.stem for f in folders for p in f.glob("*.py")}
    mine |= {p.name for f in folders for p in f.iterdir() if p.is_dir()}
    hidden = {k: sys.modules.pop(k) for k in list(sys.modules) if k.split(".")[0] in mine}
    try:
        with _on_path(*folders):
            found = importlib.import_module(module)
            for name in [k for k in sys.modules if k.split(".")[0] in mine]:
                if name != module:
                    sys.modules.pop(name)
            sys.modules.pop(module, None)
            return found
    finally:
        sys.modules.update(hidden)
