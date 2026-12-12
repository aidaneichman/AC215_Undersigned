"""Passages the linker tied to a rule section, next to the ones that name the section.

Data functions, for this module's routes and for the item graph:

    available(docket)                      whether src/jobs/model_links.py has run for the rule
    section_counts(docket)                 per section: passages that name it, passages the model linked
    section_passages(docket, ref, kind)    one section's passages, each with how it was linked
    section_edges(docket, ref)             other sections linked to the passages of this one
    issue_edges(docket, passage_ids, home) sections the model linked to an issue's passages

A passage that names a section counts as named there, even when the model linked it too. Scores are the
linker's cosine similarity, not a probability.
"""

from __future__ import annotations

import json
import re
from collections.abc import Iterable
from functools import lru_cache

import pandas as pd
from fastapi import APIRouter, HTTPException

import platform_api

router = APIRouter()
KINDS = ("all", "named", "model")
_EMAIL = re.compile(r"\S+@\S+\.\w+")
_PHONE = re.compile(r"\(?\b\d{3}\)?[\s.\-]?\d{3}[\s.\-]\d{4}\b")


def _dir(docket: str):
    return platform_api._data_root() / "model_links" / docket


def available(docket: str) -> bool:
    return (_dir(docket) / "links.parquet").exists()


def label(ref: str) -> str:
    """'PART 141/§ 141.84' -> '§ 141.84'."""
    return "§ " + ref.split("§")[-1].strip()


@lru_cache(maxsize=4)
def summary(docket: str) -> dict:
    return json.loads((_dir(docket) / "summary.json").read_text())


@lru_cache(maxsize=4)
def links(docket: str) -> pd.DataFrame:
    """One row per passage and section, from either kind of link: passage_id, letter_id, section_ref,
    named, model, cites, score, gap, primary, close_call."""
    m = pd.read_parquet(_dir(docket) / "links.parquet").assign(model=True)
    c = pd.read_parquet(platform_api._data_root() / "passages" / docket / "links.parquet")
    c = c.dropna(subset=["section_ref"]).groupby(["passage_id", "letter_id", "section_ref"], as_index=False)
    c = c.agg(cites=("citation_raw", lambda s: sorted(set(s)))).assign(named=True)
    df = c.merge(m, on=["passage_id", "letter_id", "section_ref"], how="outer")
    for k in ("named", "model", "primary", "close_call"):
        df[k] = df[k].eq(True)
    return df


@lru_cache(maxsize=4)
def section_counts(docket: str) -> dict[str, dict]:
    out = {}
    for ref, g in links(docket).groupby("section_ref"):
        out[ref] = {"named": int(g.named.sum()), "model": int((~g.named).sum()), "passages": len(g),
                    "letters": int(g.letter_id.nunique()),
                    "also_about": int((g.model & ~g.named & ~g.primary).sum())}  # fmt: skip
    return out


def section_passages(docket: str, ref: str, kind: str = "all", offset: int = 0, limit: int = 20) -> dict:
    """Passages that name the section first, then the model's, best score first."""
    df = links(docket)
    rows = df[df.section_ref == ref]
    if kind != "all":
        rows = rows[rows.named] if kind == "named" else rows[~rows.named]
    rows = rows.sort_values(["named", "score", "passage_id"], ascending=[False, False, True]) if kind != "named" else rows.sort_values("passage_id")
    page = rows.iloc[offset : offset + limit]
    text = _text(docket)
    others = {k: g for k, g in df[df.passage_id.isin(page.passage_id) & (df.section_ref != ref)].groupby("passage_id")}
    return {"total": len(rows), "items": [_item(p, text, others.get(p.passage_id)) for p in page.itertuples()]}


@lru_cache(maxsize=2)
def _text(docket: str) -> dict[str, str]:
    p = pd.read_parquet(platform_api._data_root() / "passages" / docket / "passages.parquet", columns=["passage_id", "text"])
    return dict(zip(p.passage_id, p.text, strict=True))


def _item(p, text: dict[str, str], others: pd.DataFrame | None) -> dict:
    t = " ".join(str(text.get(p.passage_id, "")).split())
    t = _PHONE.sub("[phone]", _EMAIL.sub("[email]", t))
    also = []
    if others is not None:
        for o in others.sort_values(["named", "score"], ascending=False).itertuples():
            also.append({"ref": o.section_ref, "label": label(o.section_ref), "how": "named" if o.named else "model",
                         "score": _num(o.score)})  # fmt: skip
    return {
        "passage_id": p.passage_id, "letter_id": p.letter_id, "how": "named" if p.named else "model",
        "cites": list(p.cites) if p.named else [], "score": _num(p.score), "primary": bool(p.primary),
        "close_call": bool(p.close_call), "also": also, "text": t[:520] + ("…" if len(t) > 520 else ""),
        "url": f"https://www.regulations.gov/comment/{p.letter_id}",
    }  # fmt: skip


def _num(x) -> float | None:
    return None if pd.isna(x) else round(float(x), 2)


# ------------------------------------------------------------------ edges, for the item graph
def _edges(g: pd.DataFrame) -> list[dict]:
    out = [{"section_ref": ref, "label": label(ref), "how": "model", "score": round(float(x.score.mean()), 2),
            "passages": int(x.passage_id.nunique()), "letters": int(x.letter_id.nunique())}
           for ref, x in g.groupby("section_ref")]  # fmt: skip
    return sorted(out, key=lambda e: (-e["letters"], -e["score"], e["section_ref"]))


def section_edges(docket: str, ref: str) -> list[dict]:
    """Sections the model linked to passages that are also linked to `ref`, most letters first.
    `score` is the mean over those passages."""
    df = links(docket)
    here = set(df[df.section_ref == ref].passage_id)
    return _edges(df[df.passage_id.isin(here) & (df.section_ref != ref) & df.model & ~df.named])


def issue_edges(docket: str, passage_ids: Iterable[str], home: str | None = None) -> list[dict]:
    """Sections the model linked to an issue's passages, leaving out `home`, the section it is filed under."""
    df = links(docket)
    return _edges(df[df.passage_id.isin(set(passage_ids)) & (df.section_ref != home) & df.model & ~df.named])


# ------------------------------------------------------------------ routes
def _built(key: str) -> str:
    docket = platform_api._built_with(key, "sections")["docket"]
    if not available(docket):
        raise HTTPException(404, "The linker has not been run on every passage of this rule yet")
    return docket


def _known(docket: str, ref: str) -> None:
    if ref not in section_counts(docket):
        raise HTTPException(404, "No passage is linked to that section.")


@router.get("/api/rule/{key}/section-links")
def get_counts(key: str) -> dict:
    docket = _built(key)
    df = links(docket)
    return {"docket": docket, **{k: summary(docket)[k] for k in ("model", "margin", "floor", "held_out")},
            "passages": {"named": int(df[df.named].passage_id.nunique()), "any": int(df.passage_id.nunique())},
            "sections": [{"ref": r, "label": label(r), **c} for r, c in section_counts(docket).items()]}  # fmt: skip


@router.get("/api/rule/{key}/section-links/passages")
def get_passages(key: str, ref: str, kind: str = "all", offset: int = 0, limit: int = 20) -> dict:
    docket = _built(key)
    _known(docket, ref)
    if kind not in KINDS:
        raise HTTPException(422, f"kind is one of {', '.join(KINDS)}")
    offset = max(0, offset)
    return {"ref": ref, "kind": kind, "offset": offset,
            **section_passages(docket, ref, kind, offset, max(1, min(limit, 50)))}  # fmt: skip


@router.get("/api/rule/{key}/section-links/edges")
def get_edges(key: str, ref: str) -> dict:
    docket = _built(key)
    _known(docket, ref)
    return {"ref": ref, "edges": section_edges(docket, ref)}
