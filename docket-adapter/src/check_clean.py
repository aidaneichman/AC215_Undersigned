"""Fail if git holds DOCKET text, or a private person's name or contact details.

    uv run python src/check_clean.py              # everything this branch adds, commit by commit
    uv run python src/check_clean.py --base HEAD  # only what is not committed yet

Run it before every push. Four checks:

  1. data folders   every folder of data/derived_docket/ and data/external/docket/ is ignored by
                    git, and nothing in them is tracked except DVC pointers
  2. data files     no parquet, archive, PDF or other file that cannot be read as text is added
  3. DOCKET text    no WORDS words in a row that also stand in a comment of the snapshots on disk
  4. personal data  no email, phone number, street address, or full name of a sender in the titles

2 to 4 read the lines each commit since --base adds, so text that a later commit removes is still
found, then the commit messages, then what is not committed yet. Of the commits every file is read,
of the working tree only --path. Files that main already has are not read: some publish masked
letters of ours, which are the same comments. Findings are printed as a
place and a kind, never as the text itself. Without the snapshots 3 and the names cannot be checked,
and the run fails; --patterns-only skips them and says so.
"""

from __future__ import annotations

import argparse
import re
import subprocess
import sys
from collections.abc import Iterator
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path

from letters import load_rows
from paths import DERIVED, EXTERNAL, REPO
from people import MORE_CONTACTS, Masker, is_full, names_by_record, privacy

WORDS = 8
PATHS = ["docket-adapter", "docs/docket-evaluation.md", ".gitignore"]
DATA_FILE = re.compile(r"\.(?:parquet|gz|tgz|zip|pdf|docx?|xlsx?|db)$", re.IGNORECASE)
DOCKET_ID = re.compile(r"\b[A-Z]{2,}(?:-[A-Z]{2,})*-\d{4}-\d{4}(?:-\d+)?\b")
# Reserved for examples: these domains and telephone numbers belong to nobody.
MADE_UP = re.compile(r"@\s?example\.(?:test|com|org)|\b555\W{0,2}01\d\d\b|\b555\W010\W1234", re.I)
CONTACT = {
    "email": privacy._EMAIL,
    "phone number": privacy._PHONE,
    "street address": privacy._STREET,
    "contact detail": MORE_CONTACTS,
}


def git(*args: str, repo: Path = REPO) -> str:
    done = subprocess.run(["git", *args], cwd=repo, capture_output=True, text=True, check=True)
    return done.stdout


def not_ignored(folders: list[Path], repo: Path = REPO) -> list[str]:
    """Folders of data git would accept, and data files it already holds."""
    out = []
    for top in folders:
        inside = [p for p in top.iterdir() if p.is_dir()] if top.exists() else []
        for folder in [top, *inside]:
            probe = folder / "probe.parquet"
            seen = subprocess.run(["git", "check-ignore", "-q", str(probe)], cwd=repo)
            if seen.returncode:
                out.append(f"{folder}: not ignored by git")
        for name in git("ls-files", "--", str(top), repo=repo).splitlines():
            if not name.endswith((".dvc", ".gitignore")):
                out.append(f"{name}: tracked")
    return out


def added(diff: str, where: str) -> Iterator[tuple[str, str]]:
    """(place, line) of each added line of a diff."""
    name, line = "", 0
    for row in diff.splitlines():
        if row.startswith("+++ "):
            name = row[4:].removeprefix("b/")
        elif row.startswith("@@"):
            line = int(re.search(r"\+(\d+)", row)[1]) - 1
        elif row.startswith("+"):
            line += 1
            yield f"{where}{name}:{line}", row[1:]
        elif not row.startswith(("-", "\\")):
            line += 1


def branch_lines(base: str, paths: list[str], repo: Path = REPO) -> list[tuple[str, str]]:
    out = []
    flags = ["--unified=0", "--no-color", "--no-ext-diff", "--no-renames"]
    for commit in git("rev-list", "--reverse", f"{base}..HEAD", repo=repo).split():
        short = commit[:7]
        out += added(git("show", "--format=", *flags, commit, repo=repo), f"{short} ")
        message = git("show", "-s", "--format=%B", commit, repo=repo)
        out += [(f"{short} message:{n}", t) for n, t in enumerate(message.splitlines(), 1)]
    out += added(git("diff", "HEAD", *flags, "--", *paths, repo=repo), "")
    new = git("ls-files", "--others", "--exclude-standard", "--", *paths, repo=repo)
    for name in new.splitlines():
        text = (repo / name).read_text(errors="replace")
        out += [(f"{name}:{n}", t) for n, t in enumerate(text.splitlines(), 1)]
    return out


def files_of(lines: list[tuple[str, str]]) -> set[str]:
    return {place.rsplit(":", 1)[0] for place, _ in lines}


def words(text: str) -> list[str]:
    """A docket's number counts as one word, so that naming a docket is not quoting a comment."""
    return re.findall(r"\w+", DOCKET_ID.sub(" docketid ", text).casefold())


def runs(lines: list[tuple[str, str]]) -> dict[str, str]:
    """Every WORDS words in a row -> where. Runs go across the lines of one file."""
    out: dict[str, str] = {}
    last, tail = None, []
    for place, text in lines:
        file = place.rsplit(":", 1)[0]
        tail = tail if file == last else []
        last = file
        for w in words(text):
            tail = [*tail[1 - WORDS :], w]
            if len(tail) == WORDS:
                out.setdefault(" ".join(tail), place)
    return out


def quoted(job: tuple[Path, str, frozenset]) -> set[str]:
    """Which of our runs of words stand in one docket's comments."""
    folder, docket, ours = job
    first = {" ".join(r.split()[:3]) for r in ours}
    found = set()
    for text in load_rows(folder, docket).canonical_text.dropna().unique():
        w = words(text)
        for i in range(len(w) - WORDS + 1):
            if f"{w[i]} {w[i + 1]} {w[i + 2]}" in first:
                run = " ".join(w[i : i + WORDS])
                if run in ours:
                    found.add(run)
    return found


def personal(lines: list[tuple[str, str]], names: Masker) -> list[str]:
    out = []
    for place, text in lines:
        clean = MADE_UP.sub(" ", re.sub(r"\S*" + MADE_UP.pattern, " ", text, flags=re.I))
        for kind, pattern in CONTACT.items():
            if pattern.search(clean):
                out.append(f"{place}: {kind}")
        if names.present(text):
            out.append(f"{place}: name of a commenter")
    return out


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    ap.add_argument("--base", default="origin/main", help="check what is not in this branch")
    ap.add_argument("--path", action="append", help="of the working tree; default ours")
    ap.add_argument("--snapshot", type=Path, default=EXTERNAL)
    ap.add_argument("--repo", type=Path, default=REPO)
    ap.add_argument("--patterns-only", action="store_true", help="when no snapshot is on disk")
    args = ap.parse_args(argv)
    lines = branch_lines(args.base, args.path or PATHS, args.repo)
    bad = not_ignored([DERIVED, args.snapshot] if args.repo == REPO else [], args.repo)
    bad += [f"{f}: a data file" for f in sorted(files_of(lines)) if DATA_FILE.search(f)]
    raw = git("log", "--format=", "--name-only", f"{args.base}..HEAD", repo=args.repo)
    bad += [f"{f}: a data file" for f in sorted(set(raw.split("\n"))) if DATA_FILE.search(f)]
    snapshot = args.snapshot
    dockets = sorted(p.name for p in snapshot.iterdir() if p.is_dir()) if snapshot.exists() else []
    dockets = [d for d in dockets if load_rows(snapshot, d) is not None]
    names = Masker(())
    if args.patterns_only:
        print("not checked: DOCKET text and commenters' names")
    elif not dockets:
        print(f"no snapshot in {snapshot}: cannot look for DOCKET text", file=sys.stderr)
        return 2
    else:
        every = (names_by_record(load_rows(snapshot, d).to_dict("records")) for d in dockets)
        names = Masker(n for found in every for own in found.values() for n in own if is_full(n))
        ours = runs(lines)
        with ProcessPoolExecutor() as pool:
            jobs = [(snapshot, d, frozenset(ours)) for d in dockets]
            for hit in sorted(set().union(*pool.map(quoted, jobs))):
                bad.append(f"{ours[hit]}: {WORDS} words in a row from a comment")
    bad += personal(lines, names)
    commits = len(git("rev-list", f"{args.base}..HEAD", repo=args.repo).split())
    print("\n".join(sorted(set(bad))) or "clean")
    print(
        f"checked {len(lines)} added lines in {commits} commits and the working tree, against "
        f"{len(dockets)} dockets and {len(names.names)} names: {len(set(bad))} findings"
    )
    return 1 if bad else 0


if __name__ == "__main__":
    sys.exit(main())
