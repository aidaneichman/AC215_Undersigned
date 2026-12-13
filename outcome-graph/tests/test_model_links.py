"""Passages tied to a section by name or by the linker, the edges built from them, and the job's read-out.

TEST-0001 gets four passages. p1 names 141.84 and the model also put it there and in 141.85. p2 names
nothing: the model linked it to 141.84 first and 141.85 second. p3 names 141.9 only, and the model
linked it to 141.84. p4 scored below the floor, so it has no link at all.
"""

from __future__ import annotations

import argparse
import json

import fakedata
import numpy as np
import pandas as pd
import pytest

import config
import platform_api
import section_links as ML
from jobs import model_links as job

A, B, C = "PART 141/§ 141.84", "PART 141/§ 141.85", "PART 141/§ 141.9"


@pytest.fixture
def linked(tmp_path, monkeypatch):
    fakedata.write(tmp_path)
    monkeypatch.setattr(config, "DATA_ROOT", tmp_path)
    base = tmp_path / "passages" / fakedata.MAIN
    base.mkdir(parents=True, exist_ok=True)
    texts = ["Replace lines by 141.84.", "Call Bo at 555-123-4567 or bo@x.org about pipes.", "See 141.9.", "I agree."]
    pd.DataFrame({
        "passage_id": ["p1", "p2", "p3", "p4"], "letter_id": ["L1", "L2", "L2", "L3"],
        "text": texts, "text_masked": texts, "n_words": [4, 8, 2, 2],
    }).to_parquet(base / "passages.parquet")  # fmt: skip
    pd.DataFrame({
        "passage_id": ["p1", "p3", "p3"], "letter_id": ["L1", "L2", "L2"], "docket_id": fakedata.MAIN,
        "section_ref": [A, C, None], "citation_raw": ["141.84", "141.9", "999.1"], "source": "citation",
    }).to_parquet(base / "links.parquet")  # fmt: skip
    (base / "summary.json").write_text(json.dumps({"letters_read": 3, "passages": 4}))
    d = tmp_path / "model_links" / fakedata.MAIN
    d.mkdir(parents=True)
    pd.DataFrame(
        [("p1", "L1", A, 1, 0.70, 0.0, True, False), ("p1", "L1", B, 2, 0.68, 0.02, False, False),
         ("p2", "L2", A, 1, 0.60, 0.0, True, True), ("p2", "L2", B, 2, 0.59, 0.01, False, True),
         ("p3", "L2", A, 1, 0.65, 0.0, True, False)],
        columns=["passage_id", "letter_id", "section_ref", "rank", "score", "gap", "primary", "close_call"],
    ).to_parquet(d / "links.parquet")  # fmt: skip
    (d / "summary.json").write_text(json.dumps({
        "model": {"run": "test"}, "margin": 0.03, "floor": 0.5,
        "held_out": {"first": {"n": 10, "cited": 0.8}, "added": {"n": 4, "cited": 0.5}}}))  # fmt: skip
    _clear()
    yield
    _clear()


def _clear():
    for f in (ML.links, ML.summary, ML.section_counts, ML._text, platform_api._sections, platform_api._passages):
        f.cache_clear()


def test_a_section_counts_named_and_model_passages_once_each(client, linked):
    d = client.get("/api/rule/TST/section-links").json()
    got = {s["ref"]: s for s in d["sections"]}
    # p1 names 141.84 and the model agrees: it is one passage, and it counts as named
    assert (got[A]["named"], got[A]["model"], got[A]["passages"], got[A]["letters"]) == (1, 2, 3, 2)
    assert (got[B]["named"], got[B]["model"], got[B]["also_about"]) == (0, 2, 2)
    assert d["passages"] == {"named": 2, "any": 3} and d["margin"] == 0.03


def test_each_passage_says_how_it_was_linked(client, linked):
    items = client.get("/api/rule/TST/section-links/passages", params={"ref": A}).json()["items"]
    assert [(x["passage_id"], x["how"], x["score"]) for x in items] == [
        ("p1", "named", 0.7), ("p3", "model", 0.65), ("p2", "model", 0.6)]  # fmt: skip
    assert items[0]["cites"] == ["141.84"] and items[1]["cites"] == []
    assert items[2]["close_call"] is True and items[1]["close_call"] is False


def test_a_passage_linked_to_two_sections_shows_under_both_with_its_scores(client, linked):
    under = lambda ref: next(
        x for x in client.get("/api/rule/TST/section-links/passages", params={"ref": ref}).json()["items"]
        if x["passage_id"] == "p2")  # fmt: skip
    first, second = under(A), under(B)
    assert (first["score"], first["primary"]) == (0.6, True)
    assert (second["score"], second["primary"]) == (0.59, False)
    assert [(a["label"], a["how"], a["score"]) for a in first["also"]] == [("§ 141.85", "model", 0.59)]
    assert second["also"][0]["ref"] == A
    assert "555" not in first["text"] and "bo@" not in first["text"]


def test_one_kind_at_a_time_and_pages(client, linked):
    get = lambda **kw: client.get("/api/rule/TST/section-links/passages", params={"ref": A, **kw}).json()
    assert [x["passage_id"] for x in get(kind="named")["items"]] == ["p1"]
    model = get(kind="model", limit=1, offset=1)
    assert model["total"] == 2 and [x["passage_id"] for x in model["items"]] == ["p2"]


def test_edges_for_the_item_graph(client, linked):
    edges = client.get("/api/rule/TST/section-links/edges", params={"ref": A}).json()["edges"]
    # 141.9 is named by p3, not linked by the model, so it is not a model edge
    assert edges == [{"section_ref": B, "label": "§ 141.85", "how": "model", "score": 0.64, "passages": 2, "letters": 2}]
    assert [e["section_ref"] for e in ML.issue_edges(fakedata.MAIN, ["p2", "p3"], home=A)] == [B]
    assert ML.issue_edges(fakedata.MAIN, [], home=A) == []


def test_unknown_sections_kinds_and_rules_without_links(client, linked):
    url = "/api/rule/TST/section-links"
    assert client.get(f"{url}/passages", params={"ref": "x"}).status_code == 404
    assert client.get(f"{url}/edges", params={"ref": "x"}).status_code == 404
    assert client.get(f"{url}/passages", params={"ref": A, "kind": "x"}).status_code == 422
    assert client.get("/api/rule/OLD/section-links").status_code == 404


def test_a_rule_with_citations_only_is_a_404(client, linked, tmp_path):
    (tmp_path / "model_links" / fakedata.MAIN / "links.parquet").unlink()
    r = client.get("/api/rule/TST/section-links")
    assert r.status_code == 404 and "every passage" in r.json()["detail"]


# ------------------------------------------------------------------ the job
def test_the_job_keeps_the_margin_the_floor_and_the_close_calls(tmp_path):
    base = tmp_path / "derived" / "passages" / "D"
    base.mkdir(parents=True)
    pd.DataFrame({"passage_id": ["a", "b", "c"], "letter_id": ["L"] * 3, "text_masked": ["x"] * 3}).to_parquet(base / "passages.parquet")
    (tmp_path / "linker.json").write_text(json.dumps({"run": "r", "margin_cutoff": 0.015}))
    (tmp_path / "metrics.json").write_text(json.dumps({
        "margin_served": 0.03,
        "links_at_margin_served": {"score_floor": 0.5, "first_at_floor": {"n": 1, "cited": 1.0}, "added_at_floor": {"n": 0, "cited": None}}}))  # fmt: skip
    scores = np.array([[0.70, 0.68, 0.60], [0.40, 0.49, 0.10], [0.55, 0.30, 0.54]], dtype=np.float32)
    np.savez(tmp_path / "s.npz", passage_id=["a", "b", "c"], sections=["141.84", "141.85", "142.16"], linker=scores)
    args = argparse.Namespace(docket="D", data=tmp_path, model=tmp_path, scores=tmp_path / "s.npz",
                              metrics=tmp_path / "metrics.json", out=None)  # fmt: skip
    s = job.build(args)
    df = pd.read_parquet(tmp_path / "derived" / "model_links" / "D" / "links.parquet")
    assert [tuple(r) for r in df[["passage_id", "section_ref", "rank", "primary", "close_call"]].values] == [
        ("a", A, 1, True, False), ("a", B, 2, False, False),
        ("c", A, 1, True, True), ("c", "PART 142/§ 142.16", 2, False, True)]  # fmt: skip
    assert (s["passages_linked"], s["passages_below_floor"], s["passages_with_several"]) == (2, 1, 2)
