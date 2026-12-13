"""Scoring: accuracy at k with comment-level resampling, and paired differences between methods."""

import pytest

from linker import metrics


def test_accuracy_at_k_counts_ranks_at_or_below_k():
    ranks = [1, 1, 2, 5, 99]
    comments = ["a", "a", "b", "c", "d"]
    out = metrics.accuracy(ranks, comments, draws=50)
    assert out["n"] == 5 and out["comments"] == 4
    assert out["acc@1"][0] == 0.4
    assert out["acc@3"][0] == 0.6
    assert out["acc@5"][0] == 0.8
    assert out["acc@10"][0] == 0.8
    assert out["mrr"] == pytest.approx((1 + 1 + 0.5 + 0.2 + 1 / 99) / 5, abs=1e-4)


def test_interval_brackets_the_point_estimate_and_is_degenerate_for_one_comment():
    out = metrics.accuracy([1, 2, 1, 3], ["a", "a", "b", "b"], draws=200)
    point, lo, hi = out["acc@1"]
    assert lo <= point <= hi
    # every passage from one comment: resampling always draws that comment, so no spread
    out1 = metrics.accuracy([1, 2], ["only", "only"], draws=20)
    assert out1["acc@1"] == [0.5, 0.5, 0.5]


def test_accuracy_is_reproducible_for_a_seed():
    a = metrics.accuracy([1, 2, 3, 1], ["a", "b", "c", "d"], draws=100, seed=7)
    b = metrics.accuracy([1, 2, 3, 1], ["a", "b", "c", "d"], draws=100, seed=7)
    assert a == b


def test_paired_difference_is_in_points_with_an_interval():
    # A gets 3 of 4 at top-1, B gets 1 of 4: +50 points
    diff = metrics.paired([1, 1, 1, 4], [1, 2, 2, 2], ["a", "b", "c", "d"], k=1, draws=200)
    assert diff[0] == 50.0
    assert diff[1] <= diff[0] <= diff[2]


def test_paired_identical_methods_is_exactly_zero():
    assert metrics.paired([1, 2, 3], [1, 2, 3], ["a", "b", "c"], draws=20) == [0.0, 0.0, 0.0]


def test_by_docket_scores_each_docket_separately():
    out = metrics.by_docket([1, 5, 1, 1], ["a", "b", "c", "d"], ["LCRI", "LCRI", "ED", "ED"], draws=20)
    assert sorted(out) == ["ED", "LCRI"]
    assert out["LCRI"]["acc@1"][0] == 0.5
    assert out["ED"]["acc@1"][0] == 1.0
    assert out["LCRI"]["n"] == 2


def test_by_docket_rejects_misaligned_lists():
    with pytest.raises(ValueError):
        metrics.by_docket([1, 2], ["a", "b"], ["X"])
