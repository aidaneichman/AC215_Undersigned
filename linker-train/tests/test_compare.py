"""Reading the saved methods' answers from the linking test."""

import json

from linker import compare


def test_rank_in_is_one_based_and_miss_is_outside_the_list():
    assert compare.rank_in(["141.84", "141.85"], "141.84") == 1
    assert compare.rank_in(["141.84", "141.85"], "141.85") == 2
    assert compare.rank_in(["141.84"], "141.90") == compare.MISS == 99


def _write_baselines(root):
    base = root / "baselines"
    base.mkdir()
    (base / "rankings.json").write_text(
        json.dumps(
            {
                "q1": {"sec_top10": {m: ["141.84", "141.85"] for m in compare.SAVED}},
                "q2": {"sec_top10": {"bm25": ["141.90"], "hybrid": ["141.85", "141.90"]}},
            }
        )
    )
    (base / "frontier_raw.jsonl").write_text(
        "\n".join(
            json.dumps(a)
            for a in [
                {"qid": "q1", "sections": [], "cost": 0.01},  # a failed call
                {"qid": "q1", "sections": ["141.85"], "cost": 0.02},  # its retry wins
                {"qid": "q2", "sections": ["141.90", "141.84"], "cost": 0.03},
            ]
        )
    )
    (base / "haiku_raw.jsonl").write_text(json.dumps({"qid": "q1", "sections": ["141.84"], "cost": 0.001}))


def test_saved_ranks_scores_each_method_against_the_passage_label(tmp_path):
    _write_baselines(tmp_path)
    passages = [
        {"qid": "q1", "section": "141.85"},
        {"qid": "q2", "section": "141.90"},
        {"qid": "q3", "section": "141.84"},  # nothing saved for it
    ]
    out = compare.saved_ranks(tmp_path, passages)
    assert out["hybrid"] == [2, 2, None]
    assert out["bm25"] == [2, 1, None]
    assert out["bge"] == [2, None, None]  # q2 has no bge answer
    assert out["sonnet"] == [1, 1, None]  # the retry overwrote the failed call
    assert out["sonnet_cost"] == [0.02, 0.03, None]
    assert out["haiku"] == [compare.MISS, None, None]
    assert out["haiku_cost"] == [0.001, None, None]
