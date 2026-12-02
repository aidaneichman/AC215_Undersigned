"""Every number about the meaning pass in docs/evidence/campaign-builder/reworded.md.

    cd campaign-builder
    DATA_DIR=<data folder> uv run python scripts/evaluate_meaning_pass.py [--show]

Needs the whole lead and copper docket's letters (see reworded.md) and U-17's rewrites. Runs
containment, then src/meaning_pass.py with its default settings, and scores it two ways:
- against a hand sort of the ungrouped letters (READ below, letter IDs only), and
- with U-17's 54 rewrites added to the docket: how many reach their own letter's group.
--show prints the opening of every added letter the hand sort does not cover, to read. Embeddings
are cached in DATA_DIR/samples/reworded/embeddings.npz, which git ignores.
"""

from __future__ import annotations

import argparse
import json
import os
import sys
from pathlib import Path

import numpy as np
import pandas as pd

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "src"))

import containment as C  # noqa: E402
import meaning_pass as M  # noqa: E402

DOCKET = "EPA-HQ-OW-2022-0801"
P = "EPA-HQ-OW-2022-0801-"

# Read 1 Dec 2026: ungrouped letters that reword a campaign's template -> the groups containment
# made for that campaign (two campaigns are split across several groups).
REWORDED = {
    ("2250", "1445"): "1163 1542 1548 1552 1570 1572 1643 1728 1998 2015 2124",
    ("1270", "1863", "1002"): "1007 1191 1263 1416 1502 2048 2142 2262",
    ("1269",): "1302 1655 1675 1923",
    ("0889",): "1797 2151 2246 1819",
    ("2029",): "2041 2069",
}
RIGHT = {P + x: {P + g for g in groups} for groups, xs in REWORDED.items() for x in xs.split()}
UNSURE = {P + x for x in ["1689", "1725", "1731"]}

# Read 2 Dec 2026, in full: other letters the pass added at its default settings.
# The group's template points, in order, often with its sentences:
READ_RIGHT = "1164 1249 1281 1485 1522 1584 1592 1605 1698 1751 1891 1948 2085 2118 2143 2251"
ADDED_RIGHT = {P + x for x in READ_RIGHT.split()}
ADDED_BORDERLINE = {P + x for x in ["1628", "2005"]}  # the same point, little of the template


def embed_cached(texts: dict[str, str], cache: Path) -> dict[str, np.ndarray]:
    stored = dict(np.load(cache)) if cache.exists() else {}
    missing = {i: t for i, t in texts.items() if i not in stored}
    if missing:
        stored.update(M.embed_letters(missing))
        cache.parent.mkdir(parents=True, exist_ok=True)
        np.savez(cache, **stored)
    return {i: stored[i] for i in texts}


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--data-dir", type=Path, default=Path(os.getenv("DATA_DIR", "../data")))
    parser.add_argument("--show", action="store_true")
    args = parser.parse_args()
    folder = args.data_dir / "samples" / "reworded"

    letters = pd.read_parquet(args.data_dir / "derived" / "letters" / DOCKET / "letters.parquet")
    text_of = dict(zip(letters.letter_id, letters.text, strict=True))
    words = {i: M.word_count(t) for i, t in text_of.items()}
    before = C.group_containment(letters)
    ids = M.letters_to_embed(before, words)
    vectors = embed_cached({i: text_of[i] for i in ids}, folder / "embeddings.npz")
    after = M.add_by_meaning(before, vectors, words)
    group_of = dict(zip(after.letter_id, after.campaign_id, strict=True))
    added = after[after.method == "meaning"]
    added_to = dict(zip(added.letter_id, added.campaign_id, strict=True))

    print(f"Docket: {len(letters)} letters; containment groups {before.campaign_id.notna().sum()}")
    print(
        f"Meaning pass (cutoff {M.CUTOFF}, margin {M.MARGIN}, at most {M.MAX_WORDS} words): "
        f"{len(added)} letters added to {added.campaign_id.nunique()} groups\n"
    )
    right = sum(added_to.get(i) in groups for i, groups in RIGHT.items())
    wrong = sum(i in added_to and added_to[i] not in groups for i, groups in RIGHT.items())
    print(
        f"Reworded letters from the hand sort: {right} of {len(RIGHT)} to their campaign, "
        f"{wrong} to another, {len(RIGHT) - right - wrong} not added"
    )
    others = sorted(i for i in added_to if i not in RIGHT and i not in UNSURE)
    print(f"Unsure letters added: {sum(i in added_to for i in UNSURE)} of {len(UNSURE)}")
    unread = [i for i in others if i not in ADDED_RIGHT | ADDED_BORDERLINE]
    print(
        f"Other letters added: {len(others)}; read as their campaign "
        f"{sum(i in ADDED_RIGHT for i in others)}, borderline "
        f"{sum(i in ADDED_BORDERLINE for i in others)}, not yet read {len(unread)}"
        f"{': ' + ' '.join(i[-4:] for i in unread) if unread else ''}\n"
    )

    path = folder / f"{DOCKET}.jsonl"
    rewrites = pd.DataFrame([json.loads(x) for x in path.read_text().splitlines() if x])
    rewrites["id"] = rewrites.letter_id + "~" + rewrites.strength
    rewrite_vectors = M.embed_letters(dict(zip(rewrites.id, rewrites.text, strict=True)))
    print("U-17 rewrites added to the docket, found in their own letter's group (of 18):\n")
    print("| Strength | Found | In another group |")
    print("|---|---|---|")
    for strength in ["light", "medium", "heavy"]:
        batch = rewrites[rewrites.strength == strength]
        # One strength at a time, as in reworded_minhash.py: the docket plus 18 rewrites.
        extra = pd.DataFrame(
            {"letter_id": batch.id, "campaign_id": None, "method": None, "similarity": None}
        )
        with_rewrites = pd.concat([before, extra], ignore_index=True)
        counts = words | {i: M.word_count(t) for i, t in zip(batch.id, batch.text, strict=True)}
        result = M.add_by_meaning(with_rewrites, vectors | rewrite_vectors, counts)
        got = dict(zip(result.letter_id, result.campaign_id, strict=True))
        found = sum(got[r] == group_of[s] for r, s in zip(batch.id, batch.letter_id, strict=True))
        elsewhere = sum(
            got[r] not in (None, group_of[s])
            for r, s in zip(batch.id, batch.letter_id, strict=True)
        )
        print(f"| {strength} | {found} | {elsewhere} |")

    if args.show:
        print("\nAdded letters not yet read:")
        for i in unread:
            g = added_to[i]
            print(
                f"\n- {i[-4:]} -> {g[-4:]} ({(after.campaign_id == g).sum()} letters) "
                f"cosine {added.set_index('letter_id').similarity[i]:.3f}, {words[i]} words\n"
                f"  {' '.join(M.plain(text_of[i]).split()[:60])}"
            )


if __name__ == "__main__":
    main()
