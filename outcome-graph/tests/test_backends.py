"""The batch model backends, the bucket sync and the build's order of steps, with fakes throughout."""

from __future__ import annotations

import datetime as dt
import json
import subprocess
import sys
from pathlib import Path
from types import SimpleNamespace

import numpy as np
import pandas as pd
import pytest

ROOT = Path(__file__).resolve().parents[1]
sys.path[:0] = [str(ROOT / "src" / "jobs"), str(ROOT / "eval")]

import backend_compare as bc
import bucket as bucket_mod
import pipeline

import assign
import extract
import model_calls as mc


# ------------------------------------------------------------------ prices
def test_cost_uses_the_price_of_the_day_and_the_region():
    dec, jan = dt.date(2026, 12, 12), dt.date(2027, 1, 2)
    assert mc.cost("gemini-3.8-flash", 1_000_000, 1_000_000, "global", dec) == pytest.approx(4.5)
    assert mc.cost("gemini-3.8-flash", 1_000_000, 0, "global", jan) == pytest.approx(1.5)
    assert mc.cost("gemini-3.8-flash", 1_000_000, 0, "us-central1", dec) == pytest.approx(0.825)
    with pytest.raises(ValueError, match="no price"):
        mc.cost("gemini-unknown", 1, 1)


# ------------------------------------------------------------------ backends
@pytest.fixture
def vertex(monkeypatch):
    """A fake Gemini client: replies and errors are taken from .queue in order."""
    fake = SimpleNamespace(queue=[], calls=[])

    def generate_content(**kw):
        fake.calls.append(kw)
        r = fake.queue.pop(0)
        if isinstance(r, Exception):
            raise r
        use = SimpleNamespace(prompt_token_count=1000, candidates_token_count=100, thoughts_token_count=300)
        return SimpleNamespace(text=r, usage_metadata=use, candidates=[])

    monkeypatch.setattr(mc, "_client", SimpleNamespace(models=SimpleNamespace(generate_content=generate_content)))
    monkeypatch.setattr(mc.time, "sleep", lambda s: None)
    return fake


def api_error(code):
    from google.genai import errors

    return errors.APIError(code, {"error": {"message": "x", "status": "x"}})


def test_vertex_retries_a_rate_limit_and_bills_thinking_as_output(vertex):
    vertex.queue = [api_error(429), '{"asks": []}']
    r = mc.call("s", "p", backend="vertex", model="gemini-3.8-flash", schema={"type": "object"})
    assert (r.text, r.tokens_in, r.tokens_out) == ('{"asks": []}', 1000, 400) and r.usd > 0
    assert vertex.calls[0]["config"].response_json_schema == {"type": "object"}
    vertex.queue = [api_error(403)]
    with pytest.raises(Exception, match="403"):
        mc.call("s", "p", backend="vertex", model="gemini-3.8-flash")


def test_an_unknown_backend_or_unpriced_model_is_refused(vertex):
    with pytest.raises(ValueError, match="unknown backend"):
        mc.call("s", "p", backend="x", model="opus")
    with pytest.raises(ValueError, match="no price"):
        mc.call("s", "p", backend="vertex", model="gemini-unknown")
    assert vertex.calls == []


def test_cli_backend_reads_the_reported_cost(monkeypatch):
    out = {"result": "{}", "total_cost_usd": 0.25, "usage": {"input_tokens": 5, "output_tokens": 7}}
    monkeypatch.setattr(mc.subprocess, "run", lambda *a, **k: SimpleNamespace(stdout=json.dumps(out)))
    assert mc.call("s", "p", backend="cli", model="opus") == mc.Reply("{}", 0.25, 5, 7)
    out["is_error"] = True
    with pytest.raises(RuntimeError):
        mc.call("s", "p", backend="cli", model="opus")


TEXT = "Some commenters asked for more time. The EPA has kept the three year compliance date."


def test_extract_asks_again_for_a_quote_that_is_not_exact(vertex):
    ask = {"ask": "Give more time", "verdict": "declined", "quote": "The EPA kept the date.", "sections": []}
    good = ask | {"quote": "The EPA has kept the three year compliance date."}
    vertex.queue = [json.dumps({"asks": [ask]}), json.dumps({"asks": [good]})]
    d = extract.one_topic({"code": "1", "title": "Dates", "summary_response": TEXT}, "gemini-3.8-flash", Path("."), "vertex")  # fmt: skip
    assert d["asks"][0]["quote_verified"] and d["calls"] == 2 and d["tokens_in"] == 2000
    assert d["backend"] == "vertex" and "not exact copies" in vertex.calls[1]["contents"]


def test_assign_reads_both_reply_shapes(vertex):
    job = {"key": "1_000", "code": "1", "title": "t", "asks": [{"ask": "Give more time"}],
           "rows": [{"entry_id": f"e{i}", "organization": "Org", "excerpt": "x"} for i in range(3)]}  # fmt: skip
    vertex.queue = ['{"m": [{"e": 0, "a": 0, "side": "for"}, {"e": 1, "a": null, "side": null}, {"e": 2, "a": 9, "side": "for"}]}']
    d = assign.one_batch(job, "gemini-3.8-flash", Path("."), "vertex")
    assert d["rows"] == [{"entry_id": "e0", "ask": "ask:1:0", "side": "for"}, {"entry_id": "e1", "ask": None, "side": None}]
    assert assign.rows('{"m": [["E0", "A0", "for"]]}') == [["E0", "A0", "for"]]


# ------------------------------------------------------------------ the comparison
def test_compare_matches_asks_one_to_one_and_scores_sides():
    ref = [{"code": "1", "asks": [{"ask": "a", "verdict": "adopted"}, {"ask": "b", "verdict": "declined"}]}]
    new = [{"code": "1", "asks": [{"ask": "a", "verdict": "partly_adopted", "quote_verified": True},
                                  {"ask": "c", "verdict": "declined", "quote_verified": False}]}]  # fmt: skip
    axis = {"a": [1, 0, 0], "b": [0, 1, 0], "c": [0, 0, 1]}
    r = bc.compare_extract(ref, new, lambda ts: np.array([axis[t] for t in ts], dtype=float))
    assert (r["matched"], r["reference_asks_matched"], r["quotes_verified"]) == (1, 0.5, 0.5)
    assert r["verdict_agreement"] == 0 and r["moved_or_not_agreement"] == 1
    row = lambda e, a, s: {"entry_id": e, "ask": a, "side": s}
    a = bc.compare_assign([{"rows": [row("1", "x", "for"), row("2", None, None), row("3", "x", "for"), row("4", "y", "for")]}],
                          [{"rows": [row("1", "x", "against"), row("2", None, None), row("3", "x", "for")]}])  # fmt: skip
    assert (a["same_ask"], a["same_side"], a["answered"]) == (0.75, 0.5, 3)
    old = [{"key": "1.1_000", "rows": [row("1", "x", "for")]}, {"key": "2_000", "rows": [row("2", "y", "for")]}]
    sampled = bc.compare_assign(old, old[1:], {"2"})
    assert (sampled["batches"], sampled["excerpts"], sampled["same_ask"]) == (1, 1, 1.0)


# ------------------------------------------------------------------ the bucket
class FakeBlob:
    def __init__(self, store, name):
        self.store, self.name = store, name

    @property
    def md5_hash(self):
        return bucket_mod.base64.b64encode(bucket_mod.hashlib.md5(self.store[self.name]).digest()).decode()

    def download_to_filename(self, path):
        Path(path).write_bytes(self.store[self.name])

    def upload_from_filename(self, path):
        self.store[self.name] = Path(path).read_bytes()


class FakeClient:
    def __init__(self, store):
        self.store = store

    def list_blobs(self, name, prefix):
        return [FakeBlob(self.store, n) for n in sorted(self.store) if n.startswith(prefix)]

    def bucket(self, name):
        return SimpleNamespace(blob=lambda n: FakeBlob(self.store, n))


def test_the_bucket_brings_back_one_docket_and_sends_only_changes(tmp_path):
    store = {"o/data/raw/D-1/rtc/rtc.pdf": b"pdf", "o/data/raw/D-10/rtc/rtc.pdf": b"other"}
    b = bucket_mod.Bucket("gs://b/o/data", tmp_path, FakeClient(store))
    assert b.pull("D-1") == 1 and b.pull("D-1") == 0
    assert not (tmp_path / "raw/D-10").exists()
    out = tmp_path / "derived/outcomes/D-1/raw"
    out.mkdir(parents=True)
    (out / "1.json").write_text("{}")
    (out / "2.json.part").write_text("half")
    assert b.push("D-1") == 1 and store["o/data/derived/outcomes/D-1/raw/1.json"] == b"{}"
    assert b.push("D-1") == 0
    with pytest.raises(ValueError, match="gs://"):
        bucket_mod.Bucket("/tmp/x", tmp_path, FakeClient({}))


# ------------------------------------------------------------------ the build
@pytest.fixture
def built(tmp_path, monkeypatch):
    """A docket whose document cites two comments, with every step replaced by a recorder."""
    monkeypatch.setattr(pipeline, "DATA", tmp_path)
    monkeypatch.setenv("API_DATA_GOV_KEY", "test")
    monkeypatch.delenv("SIGNER_HASH_KEY", raising=False)
    r = tmp_path / "derived/responses/D-1"
    r.mkdir(parents=True)
    pd.DataFrame({"record_id": ["D-1-0002", "D-1-0002"], "record_ids": [["D-1-0002"], ["D-1-0002", "D-1-0001"]]}).to_parquet(r / "entries.parquet")  # fmt: skip
    (r / "summary.json").write_text(json.dumps({"entries": 2, "entries_located": 1, "organizations": 1}))
    ran, fail = [], set()

    def step(cmd, docket, **env):
        script = cmd[5]
        ran.append((script, env))
        if script.endswith("extract.py"):
            raw = tmp_path / "derived/outcomes/D-1/raw"
            raw.mkdir(parents=True, exist_ok=True)
            (raw / "1.json").write_text('{"usd": 0.5}')
        return subprocess.CompletedProcess(cmd, int(script in fail), "", "why")

    monkeypatch.setattr(pipeline, "step", step)
    return SimpleNamespace(ran=ran, fail=fail, data=tmp_path)


def test_a_build_runs_every_step_and_saves_after_each(built):
    saves = []
    ok, say = pipeline.build("D-1", lambda: saves.append(1), log=lambda s: None)
    assert ok and say == "1 of 2 excerpts found in the letters, 1 organizations named. $0.50 spent"
    assert [s.split("/")[0] + "/" + s.split("/")[-1] for s, _ in built.ran] == [
        "response-index/main.py", "data-collector/main.py", "data-processor/main.py", "response-index/main.py",
        "outcome-graph/extract.py", "outcome-graph/assign.py", "outcome-graph/build.py", "outcome-graph/cite.py"]  # fmt: skip
    assert len(saves) == 7
    collector = built.ran[1][1]
    assert collector["MAX_REQUESTS"] == "900" and len(collector["SIGNER_HASH_KEY"]) == 64
    assert (built.data / "raw/D-1/cited_ids.txt").read_text() == "D-1-0002\nD-1-0001\n"  # most cited first


def test_a_build_goes_on_without_the_comments_but_not_without_the_asks(built, monkeypatch):
    built.fail.add("data-collector/src/main.py")
    assert pipeline.build("D-1", log=lambda s: None)[0]
    monkeypatch.delenv("API_DATA_GOV_KEY")
    assert "no API_DATA_GOV_KEY" in pipeline.collect_cited("D-1")
    built.fail.add("outcome-graph/src/assign.py")
    ok, say = pipeline.build("D-1", log=lambda s: None)
    assert not ok and say.startswith("stopped at assign")
