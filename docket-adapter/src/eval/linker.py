"""Run the promoted section linker (a local ONNX file) on passages. No hosted model, no download.

The rule windows it was trained and served with are in data/linking/, which is only in the team
bucket. They are rebuilt here from the rule text on disk: one chunk per paragraph of a numbered
section, with the section's title as heading. `calibrate` measures how close that is, by scoring our
own passages again and comparing with the committed links.
"""

from __future__ import annotations

import json
import re
from pathlib import Path

import numpy as np
import pandas as pd

from paths import DATA, borrow

MODEL = DATA / "serving" / "linker"
MASK = re.compile(r"\[citation removed\]", re.IGNORECASE)
SECTION = re.compile(r"^§\s*(\d{1,4}\.\d{1,5})$")
TITLE = re.compile(r"^Sec\.\s+[\d.]+[a-z]?\s+")


def rule_from_text(docket: str, document: str, rule_dir: Path) -> dict:
    """The linking file's shape ({"chunks": [...]}) from a Federal Register document on disk."""
    load = borrow("rule-passages", "rule_passages.collect").load_documents
    parse = borrow("rule-passages", "rule_passages.chunking").parse_paragraphs
    doc = next(d for d in load(docket, rule_dir) if d.document_number == document)
    chunks = []
    for p in parse(doc.raw_text):
        m = SECTION.match(p.path[-1].ref) if p.path else None
        if m:
            title = TITLE.sub("", p.path[-1].title).rstrip(".")
            chunks.append({"section": m.group(1), "heading": title, "text": p.text})
    return {"chunks": chunks}


def rule_from_diff(rule_diff: Path) -> dict:
    """The same shape from response-index's proposed-vs-final table: the proposed paragraphs."""
    d = pd.read_parquet(rule_diff)
    d = d[d.proposed.notna()]
    return {
        "chunks": [
            {"section": r.section, "heading": str(r.title or "").rstrip("."), "text": r.proposed}
            for r in d.itertuples()
        ]
    }


class Linker:
    def __init__(self, rule: dict, model_dir: Path = MODEL):
        served = borrow("outcome-graph", "jobs.link_excerpts")
        served.MODEL_DIR = model_dir
        self.info = json.loads((model_dir / "linker.json").read_text())
        self.model = served.embedder(self.info)
        self.sections, windows, self.owner = served.windows(rule)
        self.windows = self._embed(windows)

    def _embed(self, texts: list[str]) -> np.ndarray:
        v = np.asarray(list(self.model.embed(texts, batch_size=16)), dtype=np.float32)
        return v / (np.linalg.norm(v, axis=1, keepdims=True) + 1e-12)

    def scores(self, texts: list[str]) -> np.ndarray:
        """texts x sections: each section's best window, as linker-train scores it."""
        cap = self.info.get("query_max_words", 300)
        queries = [
            self.info["query_prefix"] + " ".join(MASK.sub(" ", t).split()[:cap]) for t in texts
        ]
        cos = self._embed(queries) @ self.windows.T
        own = np.asarray(self.owner)
        return np.stack([cos[:, own == s].max(axis=1) for s in range(len(self.sections))], axis=1)

    def ranked(self, texts: list[str]) -> list[list[str]]:
        """Every section, best first, for each text."""
        order = np.argsort(-self.scores(texts), axis=1, kind="stable")
        return [[self.sections[j] for j in row] for row in order]


def number(section_ref: str) -> str:
    """'PART 141/§ 141.84' -> '141.84'."""
    return section_ref.split("§")[-1].strip()


def calibrate(linker: Linker, passages: pd.DataFrame, links: pd.DataFrame, n: int = 1000) -> dict:
    """Share of our committed first links the rebuilt windows give again."""
    first = links[links["primary"]].merge(passages[["passage_id", "text_masked"]], on="passage_id")
    first = first.sample(min(n, len(first)), random_state=0)
    top = [r[0] for r in linker.ranked(first.text_masked.tolist())]
    same = [a == number(b) for a, b in zip(top, first.section_ref, strict=True)]
    return {"passages": len(first), "same_first_section": round(float(np.mean(same)), 4)}
