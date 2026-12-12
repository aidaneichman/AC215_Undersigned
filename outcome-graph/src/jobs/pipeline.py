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
"""

from __future__ import annotations

import json
import os
import secrets
import subprocess
import sys
from collections.abc import Callable
from pathlib import Path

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
    """Fetch the cited comments and process them into letters. Returns a line of counts for the log;
    the steps' own output is not logged, since it can quote a record."""
    ids = cited_ids(docket)
    if not ids:
        return "cited comments: the document cites none by number"
    if not (os.environ.get("API_DATA_GOV_KEY") or os.environ.get("API_DATA_GOV_KEYS")):
        return f"cited comments: {len(ids)} cited, not fetched (no API_DATA_GOV_KEY)"
    listed = DATA / "raw" / docket / "cited_ids.txt"
    listed.parent.mkdir(parents=True, exist_ok=True)
    listed.write_text("\n".join(ids) + "\n")
    # The hashes only tell two letters of one run apart, so a key made for the run will do.
    env = {"RECORD_IDS_FILE": str(listed), "MAX_RECORDS": "",
           "SIGNER_HASH_KEY": os.environ.get("SIGNER_HASH_KEY") or secrets.token_hex(32)}  # fmt: skip
    got = step(py("data-collector", "src/main.py"), docket, MAX_REQUESTS=str(CITED_REQUESTS), **env)
    if got.returncode:
        return f"cited comments: {len(ids)} cited, the collector stopped (exit {got.returncode})"
    tokenizer = os.environ.get("BGE_TOKENIZER_PATH", "/app/models/bge/tokenizer.json")
    done = step(py("data-processor", "src/main.py", "--data-root", str(DATA), "--tokenizer", tokenizer), docket, **env)  # fmt: skip
    have = sum((DATA / "raw" / docket / "details" / f"{i}.json").exists() for i in ids)
    if done.returncode:
        return (
            f"cited comments: {have} of {len(ids)} fetched, not processed (exit {done.returncode})"
        )
    return f"cited comments: {have} of {len(ids)} fetched"


def found_in_letters(docket: str) -> str:
    s = json.loads((DATA / f"derived/responses/{docket}/summary.json").read_text())
    return (f"{s['entries_located']} of {s['entries']} excerpts found in the letters, "
            f"{s.get('entries_named', 0)} entries named from comment records")  # fmt: skip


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
