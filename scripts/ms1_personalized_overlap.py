"""Reproduce the MS1 personalized-letter numbers (milestone1.tex, Relevance).

Six full-letter campaign records on the lead pipe docket. Per record:
- text: pdftotext on each attachment PDF, files in sorted name order, joined
- letters: split on the record's most common line longer than 40 characters (the
  template's first line), drop the last 3 lines of each letter (signature block),
  collapse whitespace, lowercase
- template: the letter whose length in characters is closest to the record's median
- personalized: length differs from that median by more than 10%, in characters
- score: exact Jaccard of 5-word shingles against the record's own template
  (MinHash estimates this score; this computes it exactly)

A record holding two different form letters is not handled: letters of the second
form count as personalized.

MS1 output (28 Sep 2026): 113,768 letters, 1,678 personalized, 1,308 at >= 0.5 (78%), 111 at >= 0.8 (7%).
Rerun 11 Nov on the DVC copy of the same PDFs (identical files) with pdftotext 26.08:
113,768 letters, 1,678 personalized, 1,306 at >= 0.5 (78%), 64 at >= 0.8 (4%).
The 0.8 count did not reproduce. The original ran on PDFs fetched straight from the API with an
older pdftotext; file order was tried both ways and is not the cause. Each personalized letter is
scored against a single template, so the 0.8 count moves with small changes in extracted text.

Usage: python scripts/ms1_personalized_overlap.py [data/raw/EPA-HQ-OW-2018-0149/attachments]
"""
import collections
import glob
import re
import statistics
import subprocess
import sys

ROOT = sys.argv[1] if len(sys.argv) > 1 else "data/raw/EPA-HQ-OW-2018-0149/attachments"
RECORDS = ["11821", "5220", "5508", "4424", "5509", "3207"]
THRESHOLDS = (0.5, 0.8, 0.9)


def shingles(words, k=5):
    return {" ".join(words[i : i + k]) for i in range(max(1, len(words) - k + 1))}


def letters_of(record):
    pdfs = sorted(glob.glob(f"{ROOT}/EPA-HQ-OW-2018-0149-{record}/*.pdf"))
    text = "".join(subprocess.run(["pdftotext", p, "-"], capture_output=True, text=True).stdout for p in pdfs)
    long_lines = [l.strip() for l in text.splitlines() if len(l.strip()) > 40]
    anchor = collections.Counter(long_lines).most_common(1)[0][0]
    bodies = []
    for part in text.split(anchor)[1:]:
        lines = [l.strip() for l in part.splitlines() if l.strip()]
        bodies.append(re.sub(r"\s+", " ", (anchor + " " + " ".join(lines[:-3])).lower()))
    return bodies


total = personalized = 0
hits = dict.fromkeys(THRESHOLDS, 0)
for record in RECORDS:
    bodies = letters_of(record)
    median = statistics.median(len(b) for b in bodies)
    template = shingles(min(bodies, key=lambda b: abs(len(b) - median)).split())
    total += len(bodies)
    for b in bodies:
        if abs(len(b) - median) <= 0.1 * median:
            continue
        personalized += 1
        s = shingles(b.split())
        j = len(template & s) / len(template | s)
        for t in THRESHOLDS:
            hits[t] += j >= t

print(f"letters {total:,}  personalized {personalized:,}")
for t in THRESHOLDS:
    print(f"  Jaccard >= {t}: {hits[t]:,} ({hits[t] / personalized:.0%})")
