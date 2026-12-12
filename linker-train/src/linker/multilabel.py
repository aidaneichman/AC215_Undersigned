"""Multi-label read-out from the served linker, and its evaluation on passages that cite several sections.

The model and its top-1 are unchanged. From the same section scores, the read-out returns the top section
as the primary and every other section whose score is within `margin` of the top score as "also about".

The gold set is every lead and copper passage that cites two or more of the rule's sections (passage-stage's
citation links), with citations masked as passage-stage masks them. Only letters the model never trained on
are scored: the frozen set's test letters and letters the frozen set never drew. The margin is chosen on one
half of those letters and scored on the other half, both ways, as `combine.py` does for its weights.
"""

from __future__ import annotations

import json
import math
import random
import re
from collections import Counter
from dataclasses import dataclass
from pathlib import Path

import numpy as np

from linker import data as D
from linker.metrics import _by_comment, _resample_counts

CITATION_MASK = re.compile(r"\[citation removed\]", re.I)
MARGINS = tuple(round(0.0025 * i, 4) for i in range(61))  # 0 to 0.15
RRF_K = 60


# ------------------------------------------------------------------ the read-out
def read_out(scores: np.ndarray, sections: list[str], margin: float, cap: int | None = None) -> dict:
    """Primary section, and the others within `margin` of the top score (at most `cap` in all)."""
    order = np.argsort(-scores, kind="stable")
    top = float(scores[order[0]])
    also = []
    for j in order[1:]:
        gap = top - float(scores[j])
        if gap > margin + 1e-9 or (cap is not None and 1 + len(also) >= cap):
            break
        also.append({"section": sections[j], "score": round(float(scores[j]), 4), "gap": round(gap, 4)})
    return {"primary": sections[order[0]], "score": round(top, 4), "also": also}


def predicted(scores: np.ndarray, margin: float, cap: int | None = None) -> list[int]:
    """Column indices the read-out returns, best first."""
    order = np.argsort(-scores, kind="stable")
    top = scores[order[0]]
    keep = [int(j) for j in order if top - scores[j] <= margin + 1e-9]
    return keep[:cap] if cap else keep


def top_n(scores: np.ndarray, n: int) -> list[int]:
    return [int(j) for j in np.argsort(-scores, kind="stable")[:n]]


# ------------------------------------------------------------------ set metrics
def set_scores(pred: list[str] | set[str], gold: list[str] | set[str]) -> dict:
    p, g = set(pred), set(gold)
    hit = len(p & g)
    prec = hit / len(p) if p else 0.0
    rec = hit / len(g) if g else 0.0
    f1 = 2 * prec * rec / (prec + rec) if prec + rec else 0.0
    return {"precision": prec, "recall": rec, "f1": f1, "exact": float(p == g), "n_pred": float(len(p))}


def summarize(rows: list[dict], letters: list[str], draws: int = 2000, seed: int = 0) -> dict:
    """Mean of each per-passage score, with a 95% interval from resampling whole letters."""
    names, groups = _by_comment(letters)
    w = _resample_counts(groups, len(names), draws, seed)
    out: dict = {"n": len(rows), "letters": len(names)}
    for k in ("precision", "recall", "f1", "exact", "n_pred"):
        v = np.array([r[k] for r in rows], dtype=float)
        boot = (w @ v) / w.sum(axis=1)
        lo, hi = np.percentile(boot, [2.5, 97.5])
        nd = 2 if k == "n_pred" else 3
        out[k] = [round(float(v.mean()), nd), round(float(lo), nd), round(float(hi), nd)]
    return out


def paired_diff(a: list[float], b: list[float], letters: list[str], draws: int = 2000, seed: int = 0) -> list:
    """Mean of a minus b, same passages, with a 95% interval from resampling letters."""
    d = np.asarray(a, float) - np.asarray(b, float)
    names, groups = _by_comment(letters)
    w = _resample_counts(groups, len(names), draws, seed)
    boot = (w @ d) / w.sum(axis=1)
    lo, hi = np.percentile(boot, [2.5, 97.5])
    return [round(float(d.mean()), 3), round(float(lo), 3), round(float(hi), 3)]


def choose_margin(score_rows: list[np.ndarray], golds: list[set[int]], margins=MARGINS) -> float:
    """The margin with the best mean F1 on these passages; the smaller margin wins a tie."""
    best, best_f1 = margins[0], -1.0
    for m in margins:
        f1 = np.mean([set_scores(predicted(s, m), g)["f1"] for s, g in zip(score_rows, golds, strict=True)])
        if f1 > best_f1 + 1e-12:
            best, best_f1 = m, f1
    return best


def halves(letters: list[str], seed: int) -> tuple[set[str], set[str]]:
    names = sorted(set(letters))
    random.Random(seed).shuffle(names)
    cut = len(names) // 2
    return set(names[:cut]), set(names[cut:])


# ------------------------------------------------------------------ hybrid search, as the linking test ran it
TOKEN = re.compile(r"[a-z0-9]+(?:'[a-z]+)?")
STOPWORDS = frozenset(
    """a about above after again all also an and any are as at be because been before being
    below between both but by can could did do does doing down during each few for from further
    had has have having he her here hers him his how i if in into is it its itself just me more
    most my no nor not of off on once only or other our out over own same she should so some such
    than that the their them then there these they this those through to too under until up very
    was we were what when where which while who whom why will with would you your""".split()
)


def _stem(w: str) -> str:
    if len(w) > 4 and w.endswith("ies"):
        return w[:-3] + "y"
    if len(w) > 4 and w.endswith(("ches", "shes", "sses", "xes", "zes")):
        return w[:-2]
    if len(w) > 3 and w.endswith("s") and not w.endswith(("ss", "us", "is")):
        return w[:-1]
    return w


def tokenize(text: str) -> list[str]:
    """rule-passages' BM25 tokens (rule_passages/bm25.py): lowercase, no stopwords, crude singular."""
    return [_stem(t) for t in TOKEN.findall(text.lower()) if t not in STOPWORDS]


class BM25:
    """Okapi BM25 with Lucene's non-negative idf, k1=1.5, b=0.75, as rule-passages' index."""

    def __init__(self, docs: list[str], k1: float = 1.5, b: float = 0.75):
        self.k1, self.b = k1, b
        self.tf = [Counter(tokenize(d)) for d in docs]
        self.len = np.array([sum(t.values()) for t in self.tf], float)
        self.avg = float(self.len.mean()) if len(docs) else 0.0
        df: Counter = Counter()
        for t in self.tf:
            df.update(t.keys())
        n = len(docs)
        self.idf = {w: math.log(1 + (n - c + 0.5) / (c + 0.5)) for w, c in df.items()}

    def scores(self, query: str) -> np.ndarray:
        out = np.zeros(len(self.tf))
        norm = self.k1 * (1 - self.b + self.b * self.len / (self.avg or 1))
        for w in set(tokenize(query)):
            if w not in self.idf:
                continue
            f = np.array([t.get(w, 0) for t in self.tf], float)
            out += self.idf[w] * f * (self.k1 + 1) / (f + norm)
        return out


def rank_positions(scores: np.ndarray) -> np.ndarray:
    """1-based rank of every column, ties broken by column order."""
    order = np.argsort(-scores, kind="stable")
    r = np.empty(len(scores), int)
    r[order] = np.arange(1, len(scores) + 1)
    return r


def rrf(*score_rows: np.ndarray, k: int = RRF_K) -> np.ndarray:
    """Reciprocal rank fusion of several score vectors over the same sections."""
    return sum(1.0 / (k + rank_positions(s)) for s in score_rows)


def section_max(window_scores: np.ndarray, rule: D.Rule) -> np.ndarray:
    ws = np.asarray(rule.window_section)
    return np.array([window_scores[ws == s].max() for s in range(len(rule.sections))])


# ------------------------------------------------------------------ the served ONNX model, without fastembed
class OnnxEncoder:
    """The exported linker (model.onnx + tokenizer.json): CLS pooling, normalized, as fastembed serves it.

    Has the slice of SentenceTransformer.encode that encoder.SectionScorer calls."""

    def __init__(self, model_dir: str | Path, max_length: int | None = None):
        import onnxruntime as ort
        from tokenizers import Tokenizer

        model_dir = Path(model_dir)
        self.info = json.loads((model_dir / "linker.json").read_text())
        self.tok = Tokenizer.from_file(str(model_dir / "tokenizer.json"))
        self.tok.enable_truncation(max_length or self.info.get("max_length", 384))
        self.tok.enable_padding()
        opts = ort.SessionOptions()
        opts.log_severity_level = 3
        self.sess = ort.InferenceSession(str(model_dir / "model.onnx"), opts, providers=["CPUExecutionProvider"])
        self.inputs = {i.name for i in self.sess.get_inputs()}

    def encode(self, texts, batch_size: int = 32, normalize_embeddings: bool = True, convert_to_numpy=True):
        out = []
        for i in range(0, len(texts), batch_size):
            enc = self.tok.encode_batch(list(texts[i : i + batch_size]))
            feed = {
                "input_ids": np.array([e.ids for e in enc], np.int64),
                "attention_mask": np.array([e.attention_mask for e in enc], np.int64),
                "token_type_ids": np.array([e.type_ids for e in enc], np.int64),
            }
            hidden = self.sess.run(None, {k: v for k, v in feed.items() if k in self.inputs})[0]
            v = hidden[:, 0]
            if normalize_embeddings:
                v = v / (np.linalg.norm(v, axis=1, keepdims=True) + 1e-12)
            out.append(v.astype(np.float32))
        return np.concatenate(out) if out else np.zeros((0, self.info.get("dim", 384)), np.float32)


# ------------------------------------------------------------------ the gold set
@dataclass
class GoldPassage:
    passage_id: str
    letter: str
    text: str  # citations masked
    gold: list[str]  # rule sections the passage cites
    group: str  # "train" (the model saw this letter), "test" (frozen test letter) or "unseen"


def section_of(ref: str) -> str:
    """'PART 141/§ 141.84' -> '141.84'."""
    return ref.split("/")[-1].replace("§", "").strip()


def mask(text: str) -> str:
    return " ".join(CITATION_MASK.sub(" ", text).split())


def shingles(text: str, n: int = 8) -> set[str]:
    w = re.findall(r"[a-z0-9]+", text.lower())
    return {" ".join(w[i : i + n]) for i in range(max(1, len(w) - n + 1))}


def load_gold(passages_dir: Path, linking: D.LinkingSet, docket: str, min_sections: int = 1) -> list[GoldPassage]:
    """Citing passages of one docket with every rule section they cite."""
    import pandas as pd

    p = pd.read_parquet(passages_dir / "passages.parquet", columns=["passage_id", "letter_id", "text_masked"])
    links = pd.read_parquet(passages_dir / "links.parquet").dropna(subset=["section_ref"])
    rule = linking.rules[docket]
    cited = links.groupby("passage_id").section_ref.apply(lambda s: sorted({section_of(r) for r in s}))
    train_letters = {x["comment"] for x in linking.train if x["docket"] == docket}
    test_letters = {x["comment"] for x in linking.test if x["docket"] == docket}
    out = []
    for r in p[p.passage_id.isin(cited.index)].itertuples():
        gold = [s for s in cited[r.passage_id] if s in rule.sections]
        if len(gold) < min_sections:
            continue
        group = "train" if r.letter_id in train_letters else "test" if r.letter_id in test_letters else "unseen"
        out.append(GoldPassage(r.passage_id, r.letter_id, mask(r.text_masked), gold, group))
    return out


def copies_of_training(gold: list[GoldPassage], linking: D.LinkingSet, overlap: float = 0.5) -> set[str]:
    """Held-out passages whose 8-word shingles mostly appear in training passages (form-letter copies)."""
    seen: set[str] = set()
    for x in linking.train:
        seen |= shingles(D.clean(x["masked"]))
    out = set()
    for g in gold:
        s = shingles(g.text)
        if s and len(s & seen) / len(s) > overlap:
            out.add(g.passage_id)
    return out


# ------------------------------------------------------------------ evaluation
def evaluate(
    gold: list[GoldPassage],
    linker_scores: np.ndarray,
    hybrid_scores: np.ndarray,
    sections: list[str],
    seeds: tuple[int, ...] = (0, 1, 2, 3, 4),
) -> dict:
    """Read-out against hybrid search with the same number of guesses, margin cross-fitted by letter."""
    golds = [{sections.index(s) for s in g.gold} for g in gold]
    letters = [g.letter for g in gold]
    names = lambda idx: [sections[j] for j in idx]  # noqa: E731

    def score(idx_lists):
        return [set_scores(names(i), g.gold) for i, g in zip(idx_lists, gold, strict=True)]

    # Margin chosen on one half of the letters, applied to the other half, both ways; seed 0 is the
    # reported split, the others show how much the choice moves.
    splits = []
    for seed in seeds:
        a, b = halves(letters, seed)
        margin_for = {}
        for fit_on, apply_to in ((a, b), (b, a)):
            idx = [i for i, x in enumerate(letters) if x in fit_on]
            m = choose_margin([linker_scores[i] for i in idx], [golds[i] for i in idx])
            for x in apply_to:
                margin_for[x] = m
        f1 = np.mean([set_scores(names(predicted(linker_scores[i], margin_for[x])), gold[i].gold)["f1"]
                      for i, x in enumerate(letters)])  # fmt: skip
        splits.append({"seed": seed, "margins": sorted(set(margin_for.values())), "mean_f1": round(float(f1), 3),
                       "margin_for": margin_for})  # fmt: skip
    margin_for = splits[0]["margin_for"]
    read = [predicted(linker_scores[i], margin_for[x]) for i, x in enumerate(letters)]
    counts = [len(r) for r in read]

    methods = {
        "linker_top1": [top_n(s, 1) for s in linker_scores],
        "linker_readout": read,
        "hybrid_same_count": [top_n(h, n) for h, n in zip(hybrid_scores, counts, strict=True)],
        "hybrid_top1": [top_n(h, 1) for h in hybrid_scores],
        "linker_top2": [top_n(s, 2) for s in linker_scores],
        "hybrid_top2": [top_n(h, 2) for h in hybrid_scores],
        "linker_oracle_count": [top_n(s, len(g)) for s, g in zip(linker_scores, golds, strict=True)],
        "hybrid_oracle_count": [top_n(h, len(g)) for h, g in zip(hybrid_scores, golds, strict=True)],
    }
    rows = {m: score(v) for m, v in methods.items()}
    out = {
        "methods": {m: summarize(r, letters) for m, r in rows.items()},
        "readout_minus_hybrid": {
            k: paired_diff([r[k] for r in rows["linker_readout"]], [r[k] for r in rows["hybrid_same_count"]], letters)
            for k in ("precision", "recall", "f1", "exact")
        },
        "readout_minus_top1": {
            k: paired_diff([r[k] for r in rows["linker_readout"]], [r[k] for r in rows["linker_top1"]], letters)
            for k in ("precision", "recall", "f1", "exact")
        },
        "margin_splits": [{k: v for k, v in s.items() if k != "margin_for"} for s in splits],
        "sections_predicted": dict(sorted(Counter(counts).items())),
        "gold_sections": dict(sorted(Counter(len(g) for g in golds).items())),
    }
    out["_predictions"] = [
        {"passage_id": g.passage_id, "letter": g.letter, "group": g.group, "gold": g.gold,
         "margin": margin_for[g.letter], "readout": names(read[i]),
         "readout_gaps": [round(float(linker_scores[i].max() - linker_scores[i][j]), 4) for j in read[i]],
         "hybrid_same_count": names(methods["hybrid_same_count"][i]),
         "linker_top5": names(top_n(linker_scores[i], 5)), "hybrid_top5": names(top_n(hybrid_scores[i], 5))}
        for i, g in enumerate(gold)
    ]  # fmt: skip
    return out


def apply_margin(gold: list[GoldPassage], linker_scores: np.ndarray, sections: list[str], margin: float) -> dict:
    """A fixed margin on another set of passages (single-section ones), for what it costs there."""
    rows = [set_scores([sections[j] for j in predicted(s, margin)], g.gold) for s, g in zip(linker_scores, gold, strict=True)]
    return summarize(rows, [g.letter for g in gold])
