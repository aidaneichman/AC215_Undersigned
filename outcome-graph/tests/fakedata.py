"""A tiny two-rule outcome record written to disk, plus a stand-in for the embedding model.

conftest.py writes it to a temp dir and points OUTCOME_DATA_ROOT at it before any app module is
imported, so server.py, hub.py and the MCP servers load it exactly as they load the real data.
"""

from __future__ import annotations

import json
import re
import zlib
from pathlib import Path

import numpy as np
import pandas as pd

MAIN = "TEST-0001"  # short TST, the default rule
OLD = "TEST-0002"  # short OLD, an earlier rule sharing two commenters

QUERY_PREFIX = "Represent this sentence for searching relevant passages: "


class FakeEmbedder:
    """Hashed bag of words, unit length. Same words give the same vector, so similarity tests are
    deterministic and need no model download."""

    def embed(self, texts, batch_size: int = 64):
        for t in texts:
            v = np.zeros(384, np.float32)
            for w in re.findall(r"[a-z0-9]+", t.removeprefix(QUERY_PREFIX).lower()):
                v[zlib.crc32(w.encode()) % 383] += 1.0
            v[383] = 0.05  # never the zero vector
            yield v / np.linalg.norm(v)


def _rule(root: Path, docket: str, graph: dict, details: dict, entries: list[dict],
          diff: list[dict], cites: dict | None = None) -> None:  # fmt: skip
    out = root / "outcomes" / docket
    resp = root / "responses" / docket
    out.mkdir(parents=True)
    resp.mkdir(parents=True)
    (out / "graph.json").write_text(json.dumps(graph))
    (out / "details.json").write_text(json.dumps(details))
    if cites:
        (out / "cites.json").write_text(json.dumps(cites))
    pd.DataFrame(entries).to_parquet(resp / "entries.parquet")
    pd.DataFrame(diff).to_parquet(resp / "rule_diff.parquet")


def write(root: Path) -> None:
    main_nodes = [
        {"id": "ch:9", "kind": "chapter", "label": "Service line replacement", "chapter": "9", "x": 0.0, "y": 40.0},
        {"id": "topic:9.7", "kind": "topic", "label": "Replacement deadlines", "code": "9.7",
         "chapter": "9", "comments": 4, "verdicts": {"adopted": 1, "declined": 1, "partly_adopted": 1}},
        {"id": "ask:9.7:0", "kind": "ask", "label": "Use a cumulative average replacement rate",
         "verdict": "adopted", "code": "9.7", "chapter": "9", "for": 2, "changed": 1, "x": -4.0, "y": 49.0},
        {"id": "ask:9.7:1", "kind": "ask", "label": "Allow twenty years for small systems",
         "verdict": "declined", "code": "9.7", "chapter": "9", "for": 1, "against": 1, "x": 0.0, "y": 50.0},
        {"id": "ask:9.7:2", "kind": "ask", "label": "Fund replacement of private service lines",
         "verdict": "partly_adopted", "code": "9.7", "chapter": "9", "for": 1, "x": 4.0, "y": 49.0},
        {"id": "org:0", "kind": "org", "label": "Denver Water", "stakeholder": "utility",
         "comments": 2, "record": {"won": 1, "lost": 1}},
        {"id": "org:1", "kind": "org", "label": "Unleaded Kids", "stakeholder": "advocacy",
         "comments": 1, "record": {"won": 1}},
        {"id": "org:2", "kind": "org", "label": "American Water Works Association (AWWA)",
         "stakeholder": "trade", "comments": 3, "record": {"lost": 1}},
        {"id": "org:3", "kind": "org", "label": "Texas Commission on Environmental Quality (TCEQ)",
         "stakeholder": "state", "comments": 1},
        {"id": "org:4", "kind": "org", "label": "Jane Smith", "stakeholder": "individual", "comments": 1},
        {"id": "sec:141.84", "kind": "section", "label": "§ 141.84", "title": "Replacement",
         "changed": 1, "paragraphs": 3},
    ]  # fmt: skip
    e = lambda s, t, k, w=1: {"source": s, "target": t, "kind": k, "weight": w}
    main_edges = [
        e("topic:9.7", "ch:9", "in_chapter"),
        e("ask:9.7:0", "topic:9.7", "asked_in"),
        e("ask:9.7:1", "topic:9.7", "asked_in"),
        e("ask:9.7:2", "topic:9.7", "asked_in"),
        e("topic:9.7", "sec:141.84", "cites", 2),
        e("ask:9.7:0", "sec:141.84", "cites"),
        e("org:0", "topic:9.7", "commented", 2),
        e("org:1", "topic:9.7", "commented"),
        e("org:2", "topic:9.7", "commented", 3),
        e("org:0", "ask:9.7:0", "supports"),
        e("org:3", "ask:9.7:0", "supports"),
        e("org:0", "ask:9.7:1", "supports"),
        e("org:2", "ask:9.7:1", "supports"),
        e("org:1", "ask:9.7:1", "opposes"),
        e("org:1", "ask:9.7:2", "supports"),
    ]
    meta = {"title": "Lead Rule Improvements", "short": "TST", "final": "2024-10-30",
            "proposed": "2023-12-06"}  # fmt: skip
    main = {"stats": {"meta": meta, "asks": 3, "comments": 8, "topics": 1,
                      "verdicts": {"adopted": 1, "declined": 1, "partly_adopted": 1},
                      "asks_with_rule_change": 1, "stakeholders": {"x": 1},
                      "excerpts_tied_to_ask": 5, "usd_extraction": 1.5, "usd_assign": 0.25},
            "nodes": main_nodes, "edges": main_edges}  # fmt: skip
    main_details = {
        "topic:9.7": {"summary": "The EPA has adopted the cumulative average approach."},
        "ask:9.7:0": {"quote": "The EPA has adopted the cumulative average approach.",
                      "quote_verified": True, "final_rule_change": "Cumulative average rate."},
        "ask:9.7:1": {"quote": "The EPA disagrees.", "quote_verified": True,
                      "final_rule_change": None},
        "ask:9.7:2": {"quote": "Funding is available in part.", "quote_verified": False,
                      "final_rule_change": None},
        "org:0": {"record": {"won": 1, "lost": 1},
                  "entries": [{"excerpt": "Please use an average.", "response": "Adopted."}]},
        "org:1": {"entries": [], "record": {"won": 1}},
        # build.py copies the parquet table, so a missing response reaches details.json as NaN
        "org:2": {"entries": [{"excerpt": "Keep the old rate.", "response": float("nan")}],
                  "record": {"lost": 1}},
        "sec:141.84": {"diff": [{"marker": "(d)", "op": "modified", "diff": "[-5-] {+10+}"}]},
        "ch:9": {},
    }  # fmt: skip
    entries = [{"entry_id": "e1", "organization": "Denver Water", "code": "9.7",
                "excerpt": "Please use an average.", "response": "Adopted.", "record_id": "r1"}]  # fmt: skip
    diff = [{"docket_id": MAIN, "section": "141.84", "title": "Service lines", "op": "modified",
             "marker": "(d)", "proposed": "old text that is long enough to be kept around",
             "similarity": 0.5, "diff": "",
             "final": "A water system must replace lead service lines at an average annual rate "
                      "of at least 10 percent."},
            {"docket_id": MAIN, "section": "141.85", "title": "Public education", "op": "removed",
             "marker": None, "proposed": "Systems must mail a notice about lead every single quarter.",
             "similarity": 0.0, "diff": "", "final": None}]  # fmt: skip
    cites = {"ask:9.7:0": {"page": 12, "context": "EPA adopted the cumulative average."}}
    _rule(root, MAIN, main, main_details, entries, diff, cites)

    old_nodes = [
        {"id": "ch:6", "kind": "chapter", "label": "Lead service lines", "chapter": "6"},
        {"id": "topic:6.2", "kind": "topic", "label": "Inventory", "code": "6.2", "chapter": "6",
         "comments": 2, "verdicts": {"declined": 1, "adopted": 1}},
        {"id": "ask:6.2:0", "kind": "ask", "label": "Drop the service line inventory",
         "verdict": "declined", "code": "6.2", "chapter": "6", "for": 1},
        {"id": "ask:6.2:1", "kind": "ask", "label": "Publish the inventory online",
         "verdict": "adopted", "code": "6.2", "chapter": "6", "for": 1},
        {"id": "org:0", "kind": "org", "label": "AWWA", "stakeholder": "trade", "comments": 1},
        {"id": "org:1", "kind": "org", "label": "Denver Water", "stakeholder": "utility", "comments": 1},
        {"id": "org:2", "kind": "org", "label": "Mass comment campaign sponsored by Kids",
         "stakeholder": "advocacy", "comments": 40},
    ]  # fmt: skip
    old_edges = [
        e("topic:6.2", "ch:6", "in_chapter"),
        e("ask:6.2:0", "topic:6.2", "asked_in"),
        e("ask:6.2:1", "topic:6.2", "asked_in"),
        e("org:0", "ask:6.2:0", "supports"),
        e("org:1", "ask:6.2:1", "supports"),
        e("org:2", "ask:6.2:1", "supports"),
    ]
    old = {"stats": {"meta": {"title": "Lead Rule Revisions", "short": "OLD", "final": "2021-01-15"},
                     "asks": 2, "comments": 3, "topics": 1},
           "nodes": old_nodes, "edges": old_edges}  # fmt: skip
    old_details = {
        "ask:6.2:0": {"quote": "The inventory stays.", "quote_verified": True},
        "ask:6.2:1": {"quote": "Inventories must be public.", "quote_verified": True,
                      "final_rule_change": "Public inventory."},
        "org:0": {"entries": []},
        "org:1": {"entries": []},
    }  # fmt: skip
    old_diff = [{"docket_id": OLD, "section": "141.84", "title": "Inventory", "op": "added",
                 "marker": "(a)", "proposed": None, "similarity": 0.0, "diff": "",
                 "final": "Each system must develop and publish a lead service line inventory."}]  # fmt: skip
    _rule(root, OLD, old, old_details, [{**entries[0], "code": "6.2"}], old_diff)
