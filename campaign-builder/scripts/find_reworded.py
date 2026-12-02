"""Look for reworded campaigns: letters that say nearly the same thing but share little wording.

    cd campaign-builder
    DATA_DIR=<data folder> uv run --with fastembed python scripts/find_reworded.py

Reads the whole docket's letters (DATA_DIR/derived/letters/EPA-HQ-OW-2022-0801/letters.parquet) and
groups them with the default grouper. A reworded campaign would hide among the letters it leaves
ungrouped, so each ungrouped letter is compared, by bge-small embedding, with every other ungrouped
letter and with each group's representative. Pairs close in meaning but low in shared phrases are
the candidates.

The cutoff comes from U-17's rewrites (DATA_DIR/samples/reworded/EPA-HQ-OW-2022-0801.jsonl): how
close a rewrite stays to its source, against how close unrelated letters of the sample are.

Prints counts only. Candidate pairs with their text, for reading, go to
DATA_DIR/samples/reworded/candidates.jsonl, which git ignores.
"""

from __future__ import annotations

import argparse
import html
import json
import os
import sys
from pathlib import Path

import numpy as np
import pandas as pd
from fastembed import TextEmbedding

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "src"))

from evaluate_containment import campaigns_in  # noqa: E402

import containment as C  # noqa: E402
from exact_match import HTML_TAG, MIN_WORDS, normalize  # noqa: E402
from minhash_grouping import shingles  # noqa: E402

DOCKET = "EPA-HQ-OW-2022-0801"
MODEL = "BAAI/bge-small-en-v1.5"
LOW_SHARED = 0.3  # at most this containment of five-word phrases: "little shared wording"


def plain(text: str) -> str:
    return html.unescape(HTML_TAG.sub(" ", text if isinstance(text, str) else "")).strip()


def embed(model: TextEmbedding, texts: list[str]) -> np.ndarray:
    """Unit vectors, so a dot product is the cosine. bge-small reads only the first 512 tokens, so
    each text is cut to its first 1,000 words first; small batches keep memory low on a laptop."""
    texts = [" ".join(t.split()[:1000]) for t in texts]
    vectors = np.array(list(model.embed(texts, batch_size=16)))
    return vectors / np.linalg.norm(vectors, axis=1, keepdims=True)


def calibrate(model: TextEmbedding, data_dir: Path) -> None:
    """Cosine of each U-17 rewrite to its source, and of unrelated sample letters to each other."""
    path = data_dir / "samples" / "reworded" / f"{DOCKET}.jsonl"
    if not path.exists():
        print("No U-17 rewrites to calibrate against.\n")
        return
    rewrites = pd.DataFrame([json.loads(line) for line in path.read_text().splitlines() if line])
    ids = Path(__file__).resolve().parents[2] / "data-collector" / "samples" / "ms2_ids.txt"
    in_campaign = campaigns_in(ids)
    sample = sorted(set(rewrites.letter_id))
    letters = pd.read_parquet(data_dir / "derived" / "letters" / DOCKET / "letters.parquet")
    text_of = dict(zip(letters.letter_id, letters.text, strict=True))
    if not all(i in text_of for i in sample):
        print("Rewrites' source letters are not in this letters file.\n")
        return
    source = embed(model, [plain(text_of[i]) for i in sample])
    row = {i: k for k, i in enumerate(sample)}
    print("Cosine of a rewrite to its own letter (U-17 rewrites):\n")
    print("| Strength | Min | Median |")
    print("|---|---|---|")
    for strength in ["light", "medium", "heavy"]:
        batch = rewrites[rewrites.strength == strength]
        vectors = embed(model, [plain(t) for t in batch.text])
        cos = [float(v @ source[row[i]]) for v, i in zip(vectors, batch.letter_id, strict=True)]
        print(f"| {strength} | {min(cos):.3f} | {np.median(cos):.3f} |")
    # Letters in neither campaign: organizations and individuals, none a copy of another.
    others = [i for i in letters.letter_id if i not in in_campaign]
    others = [i for i in others if len(normalize(plain(text_of[i])).split()) >= MIN_WORDS]
    vectors = embed(model, [plain(text_of[i]) for i in others])
    sims = vectors @ vectors.T
    upper = sims[np.triu_indices(len(others), k=1)]
    print(
        f"\nUnrelated sample letters ({len(others)} letters, {len(upper)} pairs): "
        f"median {np.median(upper):.3f}, 99th percentile {np.quantile(upper, 0.99):.3f}, "
        f"max {upper.max():.3f}\n"
    )


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--data-dir", type=Path, default=Path(os.getenv("DATA_DIR", "../data")))
    parser.add_argument("--cutoff", type=float, default=0.93, help="cosine for a candidate pair")
    parser.add_argument("--calibrate-only", action="store_true")
    args = parser.parse_args()

    model = TextEmbedding(model_name=MODEL)
    letters = pd.read_parquet(args.data_dir / "derived" / "letters" / DOCKET / "letters.parquet")
    print(f"Docket: {len(letters)} letters\n")
    if args.calibrate_only or len(letters) < 100:
        calibrate(model, args.data_dir)
        return

    assignments = C.group_containment(letters)
    text_of = dict(zip(letters.letter_id, letters.text, strict=True))
    words = {i: normalize(plain(t)).split() for i, t in text_of.items()}
    phrases = {i: shingles(" ".join(w)) for i, w in words.items()}
    grouped = assignments.dropna(subset=["campaign_id"])
    members = grouped.groupby("campaign_id").letter_id.apply(list).to_dict()
    cores = {g: C.core_of(m, phrases) for g, m in members.items()}
    alone = [
        i
        for i in assignments.letter_id[assignments.campaign_id.isna()]
        if len(words[i]) >= MIN_WORDS
    ]
    print(f"Grouped: {len(grouped)} letters in {len(members)} groups; ungrouped: {len(alone)}\n")

    # Each group is represented by the letter it is named after, the one closest to its template.
    units = alone + sorted(members)
    vectors = embed(model, [plain(text_of[i]) for i in units])
    sims = vectors @ vectors[: len(alone)].T  # every unit against every ungrouped letter

    candidates = []
    for j, a in enumerate(alone):
        for k, b in enumerate(units):
            if k <= j and k < len(alone):
                continue  # each ungrouped pair once
            if b == a or sims[k, j] < args.cutoff - 0.05:
                continue
            other = cores[b] if b in members else phrases[b]
            shared = C.containment(phrases[a], other)
            if shared > LOW_SHARED:
                continue
            candidates.append(
                {
                    "letter": a,
                    "other": b,
                    "other_is_group": b in members,
                    "group_size": len(members.get(b, [])),
                    "cosine": round(float(sims[k, j]), 4),
                    "containment": round(shared, 4),
                    "words": [len(words[a]), len(words[b])],
                    "text": plain(text_of[a]),
                    "other_text": plain(text_of[b]),
                }
            )
    candidates.sort(key=lambda c: -c["cosine"])

    print(f"Pairs sharing at most {LOW_SHARED} of their phrases, by cosine:\n")
    print("| Cosine | Ungrouped with ungrouped | Ungrouped with a group | Letters involved |")
    print("|---|---|---|---|")
    bands = [(args.cutoff + 0.05, 1.01), (args.cutoff, args.cutoff + 0.05)]
    bands.append((args.cutoff - 0.05, args.cutoff))
    for low, high in bands:
        band = [c for c in candidates if low <= c["cosine"] < high]
        pairs = sum(not c["other_is_group"] for c in band)
        involved = {c["letter"] for c in band} | {c["other"] for c in band}
        top = "1.00" if high > 1 else f"{high:.2f}"
        print(f"| {low:.2f}–{top} | {pairs} | {len(band) - pairs} | {len(involved)} |")

    out = args.data_dir / "samples" / "reworded" / "candidates.jsonl"
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_text("".join(json.dumps(c) + "\n" for c in candidates))
    print(f"\n{len(candidates)} pairs written for reading to {out}")


if __name__ == "__main__":
    main()
