"""The agreement ceiling: two people label the same passages with every section each one concerns.

`sample` draws the passages and writes a page for the labelers to open. `score` compares the two label
files the page saves. The labelers read what the linker reads, the passage with its citations masked, so
their agreement bounds what a model can reach on that text. The page does not say which sections a passage
cites or what the linker answered.
"""

from __future__ import annotations

import html
import json
import random
import re
from pathlib import Path

import numpy as np

from linker import data as D
from linker import multilabel as M

# two or more sections cited, one section cited, none cited
CONTACT = re.compile(r"\S+@\S+\.\w+|\(?\b\d{3}[).\s-]{1,2}\d{3}[\s.-]\d{4}\b")
STRATA = {"two_or_more": 25, "one": 20, "none": 15}
MAX_PER_LETTER, MIN_WORDS, SEED = 4, 40, 2026


def draw(pools: dict[str, list], sizes: dict[str, int], seed: int = SEED) -> list:
    """`sizes[k]` passages from each pool, at most MAX_PER_LETTER from one letter, in shuffled order."""
    rng = random.Random(seed)
    used: dict[str, int] = {}
    out = []
    for name, size in sizes.items():
        pool = sorted(pools[name], key=lambda g: g.passage_id)
        rng.shuffle(pool)
        taken = 0
        for g in pool:
            if taken == size:
                break
            if used.get(g.letter, 0) >= MAX_PER_LETTER:
                continue
            used[g.letter] = used.get(g.letter, 0) + 1
            out.append(g)
            taken += 1
    rng.shuffle(out)
    return out


def pools(passages_dir: Path, linking: D.LinkingSet, docket: str) -> dict[str, list[M.GoldPassage]]:
    """Held-out passages by how many of the rule's sections they cite, without copies or very short ones."""
    import pandas as pd

    cited = [g for g in M.load_gold(passages_dir, linking, docket) if g.group != "train"]
    links = pd.read_parquet(passages_dir / "links.parquet", columns=["passage_id"])
    p = pd.read_parquet(passages_dir / "passages.parquet", columns=["passage_id", "letter_id", "text_masked"])
    train = {x["comment"] for x in linking.train if x["docket"] == docket}
    p = p[~p.passage_id.isin(links.passage_id) & ~p.letter_id.isin(train)]
    none = [M.GoldPassage(r.passage_id, r.letter_id, M.mask(r.text_masked), [], "") for r in p.itertuples()]
    out = {
        "two_or_more": [g for g in cited if len(g.gold) > 1],
        "one": [g for g in cited if len(g.gold) == 1],
        "none": none,
    }
    for k, gs in out.items():
        gs = [g for g in gs if len(g.text.split()) >= MIN_WORDS]
        copies = M.copies_of_training(gs, linking)
        out[k] = [g for g in gs if g.passage_id not in copies]
    return out


def section_cards(linking: D.LinkingSet, docket: str, words: int = 120) -> list[dict]:
    """Each section's number, heading and the start of its proposed text, in rule order."""
    raw = json.loads((linking.root / "rules" / f"{docket}.json").read_text())
    out = []
    for s in raw["sections"]:
        text = " ".join(c["text"] for c in raw["chunks"] if c["section"] == s["section"]).split()
        tail = " ..." if len(text) > words else ""
        out.append({"section": s["section"], "heading": s["heading"], "text": " ".join(text[:words]) + tail})
    return out


def write_page(template: Path, out: Path, sample_id: str, passages: list, sections: list[dict]) -> None:
    read = lambda t: CONTACT.sub("[contact]", html.unescape(t))  # noqa: E731
    payload = {
        "sample": sample_id,
        "sections": sections,
        "passages": [{"id": g.passage_id, "text": read(g.text)} for g in passages],
    }
    blob = json.dumps(payload, ensure_ascii=False).replace("</", "<\\/")
    out.write_text(template.read_text().replace("/*DATA*/null", blob, 1))


# ------------------------------------------------------------------ scoring
def pair_scores(a: set[str], b: set[str]) -> dict:
    """Two people's answers to one passage. Both saying "no section" is full agreement."""
    if not a and not b:
        return {"f1": 1.0, "jaccard": 1.0, "exact": 1.0}
    both = len(a & b)
    return {"f1": 2 * both / (len(a) + len(b)), "jaccard": both / len(a | b), "exact": float(a == b)}


def kappa(x: np.ndarray, y: np.ndarray) -> float | None:
    """Cohen's kappa over yes/no decisions. None when chance agreement is already 1."""
    po = float((x == y).mean())
    pe = float(x.mean() * y.mean() + (1 - x.mean()) * (1 - y.mean()))
    return None if pe >= 1 else round((po - pe) / (1 - pe), 3)


def mean_ci(v: list[float], letters: list[str]) -> list[float]:
    return M.paired_diff(v, [0.0] * len(v), letters)


def read_labels(path: Path, sections: list[str]) -> tuple[str, str, dict[str, set[str]]]:
    """(labeler, sample id, passage_id -> sections). A passage with no answer is left out."""
    d = json.loads(path.read_text())
    out = {}
    for pid, a in d["labels"].items():
        picked = set(a.get("sections", []))
        if bad := picked - set(sections):
            raise ValueError(f"{path.name}: unknown section {sorted(bad)} on {pid}")
        if picked and a.get("none"):
            raise ValueError(f"{path.name}: {pid} has both sections and 'none of these'")
        if picked or a.get("none"):
            out[pid] = picked
    return d["labeler"], d["sample"], out


def compare(
    a: dict[str, set[str]],
    b: dict[str, set[str]],
    cited: dict[str, set[str]],
    letters: dict[str, str],
    sections: list[str],
    readout: dict[str, set[str]] | None = None,
) -> dict:
    """Agreement between two labelers, and what their labels say about the citations and the linker."""
    ids = sorted(set(a) & set(b) & set(cited))
    if not ids:
        raise ValueError("No passage was labeled by both people.")
    who = [letters[i] for i in ids]
    rows = [pair_scores(a[i], b[i]) for i in ids]
    grid = lambda m: np.array([[s in m[i] for s in sections] for i in ids]).ravel()  # noqa: E731
    out = {
        "passages": len(ids),
        "letters": len(set(who)),
        "agreement": {k: mean_ci([r[k] for r in rows], who) for k in ("f1", "jaccard", "exact")},
        "kappa_passage_by_section": kappa(grid(a), grid(b)),
        "sections_per_passage": [round(float(np.mean([len(m[i]) for i in ids])), 2) for m in (a, b)],
    }
    has = [i for i in ids if cited[i]]
    if has:
        hl = [letters[i] for i in has]
        extra = lambda m: mean_ci([float(bool(m(i) - cited[i])) for i in has], hl)  # noqa: E731
        out["concerns_a_section_it_does_not_cite"] = {
            "cited_passages": len(has),
            "first": extra(lambda i: a[i]),
            "second": extra(lambda i: b[i]),
            "both_name_the_same_one": extra(lambda i: a[i] & b[i]),
        }
        out["cited_sections_the_labeler_marked"] = [
            round(float(np.mean([len(m[i] & cited[i]) / len(cited[i]) for i in has])), 3) for m in (a, b)
        ]
    none = [i for i in ids if not cited[i]]
    if none:
        out["no_citation"] = {
            "passages": len(none),
            "no_section_by_both": round(float(np.mean([not a[i] and not b[i] for i in none])), 3),
        }
    if readout:
        out["linker_readout_f1"] = [
            mean_ci([pair_scores(readout[i], m[i])["f1"] for i in ids], who) for m in (a, b)
        ]
    return out


def score_files(
    files: list[Path],
    sample: Path,
    passages_dir: Path,
    linking: D.LinkingSet,
    docket: str,
    scores: Path | None = None,
    margin: float = 0.03,
) -> dict:
    """Check the two files are for the committed sample, and compare them."""
    sections = linking.rules[docket].sections
    want = json.loads(sample.read_text())
    (name_a, id_a, a), (name_b, id_b, b) = (read_labels(f, sections) for f in files)
    if {id_a, id_b} != {want["sample"]}:
        raise ValueError(f"The label files are for {id_a} and {id_b}, not {want['sample']}.")
    if name_a.lower() == name_b.lower():
        raise ValueError("Both files have the same name on them. Two people have to label.")
    ids = want["passages"]
    cited = {g.passage_id: set(g.gold) for g in M.load_gold(passages_dir, linking, docket)}
    readout = None
    if scores:
        z = np.load(scores)
        cols, at = z["sections"].tolist(), {x: i for i, x in enumerate(z["passage_id"].tolist())}
        readout = {i: {cols[j] for j in M.predicted(z["linker"][at[i]], margin)} for i in ids}
    letters = {i: i.rsplit(":", 1)[0] for i in ids}
    res = compare(a, b, {i: cited.get(i, set()) for i in ids}, letters, sections, readout)
    return {
        "sample": want["sample"],
        "sample_size": len(ids),
        "labeled": {"first": len(a), "second": len(b)},
        **res,
    }
