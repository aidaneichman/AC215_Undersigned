"""The several-sections read-out, its metrics, the hybrid baseline, and the two labelers' agreement."""

import json

import numpy as np
import pandas as pd
import pytest

from linker import agreement as A
from linker import data as D
from linker import multilabel as M

DOCKET = "TEST-1"
SECTIONS = ["141.84", "141.85", "141.86"]


@pytest.fixture
def linking(tmp_path):
    """One rule of three sections. Letter T1 was trained on, letter E1 is in the frozen test set."""
    root = tmp_path / "linking"
    (root / "rules").mkdir(parents=True)
    (root / "baselines").mkdir()
    words = {
        "141.84": "replace lead service lines",
        "141.85": "public education notice",
        "141.86": "tap sampling",
    }
    rule = {
        "sections": [{"section": s, "heading": f"About {w}"} for s, w in words.items()],
        "chunks": [{"id": s, "section": s, "heading": s, "text": w} for s, w in words.items()],
    }
    (root / "rules" / f"{DOCKET}.json").write_text(json.dumps(rule))
    row = {
        "docket": DOCKET,
        "section": "141.84",
        "masked": "we trained on this sentence about many pipes here",
    }
    (root / "train.json").write_text(json.dumps([{**row, "qid": "a", "comment": "T1"}]))
    (root / "test.json").write_text(json.dumps([{**row, "qid": "b", "comment": "E1"}]))
    (root / "uncited.json").write_text("[]")
    top = {"b": {"sec_top10": {"hybrid": ["141.84", "141.85"]}}}
    (root / "baselines" / "rankings.json").write_text(json.dumps(top))
    return D.load(root)


@pytest.fixture
def passages(tmp_path):
    """Two held-out letters with one- and two-section passages, a trained letter, and an uncited passage."""
    d = tmp_path / "passages"
    d.mkdir()
    cites = {
        "E1:p1": ["141.84", "141.85"], "E1:p2": ["141.84"], "U1:p1": ["141.85", "141.86"],
        "U1:p2": ["141.86"], "U1:p3": [], "T1:p1": ["141.84", "141.86"],
    }  # fmt: skip
    text = lambda p: f"Passage {p} [citation removed] " + " ".join(f"{p[0]}{p[-1]}w{i}" for i in range(50))  # noqa: E731
    pd.DataFrame(
        {
            "passage_id": list(cites),
            "letter_id": [p.split(":")[0] for p in cites],
            "text_masked": map(text, cites),
        }
    ).to_parquet(d / "passages.parquet")
    links = [(p, f"PART 141/§ {s}") for p, ss in cites.items() for s in ss] + [("E1:p2", None)]
    pd.DataFrame(links, columns=["passage_id", "section_ref"]).to_parquet(d / "links.parquet")
    return d


def test_the_read_out_keeps_the_first_section_and_adds_the_ones_within_the_margin():
    s = np.array([0.60, 0.70, 0.68])
    out = M.read_out(s, SECTIONS, 0.03)
    assert out["primary"] == "141.85" and out["score"] == 0.7
    assert out["also"] == [{"section": "141.86", "score": 0.68, "gap": 0.02}]
    assert M.read_out(s, SECTIONS, 0.0)["also"] == []
    assert len(M.read_out(s, SECTIONS, 1.0, cap=2)["also"]) == 1
    assert M.predicted(s, 0.03) == [1, 2] and M.predicted(s, 1.0, cap=1) == [1]


def test_set_scores_do_not_reward_guessing_everything():
    assert M.set_scores(["a", "b"], ["a", "b"]) == {
        "precision": 1.0, "recall": 1.0, "f1": 1.0, "exact": 1.0, "n_pred": 2.0}  # fmt: skip
    wide = M.set_scores(["a", "b", "c", "d"], ["a"])
    assert wide["recall"] == 1 and wide["precision"] == 0.25 and wide["exact"] == 0
    assert M.set_scores(["x"], ["a"])["f1"] == 0


def test_the_margin_with_the_best_f1_wins_and_the_smaller_one_on_a_tie():
    rows = [np.array([0.9, 0.88, 0.1])] * 3
    assert M.choose_margin(rows, [{0, 1}] * 3) == 0.02
    assert M.choose_margin(rows, [{0}] * 3) == 0.0


def test_the_halves_never_share_a_letter():
    a, b = M.halves(["x", "x", "y", "z", "w"], seed=0)
    assert not a & b and a | b == {"w", "x", "y", "z"}


def test_hybrid_search_fuses_two_rankings():
    bm = M.BM25(["lead pipes pipes", "public notices", "sampling taps"])
    assert int(np.argmax(bm.scores("a notice to the public"))) == 1
    assert bm.scores("zebra").sum() == 0
    fused = M.rrf(np.array([3.0, 2.0, 1.0]), np.array([1.0, 3.0, 2.0]))
    assert int(np.argmax(fused)) == 1  # second and first beats first and third


def test_gold_passages_carry_every_cited_section_and_where_their_letter_was_used(linking, passages):
    gold = {g.passage_id: g for g in M.load_gold(passages, linking, DOCKET)}
    assert gold["E1:p1"].gold == ["141.84", "141.85"] and gold["E1:p1"].group == "test"
    assert gold["U1:p1"].group == "unseen" and gold["T1:p1"].group == "train"
    assert "citation removed" not in gold["E1:p1"].text and "U1:p3" not in gold


def test_the_report_leaves_out_letters_the_model_trained_on(linking, passages, tmp_path):
    ids = ["E1:p1", "E1:p2", "U1:p1", "U1:p2", "U1:p3", "T1:p1"]
    near = np.array(
        [[0.70, 0.69, 0.1], [0.8, 0.2, 0.1], [0.1, 0.60, 0.59], [0.1, 0.2, 0.7], [0.1] * 3, [0.9, 0.1, 0.2]]
    )
    scores = tmp_path / "s.npz"
    np.savez(
        scores, sections=SECTIONS, passage_id=ids, linker=near, cited_id=[ids[i] for i in (0, 1, 2, 3, 5)],
        hybrid=near[[0, 1, 2, 3, 5]][:, ::-1], check_qid=["b"], check_linker=near[:1], check_hybrid=near[:1],
    )  # fmt: skip
    res = M.report(passages, linking, DOCKET, scores, tmp_path / "out")
    assert res["passages"]["citing_two_or_more"] == 3 and res["passages"]["held_out_two_or_more"] == 2
    two = res["two_or_more"]["methods"]
    assert two["linker_readout"]["f1"][0] == 1.0 and two["linker_top1"]["recall"][0] == 0.5
    assert two["hybrid_same_count"]["n_pred"] == two["linker_readout"]["n_pred"]
    assert res["margin_served"] == 0.01 and res["frozen_check"]["linker_top1"] == 1.0
    assert res["links_at_margin_served"]["added"] == {"n": 2, "cited": 1.0}
    lines = (tmp_path / "out" / "predictions.jsonl").read_text().splitlines()
    assert len(lines) == 2 and "text" not in json.loads(lines[0])


def test_label_entry_counts_rows_that_name_several_sections(linking):
    row = {"docket": DOCKET, "qid": "c", "n_cites": 2, "raw": "See 141.85 and 141.84 at 0.015 mg/L."}
    linking.train = [{**row, "section": "141.84"}, {**row, "section": "141.85"}]
    linking.test = []
    got = M.label_entry(linking)
    assert got["rows"] == 2 and got["rows_naming_several_sections"] == 2
    assert got["label_is_last_named"] == 1 and got["label_is_first_named"] == 1
    assert got["passages_entered_once_per_section"] == 1


# ------------------------------------------------------------------ the agreement kit
def test_the_sample_is_held_out_the_same_every_time_and_hides_the_answer(linking, passages, tmp_path):
    pools = A.pools(passages, linking, DOCKET)
    assert [len(pools[k]) for k in A.STRATA] == [2, 2, 1]
    sizes = {"two_or_more": 1, "one": 1, "none": 1}
    first = [g.passage_id for g in A.draw(pools, sizes)]
    assert first == [g.passage_id for g in A.draw(pools, sizes)] and len(set(first)) == 3
    assert not any(x.startswith("T1") for x in first)
    template = tmp_path / "t.html"
    template.write_text("<script>const DATA = /*DATA*/null;</script>")
    A.write_page(template, tmp_path / "p.html", "s1", A.draw(pools, sizes), A.section_cards(linking, DOCKET))
    page = (tmp_path / "p.html").read_text()
    data = json.loads(page.split("const DATA = ")[1].split(";</script>")[0])
    assert [s["section"] for s in data["sections"]] == SECTIONS
    assert set(data["passages"][0]) == {"id", "text"}


def labels(path, name, answers, sample="s1"):
    body = {p: {"sections": s, "none": not s} for p, s in answers.items()}
    path.write_text(json.dumps({"sample": sample, "labeler": name, "labels": body}))
    return path


def test_two_label_files_are_compared_with_each_other_and_with_the_citations(linking, passages, tmp_path):
    (tmp_path / "sample.json").write_text(
        json.dumps({"sample": "s1", "passages": ["E1:p1", "E1:p2", "U1:p3"]})
    )
    a = labels(
        tmp_path / "a.json",
        "One",
        {"E1:p1": ["141.84", "141.85"], "E1:p2": ["141.84", "141.86"], "U1:p3": []},
    )
    b = labels(tmp_path / "b.json", "Two", {"E1:p1": ["141.84"], "E1:p2": ["141.84", "141.86"], "U1:p3": []})
    np.savez(
        tmp_path / "z.npz", sections=SECTIONS, passage_id=["E1:p1", "E1:p2", "U1:p3"],
        linker=np.array([[0.9, 0.1, 0.1], [0.9, 0.1, 0.89], [0.5, 0.1, 0.1]]),
    )  # fmt: skip
    files = [a, b]
    res = A.score_files(files, tmp_path / "sample.json", passages, linking, DOCKET, tmp_path / "z.npz")
    assert res["passages"] == 3 and res["agreement"]["exact"][0] == 0.667
    assert res["agreement"]["f1"][0] == 0.889  # (2/3 + 1 + 1) / 3
    extra = res["concerns_a_section_it_does_not_cite"]
    assert extra["cited_passages"] == 2 and extra["both_name_the_same_one"][0] == 0.5
    assert res["cited_sections_the_labeler_marked"] == [1.0, 0.75]
    assert res["no_citation"] == {"passages": 1, "no_section_by_both": 1.0}
    assert res["linker_readout_f1"][1][0] == 0.667
    assert 0 < res["kappa_passage_by_section"] < 1


def test_label_files_that_cannot_be_compared_are_refused(linking, passages, tmp_path):
    sample = tmp_path / "sample.json"
    sample.write_text(json.dumps({"sample": "s1", "passages": ["E1:p1"]}))
    go = lambda *f: A.score_files(list(f), sample, passages, linking, DOCKET)  # noqa: E731
    a = labels(tmp_path / "a.json", "One", {"E1:p1": ["141.84"]})
    with pytest.raises(ValueError, match="same name"):
        go(a, a)
    with pytest.raises(ValueError, match="not s1"):
        go(a, labels(tmp_path / "b.json", "Two", {"E1:p1": []}, sample="s2"))
    with pytest.raises(ValueError, match="unknown section"):
        go(a, labels(tmp_path / "c.json", "Two", {"E1:p1": ["9.9"]}))
    with pytest.raises(ValueError, match="labeled by both"):
        go(a, labels(tmp_path / "d.json", "Two", {}))
    assert A.kappa(np.ones(4), np.ones(4)) is None
