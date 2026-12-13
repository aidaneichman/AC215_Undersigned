"""A small argument-graph run for TEST-0001: nine letters (one campaign of three copies), their
claims, judged pairs and issues, in the folder layout the bundle builder reads. `build_bundle`
runs the real builder on it with the stand-in embedder, so any test can serve an analysis bundle.

    letter  who                         claims
    L1      Denver Water (utility)      wants twenty years            section 141.84
    L2      Jane Smith (individual)     wants twenty years            section 141.84
    L3      Unleaded Kids (advocacy)    against twenty years          section 141.84
    L4      campaign copy               fund private lines            section 141.84
    L5      campaign copy               fund private lines            section 141.84
    L6      campaign copy, no claim of its own
    L7      Texas Commission (state)    translate the notices         section 141.85
    L8      Sam Poe, "I support this rule": read, no claim
    L9      anonymous, attachment never read: no passages
"""

from __future__ import annotations

import json
from pathlib import Path

import fakedata
import numpy as np
import pandas as pd

DOCKET = fakedata.MAIN
S84, S85 = "PART 141/§ 141.84", "PART 141/§ 141.85"
TITLES = {
    "L1": "Comment submitted by Denver Water", "L2": "Comment submitted by Jane Smith",
    "L3": "Comment submitted by Unleaded Kids",
    "L4": "Mass Comment Campaign sponsoring organization unknown. (web)",
    "L5": "Comment submitted by Ann Lee", "L6": "Comment submitted by Bo Diaz",
    "L7": "Comment submitted by Texas Commission on Environmental Quality (TCEQ)",
    "L8": "Comment submitted by sam poe", "L9": "Anonymous public comment",
}  # fmt: skip
CLAIMS = [
    ("C1", "L1", S84, "Allow twenty years for small systems", "modify", ["feasibility"], "I1"),
    ("C2", "L2", S84, "Allow twenty years for small systems please", "modify", [], "I1"),
    ("C3", "L3", S84, "Do not allow twenty years for small systems", "oppose", ["data"], "I1"),
    ("C4", "L4", S84, "Fund replacement of private lines", "modify", ["cost"], "I2"),
    ("C5", "L5", S84, "Fund replacement of private lines", "modify", ["cost"], "I2"),
    ("C6", "L7", S85, "Translate notices into Spanish", "support", [], "I3"),
    ("C7", "L1", S84, "Fund replacement of private lines in cities", "modify", [], "I2"),
]
PAIRS = [("C1", "C2", "same_ask"), ("C1", "C3", "same_issue_opposite_side"),
         ("C4", "C5", "same_ask"), ("C4", "C7", "same_ask"), ("C1", "C4", "different")]  # fmt: skip


def embed(texts: list[str]) -> np.ndarray:
    return np.array(list(fakedata.FakeEmbedder().embed(texts)))


def write(data: Path) -> Path:
    """The inputs under `data` (raw/ and derived/). Returns the argument-graph folder."""
    d = data / "derived"
    raw, graph = data / "raw" / DOCKET, d / "graph" / DOCKET
    for p in (raw, graph, *(d / s / DOCKET for s in ("letters", "campaigns", "passages", "outcomes"))):
        p.mkdir(parents=True, exist_ok=True)
    (raw / "comments_index.jsonl").write_text(
        "\n".join(json.dumps({"id": k, "title": v}) for k, v in TITLES.items()))
    ids = list(TITLES)
    pd.DataFrame({"letter_id": ids, "record_id": ids,
                  "receive_date": pd.Timestamp("2024-01-02", tz="UTC")}).to_parquet(d / "letters" / DOCKET / "letters.parquet")
    camp = {"L4": "K1", "L5": "K1", "L6": "K1"}
    pd.DataFrame({"letter_id": ids, "campaign_id": [camp.get(i) for i in ids]}).to_parquet(
        d / "campaigns" / DOCKET / "assignments.parquet")
    pd.DataFrame({"campaign_id": ["K1"], "representative_letter_id": ["L4"], "n_letters": [3]}).to_parquet(
        d / "campaigns" / DOCKET / "campaigns.parquet")
    pd.DataFrame({"passage_id": [f"{i}:p000" for i in ids[:-1]], "letter_id": ids[:-1]}).to_parquet(
        d / "passages" / DOCKET / "passages.parquet")

    claims = pd.DataFrame([
        {"claim_id": c, "letter_id": lt, "passage_id": f"{lt}:p000", "campaign_id": camp.get(lt),
         "section_ref": s, "quote": f"We ask: {a}.", "quote_verified": True, "stance": st, "ask": a,
         "evidence_type": ev}
        for c, lt, s, a, st, ev, _ in CLAIMS])  # fmt: skip
    claims.to_parquet(graph / "claims.parquet")
    pd.DataFrame([{"claim_id": c[0], "issue_id": c[-1], "how": "same_ask"} for c in CLAIMS]).to_parquet(
        graph / "claim_issues.parquet")
    pd.DataFrame([{"claim_a": a, "claim_b": b, "verdict": v} for a, b, v in PAIRS]).to_parquet(
        graph / "pairs.parquet")
    first = {"I1": "C1", "I2": "C4", "I3": "C6"}
    ask = {c[0]: c[3] for c in CLAIMS}
    sec = {c[-1]: c[2] for c in CLAIMS}
    pd.DataFrame([
        {"issue_id": i, "section_ref": sec[i], "label": ask[c], "label_claim_id": c,
         "n_letters_incl_copies": {"I1": 3, "I2": 4, "I3": 1}[i], "significant": i != "I3"}
        for i, c in first.items()]).to_parquet(graph / "issues.parquet")  # fmt: skip
    (graph / "summary.json").write_text(json.dumps({"pairs_judged": len(PAIRS), "usd_total": 1.0, "model": "opus"}))
    return graph


def lucide(data: Path) -> Path:
    d = data / "lucide"
    (d / "icons").mkdir(parents=True, exist_ok=True)
    (d / "tags.json").write_text(json.dumps({"languages": ["translate", "notices"], "rocket": ["space"]}))
    for n in ("languages", "rocket", "messages-square"):
        (d / "icons" / f"{n}.svg").write_text(f'<!-- licence -->\n<svg\n class="lucide"\n viewBox="0 0 24 24"><path d="{n}" /></svg>')
    (d / "LICENSE").write_text("ISC")
    return d


def build_bundle(data: Path, out: Path, outcomes: Path | None = None, ask=None, **kw) -> dict:
    import shutil

    import analysis_build

    graph = write(data)
    if outcomes:
        for n in ("graph.json", "details.json"):
            shutil.copy(outcomes / n, data / "derived" / "outcomes" / DOCKET / n)
    return analysis_build.build(DOCKET, graph, data, out, data / "cache", embed, ask,
                                lucide=lucide(data), **kw)  # fmt: skip
