"""The MS1 MinHash numbers from the data-processor's letters.parquet (U-12, issue #12).

reproduce_ms1_minhash.py splits the PDFs itself. This reads the letters the pipeline made instead:
data-processor run with a reviewed campaign plan (data-processor/src/campaign_plan.py), so each
letter of a full-letter campaign is its own row with epa_campaign_id set.

MS1's rules, per campaign record: the template is the letter whose length in characters is closest
to the record's median; a letter is personalized when its length differs from that median by more
than 10%; it matches at t when its Jaccard with the template, over 5-word shingles, is at least t.
Scored two ways: exact Jaccard of lowercased text (MS1), and campaign-builder's MinHash (LSH at t
proposes, exact Jaccard confirms, after exact_match.normalize).

MS1 also cut each letter's own lines before scoring: those above the template's opening line and
the last three, which hold the signer's name and address. The processor keeps the whole page, so the
script scores the letters twice: as stored, and cut to the template body (trim_to_template).

    cd campaign-builder
    uv run python scripts/ms1_from_letters.py \
        --letters ../data/derived/letters/EPA-HQ-OW-2018-0149/letters.parquet

Prints counts and rates only, never letter text.
"""

from __future__ import annotations

import argparse
import statistics
import sys
from collections import Counter
from pathlib import Path

import pandas as pd

sys.path.insert(0, str(Path(__file__).resolve().parent))
sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "src"))

from reproduce_ms1_minhash import jaccard, match_rates  # noqa: E402

from minhash_grouping import shingles  # noqa: E402

TEMPLATE_SHARE = 0.1  # a 5-word run in at least this share of a record's letters is template:
# low enough for each of 5509's three form letters (20-48% of its letters), far above a signer's
# own text
MS1 = {"letters": 113_768, "personalized": 1_678, 0.8: 111, 0.5: 1_308}


def personalized_pairs(texts: list[str]) -> list[tuple[str, str]]:
    """(personalized letter, template) for one record, by MS1's length rule."""
    median = statistics.median(len(t) for t in texts)
    template = min(texts, key=lambda t: abs(len(t) - median))
    return [(t, template) for t in texts if abs(len(t) - median) > 0.1 * median]


def trim_to_template(texts: list[str], share: float = TEMPLATE_SHARE) -> list[str]:
    """Each letter from its first to its last 5-word run held by many of the record's letters.

    MS1 cut each letter's own lines: those above the template's opening line and the last three
    (name, address, signature). The processor's text is one line, so this cuts the same parts by
    words: what comes before the template body starts and after it ends. Edits inside the body stay.
    """
    words = [t.split() for t in texts]
    counts = Counter(s for w in words for s in {tuple(w[i : i + 5]) for i in range(len(w) - 4)})
    common = {s for s, n in counts.items() if n >= share * len(texts)}
    out = []
    for w in words:
        hits = [i for i in range(len(w) - 4) if tuple(w[i : i + 5]) in common]
        out.append(" ".join(w[hits[0] : hits[-1] + 5]) if hits else " ".join(w))
    return out


def score(texts_by_record: dict[str, list[str]], label: str) -> None:
    print(f"\n{label}\n")
    print("| Record | Letters | Personalized | Exact ≥ 0.8 | Exact ≥ 0.5 |")
    print("|---|---:|---:|---:|---:|")
    pairs_all, exact = [], []
    for rid, texts in texts_by_record.items():
        pairs = personalized_pairs(texts)
        scores = [jaccard(shingles(x, 5), shingles(t, 5)) for x, t in pairs]
        pairs_all += pairs
        exact += scores
        print(
            f"| {rid.rsplit('-', 1)[1]} | {len(texts):,} | {len(pairs):,} "
            f"| {sum(v >= 0.8 for v in scores):,} | {sum(v >= 0.5 for v in scores):,} |"
        )
    n = len(pairs_all)
    pipeline = match_rates(pairs_all, 5)  # normalizes the text itself

    def share(count: int) -> str:
        return f"{count:,} ({count / n:.1%})" if n else "0"

    total = sum(len(t) for t in texts_by_record.values())
    print("\n| | Letters | Personalized | ≥ 0.8 | ≥ 0.5 |")
    print("|---|---:|---:|---:|---:|")
    print(
        f"| MS1 | {MS1['letters']:,} | {MS1['personalized']:,} "
        f"| {MS1[0.8]:,} (7%) | {MS1[0.5]:,} (78%) |"
    )
    print(
        f"| Exact Jaccard | {total:,} | {n:,} "
        f"| {share(sum(v >= 0.8 for v in exact))} | {share(sum(v >= 0.5 for v in exact))} |"
    )
    print(
        f"| Pipeline MinHash | | {n:,} "
        f"| {share(round(pipeline[0.8] * n))} | {share(round(pipeline[0.5] * n))} |"
    )


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    ap.add_argument("--letters", type=Path, required=True)
    ap.add_argument("--records", nargs="*", help="campaign record ids; default: every campaign")
    a = ap.parse_args()

    letters = pd.read_parquet(a.letters, columns=["letter_id", "epa_campaign_id", "kind", "text"])
    letters = letters[letters.kind == "campaign_letter"]
    if a.records:
        letters = letters[letters.epa_campaign_id.isin(a.records)]
    by_record = {
        rid: [" ".join(t.lower().split()) for t in group.text]
        for rid, group in sorted(letters.groupby("epa_campaign_id"), key=lambda g: -len(g[1]))
    }
    score(by_record, "Letters as the processor stores them")
    score(
        {rid: trim_to_template(texts) for rid, texts in by_record.items()},
        "Letters cut to the template body, as MS1 cut them (trim_to_template)",
    )


if __name__ == "__main__":
    main()
