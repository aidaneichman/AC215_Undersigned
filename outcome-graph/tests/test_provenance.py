"""Where an ask's section came from, and the rule that keeps "Text changed" off asks EPA did not adopt."""

import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "src"))

from provenance import TEXT_LABEL, VIA_LABEL, linker_view, pick_section, text_state

SURE = {
    "top": [["sec:141.84", 0.76], ["sec:141.81", 0.52], ["sec:141.85", 0.49], ["sec:141.90", 0.41]],
    "margin": 0.24,
}
UNSURE = {"top": [["sec:141.84", 0.52], ["sec:141.81", 0.50]], "margin": 0.02}
CUT = 0.0265


def test_epa_named_section_wins():
    assert pick_section(["sec:141.86"], ["sec:141.85"], SURE, ["sec:141.2"], CUT) == (
        "sec:141.86",
        "direct",
    )


def test_letter_citation_before_model():
    assert pick_section([], ["sec:141.85"], SURE, ["sec:141.2"], CUT) == ("sec:141.85", "cited")


def test_sure_model_replaces_topic_fallback():
    assert pick_section([], [], SURE, ["sec:141.2"], CUT) == ("sec:141.84", "model")


def test_unsure_model_keeps_topic_and_is_never_called_a_model_link():
    sec, via = pick_section([], [], UNSURE, ["sec:141.2"], CUT)
    assert (sec, via) == ("sec:141.2", "topic")
    assert VIA_LABEL[via] == "From EPA's response topic"


def test_nothing_found():
    assert pick_section([], [], UNSURE, [], CUT) == (None, None)
    assert pick_section([], [], None, [], CUT) == (None, None)


def test_linker_view_scores_alternatives_and_rank():
    v = linker_view({"top": [["141.84", 0.757], ["141.81", 0.522], ["141.85", 0.494], ["141.90", 0.413], ["141.86", 0.4]], "margin": 0.235},
                    "141.85", CUT, 18)  # fmt: skip
    assert (v["sec"], v["score"], v["sure"], v["of"]) == ("141.84", 0.757, True, 18)
    assert [a["sec"] for a in v["alts"]] == ["141.81", "141.85", "141.90"]
    assert v["shown_rank"] == 3 and not v["agrees"]
    assert (
        linker_view({"top": [["141.84", 0.5], ["141.81", 0.49]], "margin": 0.01}, "141.2", CUT, 18)[
            "shown_rank"
        ]
        is None
    )
    assert linker_view(None, "141.84", CUT, 18) is None


def test_text_state_never_contradicts_the_verdict():
    assert text_state("adopted", "Raised the limit.") == "changed"
    assert text_state("partly_adopted", "Raised the limit.") == "changed"
    for v in ("declined", "clarified", "already_required"):
        assert text_state(v, "The final rule replaced the rolling average.") == "edited"
        assert TEXT_LABEL[text_state(v, "x")] != TEXT_LABEL["changed"]
    assert text_state("adopted", None) == "none"
    assert text_state("declined", "") == "none"


def test_only_adopted_changes_count():
    asks = [
        ("adopted", "a"),
        ("declined", "b"),
        ("clarified", "c"),
        ("partly_adopted", "d"),
        ("adopted", None),
    ]
    assert sum(text_state(v, c) == "changed" for v, c in asks) == 2
    assert sum(text_state(v, c) == "edited" for v, c in asks) == 2
