"""Add ungrouped letters to the campaign whose letters say the same thing (U-17, #17).

Containment groups letters that share a template's wording. A sender who rewords the template, by
hand or with an LLM, keeps too little of it: on the lead and copper docket about 30 such letters
were left ungrouped (docs/evidence/campaign-builder/reworded.md). This pass runs after containment
and compares meaning instead, with bge-small embeddings. It only adds ungrouped letters to groups
containment found. It never starts a group and never moves a grouped letter.

A letter joins a group when all of these hold:
- its cosine to the group's centroid (the mean of its members' embeddings) is at least `cutoff`;
- that beats the next closest group by at least `margin`, so a letter between two templates stays
  out;
- it has at most `max_words` words. Campaign letters are short, while long organization letters on
  the same subject come close in meaning without being anyone's copy;
- neither it nor the group's representative is more than `max_length_ratio` times as long as the
  other, the same guard containment uses.

Off unless MEANING_PASS is set (see main.py).
"""

from __future__ import annotations

import html
import os

import numpy as np
import pandas as pd

from exact_match import HTML_TAG, MIN_WORDS, normalize

MODEL = "BAAI/bge-small-en-v1.5"
CUTOFF = 0.93
MARGIN = 0.01
MAX_WORDS = 500
MAX_LENGTH_RATIO = 4.0


def plain(text) -> str:
    """Letter text without HTML, as a reader sees it."""
    return html.unescape(HTML_TAG.sub(" ", text if isinstance(text, str) else "")).strip()


def word_count(text) -> int:
    """Words as containment counts them."""
    return len(normalize(plain(text)).split())


def embed_letters(texts: dict[str, str]) -> dict[str, np.ndarray]:
    """letter_id -> unit vector. bge-small reads only its first 512 tokens, so each letter is cut
    to its first 1,000 words before embedding; small batches keep memory low on a laptop."""
    from fastembed import TextEmbedding  # imported here so the tests run without the model

    model = TextEmbedding(model_name=MODEL, cache_dir=os.environ.get("FASTEMBED_CACHE_PATH"))
    ids = sorted(texts)
    cut = [" ".join(plain(texts[i]).split()[:1000]) for i in ids]
    vectors = np.array(list(model.embed(cut, batch_size=16)))
    vectors = vectors / np.linalg.norm(vectors, axis=1, keepdims=True)
    return dict(zip(ids, vectors, strict=True))


def letters_to_embed(
    assignments: pd.DataFrame, words: dict[str, int], max_words: int = MAX_WORDS
) -> list[str]:
    """Every grouped letter, for the centroids, and the ungrouped letters the pass may add."""
    grouped = assignments.campaign_id.notna()
    return sorted(
        list(assignments.letter_id[grouped])
        + [i for i in assignments.letter_id[~grouped] if MIN_WORDS <= words[i] <= max_words]
    )


def add_by_meaning(
    assignments: pd.DataFrame,
    vectors: dict[str, np.ndarray],
    words: dict[str, int],
    cutoff: float = CUTOFF,
    margin: float = MARGIN,
    max_words: int = MAX_WORDS,
    max_length_ratio: float = MAX_LENGTH_RATIO,
) -> pd.DataFrame:
    """Containment's assignments with ungrouped letters added where they fit, same columns.

    vectors holds unit vectors for every grouped letter and for the ungrouped letters to consider;
    an ungrouped letter without one is left alone. words is each letter's word count. An added
    letter gets method "meaning" and its cosine to the group's centroid as similarity.
    """
    members: dict[str, list[str]] = {}
    for letter_id, group in zip(assignments.letter_id, assignments.campaign_id, strict=True):
        if isinstance(group, str):
            members.setdefault(group, []).append(letter_id)
    out = assignments.copy()
    if not members:
        return out
    names = sorted(members)
    centroids = np.array([np.mean([vectors[i] for i in members[g]], axis=0) for g in names])
    centroids = centroids / np.linalg.norm(centroids, axis=1, keepdims=True)

    for row in out.index[out.campaign_id.isna()]:
        letter_id = out.at[row, "letter_id"]
        n = words[letter_id]
        if letter_id not in vectors or not MIN_WORDS <= n <= max_words:
            continue
        cosines = centroids @ vectors[letter_id]
        order = np.argsort(-cosines, kind="stable")  # ties go to the earlier group name
        best = cosines[order[0]]
        runner_up = cosines[order[1]] if len(order) > 1 else -1.0
        small, large = sorted((n, words[names[order[0]]]))
        if best >= cutoff and best - runner_up >= margin and large <= max_length_ratio * small:
            out.at[row, "campaign_id"] = names[order[0]]
            out.at[row, "method"] = "meaning"
            out.at[row, "similarity"] = round(float(best), 4)
    return out
