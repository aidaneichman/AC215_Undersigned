import json

from linker import promote
from linker.promote import no_worse


def test_the_served_model_retrained_is_not_worse_than_itself():
    assert no_worse(318 / 490, 0.649)


def test_one_fewer_correct_passage_is_worse():
    assert not no_worse(317 / 490, 0.649)


def test_nothing_served_yet():
    assert no_worse(0.1, None)


# --------------------------------------------------------------------------- decide


class _Rule:
    def __init__(self, sections):
        self.sections = sections


def _stub_linking_set(monkeypatch, test):
    class FakeSet:
        rules = {"LCRI": _Rule({"141.84", "141.85", "141.90"})}

    FakeSet.test = test
    monkeypatch.setattr(promote.D, "load", lambda root: FakeSet)
    monkeypatch.setattr(promote.D, "scored", lambda passages, rules: passages)


def _write_run(run, ranks):
    run.mkdir()
    lines = [
        json.dumps({"qid": f"q{i}", "label": "141.84", "split": "test", "rank": r})
        for i, r in enumerate(ranks)
    ]
    lines.append(json.dumps({"qid": "q0", "label": "141.84", "split": "val", "rank": 50}))
    (run / "predictions.jsonl").write_text("\n".join(lines))


def _passages(n):
    return [{"qid": f"q{i}", "section": "141.84", "comment": f"c{i}", "docket": "LCRI"} for i in range(n)]


def test_decide_promotes_a_run_that_beats_hybrid_and_the_served_model(tmp_path, monkeypatch):
    _stub_linking_set(monkeypatch, _passages(6))
    monkeypatch.setattr(promote, "saved_ranks", lambda root, test: {"hybrid": [1, 2, 2, 2, 2, 2]})
    run = tmp_path / "in-pre"
    _write_run(run, [1, 1, 1, 1, 1, 2])
    served = tmp_path / "serving"
    served.mkdir()
    (served / "linker.json").write_text(json.dumps({"test_acc@1": [0.5, 0.4, 0.6]}))
    out = promote.decide(tmp_path, run, served)
    assert out["run"] == "in-pre"
    assert out["test_acc@1"] == round(5 / 6, 4)
    assert out["served_acc@1"] == 0.5
    assert out["checks"] == {"beats_hybrid": True, "not_worse_than_served": True}
    assert out["promote"] is True


def test_decide_rejects_a_run_worse_than_the_served_model(tmp_path, monkeypatch):
    _stub_linking_set(monkeypatch, _passages(4))
    monkeypatch.setattr(promote, "saved_ranks", lambda root, test: {"hybrid": [2, 2, 2, 2]})
    run = tmp_path / "worse"
    _write_run(run, [1, 1, 1, 2])  # 0.75, beats hybrid
    served = tmp_path / "serving"
    served.mkdir()
    (served / "linker.json").write_text(json.dumps({"test_acc@1": [0.9, 0.85, 0.95]}))
    out = promote.decide(tmp_path, run, served)
    assert out["checks"]["beats_hybrid"] is True
    assert out["checks"]["not_worse_than_served"] is False
    assert out["promote"] is False


def test_decide_rejects_a_run_that_does_not_beat_hybrid(tmp_path, monkeypatch):
    _stub_linking_set(monkeypatch, _passages(4))
    monkeypatch.setattr(promote, "saved_ranks", lambda root, test: {"hybrid": [1, 1, 1, 1]})
    run = tmp_path / "same"
    _write_run(run, [1, 1, 1, 1])  # ties hybrid: the interval's lower end is not above zero
    out = promote.decide(tmp_path, run, served=None)
    assert out["served_acc@1"] is None
    assert out["checks"]["beats_hybrid"] is False
    assert out["promote"] is False
    assert out["minus_hybrid_points"] == [0.0, 0.0, 0.0]


# --------------------------------------------------------------------------- provenance


def test_provenance_records_commit_data_and_trigger():
    env = {
        "GIT_COMMIT": "abc1234",
        "DATA_VERSION": "linking b888e43e",
        "TRIGGER": "https://github.com/x/y/actions/runs/1",
    }
    out = promote.provenance(env)
    assert out["commit"] == "abc1234"
    assert out["data_version"] == "linking b888e43e"
    assert out["trigger"].endswith("/runs/1")
    assert out["decided_at"].endswith("Z")


def test_provenance_unset_values_are_null():
    out = promote.provenance({"GIT_COMMIT": ""})
    assert out["commit"] is None and out["data_version"] is None and out["trigger"] is None
