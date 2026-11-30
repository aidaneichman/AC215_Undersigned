"""Run the MS3 section linker over every comment excerpt tied to an ask, and find the excerpts whose
letter passage cites a section. Writes linker.json next to graph.json, so the Ask page can say which
section our model tied the passage to, with its score and runner-up sections.

The model is the tuned bge-small that linker-train exported for serving (out/serving: model.onnx,
tokenizer, linker.json). It ranks only the rule sections in data/linking/rules/<docket>.json, the same
windows it was trained and scored on. A section's score is its best window's cosine with the passage.
The margin is the gap between the first and second section; below the cutoff stored with the model
the link counts as unsure (the least sure 20% of the frozen test set).

    uv run python src/jobs/link_excerpts.py                     # every rule with a linking file
    LINKER_MODEL_DIR=/path/to/serving uv run python src/jobs/link_excerpts.py
"""

from __future__ import annotations

import hashlib
import json
import os
import re
import sys
from pathlib import Path

import numpy as np
import pandas as pd

HERE = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(HERE))
import config  # noqa: E402
from store import ROOT, Store, available  # noqa: E402

DATA = config.DATA_ROOT or ROOT / "data" / "derived"
REPO = DATA.parents[1]  # ac215_Undersigned/
MODEL_DIR = Path(os.environ.get("LINKER_MODEL_DIR") or REPO / "linker-train" / "out" / "serving")
WINDOW_WORDS, WINDOW_STEP, WINDOW_SPLIT_ABOVE = 220, 180, 240  # as linker-train/src/linker/data.py
TOP = 5


def norm(s: str) -> str:
    return " ".join(str(s or "").split())


def key(excerpt: str) -> str:
    """The id an excerpt is stored under: a hash of its whitespace-normalized text."""
    return hashlib.sha1(norm(excerpt).encode()).hexdigest()[:12]


def windows(rule: dict) -> tuple[list[str], list[str], list[int]]:
    sections: list[str] = []
    texts, owner = [], []
    for c in rule["chunks"]:
        words = c["text"].split()
        parts = [" ".join(words[i : i + WINDOW_WORDS]) for i in range(0, len(words), WINDOW_STEP)] if len(words) > WINDOW_SPLIT_ABOVE else [c["text"]]
        if c["section"] not in sections:
            sections.append(c["section"])
        for p in parts:
            texts.append((c["heading"] + ". " + p).strip())
            owner.append(sections.index(c["section"]))
    return sections, texts, owner


def embedder(info: dict):
    from fastembed import TextEmbedding
    from fastembed.common.model_description import ModelSource, PoolingType

    name = "undersigned/linker"
    if name not in {m["model"] for m in TextEmbedding.list_supported_models()}:
        TextEmbedding.add_custom_model(model=name, pooling=PoolingType.CLS, normalization=True, sources=ModelSource(hf=name),
                                       dim=info["dim"], model_file="model.onnx")  # fmt: skip
    return TextEmbedding(name, specific_model_path=str(MODEL_DIR))


def excerpts(st: Store) -> dict[str, dict]:
    out: dict[str, dict] = {}
    for nid, n in st.nodes.items():
        if n["kind"] != "org":
            continue
        for e in st.details.get(nid, {}).get("entries", []):
            if not e.get("ask") or not norm(e.get("excerpt")):
                continue
            x = out.setdefault(key(e["excerpt"]), {"text": norm(e["excerpt"]), "asks": [], "org": nid, "record_id": e.get("record_id")})
            if e["ask"] not in x["asks"]:
                x["asks"].append(e["ask"])
    return out


def citations(docket: str, ex: dict[str, dict]) -> None:
    """Mark excerpts whose letter passage carries a section citation (rule-passages' citation links)."""
    base = DATA / "passages" / docket
    if not (base / "links.parquet").exists():
        return
    links = pd.read_parquet(base / "links.parquet").dropna(subset=["section_ref"])
    P = pd.read_parquet(base / "passages.parquet", columns=["passage_id", "letter_id", "text"])
    P = P[P.passage_id.isin(set(links.passage_id))]
    by_letter: dict[str, list[tuple[str, str]]] = {}
    for r in P.itertuples():
        by_letter.setdefault(r.letter_id, []).append((r.passage_id, norm(r.text).lower()))
    refs = links.groupby("passage_id").apply(lambda g: list(dict.fromkeys(zip(g.section_ref, g.citation_raw))), include_groups=False).to_dict()
    for x in ex.values():
        probe = x["text"].lower()[:90]
        for pid, text in by_letter.get(x["record_id"], []):
            if probe and (probe in text or text[:90] in x["text"].lower()):
                secs = [{"sec": re.sub(r"^.*§\s*", "", s).strip(), "raw": raw} for s, raw in refs.get(pid, [])]
                x["cited"] = [c for c in secs if re.fullmatch(r"\d+\.\d+", c["sec"])]
                break


def run(docket: str) -> None:
    rule_file = REPO / "data" / "linking" / "rules" / f"{docket}.json"
    if not rule_file.exists():
        print(f"{docket}: no linking rule file, skipped")
        return
    info = json.loads((MODEL_DIR / "linker.json").read_text())
    st = Store(docket, DATA)
    ex = excerpts(st)
    citations(docket, ex)
    sections, wtexts, owner = windows(json.loads(rule_file.read_text()))
    model = embedder(info)
    W = np.asarray(list(model.embed(wtexts, batch_size=32)), dtype=np.float32)
    W /= np.linalg.norm(W, axis=1, keepdims=True) + 1e-12
    keys = list(ex)
    qs = [info["query_prefix"] + " ".join(ex[k]["text"].split()[: info.get("query_max_words", 300)]) for k in keys]
    Q = np.asarray(list(model.embed(qs, batch_size=32)), dtype=np.float32)
    Q /= np.linalg.norm(Q, axis=1, keepdims=True) + 1e-12
    cos = Q @ W.T
    own = np.array(owner)
    best = np.stack([cos[:, own == s].max(axis=1) for s in range(len(sections))], axis=1)
    for i, k in enumerate(keys):
        order = np.argsort(-best[i], kind="stable")
        ex[k]["top"] = [[sections[s], round(float(best[i, s]), 4)] for s in order[:TOP]]
        ex[k]["margin"] = round(float(best[i, order[0]] - best[i, order[1]]), 4)
        del ex[k]["text"]
    out = {"model": {k: info.get(k) for k in ("run", "commit", "base_model", "test_acc@1", "margin_cutoff")},
           "sections": len(sections), "excerpts": ex}  # fmt: skip
    (st.dir / "linker.json").write_text(json.dumps(out, separators=(",", ":")))
    print(f"{docket}: linked {len(ex)} excerpts over {len(sections)} sections, {sum(bool(x.get('cited')) for x in ex.values())} cite a section")


if __name__ == "__main__":
    for d in available(config.DATA_ROOT):
        run(d)
