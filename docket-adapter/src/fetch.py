"""Download one named file from the DOCKET repository on Hugging Face, at the pinned revision.

Off unless --fetch is given: without it this prints the URL and stops. Files go to
data/external/docket/_benchmark/, with a sha256 beside them.

    uv run python src/fetch.py                 # what would be fetched
    uv run python src/fetch.py --fetch
"""

from __future__ import annotations

import argparse
import json
import sys
import time
from pathlib import Path

import requests

from paths import EXTERNAL, HF_REVISION, hf_url
from snapshot import sha256_of

CLAIMS = "benchmark/real_claims_matched_to_provisions_558.jsonl.gz"
LIMIT_BYTES = 50_000_000  # the claims file is 11.4 MB; refuse anything much larger


def download(name: str, out: Path) -> Path:
    path = out / Path(name).name
    if path.exists():
        print(f"already here: {path}")
        return path
    out.mkdir(parents=True, exist_ok=True)
    part = path.with_suffix(".part")
    size = 0
    # No project name or contact in the request: it says only that a script is asking.
    with requests.get(
        hf_url(name), stream=True, timeout=60, headers={"User-Agent": "python-requests"}
    ) as r:
        r.raise_for_status()
        with part.open("wb") as f:
            for chunk in r.iter_content(1 << 20):
                size += len(chunk)
                if size > LIMIT_BYTES:
                    part.unlink()
                    raise RuntimeError(f"{name} is larger than {LIMIT_BYTES} bytes")
                f.write(chunk)
    part.replace(path)
    note = {
        "source_url": hf_url(name),
        "hf_revision": HF_REVISION,
        "bytes": size,
        "sha256": sha256_of(path),
        "fetched_at": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
    }
    path.with_name(path.name + ".manifest.json").write_text(json.dumps(note, indent=2) + "\n")
    print(f"saved {path} ({size} bytes)")
    return path


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    ap.add_argument("--fetch", action="store_true", help="make the request; off by default")
    ap.add_argument("--out", type=Path, default=EXTERNAL / "_benchmark")
    args = ap.parse_args(argv)
    if not args.fetch:
        print(f"dry run, would fetch {hf_url(CLAIMS)}")
        return 0
    download(CLAIMS, args.out)
    return 0


if __name__ == "__main__":
    sys.exit(main())
