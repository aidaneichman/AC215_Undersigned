"""Counting rewrites that stay with their campaign, on letters small enough to work by hand."""

import pandas as pd
import pytest

from reworded import (
    closeness,
    grouped_with_campaign,
    joins_originals,
    measure,
    source_of,
    todo,
    wrongly_grouped,
)

GOLD = {"a1": "A", "a2": "A", "b1": "B"}


def by_first_word(letters):
    """A stand-in grouper: letters whose first word is shared by another letter form a group."""
    first = {r.letter_id: r.text.split()[0] for r in letters.itertuples()}
    counts = pd.Series(list(first.values())).value_counts()
    return {i: (w if counts[w] > 1 else None) for i, w in first.items()}


def test_source_of():
    assert source_of("a1~heavy") == "a1"
    assert source_of("a1") == "a1"


def test_joins_originals_needs_an_original_other_than_its_source():
    assert joins_originals({"a1": "G", "a2": "G", "a1~light": "G"}, GOLD, "a1~light")
    # Only with its own source, or only with another rewrite: not found.
    assert not joins_originals({"a1": "G", "a2": None, "a1~light": "G"}, GOLD, "a1~light")
    assert not joins_originals({"a1~light": "G", "a2~light": "G", "a2": None}, GOLD, "a1~light")
    assert not joins_originals({"a1~light": None, "a2": None}, GOLD, "a1~light")


def test_grouped_with_campaign_counts_rewrites_too():
    assert grouped_with_campaign({"a1~heavy": "G", "a2~heavy": "G"}, GOLD, "a1~heavy")
    assert not grouped_with_campaign({"a1~heavy": "G", "b1~heavy": "G"}, GOLD, "a1~heavy")
    assert not grouped_with_campaign({"a1~heavy": "G"}, GOLD, "a1~heavy")


def test_wrongly_grouped():
    # a1 and b1 share a group; x is in no campaign and grouped with a2.
    groups = {"a1": "G", "b1": "G", "a2": "H", "x": "H", "a1~light": None}
    assert wrongly_grouped(groups, GOLD) == 4
    assert wrongly_grouped({"a1": "G", "a2": "G", "b1": None}, GOLD) == 0


def test_measure_by_hand():
    letters = pd.DataFrame(
        {
            "letter_id": ["a1", "a2", "b1", "x1"],
            "text": ["alpha one", "alpha two", "beta one", "gamma solo"],
        }
    )
    # b1's rewrite drifts into campaign A's wording.
    rewrites = pd.DataFrame(
        {
            "letter_id": ["a1", "b1"],
            "strength": ["light", "light"],
            "text": ["alpha again", "alpha beta"],
        }
    )
    rows = measure(letters, GOLD, rewrites, {"first word": by_first_word})
    assert rows == [
        # Originals: a1 is grouped with a2; b1 is alone.
        {
            "grouper": "first word",
            "strength": "none",
            "reworded": 2,
            "added_found": 1,
            "added_wrong": 0,
            "replaced_found": None,
            "replaced_wrong": None,
        },
        # Added: one "alpha" group of a1, a2 and both rewrites; b1's rewrite is in the wrong one,
        # so all four have a groupmate from another campaign. Replaced: a2 and both rewrites.
        {
            "grouper": "first word",
            "strength": "light",
            "reworded": 2,
            "added_found": 1,
            "added_wrong": 4,
            "replaced_found": 1,
            "replaced_wrong": 3,
        },
    ]


def test_closeness_by_hand():
    letters = pd.DataFrame({"letter_id": ["a1"], "text": ["A b c d e f"]})
    # Phrases: {abcde, bcdef} against {abcde, bcdeg}: 1 shared of 3, and 1 of 2.
    rewrites = pd.DataFrame({"letter_id": ["a1"], "strength": ["light"], "text": ["a b c d e g"]})
    [row] = closeness(letters, rewrites)
    assert row["strength"] == "light"
    assert row["jaccard"] == pytest.approx(1 / 3)
    assert row["containment"] == pytest.approx(1 / 2)


def test_todo_skips_done_and_stops_at_the_cap():
    done = {("a1", "light")}
    assert todo(["a2", "a1"], done, 10) == [
        ("a2", "light"),
        ("a1", "medium"),
        ("a2", "medium"),
        ("a1", "heavy"),
        ("a2", "heavy"),
    ]
    assert todo(["a1", "a2"], done, 2) == [("a2", "light"), ("a1", "medium")]
