"""Build one rule's map from its response document: every step, in order, each with its own cap.

    response-index    read the document into topics and entries
    cited comments    fetch the comments the document cites, and name who sent them (needs the
                      Regulations.gov key; a build goes on without them if this fails)
    response-index    again, now that the letters are there to look in
    extract, assign   the model calls, capped in dollars
    build, cite       the files the site serves, and the page each quote is on

Each step runs as its own process in its own project, so the same code works on a laptop and in the
job image. DATA_BUCKET, when set, gets the files after every step: a run that is stopped halfway loses
one step, not the model calls it already paid for.

DOCKET_DIR, when set, names a folder laid out like data/derived_docket (docket-adapter): cited comments
then come from the DOCKET dataset first, and our collector fetches only the rest. Without it, or when it
cannot serve the docket, every cited comment is collected.
"""

from __future__ import annotations

import importlib.util
import json
import os
import secrets
import subprocess
import sys
from collections.abc import Callable
from pathlib import Path
from types import ModuleType

import pandas as pd

ROOT = Path(__file__).resolve().parents[3]
DATA = Path(os.environ.get("DATA_DIR") or ROOT / "data")
EXTRACT_USD = float(os.environ.get("EXTRACT_USD", "25"))
ASSIGN_USD = float(os.environ.get("ASSIGN_USD", "22"))
CITED_REQUESTS = int(os.environ.get("CITED_REQUESTS", "900"))  # the key allows 1,000 an hour


def py(project: str, script: str, *args: str) -> list[str]:
    return ["uv", "run", "--project", project, "python", f"{project}/{script}", *args]


def step(cmd: list[str], docket: str, **extra: str) -> subprocess.CompletedProcess:
    env = {**os.environ, "DOCKET_IDS": docket, "DATA_DIR": str(DATA),
           "OUTCOME_DATA_ROOT": str(DATA / "derived"), **extra}  # fmt: skip
    return subprocess.run(cmd, cwd=ROOT, capture_output=True, text=True, env=env, check=False)


def cited_ids(docket: str) -> list[str]:
    """Comment ids the response document cites, most cited first, so a capped run gets those."""
    e = pd.read_parquet(DATA / f"derived/responses/{docket}/entries.parquet")
    lists = e["record_ids"] if "record_ids" in e.columns else e["record_id"].map(lambda r: [r])
    ids = pd.Series(
        [r for rs in lists if rs is not None for r in rs if isinstance(r, str)], dtype=object
    )
    return sorted(ids.unique(), key=lambda r: (-int((ids == r).sum()), r))


def collect_cited(docket: str) -> str:
    """Get the cited comments and process them into letters. Returns a line of counts for the log;
    the steps' own output is not logged, since it can quote a record."""
    ids = cited_ids(docket)
    if not ids:
        return "cited comments: the document cites none by number"
    if os.environ.get("DOCKET_DIR"):
        return docket_first(docket, ids, Path(os.environ["DOCKET_DIR"]))
    return fetch_cited(docket, ids)[0]


def docket_reader() -> ModuleType:
    """docket-adapter's cited.py, loaded by path: the two containers share module names."""
    path = ROOT / "docket-adapter" / "src" / "cited.py"
    spec = importlib.util.spec_from_file_location("docket_cited", path)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def docket_first(docket: str, ids: list[str], source: Path) -> str:
    """The cited comments from DOCKET, and from the collector those DOCKET lacks or has only poor text
    for. If anything about DOCKET fails, every id is collected, as without it."""
    folder = DATA / "derived/letters" / docket
    try:
        reader = docket_reader()
        cited = reader.read(source, docket, ids)
        collected = reader.load(folder)  # an earlier run's, in case the collector stops
    except Exception as e:  # noqa: BLE001  (a build never fails because of DOCKET)
        why = str(e) if type(e).__name__ == "NotUsable" else type(e).__name__
        return f"{fetch_cited(docket, ids)[0]}; DOCKET not used: {why}"
    trouble = ""
    if cited.rest:
        line, processed = fetch_cited(docket, cited.rest)
        if not processed:
            trouble = f"; for the rest: {line.partition(': ')[2]}"
    try:
        if cited.rest and processed:
            collected = reader.load(folder)
        n = reader.write(cited, folder, collected)
    except Exception as e:  # noqa: BLE001
        return f"{fetch_cited(docket, ids)[0]}; DOCKET not used: {type(e).__name__}"
    return (f"cited comments: {n['cited']} cited, {n['docket']} from DOCKET, {n['collector']} from "
            f"the collector, {n['missing']} still missing{trouble}")  # fmt: skip


def fetch_cited(docket: str, ids: list[str]) -> tuple[str, bool]:
    """Fetch these comments from Regulations.gov and process them. (a line of counts, whether letters
    were written)"""
    if not (os.environ.get("API_DATA_GOV_KEY") or os.environ.get("API_DATA_GOV_KEYS")):
        return f"cited comments: {len(ids)} cited, not fetched (no API_DATA_GOV_KEY)", False
    listed = DATA / "raw" / docket / "cited_ids.txt"
    listed.parent.mkdir(parents=True, exist_ok=True)
    listed.write_text("\n".join(ids) + "\n")
    # The hashes only tell two letters of one run apart, so a key made for the run will do.
    env = {"RECORD_IDS_FILE": str(listed), "MAX_RECORDS": "",
           "SIGNER_HASH_KEY": os.environ.get("SIGNER_HASH_KEY") or secrets.token_hex(32)}  # fmt: skip
    got = step(py("data-collector", "src/main.py"), docket, MAX_REQUESTS=str(CITED_REQUESTS), **env)
    if got.returncode:
        return (
            f"cited comments: {len(ids)} cited, the collector stopped (exit {got.returncode})",
            False,
        )
    tokenizer = os.environ.get("BGE_TOKENIZER_PATH", "/app/models/bge/tokenizer.json")
    done = step(py("data-processor", "src/main.py", "--data-root", str(DATA), "--tokenizer", tokenizer), docket, **env)  # fmt: skip
    have = sum((DATA / "raw" / docket / "details" / f"{i}.json").exists() for i in ids)
    if done.returncode:
        return (
            f"cited comments: {have} of {len(ids)} fetched, not processed (exit {done.returncode})",
            False,
        )
    return f"cited comments: {have} of {len(ids)} fetched", True


def found_in_letters(docket: str) -> str:
    s = json.loads((DATA / f"derived/responses/{docket}/summary.json").read_text())
    return (f"{s['entries_located']} of {s['entries']} excerpts found in the letters, "
            f"{s.get('organizations', 0)} organizations named")  # fmt: skip


def spent(docket: str) -> float:
    out = DATA / f"derived/outcomes/{docket}"
    return sum(
        json.loads(p.read_text())["usd"]
        for kind in ("raw", "assign")
        for p in (out / kind).glob("*.json")
    )


def build(docket: str, save: Callable[[], object] = lambda: None, log=print) -> tuple[bool, str]:
    """(built, what to say about it). save() is called after each step that wrote something."""
    before = spent(docket)
    index = py("response-index", "src/main.py")
    steps: list[tuple[str, list[str] | None]] = [
        ("response-index", index),
        ("cited comments", None),
        ("response-index", index),
        ("extract", py("outcome-graph", "src/extract.py", "--docket", docket, "--budget", str(EXTRACT_USD))),
        ("assign", py("outcome-graph", "src/assign.py", "--docket", docket, "--budget", str(ASSIGN_USD))),
        ("build", py("outcome-graph", "src/build.py", "--docket", docket)),
        ("cite", py("outcome-graph", "src/jobs/cite.py")),
    ]  # fmt: skip
    letters = ""
    for name, cmd in steps:
        if cmd is None:
            letters = collect_cited(docket)
            log(f"{docket}: {letters}")
            save()
            continue
        r = step(cmd, docket)
        save()
        if r.returncode and name != "cite":  # a map without page numbers is still a map
            print(r.stderr[-1500:], file=sys.stderr, flush=True)
            return False, f"stopped at {name}, ${spent(docket) - before:.2f} spent"
        log(f"{docket}: {name} done")
    say = f"{found_in_letters(docket)}. ${spent(docket) - before:.2f} spent"
    log(f"{docket}: {letters}; {say}")
    return True, say
