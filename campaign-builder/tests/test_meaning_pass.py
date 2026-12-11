"""The meaning pass on made-up two-dimensional vectors, small enough to check by hand.

Group G1's members point along (1, 0) and group G2's along (0, 1), so a letter's cosine to G1 is
its first coordinate and to G2 its second.
"""

import numpy as np
import pandas as pd

from meaning_pass import add_by_meaning, letters_to_embed, word_count


def unit(x, y):
    v = np.array([x, y], dtype=float)
    return v / np.linalg.norm(v)


GROUPS = {"g1a": "g1a", "g1b": "g1a", "g2a": "g2a", "g2b": "g2a"}
GROUP_VECTORS = {
    "g1a": unit(1, 0),
    "g1b": unit(1, 0),
    "g2a": unit(0, 1),
    "g2b": unit(0, 1),
}


def run(letters, words=None, **settings):
    """letters: {letter_id: vector} of ungrouped letters, added after the two groups."""
    ids = list(GROUPS) + list(letters)
    assignments = pd.DataFrame(
        {
            "letter_id": ids,
            "campaign_id": [GROUPS.get(i) for i in ids],
            "method": "containment",
            "similarity": [0.9 if i in GROUPS else None for i in ids],
        }
    )
    vectors = {**GROUP_VECTORS, **letters}
    counts = {i: 100 for i in ids} | (words or {})
    out = add_by_meaning(assignments, vectors, counts, **settings)
    return dict(zip(out.letter_id, out.campaign_id, strict=True)), out


def test_a_letter_close_to_one_group_joins_it():
    # (0.8, 0.6): cosine 0.8 to G1 and 0.6 to G2, a margin of 0.2.
    groups, out = run({"x": unit(0.8, 0.6), "y": unit(0.6, 0.8)}, cutoff=0.75, margin=0.1)
    assert groups["x"] == "g1a"
    assert groups["y"] == "g2a"
    row = out.set_index("letter_id").loc["x"]
    assert row.method == "meaning"
    assert row.similarity == 0.8


def test_cutoff():
    groups, _ = run({"x": unit(0.8, 0.6)}, cutoff=0.85, margin=0.1)
    assert pd.isna(groups["x"])


def test_margin_keeps_a_letter_between_two_groups_out():
    # A margin of 0.2 is not enough when 0.25 is required.
    groups, _ = run({"x": unit(0.8, 0.6)}, cutoff=0.75, margin=0.25)
    assert pd.isna(groups["x"])


def test_long_letters_stay_out():
    groups, _ = run({"x": unit(0.8, 0.6)}, words={"x": 600}, cutoff=0.75, margin=0.1)
    assert pd.isna(groups["x"])


def test_length_ratio_to_the_representative():
    # 20 words against the representative's 100: more than 4 times shorter.
    groups, _ = run({"x": unit(0.8, 0.6)}, words={"x": 20}, cutoff=0.75, margin=0.1)
    assert pd.isna(groups["x"])
    groups, _ = run({"x": unit(0.8, 0.6)}, words={"x": 25}, cutoff=0.75, margin=0.1)
    assert groups["x"] == "g1a"


def test_the_centroid_counts_not_one_member():
    # G3's members point along (1, 1) and (1, -1); their centroid is (1, 0). A letter along (1, 0)
    # has cosine 0.71 to each member but 1.0 to the centroid. G1 is moved out of the way.
    assignments = pd.DataFrame(
        {
            "letter_id": ["m1", "m2", "o1", "o2", "x"],
            "campaign_id": ["m1", "m1", "o1", "o1", None],
            "method": "containment",
            "similarity": [0.9, 0.9, 0.9, 0.9, None],
        }
    )
    vectors = {
        "m1": unit(1, 1),
        "m2": unit(1, -1),
        "o1": unit(-1, 0),
        "o2": unit(-1, 0),
        "x": unit(1, 0),
    }
    words = dict.fromkeys(vectors, 100)
    out = add_by_meaning(assignments, vectors, words, cutoff=0.9, margin=0.1)
    assert out.set_index("letter_id").campaign_id["x"] == "m1"


def test_grouped_letters_are_never_moved_and_no_group_is_started():
    # Two ungrouped letters identical to each other but far from both groups stay ungrouped, and a
    # G2 member is not moved even if it were given G1's direction.
    letters = {"p": unit(-1, -1), "q": unit(-1, -1)}
    ids = list(GROUPS) + list(letters)
    assignments = pd.DataFrame(
        {
            "letter_id": ids,
            "campaign_id": [GROUPS.get(i) for i in ids],
            "method": "containment",
            "similarity": [0.9 if i in GROUPS else None for i in ids],
        }
    )
    vectors = {**GROUP_VECTORS, **letters, "g2b": unit(1, 0)}
    out = add_by_meaning(assignments, vectors, dict.fromkeys(ids, 100), cutoff=0.5, margin=0.0)
    groups = dict(zip(out.letter_id, out.campaign_id, strict=True))
    assert pd.isna(groups["p"]) and pd.isna(groups["q"])
    assert groups["g2b"] == "g2a"
    assert (out.method == "containment").all()


def test_letters_without_a_vector_or_too_short_are_left_alone():
    groups, _ = run({}, cutoff=0.0, margin=0.0)
    assert set(groups) == set(GROUPS)
    ids = list(GROUPS) + ["short"]
    assignments = pd.DataFrame(
        {"letter_id": ids, "campaign_id": [GROUPS.get(i) for i in ids], "method": "containment"}
    )
    words = dict.fromkeys(ids, 100) | {"short": 5}
    vectors = {**GROUP_VECTORS, "short": unit(1, 0)}
    out = add_by_meaning(assignments, vectors, words, cutoff=0.5, margin=0.0)
    assert pd.isna(out.set_index("letter_id").campaign_id["short"])


def test_no_groups_means_nothing_to_add():
    assignments = pd.DataFrame(
        {"letter_id": ["a", "b"], "campaign_id": [None, None], "method": "containment"}
    )
    out = add_by_meaning(assignments, {"a": unit(1, 0), "b": unit(1, 0)}, {"a": 50, "b": 50})
    assert out.campaign_id.isna().all()


def test_letters_to_embed_skips_long_and_short_ungrouped_letters():
    assignments = pd.DataFrame(
        {
            "letter_id": ["g", "h", "ok", "long", "short"],
            "campaign_id": ["g", "g", None, None, None],
        }
    )
    words = {"g": 900, "h": 30, "ok": 120, "long": 501, "short": 19}
    assert letters_to_embed(assignments, words) == ["g", "h", "ok"]


def test_word_count_ignores_html_and_punctuation():
    assert word_count("Replace <br/>the pipes &amp; soon!") == 4
