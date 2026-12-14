"""The eval on a tiny made-up linking set, with the fake backend."""

import json

from reader import evaluate


def write_set(root):
    rule = {
        "docket": "D-1",
        "sections": [
            {
                "section": "1.1",
                "heading": "Scope.",
                "text": "This part applies to every water system.",
            },
            {
                "section": "1.2",
                "heading": "Deadlines.",
                "text": "Lines must be replaced in ten years.",
            },
            {"section": "1.3", "heading": "Reports.", "text": "Systems report results each year."},
        ],
        "chunks": [{"section": "1.4", "heading": "Notice.", "text": "Systems notify customers."}],
    }
    (root / "rules").mkdir(parents=True)
    (root / "rules" / "D-1.json").write_text(json.dumps(rule))
    passages = [
        {"qid": f"q{i}", "masked": f"Passage {i} about [CITATION] deadlines.", "comment": f"c{i}"}
        for i in range(4)
    ]
    (root / "test.json").write_text(json.dumps(passages))
    preds = [
        # sure and right; flagged with the right answer second; flagged and right; sure and wrong
        ("q0", "1.1", 1, 0.2, ["1.1", "1.2", "1.3", "1.4"]),
        ("q1", "1.2", 2, 0.01, ["1.1", "1.2", "1.3", "1.4"]),
        ("q2", "1.3", 1, 0.02, ["1.3", "1.1", "1.2", "1.4"]),
        ("q3", "1.4", 3, 0.3, ["1.1", "1.2", "1.4", "1.3"]),
    ]
    lines = [
        json.dumps(
            {
                "qid": q,
                "docket": "D-1",
                "comment": f"c{q[1]}",
                "split": "test",
                "label": label,
                "rank": rank,
                "top10": top,
                "margin": m,
            }
        )  # fmt: skip
        for q, label, rank, m, top in preds
    ]
    (root / "preds.jsonl").write_text("\n".join(lines) + "\n")


def test_full_run_with_fake_backend(tmp_path):
    write_set(tmp_path)
    out = tmp_path / "out"
    rc = evaluate.main([
        "--data", str(tmp_path), "--preds", str(tmp_path / "preds.jsonl"), "--backend", "fake",
        "--out", str(out), "--workers", "2",
    ])  # fmt: skip
    assert rc == 0
    r = json.loads((out / "report.json").read_text())
    assert (r["n_scored"], r["n_flagged"]) == (4, 2)
    # The default fake picks the first candidate, so the cascade matches the linker: 2 of 4 right.
    for m in r["methods"].values():
        assert m["top1"][0] == 50.0
    assert r["methods"]["linker"]["top5"] == 100.0
    assert r["decided_by"] == {"reader_small": 2}
    steps = [json.loads(x) for x in (out / "steps.jsonl").read_text().splitlines()]
    assert len(steps) == 2 and {s["qid"] for s in steps} == {"q1", "q2"}
    assert "Reader cascade" in (out / "report.md").read_text()
    assert (out / "human_queue.jsonl").read_text() == ""


def test_large_only_run_skips_the_small_reader(tmp_path):
    write_set(tmp_path)
    out = tmp_path / "out"
    evaluate.main([
        "--data", str(tmp_path), "--preds", str(tmp_path / "preds.jsonl"), "--backend", "fake",
        "--out", str(out), "--workers", "1", "--large-only",
    ])  # fmt: skip
    r = json.loads((out / "report.json").read_text())
    assert list(r["methods"]) == ["linker", "linker + large reader only"]
    assert r["decided_by"] == {"reader_large": 2} and r["reached_large"] == 2
    assert r["config"]["use_small"] is False


def test_sample_scores_only_the_sampled_flagged(tmp_path):
    write_set(tmp_path)
    r = evaluate.run(evaluate.argparse.Namespace(
        data=str(tmp_path), preds=str(tmp_path / "preds.jsonl"), cutoff=0.0265, backend="fake",
        sample=1, seed=0, workers=1, out=str(tmp_path / "o"), large_only=False,
    ))  # fmt: skip
    assert (r["n_scored"], r["n_flagged"], r["sample"]) == (1, 1, 1)


def test_candidates_fall_back_to_chunks_and_clean_drops_masks(tmp_path):
    write_set(tmp_path)
    preds, rules = evaluate.load(tmp_path, str(tmp_path / "preds.jsonl"))
    cands = evaluate.candidates(preds[0], rules)
    assert [c.rank for c in cands] == [1, 2, 3, 4]
    assert cands[3].heading == "Notice."  # 1.4 is only in the chunks
    assert preds[0]["text"] == "Passage 0 about deadlines."
    assert evaluate.rank_of("9.9", ["1.1"]) == 99
