import json
from types import SimpleNamespace

import pandas as pd
import pytest

from eval import metrics, ours, swap, text_agreement, versus
from eval.linker import calibrate, number


def test_jaccard_ignores_case_punctuation_and_repeats():
    assert metrics.jaccard("Lead pipes, lead PIPES!", "lead pipes") == 1.0
    assert metrics.jaccard("a b c", "b c d") == 0.5
    assert metrics.jaccard("a", None) == 0.0
    assert metrics.jaccard("", None) == 1.0


def test_coverage_and_length_ratio():
    assert metrics.coverage("a b", "a b c d") == 1.0
    assert metrics.coverage("a b c d", "a") == 0.25
    assert metrics.length_ratio("a b", "a b c") == 1.5
    assert metrics.length_ratio("", "a") is None


def test_rank_and_top_k_count_a_missing_label_as_a_miss():
    ranks = [metrics.rank_of("x", r) for r in (["x", "y"], ["y", "x"], ["y"])]
    assert ranks == [1, 2, None]
    assert metrics.top_k(ranks, 1) == pytest.approx(1 / 3)
    assert metrics.top_k(ranks, 5) == pytest.approx(2 / 3)
    assert metrics.top_k([], 1) is None


def frame(rows, **extra):
    cols = {"record_id": [r[0] for r in rows], "text": [r[1] for r in rows]}
    return pd.DataFrame(cols | {k: [v] * len(rows) for k, v in extra.items()})


def test_text_agreement_counts_presence_and_lists_low_overlap():
    a = frame([("r1", "same words here"), ("r2", "a scanned letter")], text_source="ocr")
    b = frame([("r1", "same words here"), ("r2", "stamp"), ("r3", "campaign")], kind="individual")
    s = text_agreement.summarize(text_agreement.compare(a, b, {"r1", "r2", "r3", "r4"}))
    assert (s["in_both"], s["docket_missing"], s["only_docket_has_a_letter"]) == (2, 1, 1)
    assert s["records_collected_by_us"] == 4
    assert [r["record_id"] for r in s["low_overlap_records"]] == ["r2"]
    assert s["by_text_source"]["ocr"]["jaccard_under_0.5"] == 1


class ToyLinker:
    """Ranks the section whose number appears in the text first."""

    sections = ["1.1", "1.2"]

    def ranked(self, texts):
        return [sorted(self.sections, key=lambda s: s not in t) for t in texts]


def test_linker_test_scores_only_items_found_on_both_sides():
    items = [
        {"comment": "A", "label": "1.1", "rank": 1},
        {"comment": "B", "label": "1.2", "rank": 2},
        {"comment": "C", "label": "1.2", "rank": 1},
    ]
    p = lambda t: {"text": t, "masked": t}  # noqa: E731
    mine = {("A", "1.1"): [p("about 1.1 pipes")], ("B", "1.2"): [p("about 1.2 costs")],
            ("C", "1.2"): [p("only ours")]}  # fmt: skip
    theirs = {("A", "1.1"): [p("about 1.1 pipes")], ("B", "1.2"): [p("about 1.2 the costs 1.1")]}
    out = swap.score_test(ToyLinker(), items, mine, theirs)
    assert (out["mapped"], out["found_in_docket"]) == (2, 2)
    assert out["unmapped_by_letter"] == {"C": 1}
    assert out["ours"] == {"top1": 1.0, "top5": 1.0}
    assert out["docket"] == {"top1": 0.5, "top5": 1.0}
    assert out["published_same_items"]["top1"] == 0.5


def test_a_throwaway_root_links_raw_and_writes_only_under_itself(tmp_path):
    data = tmp_path / "data"
    (data / "raw" / "federal_register").mkdir(parents=True)
    root = swap.make_root(tmp_path / "root", "D", frame([("r", "t")]), data)
    assert (root / "raw" / "federal_register").is_symlink()
    assert (root / "derived" / "letters" / "D" / "letters.parquet").exists()
    assert [p.name for p in data.iterdir()] == ["raw"]


def test_our_stages_run_on_a_throwaway_root(tmp_path):
    text = " ".join(f"word{i}" for i in range(30))
    letters = pd.DataFrame({"letter_id": ["a", "b"], "text": [text, text]})
    root = swap.make_root(tmp_path, "D", letters, tmp_path / "data")
    swap.run_stage("campaign-builder", root, "D", GROUPING_METHOD="exact")
    s = json.loads((root / "derived" / "campaigns" / "D" / "summary.json").read_text())
    assert (s["groups"], s["letters_grouped"], s["bcubed"]) == (1, 2, None)


def test_calibration_compares_first_links():
    links = pd.DataFrame({"passage_id": ["p", "q"], "section_ref": ["PART 1/§ 1.1"] * 2,
                          "primary": [True, True]})  # fmt: skip
    passages = pd.DataFrame({"passage_id": ["p", "q"], "text_masked": ["1.1", "1.2"]})
    assert calibrate(ToyLinker(), passages, links)["same_first_section"] == 0.5
    assert number("PART 141/§ 141.84") == "141.84"


def test_claims_collapse_to_sections_and_agreement_counts_any_match():
    from conftest import FIXTURES, WINGS

    claims = versus.claims_by_section(versus.read_lines(FIXTURES / "claims.jsonl", WINGS))
    assert claims[0]["sections"] == ["39.1", "39.2"]  # two units of 39.1, one of 39.2
    out = versus.link_agreement(claims, [["39.1", "39.9", "39.2"], ["39.9", "39.2", "39.1"]])
    assert (out["top1"], out["top5"]) == (0.5, 1.0)
    assert out["top1_among_docket_sections"] == 1.0
    assert out["always_the_commonest"] == 1.0
    assert out["our_first_section_not_offered_by_docket"] == 0.5
    assert out["by_section"]["39.2"]["our_first_section"] == 0.0


def test_change_rows_match_our_diff_by_section_label_and_words():
    from conftest import FIXTURES, WINGS

    rows = versus.read_lines(FIXTURES / "changes.jsonl", WINGS)
    diff = pd.DataFrame(
        [
            ("39.1", "modified", "(a)", "Inspect wings within ten days", "Inspect in thirty days"),
            ("39.1", "unchanged", "(b)", "Something else", "Something else"),
            ("39.5", "added", "(a)", None, "New text"),
        ],
        columns=["section", "op", "marker", "proposed", "final"],
    )  # fmt: skip
    graph = {
        "nodes": [{"id": "ask:1", "kind": "ask"}, {"id": "ask:2", "kind": "ask"}],
        "edges": [{"kind": "about", "source": "ask:1", "target": "sec:39.1"}],
    }
    details = {"ask:1": {"final_rule_change": "More time."}, "ask:2": {"final_rule_change": None}}
    out = versus.change_overlap(rows, diff, graph, details)
    assert out["found_in_our_diff_as"] == {"modified": 1, "None": 1}
    assert out["sections_only_we_have"] == {"39.5": 1}
    assert (out["our_asks_that_changed_the_rule"], out["of_those_in_a_section_docket_has"]) == (
        1,
        1,
    )


@pytest.mark.parametrize(
    "ref, section, marker",
    [("§ 141.80(c)(3)(i)(A)-(C)", "141.80", "A"), ("§ 141.2", "141.2", None), (None, None, None)],
)
def test_section_and_marker(ref, section, marker):
    assert (versus.section_of(ref), versus.last_marker(ref)) == (section, marker)


def test_label_check_splits_contradictions_by_relabelling():
    from conftest import FIXTURES

    rows = versus.read_lines(FIXTURES / "changes.jsonl")
    keys = [versus.row_key(r) for r in rows]
    out = versus.label_check(rows, dict(zip(keys, ["supports", "contradicts"], strict=False)))
    assert out["verdicts"] == {"supports": 1, "contradicts": 1, "unread": 1}
    assert (out["rows_relabelled_by_docket"], out["contradictions_among_relabelled"]) == (1, 1)
    assert versus.draw(rows) == versus.draw(rows)


def test_the_verdict_file_covers_the_sample_size():
    verdicts = json.loads(versus.VERDICTS.read_text())
    assert len(verdicts) == versus.SAMPLE
    assert set(verdicts.values()) <= {"supports", "contradicts", "unclear"}


def test_docket_text_is_masked_like_ours():
    out = ours.masked_like_ours("Write to toy@example.test about pipes.")
    assert "toy@example.test" not in out and "about pipes." in out


def test_our_bundles_unpack_into_the_data_layout_and_are_not_overwritten(tmp_path):
    n = ours.unpack(out=tmp_path)
    graph = tmp_path / "derived" / "outcomes" / versus.LCRI / "graph.json"
    assert n > 50 and graph.exists()
    graph.write_text("mine")
    assert ours.unpack(out=tmp_path) == 0
    assert graph.read_text() == "mine"


def test_linker_reads_section_windows_from_the_diff(tmp_path):
    from eval.linker import rule_from_diff

    pd.DataFrame(
        {"section": ["1.1", "1.2"], "title": ["Pipes.", None], "proposed": ["text", None]}
    ).to_parquet(tmp_path / "d.parquet")
    assert rule_from_diff(tmp_path / "d.parquet") == {
        "chunks": [{"section": "1.1", "heading": "Pipes", "text": "text"}]
    }


def test_fetch_is_a_dry_run_by_default(tmp_path, monkeypatch, capsys):
    import fetch

    monkeypatch.setattr(fetch.requests, "get", SimpleNamespace())  # calling it would raise
    assert fetch.main(["--out", str(tmp_path)]) == 0
    assert "dry run" in capsys.readouterr().out and not list(tmp_path.iterdir())
