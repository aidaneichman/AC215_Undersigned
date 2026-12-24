"""Get the full DOCKET release from Hugging Face and keep the rows of the dockets we care about.

`docket-dataset-bench/docket` is the authors' main dataset: 42.6 million comments with the claims,
provisions, agency responses and links they built on them, one folder per agency. It is not the
older `docket-bench` file that snapshot.py reads.

    uv run python src/release.py                # lists the files and their sizes, downloads nothing
    uv run python src/release.py --fetch        # downloads the EPA files (1.7 GB), 4 at a time
    uv run python src/release.py --docket EPA-HQ-OW-2022-0801 --docket EPA-HQ-OW-2017-0300

Downloads go to data/external/docket/_release/ and are checked against the sha256 Hugging Face
lists. A file already there is not fetched again. --docket reads them, without the network, and
writes data/external/docket/<docket>/release/<table>.parquet and a manifest.json.
"""

from __future__ import annotations

import argparse
import json
import sys
import time
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import pyarrow.compute as pc
import pyarrow.dataset as ds
import pyarrow.parquet as pq
import requests

from paths import EXTERNAL
from snapshot import sha256_of

REPO_ID = "docket-dataset-bench/docket"
REVISION = "dc976435239df57b06b8e12553d771afda2d3078"
LICENSE = "CC BY 4.0 for the annotations; the authors call the documents U.S. public records"
CACHE = EXTERNAL / "_release"
WHOLE = ("dockets",)  # not split by agency
TABLES = (
    "comments", "proposals", "final_rules", "notices", "comment_clusters", "claims",
    "comment_features", "provisions/proposed", "provisions/final", "responses",
    "links/claim_to_proposed_provision", "links/claim_to_final_provision",
    "links/proposed_to_final_provision", "links/response_to_comment",
)  # fmt: skip
HEADERS = {"User-Agent": "python-requests"}  # says only that a script is asking


def folder_of(table: str, agency: str) -> str:
    return table if table in WHOLE else f"{table}/agency={agency}"


def listing(agency: str) -> list[dict]:
    """path, size and sha256 of every file wanted, as Hugging Face lists them."""
    files = []
    for table in WHOLE + TABLES:
        url = f"https://huggingface.co/api/datasets/{REPO_ID}/tree/{REVISION}/"
        r = requests.get(url + folder_of(table, agency), timeout=60, headers=HEADERS)
        r.raise_for_status()
        files += [
            {"path": f["path"], "size": f["size"], "sha256": (f.get("lfs") or {}).get("oid")}
            for f in r.json()
            if f["type"] == "file"
        ]
    return files


def download(file: dict, cache: Path) -> Path:
    """One file, in place only once its size and sha256 are the listed ones."""
    path = cache / file["path"]
    if path.exists() and path.stat().st_size == file["size"]:
        return path
    path.parent.mkdir(parents=True, exist_ok=True)
    part = path.with_suffix(".part")
    url = f"https://huggingface.co/datasets/{REPO_ID}/resolve/{REVISION}/{file['path']}"
    with requests.get(url, stream=True, timeout=120, headers=HEADERS) as r:
        r.raise_for_status()
        with part.open("wb") as f:
            for chunk in r.iter_content(1 << 20):
                f.write(chunk)
    wrong_hash = file["sha256"] and sha256_of(part) != file["sha256"]
    if part.stat().st_size != file["size"] or wrong_hash:
        part.unlink()
        raise RuntimeError(f"{file['path']} does not match the size or sha256 Hugging Face lists")
    part.replace(path)
    return path


def fetch(files: list[dict], cache: Path) -> None:
    with ThreadPoolExecutor(4) as pool:
        for path in pool.map(lambda f: download(f, cache), files):
            print(f"ok {path.relative_to(cache)}", flush=True)
    (cache / "files.json").write_text(json.dumps({"revision": REVISION, "files": files}, indent=1))


def cut(table: str, docket: str, cache: Path, agency: str = "epa"):
    """The rows of one table that belong to one docket, or None when the table has no docket."""
    files = sorted((cache / folder_of(table, agency)).glob("*.parquet"))
    if not files:
        return None
    data = ds.dataset([str(f) for f in files], format="parquet")
    if "docket_id" in data.schema.names:
        return data.to_table(filter=pc.field("docket_id") == docket)
    if "document_id" in data.schema.names:
        return data.to_table(filter=pc.starts_with(pc.field("document_id"), docket + "-"))
    return None


def snapshot(docket: str, cache: Path, out: Path) -> dict | None:
    """Write one docket's rows of every table. None when the release does not have the docket."""
    known = cut("dockets", docket, cache)
    if known is None or not known.num_rows:
        print(f"[{docket}] not in the release", file=sys.stderr)
        return None
    folder = out / docket / "release"
    folder.mkdir(parents=True, exist_ok=True)
    rows = {}
    for table in TABLES:
        found = cut(table, docket, cache)
        if found is None:
            continue
        pq.write_table(found, folder / f"{table.replace('/', '_')}.parquet", compression="zstd")
        rows[table] = found.num_rows
    info = {
        "docket_id": docket,
        "source_repo": REPO_ID,
        "revision": REVISION,
        "license": LICENSE,
        "rows": rows,
        "dockets_row": known.to_pylist()[0],
        "built_at": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
    }
    (folder / "manifest.json").write_text(json.dumps(info, indent=2, default=str) + "\n")
    print(f"[{docket}] {rows}")
    return info


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    ap.add_argument("--fetch", action="store_true", help="download the files; off by default")
    ap.add_argument("--docket", action="append", default=[], help="cut these from the download")
    ap.add_argument("--agency", default="epa")
    ap.add_argument("--cache", type=Path, default=CACHE)
    ap.add_argument("--out", type=Path, default=EXTERNAL)
    args = ap.parse_args(argv)
    if args.fetch or not args.docket:
        files = listing(args.agency)
        print(f"{len(files)} files, {sum(f['size'] for f in files) / 1e9:.2f} GB")
        if args.fetch:
            fetch(files, args.cache)
        else:
            print("dry run, nothing downloaded")
    if args.docket and not (args.cache / "dockets").exists():
        print(f"nothing in {args.cache}; run with --fetch first", file=sys.stderr)
        return 1
    done = [snapshot(d, args.cache, args.out) for d in args.docket]
    return 0 if all(done) else 1


if __name__ == "__main__":
    sys.exit(main())
