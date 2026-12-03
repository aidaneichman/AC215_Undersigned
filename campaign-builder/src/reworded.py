"""Does grouping still find a campaign after an LLM rewords its letters? (U-17, #17)

A rewrite's letter_id is its source letter's id, "~" and the strength, e.g. "0801-1269~light".
`gold` maps a letter_id to its campaign label; letters in no campaign are left out of it.

Each grouper runs three ways:
- originals: the docket's letters as they are, the baseline.
- added: the docket's letters plus one strength's rewrites. A rewrite is found when it is grouped
  with an original letter of its campaign other than the one it was made from.
- replaced: each reworded letter swapped for its rewrite, as if every sender had reworded. A
  rewrite is found when it is grouped with any other letter of its campaign.
"""

from __future__ import annotations

from statistics import median

import pandas as pd

from containment import containment
from exact_match import normalize
from minhash_grouping import shingles

STRENGTHS = ["light", "medium", "heavy"]


def source_of(letter_id: str) -> str:
    return letter_id.split("~")[0]


def joins_originals(groups: dict[str, str | None], gold: dict[str, str], rewrite_id: str) -> bool:
    """Grouped with an original letter of its campaign other than its own source."""
    group = groups[rewrite_id]
    source = source_of(rewrite_id)
    if group is None:
        return False
    return any(
        g == group and "~" not in other and other != source and gold.get(other) == gold[source]
        for other, g in groups.items()
    )


def grouped_with_campaign(
    groups: dict[str, str | None], gold: dict[str, str], letter_id: str
) -> bool:
    """Grouped with any other letter, original or rewrite, of its campaign."""
    group = groups[letter_id]
    if group is None:
        return False
    campaign = gold[source_of(letter_id)]
    return any(
        other != letter_id and g == group and gold.get(source_of(other)) == campaign
        for other, g in groups.items()
    )


def wrongly_grouped(groups: dict[str, str | None], gold: dict[str, str]) -> int:
    """Letters grouped with a letter of another campaign or of no campaign."""
    count = 0
    for letter_id, group in groups.items():
        if group is None:
            continue
        mine = gold.get(source_of(letter_id))
        mates = [o for o, g in groups.items() if g == group and o != letter_id]
        if mine is None or any(gold.get(source_of(o)) != mine for o in mates):
            count += 1
    return count


def measure(letters: pd.DataFrame, gold: dict[str, str], rewrites: pd.DataFrame, groupers: dict):
    """One row per grouper and strength ("none" for the originals) with the counts above.

    letters has letter_id and text; rewrites has letter_id (the source), strength and text.
    groupers maps a name to a function from a letters frame to {letter_id: campaign_id or None}.
    """
    letters = letters[["letter_id", "text"]]
    sources = sorted(set(rewrites.letter_id))
    rows = []
    for name, group in groupers.items():
        groups = group(letters)
        rows.append(
            {
                "grouper": name,
                "strength": "none",
                "reworded": len(sources),
                "added_found": sum(grouped_with_campaign(groups, gold, s) for s in sources),
                "added_wrong": wrongly_grouped(groups, gold),
                "replaced_found": None,
                "replaced_wrong": None,
            }
        )
        for strength in STRENGTHS:
            batch = rewrites[rewrites.strength == strength]
            if batch.empty:
                continue
            new = pd.DataFrame(
                {"letter_id": batch.letter_id + "~" + strength, "text": batch.text.to_numpy()}
            )
            added = group(pd.concat([letters, new], ignore_index=True))
            kept = letters[~letters.letter_id.isin(batch.letter_id)]
            replaced = group(pd.concat([kept, new], ignore_index=True))
            rows.append(
                {
                    "grouper": name,
                    "strength": strength,
                    "reworded": len(new),
                    "added_found": sum(joins_originals(added, gold, i) for i in new.letter_id),
                    "added_wrong": wrongly_grouped(added, gold),
                    "replaced_found": sum(
                        grouped_with_campaign(replaced, gold, i) for i in new.letter_id
                    ),
                    "replaced_wrong": wrongly_grouped(replaced, gold),
                }
            )
    return rows


def closeness(letters: pd.DataFrame, rewrites: pd.DataFrame, shingle_size: int = 5) -> list[dict]:
    """Per strength, the median Jaccard and containment of five-word phrases between each rewrite
    and the letter it was made from."""
    phrases = {r.letter_id: shingles(normalize(r.text), shingle_size) for r in letters.itertuples()}
    rows = []
    for strength in STRENGTHS:
        batch = rewrites[rewrites.strength == strength]
        if batch.empty:
            continue
        jaccards, containments = [], []
        for r in batch.itertuples():
            a, b = phrases[r.letter_id], shingles(normalize(r.text), shingle_size)
            jaccards.append(len(a & b) / len(a | b) if a | b else 0.0)
            containments.append(containment(a, b))
        rows.append(
            {
                "strength": strength,
                "n": len(batch),
                "jaccard": median(jaccards),
                "containment": median(containments),
            }
        )
    return rows


def todo(sources: list[str], done: set[tuple[str, str]], max_calls: int) -> list[tuple[str, str]]:
    """The (letter_id, strength) pairs still to reword, strength by strength, at most max_calls."""
    pairs = [(s, strength) for strength in STRENGTHS for s in sorted(sources)]
    return [p for p in pairs if p not in done][:max_calls]
