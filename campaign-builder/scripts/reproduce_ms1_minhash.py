"""Reproduce the MS1 MinHash numbers on the development docket (U-12, issue #12).

MS1 (milestone1.tex, "Relevance"): in the six largest of the 13 full-letter campaigns, 1,678 letters
are personalized (length differs from the template by over 10%), and MinHash matches 7% of them to
their template at 0.8 and 78% at 0.5. The script prints two things:

  - MS1's own method (ms1_method below, from scripts/ms1_personalized_overlap.py on branch
    ms1-personalized-script), run on pypdf text instead of pdftotext.
  - Steps 1-5 below: one template per form letter rather than per record, scored with the
    pipeline's MinHash.

docs/evidence/campaign-builder/ms1-minhash.md compares them with MS1.

    cd campaign-builder
    uv run --with pypdf python scripts/reproduce_ms1_minhash.py \
        --raw ../data/raw/EPA-HQ-OW-2018-0149 --cache /tmp/ms1-pages.parquet

Steps (the per-form-letter method):
  1. Campaign records are the records titled "Mass Comment Campaign". A record attaches every letter
     when its attachments have at least one page per two copies; the six with the most copies are
     the ones MS1 used. (Page count only: the 13 / 8 / 180 split by attachment type is a separate
     open item.)
  2. Split each record's PDFs into letters on the template's opening line (OPENERS). Nearly every
     letter is one page; a page without the opener continues the letter before it, and a cover
     letter ("Attached are ...") is dropped.
  3. Find each record's templates: lines of five or more words held by at least 0.5% of its letters
     (and 20) are template lines, and each common set of template lines is one template. A record
     can hold several (NWF 5220: three, Clean Water Action 5509: three). Its representative is an
     unedited letter of median length, so it carries one signer's name and address like the
     letters do. Each letter is compared with the template it contains most of.
  4. Personalized: word count differs from the template's by more than 10%.
  5. MinHash match at threshold t, as campaign-builder groups: a MinHashLSH index over the
     templates (128 permutations, seed 1) proposes, exact shingle Jaccard >= t confirms, after
     exact_match.normalize.

Prints counts and rates only, never letter text.
"""

from __future__ import annotations

import argparse
import json
import logging
import re
import statistics
import sys
from collections import Counter
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path

import pandas as pd
from datasketch import MinHash, MinHashLSH

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "src"))

from exact_match import normalize  # noqa: E402
from minhash_grouping import shingles  # noqa: E402

logging.getLogger("pypdf").setLevel(logging.ERROR)

# The template's opening line in each of the six records, as pypdf extracts it.
OPENERS = {
    "EPA-HQ-OW-2018-0149-11821": r'"To the \S',  # Friends of the Earth
    "EPA-HQ-OW-2018-0149-5220": r"Dear National Wildlife Federation Action Fund,",  # NWF
    "EPA-HQ-OW-2018-0149-5508": r"RE: Docket ID No\. EPA-HQ-OW-2018-0149",  # Clean Water Action
    "EPA-HQ-OW-2018-0149-4424": r"Dear National Wildlife Federation Action Fund,",  # NWF AF
    "EPA-HQ-OW-2018-0149-5509": r"(?i)RE: RE: ",  # Clean Water Action
    "EPA-HQ-OW-2018-0149-3207": r"(?i)RE: RE: ",  # Earthworks
}
COVER = re.compile(r"Attached are|individually submitted comments", re.I)
TEMPLATE_LINE_WORDS = 5
TEMPLATE_SHARE, TEMPLATE_MIN = 0.005, 20
PERSONALIZED = 0.10
NUM_PERM, SEED = 128, 1


def read_details(raw: Path) -> dict[str, dict]:
    out = {}
    for f in (raw / "details").glob("*.json"):
        a = json.loads(f.read_text())
        a = a.get("data", a).get("attributes", a)
        if "mass comment campaign" in (a.get("title") or "").lower():
            out[f.stem] = a
    return out


def campaign_pdfs(raw: Path, ids) -> dict[str, list[Path]]:
    files: dict[str, list[Path]] = {}
    with open(raw / "attachments_manifest.jsonl") as f:
        for line in f:
            m = json.loads(line)
            if m["comment_id"] in ids and m["format"] == "pdf":
                files.setdefault(m["comment_id"], []).append(raw / m["path"])
    order = lambda p: int(re.search(r"(\d+)", p.stem).group(1))  # noqa: E731
    return {k: sorted(v, key=order) for k, v in files.items()}


def page_count(path: Path) -> int:
    from pypdf import PdfReader

    try:
        return len(PdfReader(str(path)).pages)
    except Exception:  # noqa: BLE001 - a broken file counts as no pages
        return 0


def page_texts(path: Path) -> list[str]:
    from pypdf import PdfReader

    out = []
    for page in PdfReader(str(path)).pages:
        try:
            out.append(page.extract_text() or "")
        except Exception:  # noqa: BLE001
            out.append("")
    return out


def six_largest(raw: Path, details: dict, workers: int) -> tuple[list[str], pd.DataFrame]:
    pdfs = campaign_pdfs(raw, details)
    paths = [p for v in pdfs.values() for p in v]
    with ProcessPoolExecutor(workers) as ex:
        counts = dict(zip(paths, ex.map(page_count, paths, chunksize=4), strict=True))
    rows = []
    for cid, a in details.items():
        copies = int(a.get("duplicateComments") or 1)
        pages = sum(counts[p] for p in pdfs.get(cid, []))
        rows.append(dict(comment_id=cid, copies=copies, pages=pages))
    rec = pd.DataFrame(rows)
    rec["every_letter"] = (rec.copies > 1) & (rec.pages >= 0.5 * rec.copies)
    top = rec[rec.every_letter].nlargest(6, "copies")
    return list(top.comment_id), rec


def in_order(pages: pd.DataFrame) -> pd.DataFrame:
    number = pages.file.str.extract(r"(\d+)", expand=False).astype(int)
    return pages.assign(n=number).sort_values(["comment_id", "n", "page"]).drop(columns="n")


def extract(raw: Path, ids: list[str], cache: Path | None, workers: int) -> pd.DataFrame:
    if cache and cache.exists():
        pages = pd.read_parquet(cache, columns=["comment_id", "file", "page", "text"])
        if set(ids) <= set(pages.comment_id):
            return in_order(pages[pages.comment_id.isin(ids)])
    pdfs = campaign_pdfs(raw, set(ids))
    jobs = [(cid, p) for cid in ids for p in pdfs[cid]]
    rows = []
    with ProcessPoolExecutor(workers) as ex:
        for (cid, p), texts in zip(jobs, ex.map(page_texts, [p for _, p in jobs]), strict=True):
            rows += [dict(comment_id=cid, file=p.name, page=i, text=t) for i, t in enumerate(texts)]
    pages = in_order(pd.DataFrame(rows))
    if cache:
        pages.to_parquet(cache)
    return pages


def split_letters(pages: pd.DataFrame, cid: str) -> tuple[list[str], dict]:
    opener = re.compile(OPENERS[cid])
    letters: list[str] = []
    current = None
    stats = Counter()
    for text in pages[pages.comment_id == cid].text:  # pages are in file, then page order
        starts = [m.start() for m in opener.finditer(text)]
        if not starts:
            if COVER.search(text):
                stats["cover pages"] += 1
                current = None
            elif current is not None:
                letters[current] += "\n" + text
                stats["continuation pages"] += 1
            else:
                stats["pages skipped"] += 1
            continue
        if len(starts) > 1:
            stats["pages with several letters"] += 1
        # Text above the first opener (name, address, date) belongs to that letter.
        bounds = [0, *starts[1:], len(text)]
        for a, b in zip(bounds, bounds[1:], strict=False):
            letters.append(text[a:b])
        current = len(letters) - 1
    return letters, dict(stats)


def template_lines(text: str) -> set[str]:
    lines = (" ".join(line.split()) for line in text.split("\n"))
    return {line for line in lines if len(line.split()) >= TEMPLATE_LINE_WORDS}


def find_templates(letters: list[str]) -> list[tuple[str, int]]:
    """(representative letter, letters with exactly its template lines), largest first."""
    held = [template_lines(t) for t in letters]
    counts = Counter(line for lines in held for line in lines)
    floor = max(TEMPLATE_MIN, TEMPLATE_SHARE * len(letters))
    common = {line for line, n in counts.items() if n >= floor}
    signatures = [frozenset(lines & common) for lines in held]
    found: list[tuple[frozenset, int]] = []
    for sig, n in Counter(signatures).most_common():
        if n < floor:
            break
        if not any(sig < other for other, _ in found):  # a template with lines deleted
            found.append((sig, n))
    templates = []
    for sig, n in found:
        members = [t for t, s in zip(letters, signatures, strict=True) if s == sig]
        lengths = sorted((len(t.split()), i) for i, t in enumerate(members))
        templates.append((members[lengths[len(lengths) // 2][1]], n))
    return templates


def ms1_method(pages: pd.DataFrame, cid: str) -> tuple[int, list[tuple[set, set]]]:
    """MS1's method: (letters, [(personalized letter, template) as 5-word shingle sets]).

    The record's text is its PDFs in sorted file-name order, split on the most common line longer
    than 40 characters. Each letter drops its last three lines (signature block) and is lowercased.
    The template is the letter whose length in characters is closest to the median; a letter is
    personalized when its length differs from that median by more than 10%. One template per
    record, so letters of a record's second form letter count as personalized.
    """
    record = pages[pages.comment_id == cid].sort_values(["file", "page"])
    text = "\n".join(record.text)
    long_lines = [line.strip() for line in text.splitlines() if len(line.strip()) > 40]
    anchor = Counter(long_lines).most_common(1)[0][0]
    bodies = []
    for part in text.split(anchor)[1:]:
        lines = [line.strip() for line in part.splitlines() if line.strip()]
        bodies.append(" ".join(f"{anchor} {' '.join(lines[:-3])}".split()).lower())
    median = statistics.median(len(b) for b in bodies)
    template = shingles(min(bodies, key=lambda b: abs(len(b) - median)), 5)
    pairs = [(shingles(b, 5), template) for b in bodies if abs(len(b) - median) > 0.1 * median]
    return len(bodies), pairs


def jaccard(a: set, b: set) -> float:
    return len(a & b) / len(a | b) if a | b else 0.0


def minhash(tokens: set[str]) -> MinHash:
    m = MinHash(num_perm=NUM_PERM, seed=SEED)
    m.update_batch([t.encode() for t in sorted(tokens)])
    return m


def match_rates(pairs, size: int, thresholds=(0.8, 0.5)) -> dict:
    """Share of (letter, template) pairs that LSH proposes and exact Jaccard confirms."""
    out = {}
    for t in thresholds:
        hits = 0
        for letter, template in pairs:
            if isinstance(letter, str):
                a, b = shingles(normalize(letter), size), shingles(normalize(template), size)
            else:  # already shingled
                a, b = letter, template
            index = MinHashLSH(threshold=t, num_perm=NUM_PERM)
            index.insert("t", minhash(b))
            hits += bool(index.query(minhash(a))) and jaccard(a, b) >= t
        out[t] = hits / len(pairs) if pairs else 0.0
    return out


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    ap.add_argument("--raw", type=Path, default=Path("../data/raw/EPA-HQ-OW-2018-0149"))
    ap.add_argument("--cache", type=Path, help="parquet of extracted page text, reused if present")
    ap.add_argument("--workers", type=int, default=8)
    ap.add_argument("--shingles", type=int, nargs="+", default=[5, 6, 7, 8, 9])
    a = ap.parse_args()

    details = read_details(a.raw)
    six, rec = six_largest(a.raw, details, a.workers)
    print(f"Campaign records: {len(details)}, copies {rec.copies.sum():,}")
    print(
        f"Attach every letter by page count: {rec.every_letter.sum()}, "
        f"copies {rec[rec.every_letter].copies.sum():,}"
    )
    if sorted(six) != sorted(OPENERS):
        raise SystemExit(f"six largest differ from OPENERS: {six}")
    pages = extract(a.raw, six, a.cache, a.workers)

    print("\nMS1's method (one template per record, length in characters against the median):\n")
    print("| Record | Letters | Personalized |")
    print("|---|---:|---:|")
    ms1_pairs, ms1_letters = [], 0
    for cid in six:
        n, pairs = ms1_method(pages, cid)
        ms1_letters += n
        ms1_pairs += pairs
        print(f"| {cid.rsplit('-', 1)[1]} | {n:,} | {len(pairs):,} |")
    print(f"| all | {ms1_letters:,} | {len(ms1_pairs):,} |")
    exact = [jaccard(x, t) for x, t in ms1_pairs]
    lsh = match_rates(ms1_pairs, 5)
    print("\n| Score | >= 0.8 | >= 0.5 |")
    print("|---|---:|---:|")
    for name, r8, r5 in (
        ("exact Jaccard, 5-word shingles", *(sum(v >= t for v in exact) for t in (0.8, 0.5))),
        (
            "pipeline MinHash, 5-word shingles",
            *(round(lsh[t] * len(ms1_pairs)) for t in (0.8, 0.5)),
        ),
    ):
        n = len(ms1_pairs)
        print(f"| {name} | {r8:,} ({r8 / n:.1%}) | {r5:,} ({r5 / n:.1%}) |")
    print("| MS1 | 111 (7%) | 1,308 (78%) |")

    own, per_record = [], []  # (letter, template) pairs, two ways of choosing the template
    print("\n| Record | Copies | Letters split | Templates (letters each) | Personalized |")
    print("|---|---:|---:|---|---:|")
    for cid in six:
        letters, stats = split_letters(pages, cid)
        templates = find_templates(letters)
        shingled = [shingles(normalize(t), 5) for t, _ in templates]
        n_pers = 0
        for text in letters:
            s = shingles(normalize(text), 5)
            best = max(range(len(templates)), key=lambda j: len(s & shingled[j]) / len(shingled[j]))
            for pairs, template in ((own, templates[best][0]), (per_record, templates[0][0])):
                t_words = len(template.split())
                if abs(len(text.split()) - t_words) / t_words > PERSONALIZED:
                    pairs.append((text, template))
                    n_pers += pairs is own
        copies = int(rec.set_index("comment_id").copies[cid])
        sizes = ", ".join(f"{n:,}" for _, n in templates)
        print(f"| {cid.rsplit('-', 1)[1]} | {copies:,} | {len(letters):,} | {sizes} | {n_pers:,} |")
        print(f"<!-- {cid}: {stats} -->", file=sys.stderr)

    print(
        "\n| Template | Personalized | Shingle | MinHash at 0.8 | MinHash at 0.5 "
        "| Exact Jaccard >= 0.8 | >= 0.5 |"
    )
    print("|---|---:|---:|---:|---:|---:|---:|")
    for name, pairs in (("letter's own", own), ("record's main", per_record)):
        for size in a.shingles:
            r = match_rates(pairs, size)
            j = [
                jaccard(shingles(normalize(x), size), shingles(normalize(t), size))
                for x, t in pairs
            ]
            e8, e5 = (sum(v >= t for v in j) / len(j) for t in (0.8, 0.5))
            print(
                f"| {name} | {len(pairs):,} | {size} words | {r[0.8]:.1%} | {r[0.5]:.1%} "
                f"| {e8:.1%} | {e5:.1%} |"
            )
    print("| MS1 | 1,678 | not recorded | 7% | 78% | | |")


if __name__ == "__main__":
    main()
