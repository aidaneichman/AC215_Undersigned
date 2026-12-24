"""Undersigned as a platform: the parts organized around a person's own work rather than a rule.

Watchlist, my comments (draft -> submitted -> what the agency did with each ask), the team
workspace (shared watchlist, section assignments, memo), organization claims, the rules catalog
with rule requests, the admin queue that walks a request through the pipeline, and the per-rule
Sections and Campaigns tabs read from the passage linker and the campaign builder.

Storage follows teams.py: one Postgres table when accounts are on, a dict in memory otherwise.
Identity is teams.who(): a signed-in user, or in local dev (DEV_TEAMS=1) the X-Dev-User header.
Without a database and with DEV_TEAMS=1 the memory store starts with a DEMO team so every page has
something on it. Every seeded row carries "demo": True and the pages tag it.
"""

from __future__ import annotations

import csv
import io
import itertools
import json
import math
import os
import re
import secrets
import threading
from collections import Counter
from datetime import UTC, date, datetime, timedelta
from functools import lru_cache
from pathlib import Path

import pandas as pd
from fastapi import APIRouter, HTTPException, Request
from fastapi.responses import Response
from pydantic import BaseModel

import catalog_search
import config
import db
import federal_register
import hub
import letter_sources
import request_queue
import teams
from store import ROOT, available

router = APIRouter()
HERE = Path(__file__).resolve().parent
SEEDED = not db.enabled() and teams.DEV  # the demo team only exists in local dev without a database
DEV_ADMINS = {n.strip().lower() for n in os.environ.get("DEV_ADMINS", "aidan").split(",") if n.strip()}
PIPELINE = ["waiting", "collect", "split", "link", "ready"]  # a request's states, in order; plus "rejected" and "failed"
PIPE_LABEL = {"waiting": "Waiting for approval", "collect": "Collecting comments", "split": "Splitting into passages",
              "link": "Linking passages to sections", "ready": "Ready", "rejected": "Rejected",
              "failed": "Couldn't build"}  # fmt: skip


def _pipe_label(q: dict) -> str:
    """The state in words. A built map waits in "link" until the site serves it (publish.py)."""
    return request_queue.BUILT_LABEL if request_queue.is_built(q) else PIPE_LABEL[q["state"]]


SCHEMA = """
CREATE TABLE IF NOT EXISTS platform_items (
    kind text NOT NULL, id text NOT NULL, owner text, team_id text,
    data jsonb NOT NULL DEFAULT '{}'::jsonb,
    created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (kind, id));
CREATE INDEX IF NOT EXISTS platform_items_owner ON platform_items (kind, owner);
CREATE INDEX IF NOT EXISTS platform_items_team ON platform_items (kind, team_id);
"""


def migrate() -> None:
    if db.enabled():
        with db.pool().connection() as c:
            c.execute(SCHEMA)


# ------------------------------------------------------------------ storage: memory (dev) or Postgres
# kinds: watch, comment, claim, assign, memo, request
_L = threading.Lock()
_M: dict[str, dict[str, dict]] = {}
_now = lambda: datetime.now(UTC).isoformat()


def _flat(r: dict) -> dict:
    iso = lambda v: v.isoformat() if hasattr(v, "isoformat") else v
    return {**(r["data"] or {}), "id": r["id"], "owner": r.get("owner"), "team_id": r.get("team_id"),
            "created_at": iso(r.get("created_at")), "updated_at": iso(r.get("updated_at"))}  # fmt: skip


def _put(kind: str, id_: str, data: dict, owner: str | None = None, team: str | None = None) -> dict:
    if db.enabled():
        r = db.one("""INSERT INTO platform_items (kind, id, owner, team_id, data) VALUES (%s,%s,%s,%s,%s)
                      ON CONFLICT (kind, id) DO UPDATE SET data = EXCLUDED.data, updated_at = now(),
                        owner = COALESCE(EXCLUDED.owner, platform_items.owner),
                        team_id = COALESCE(EXCLUDED.team_id, platform_items.team_id)
                      RETURNING *""", kind, id_, owner, team, db.J(data))  # fmt: skip
        return _flat(r)
    with _L:
        old = _M.setdefault(kind, {}).get(id_)
        r = {"id": id_, "owner": owner or (old or {}).get("owner"), "team_id": team or (old or {}).get("team_id"),
             "data": data, "created_at": (old or {}).get("created_at") or _now(), "updated_at": _now()}  # fmt: skip
        _M[kind][id_] = r
        return _flat(r)


def _get(kind: str, id_: str) -> dict | None:
    if db.enabled():
        r = db.one("SELECT * FROM platform_items WHERE kind = %s AND id = %s", kind, id_)
    else:
        with _L:
            r = _M.get(kind, {}).get(id_)
    return _flat(r) if r else None


def _all(kind: str, owner: str | None = None, team: str | None = None) -> list[dict]:
    if db.enabled():
        rows = db.q("""SELECT * FROM platform_items WHERE kind = %s AND (%s::text IS NULL OR owner = %s)
                       AND (%s::text IS NULL OR team_id = %s) ORDER BY created_at""", kind, owner, owner, team, team)  # fmt: skip
    else:
        with _L:
            rows = [r for r in _M.get(kind, {}).values()
                    if (owner is None or r["owner"] == owner) and (team is None or r["team_id"] == team)]  # fmt: skip
    return [_flat(r) for r in rows]


def _del(kind: str, id_: str) -> None:
    if db.enabled():
        db.q("DELETE FROM platform_items WHERE kind = %s AND id = %s RETURNING 1", kind, id_)
    else:
        with _L:
            _M.get(kind, {}).pop(id_, None)


# ------------------------------------------------------------------ who is asking
def _who(request: Request) -> dict | None:
    try:
        return teams.who(request)
    except HTTPException:
        return None


def _need(request: Request) -> dict:
    return teams.who(request)  # 401 when signed out


def _is_admin(u: dict | None) -> bool:
    if not u:
        return False
    if (u.get("email") or "").lower() in hub.ADMINS:
        return True
    return teams.DEV and str(u["id"]).startswith("dev:") and u["name"].strip().lower() in DEV_ADMINS


def _team(u: dict) -> dict | None:
    t = teams._team_of(u["id"])
    return {"id": str(t["id"]), "name": t["name"], "org": t.get("org"), "role": t.get("role")} if t else None


def _claim(u: dict, team: dict | None) -> dict | None:
    c = (team and _get("claim", f"team:{team['id']}")) or _get("claim", f"user:{u['id']}")
    if not c:
        return None
    o = hub.org_index()["orgs"].get(c["slug"])
    return o and {"slug": c["slug"], "name": o["name"], "by": c.get("by"), "scope": "team" if c["id"].startswith("team:") else "you",
                  "demo": bool(c.get("demo"))}  # fmt: skip


@router.get("/api/platform/me")
def platform_me(request: Request) -> dict:
    """Never 401s: the header and every page ask this first."""
    u = _who(request)
    if not u:
        return {"me": None, "dev": teams.DEV, "seeded": SEEDED}
    team = _team(u)
    return {"me": u, "admin": _is_admin(u), "team": team, "claim": _claim(u, team), "dev": teams.DEV, "seeded": SEEDED,
            "requests": {"open": len(_open_requests(u)), "max": MAX_OPEN_REQUESTS}}  # fmt: skip


# ------------------------------------------------------------------ the rules catalog
def _fr_snapshot() -> dict:
    """Federal Register rows saved by hand for running without a database (see demo/fr_catalog.json).
    With a database the watcher's `rules` table is the source instead."""
    p = HERE / "demo" / "fr_catalog.json"
    return _load_json(str(p), p.stat().st_mtime) if p.exists() else {"rules": [], "built": {}, "fetched_on": None}


@lru_cache(maxsize=8)
def _load_json(path: str, _mtime: float) -> dict:
    return json.loads(Path(path).read_text())


def _data_root() -> Path:
    return config.DATA_ROOT or ROOT / "data" / "derived"


def _has(docket: str, sub: str, name: str) -> bool:
    return (_data_root() / sub / docket / name).exists()


def _changes_built() -> set[str]:
    """Rules the Changes page has a bundle for (web/src/rewrite-data.json)."""
    p = HERE.parent / "web" / "src" / "rewrite-data.json"
    try:
        return set(_load_json(str(p), p.stat().st_mtime)["rules"])
    except Exception:  # noqa: BLE001
        return {"LCRI", "PFAS"}


_SKIP_DOC = re.compile(r"public meeting|information collection|correction|delay of effective|withdrawal", re.IGNORECASE)


def _built_dates(docket: str) -> dict:
    """Proposal, comment deadline and final rule dates for a built rule, from its Federal Register documents."""
    docs = _fr_snapshot().get("built", {}).get(docket, [])
    main = [d for d in docs if not _SKIP_DOC.search((d.get("title") or "") + " " + (d.get("action") or ""))]
    props = [d for d in main if d["type"] == "Proposed Rule"]
    finals = [d for d in main if d["type"] == "Rule"]
    first = props[0] if props else None
    out = {"proposed_on": first and first["publication_date"], "final_on": finals[0]["publication_date"] if finals else None,
           "comments_close": max((d["comments_close_on"] for d in props if d.get("comments_close_on")), default=None),
           "fr_url": (finals or props or [{}])[0].get("html_url"), "fr_cite": (first or {}).get("citation"),
           "abstract": (finals or props or [{}])[0].get("abstract"), "documents": docs}  # fmt: skip
    return out


def _requests() -> dict[str, dict]:
    return {r["id"]: r for r in _all("request")}


def _changed(docket: str) -> int:
    """Asks whose rule text changed as asked (provenance.text_state), not the graph's raw count."""
    import asks_api

    return asks_api._index(docket)["changed"]


def catalog(u: dict | None = None) -> list[dict]:
    today = date.today()
    reqs = _requests()
    changes = _changes_built()
    table = db.rules() if db.enabled() else []
    listed_by = {r["docket"]: r.get("source") or "federal_register" for r in table}
    rows = []
    for docket, m in available(config.DATA_ROOT).items():
        d = _built_dates(docket)
        rows.append({"docket": docket, "short": m.get("short"), "key": m.get("short") or docket, "title": m.get("title"),
                     "agency": "EPA", "status": "ready", "stage": "final", "proposed": m.get("proposed"), "final": m.get("final"),
                     "proposed_on": d["proposed_on"], "final_on": d["final_on"], "comments_close": d["comments_close"],
                     "fr_url": d["fr_url"], "fr_cite": d["fr_cite"], "abstract": d["abstract"], "asks": m.get("asks"),
                     "changed": _changed(docket), "comments": m.get("comments"), "verdicts": m.get("verdicts"),
                     "source": listed_by.get(docket, "federal_register"),
                     "has": {"raised": _has(docket, "analysis", "manifest.json"), "outcomes": True, "changes": m.get("short") in changes,
                             "sections": _has(docket, "passages", "links.parquet"),
                             "campaigns": _has(docket, "campaigns", "campaigns.parquet")}})  # fmt: skip
    if db.enabled():
        fr = [{**r, **{k: (str(r[k]) if r.get(k) else None) for k in ("proposed_on", "final_on", "comments_close")}}
              for r in table if r["status"] != "ready"]  # fmt: skip
    else:  # no database: the saved snapshot, plus rules requested from the Federal Register this session
        fr = _fr_snapshot()["rules"] + _all("listed")
    listed = {r["docket"] for r in rows}
    for r in fr:
        if r["docket"] in listed:
            continue
        listed.add(r["docket"])
        q = reqs.get(r["docket"])
        when = r.get("final_on") or r.get("comments_close") or r.get("proposed_on")
        source = r.get("source") or "federal_register"
        # Older rules only when someone asked for them, or when they were listed from DOCKET on purpose.
        if (not when or int(str(when)[:4]) < 2019) and not q and source != "docket":
            continue
        close = r.get("comments_close")
        demo_close = False  # kept in the row shape; no comment window is faked any more
        stage = "final" if r.get("final_on") else "open" if close and close >= str(today) else "closed"
        row = {"docket": r["docket"], "short": None, "key": r["docket"], "title": r["title"], "agency": r.get("agency") or "EPA",
               "comments": r.get("comments"), "source": source,
               "status": "requested" if q and q["state"] != "rejected" else "summary", "stage": stage,
               "proposed_on": r.get("proposed_on"), "final_on": r.get("final_on"), "comments_close": close,
               "comments_close_real": r.get("comments_close") if demo_close else None, "demo_close": demo_close,
               "fr_url": r.get("fr_url"), "abstract": r.get("abstract"),
               "has": {"outcomes": False, "changes": False, "sections": False, "campaigns": False}}  # fmt: skip
        if q:
            row["request"] = _request_public(q, u)
        rows.append(row)
    for r in rows:
        c = r.get("comments_close")
        r["days_left"] = (date.fromisoformat(c) - today).days if c and r["stage"] == "open" else None
        r["href"] = f"/rule/{r['key']}/overview"
    rows = [letter_sources.mark(r) if r["status"] == "ready" else r for r in rows]
    order = {"ready": 0, "requested": 1, "summary": 2}
    rows.sort(key=lambda r: r.get("final_on") or r.get("proposed_on") or "", reverse=True)  # newest first within a status
    rows.sort(key=lambda r: order[r["status"]])
    return rows


def _d(iso: str | None) -> str:
    """2026-12-06 -> Dec 6, 2026, for sentences built on the server."""
    try:
        d = date.fromisoformat(str(iso)[:10])
        return f"{d:%b} {d.day}, {d.year}"
    except (TypeError, ValueError):
        return str(iso or "")


def _request_public(q: dict, u: dict | None) -> dict:
    who = q.get("requesters") or []
    return {"state": q["state"], "label": _pipe_label(q), "n": len(who), "demo": bool(q.get("demo")),
            "mine": bool(u) and any(w["id"] == u["id"] for w in who)}  # fmt: skip


def _rule(key: str, u: dict | None = None) -> dict:
    k = key.lower()
    for r in catalog(u):
        if r["docket"].lower() == k or (r["short"] or "").lower() == k:
            return r
    raise HTTPException(404, f"No rule {key} in the catalog")


@router.get("/api/catalog")
def get_catalog(request: Request, q: str = "", sort: str = "relevance") -> dict:
    """The catalog, optionally searched (q) and sorted by relevance or date. The counts are over the
    whole catalog, so the filter pills keep their totals while a search narrows the list."""
    if sort not in catalog_search.SORTS:
        raise HTTPException(400, f"sort must be one of {', '.join(catalog_search.SORTS)}")
    u = _who(request)
    every = catalog(u)
    rows = every if not q.strip() and sort == "relevance" else catalog_search.rank(every, q, sort)
    watched = {w["key"] for w in _all("watch", owner=u["id"]) if w["kind"] == "rule"} if u else set()
    for r in rows:
        r["watching"] = r["docket"] in watched
    snap = _fr_snapshot()
    return {"rules": rows, "q": q, "sort": sort,
            "counts": {s: sum(1 for r in every if r["status"] == s) for s in ("ready", "summary", "requested")},
            "source": "the rule watcher's table" if db.enabled() else f"Federal Register snapshot of {snap.get('fetched_on')}",
            "scope": "Rules the daily watcher follows (EPA drinking water, 40 CFR part 141, since 2019) and any rule someone has requested, from any agency"
                     + (", plus final rules listed from the DOCKET dataset" if any(r["source"] == "docket" for r in every) else "")}  # fmt: skip


@router.get("/api/catalog/federal-register")
def federal_register_search(q: str = "", sort: str = "relevance") -> dict:
    """Rules on the Federal Register that match the search but are not in the catalog yet, one per
    docket, so they can be requested."""
    if not q.strip():
        raise HTTPException(400, "Type something to search the Federal Register for.")
    if sort not in catalog_search.SORTS:
        raise HTTPException(400, f"sort must be one of {', '.join(catalog_search.SORTS)}")
    in_catalog = {r["docket"] for r in catalog()}
    try:
        rows = federal_register.search(q.strip(), sort, skip=in_catalog)
    except federal_register.SearchFailed as e:
        raise HTTPException(502, "The Federal Register search did not answer. Try again in a minute.") from e
    return {"rules": [{**r, "key": r["docket"]} for r in rows], "q": q, "sort": sort}


@router.get("/api/rule/{key}")
def rule_overview(key: str, request: Request) -> dict:
    u = _who(request)
    r = dict(_rule(key, u))
    out: dict = {"rule": r, "me": None}
    if r["status"] == "ready":
        st = hub._S(r["docket"])
        topics = [n for n in st.nodes.values() if n["kind"] == "topic"]
        chapters = {n["chapter"]: n["label"] for n in st.nodes.values() if n["kind"] == "chapter"}
        per_ch: dict[str, dict] = {}
        for n in st.nodes.values():
            if n["kind"] == "ask":
                c = per_ch.setdefault(n.get("chapter"), {"chapter": n.get("chapter"), "label": chapters.get(n.get("chapter"), ""), "asks": 0, "moved": 0, "changed": 0})
                c["asks"] += 1
                c["moved"] += n.get("verdict") in ("adopted", "partly_adopted")
                c["changed"] += bool(n.get("changed"))
        out["stats"] = {"asks": r["asks"], "changed": r["changed"], "comments": r["comments"], "verdicts": r["verdicts"],
                        "topics": len(topics), "commenters": sum(1 for n in st.nodes.values() if n["kind"] == "org"),
                        "chapters": sorted(per_ch.values(), key=lambda c: -c["asks"])}  # fmt: skip
        out["documents"] = [{k: d.get(k) for k in ("type", "publication_date", "comments_close_on", "citation", "title", "html_url", "action")}
                            for d in _built_dates(r["docket"])["documents"]]  # fmt: skip
        if r["has"]["sections"]:
            s = _sections(r["docket"])
            out["sections"] = {"sections": len(s["sections"]), "links": s["summary"]["links_resolved"], "letters": s["summary"]["letters_read"]}
        if r["has"]["campaigns"]:
            out["campaigns"] = _campaigns(r["docket"])["summary"]
    if u:
        team = _team(u)
        mine = [c for c in _all("comment", owner=u["id"]) if c["docket"] == r["docket"]]
        out["me"] = {"watching": any(w["kind"] == "rule" and w["key"] == r["docket"] for w in _all("watch", owner=u["id"])),
                     "comments": [_comment_row(c) for c in mine],
                     "team": team and {"name": team["name"], "assignments": sum(1 for a in _all("assign", team=team["id"]) if a["docket"] == r["docket"]),
                                       "watching": any(w["key"] == r["docket"] for w in _all("watch", team=team["id"]))}}  # fmt: skip
    return out


VERDICT_INDEX = {"adopted": 0, "partly_adopted": 1, "already_required": 2, "clarified": 3, "declined": 4}


@router.get("/api/rule/{key}/ring")
def rule_ring(key: str) -> dict:
    """A small copy of the Oversight map for previews: every ask at its place on the ring, its verdict
    and whether the rule text changed, plus where each topic area sits. Positions are scaled so the
    ring's outer edge is 1, with y pointing up as on the map. The full graph is 0.5 to 1.5 MB; this is
    about 25 KB."""
    r = _rule(key)
    if r["status"] != "ready":
        raise HTTPException(404, f"{r['title']} has no outcome map yet")
    nodes = hub._S(r["docket"]).nodes.values()
    asks = [n for n in nodes if n["kind"] == "ask"]
    if not asks or any("x" not in n for n in asks):
        raise HTTPException(404, f"The outcome map for {r['title']} has no layout")
    scale = max(math.hypot(n["x"], n["y"]) for n in asks) or 1
    dots = [[round(n["x"] / scale, 4), round(n["y"] / scale, 4), VERDICT_INDEX.get(n.get("verdict"), 3), int(bool(n.get("changed")))] for n in asks]
    per_chapter = Counter(n.get("chapter") for n in asks)
    chapters = [{"label": n["label"], "x": round(n["x"] / scale, 4), "y": round(n["y"] / scale, 4), "asks": per_chapter[n["chapter"]]}
                for n in nodes if n["kind"] == "chapter" and "x" in n]  # fmt: skip
    return {"key": r["key"], "title": r["title"], "asks": len(dots), "changed": sum(d[3] for d in dots), "changed_as_asked": r["changed"],
            "verdicts": r["verdicts"], "order": list(VERDICT_INDEX), "dots": dots, "chapters": chapters}  # fmt: skip


# ------------------------------------------------------------------ Sections tab: passages linked to rule sections
@lru_cache(maxsize=4)
def _sections(docket: str) -> dict:
    base = _data_root() / "passages" / docket
    links = pd.read_parquet(base / "links.parquet")
    summary = json.loads((base / "summary.json").read_text())
    st = hub._S(docket)
    ok = links.dropna(subset=["section_ref"])
    rows = []
    for ref, g in ok.groupby("section_ref"):
        part, _, sec = str(ref).partition("/")
        num = sec.replace("§", "").strip()
        n = st.nodes.get(f"sec:{num}") or {}
        topics = [a for a, e in st.adj.get(f"sec:{num}", []) if st.nodes[a]["kind"] == "topic"]
        title = n.get("title") or ""
        if re.search(r"\b(to|and|of|for|in)$", title):  # the graph keeps the first line of a wrapped heading
            title += " …"
        rows.append({"ref": ref, "part": part, "num": num, "label": f"§ {num}", "title": title,
                     "links": len(g), "passages": int(g.passage_id.nunique()), "letters": int(g.letter_id.nunique()),
                     "paragraphs": n.get("paragraphs"), "changed": n.get("changed"), "topics": len(topics),
                     "sources": {k: int(v) for k, v in g.source.value_counts().items()}})  # fmt: skip
    rows.sort(key=lambda r: [int(x) if x.isdigit() else 0 for x in r["num"].split(".")])
    return {"summary": summary, "sections": rows, "unresolved": int(links.section_ref.isna().sum()),
            "sources": {k: int(v) for k, v in links.source.value_counts().items()}}  # fmt: skip


@lru_cache(maxsize=4)
def _passages(docket: str) -> pd.DataFrame:
    base = _data_root() / "passages" / docket
    links = pd.read_parquet(base / "links.parquet").dropna(subset=["section_ref"])
    text = pd.read_parquet(base / "passages.parquet", columns=["passage_id", "text", "n_words"])
    g = links.groupby(["section_ref", "passage_id", "letter_id"], as_index=False).agg(
        cites=("citation_raw", lambda s: sorted(set(s))), source=("source", "first"))
    return g.merge(text, on="passage_id", how="left").sort_values(["section_ref", "passage_id"])


def _built_with(key: str, what: str) -> dict:
    r = _rule(key)
    if not r["has"][what]:
        raise HTTPException(404, f"{what.capitalize()} are not built for {r['title']} yet")
    return r


@router.get("/api/rule/{key}/sections")
def rule_sections(key: str) -> dict:
    r = _built_with(key, "sections")
    s = _sections(r["docket"])
    return {"docket": r["docket"], "title": r["title"], "fr_cite": r.get("fr_cite"), **s}


@router.get("/api/rule/{key}/passages")
def rule_passages(key: str, ref: str, offset: int = 0, limit: int = 20) -> dict:
    r = _built_with(key, "sections")
    df = _passages(r["docket"])
    df = df[df.section_ref == ref]
    page = df.iloc[offset: offset + min(limit, 50)]
    clip = lambda t: (" ".join(str(t).split())[:520] + ("…" if len(str(t)) > 520 else ""))
    return {"ref": ref, "total": len(df), "offset": offset,
            "items": [{"passage_id": p.passage_id, "letter_id": p.letter_id, "cites": list(p.cites), "source": p.source,
                       "text": clip(p.text), "url": f"https://www.regulations.gov/comment/{p.letter_id}"} for p in page.itertuples()]}  # fmt: skip


# ------------------------------------------------------------------ Campaigns tab: form-letter groups
@lru_cache(maxsize=4)
def _campaigns(docket: str) -> dict:
    base = _data_root() / "campaigns" / docket
    camp = pd.read_parquet(base / "campaigns.parquet")
    reps = pd.read_parquet(base / "representatives.parquet").set_index("representative_letter_id")
    assign = pd.read_parquet(base / "assignments.parquet")
    summary = json.loads((base / "summary.json").read_text())
    letters_p = _data_root() / "letters" / docket / "letters.parquet"
    when = pd.read_parquet(letters_p, columns=["letter_id", "receive_date"]).set_index("letter_id").receive_date if letters_p.exists() else None
    links = pd.read_parquet(_data_root() / "passages" / docket / "links.parquet").dropna(subset=["section_ref"]) if _has(docket, "passages", "links.parquet") else None
    rows = []
    for c in camp.itertuples():
        members = assign[assign.campaign_id == c.campaign_id]
        ids = list(members.letter_id)
        rep = reps.loc[c.representative_letter_id] if c.representative_letter_id in reps.index else None
        text = " ".join(str(rep.text).split()) if rep is not None else ""
        dates = when.reindex(ids).dropna() if when is not None else []
        secs = []
        if links is not None:
            secs = [{"ref": k, "label": k.split("/")[-1], "n": int(v)} for k, v in links[links.letter_id.isin(ids)].section_ref.value_counts().head(4).items()]
        sim = members.similarity.dropna()
        rows.append({"id": c.campaign_id, "n_letters": int(c.n_letters), "rep": c.representative_letter_id,
                     "url": f"https://www.regulations.gov/comment/{c.representative_letter_id}",
                     "words": len(text.split()), "excerpt": text[:260] + ("…" if len(text) > 260 else ""),
                     "first": str(min(dates).date()) if len(dates) else None, "last": str(max(dates).date()) if len(dates) else None,
                     "similarity": round(float(sim.mean()), 2) if len(sim) else None, "sections": secs})  # fmt: skip
    rows.sort(key=lambda r: -r["n_letters"])
    return {"summary": {k: summary.get(k) for k in ("letters", "letters_grouped", "groups", "individual", "method", "threshold", "min_words", "built_at")},
            "campaigns": rows}  # fmt: skip


@router.get("/api/rule/{key}/campaigns")
def rule_campaigns(key: str) -> dict:
    r = _built_with(key, "campaigns")
    return {"docket": r["docket"], "title": r["title"], **_campaigns(r["docket"])}


@router.get("/api/rule/{key}/campaigns/{cid}")
def rule_campaign(key: str, cid: str) -> dict:
    r = _built_with(key, "campaigns")
    base = _data_root() / "campaigns" / r["docket"]
    row = next((c for c in _campaigns(r["docket"])["campaigns"] if c["id"] == cid), None)
    if not row:
        raise HTTPException(404, "No such campaign")
    reps = pd.read_parquet(base / "representatives.parquet", columns=["representative_letter_id", "text"])
    text = str(reps[reps.representative_letter_id == row["rep"]].text.iloc[0])
    assign = pd.read_parquet(base / "assignments.parquet")
    members = assign[assign.campaign_id == cid].sort_values("similarity", ascending=False)
    return {**row, "text": text[:6000], "truncated": len(text) > 6000,
            "letters": [{"id": m.letter_id, "similarity": None if pd.isna(m.similarity) else round(float(m.similarity), 2),
                         "url": f"https://www.regulations.gov/comment/{m.letter_id}"} for m in members.itertuples()]}  # fmt: skip


# ------------------------------------------------------------------ exports
def _csv(name: str, header: list[str], rows: list[list]) -> Response:
    buf = io.StringIO()
    w = csv.writer(buf)
    w.writerow(header)
    w.writerows(rows)
    return Response(buf.getvalue(), media_type="text/csv; charset=utf-8",
                    headers={"Content-Disposition": f'attachment; filename="{name}"'})  # fmt: skip


@router.get("/api/export/{key}/asks.csv")
def export_asks(key: str) -> Response:
    r = _rule(key)
    if r["status"] != "ready":
        raise HTTPException(404, "No outcome record for that rule yet")
    st = hub._S(r["docket"])
    rows = [[n["id"], n.get("code"), n["label"], n.get("verdict"), "yes" if n.get("changed") else "no", n.get("for"), n.get("against"),
             st.details.get(n["id"], {}).get("quote"), st.cites.get(n["id"], {}).get("page")]
            for n in st.nodes.values() if n["kind"] == "ask"]  # fmt: skip
    return _csv(f"{r['key']}-asks.csv", ["ask_id", "topic", "ask", "epa_verdict", "changed_final_rule", "commenters_for",
                                         "commenters_against", "epa_quote", "response_page"], rows)  # fmt: skip


@router.get("/api/export/{key}/sections.csv")
def export_sections(key: str) -> Response:
    r = _built_with(key, "sections")
    rows = [[s["part"], s["label"], s["title"], s["passages"], s["letters"], s["links"], s["paragraphs"], s["changed"]]
            for s in _sections(r["docket"])["sections"]]
    return _csv(f"{r['key']}-sections.csv", ["part", "section", "title", "citing_passages", "citing_letters", "citations",
                                             "paragraphs", "paragraphs_changed"], rows)  # fmt: skip


@router.get("/api/export/{key}/campaigns.csv")
def export_campaigns(key: str) -> Response:
    r = _built_with(key, "campaigns")
    rows = [[c["id"], c["n_letters"], c["rep"], c["first"], c["last"], c["similarity"], "; ".join(s["label"] for s in c["sections"]), c["excerpt"]]
            for c in _campaigns(r["docket"])["campaigns"]]
    return _csv(f"{r['key']}-campaigns.csv", ["campaign_id", "letters", "representative_letter", "first_received", "last_received",
                                              "mean_similarity", "sections_cited", "excerpt"], rows)  # fmt: skip


# ------------------------------------------------------------------ watchlist
class Watch(BaseModel):
    kind: str  # rule | agency | topic | org
    key: str
    label: str | None = None
    scope: str = "me"  # me | team


def _topic_hits(topic: str, rows: list[dict]) -> list[dict]:
    if not topic.strip():
        return []
    pat = re.compile(r"\b" + re.escape(topic.strip()) + r"\b", re.IGNORECASE)
    return [r for r in rows if pat.search(r["title"] or "") or pat.search(r.get("abstract") or "")]


def _watch_rows(items: list[dict], rows: list[dict]) -> list[dict]:
    by = {r["docket"]: r for r in rows}
    orgs = hub.org_index()["orgs"]
    out = []
    for w in items:
        x = {"id": w["id"], "kind": w["kind"], "key": w["key"], "label": w.get("label") or w["key"], "demo": bool(w.get("demo")),
             "by": w.get("by"), "added": w.get("created_at")}  # fmt: skip
        if w["kind"] == "rule":
            r = by.get(w["key"])
            x["rule"] = r and {k: r.get(k) for k in ("key", "title", "status", "stage", "final", "final_on", "proposed_on", "comments_close",
                                                    "days_left", "demo_close", "href", "asks", "changed")}  # fmt: skip
            x["label"] = (r or {}).get("title") or x["label"]
        elif w["kind"] == "topic":
            hits = _topic_hits(w["key"], rows)
            x["matches"] = [{"key": r["key"], "title": r["title"], "href": r["href"], "status": r["status"]} for r in hits]
        elif w["kind"] == "agency":
            x["matches_n"] = sum(1 for r in rows if r["agency"].lower() == w["key"].lower())
        elif w["kind"] == "org":
            o = orgs.get(w["key"])
            x["org"] = o and {"slug": o["slug"], "name": o["name"], "asks": o["asks"], "share": o["share"], "rules": sorted(o["rules"])}
            x["label"] = (o or {}).get("name") or x["label"]
        out.append(x)
    return out


@router.get("/api/watch")
def get_watch(request: Request) -> dict:
    u = _need(request)
    team = _team(u)
    rows = catalog(u)
    return {"mine": _watch_rows(_all("watch", owner=u["id"]), rows),
            "team": team and {"name": team["name"], "items": _watch_rows(_all("watch", team=team["id"]), rows)},
            "calendar": "/calendar.ics"}  # fmt: skip


@router.post("/api/watch")
def add_watch(body: Watch, request: Request) -> dict:
    u = _need(request)
    if body.kind not in ("rule", "agency", "topic", "org"):
        raise HTTPException(400, "Unknown kind.")
    key = body.key.strip()[:120]
    if not key:
        raise HTTPException(400, "Nothing to follow.")
    if body.kind == "rule":
        key = _rule(key)["docket"]
    data = {"kind": body.kind, "key": key, "label": (body.label or "").strip()[:160] or None, "by": u["name"]}
    if body.scope == "team":
        team = _team(u)
        if not team:
            raise HTTPException(400, "Join or start a team first.")
        _put("watch", f"team:{team['id']}:{body.kind}:{key.lower()}", data, team=team["id"])
    else:
        _put("watch", f"user:{u['id']}:{body.kind}:{key.lower()}", data, owner=u["id"])
    return get_watch(request)


@router.delete("/api/watch/{wid:path}")
def del_watch(wid: str, request: Request) -> dict:
    u = _need(request)
    w = _get("watch", wid)
    team = _team(u)
    if w and (w["owner"] == u["id"] or (team and w["team_id"] == team["id"])):
        _del("watch", wid)
    return get_watch(request)


# ------------------------------------------------------------------ my comments
class Point(BaseModel):
    label: str
    section: str | None = None
    done: bool = False


class CommentIn(BaseModel):
    docket: str | None = None
    title: str | None = None
    body: str | None = None
    points: list[Point] | None = None
    status: str | None = None  # draft | submitted
    submitted_on: str | None = None
    tracking: str | None = None
    org_slug: str | None = None
    ask_ids: list[str] | None = None


def _comment_asks(c: dict) -> list[dict] | None:
    """The asks a submitted comment made, with EPA's verdict on each: the commenter's record in the
    outcome graph for that rule. None when the rule has no outcome record or nothing is linked."""
    if not c.get("org_slug") or c["docket"] not in available(config.DATA_ROOT):
        return None
    try:
        o = hub.org(c["org_slug"])
    except HTTPException:
        return None
    rule = next((r for r in o["rule_list"] if r["docket"] == c["docket"]), None)
    if not rule:
        return []
    keep = set(c["ask_ids"]) if c.get("ask_ids") else None
    return [a for a in rule["asks"] if keep is None or a["id"] in keep]


def _tally(asks: list[dict]) -> dict:
    t = {"total": len(asks), "won": 0, "partly": 0, "lost": 0, "no_change": 0, "changed": 0}
    for a in asks:
        t[a["outcome"]] += 1
        t["changed"] += bool(a["changed"])
    dec = t["won"] + t["partly"] + t["lost"]
    t["decided"] = dec
    t["share"] = (t["won"] + 0.5 * t["partly"]) / dec if dec else None
    return t


def _comment_row(c: dict, rows: dict[str, dict] | None = None) -> dict:
    r = (rows or {r["docket"]: r for r in catalog()}).get(c["docket"]) or {}
    pts = c.get("points") or []
    asks = _comment_asks(c) if c.get("status") == "submitted" else None
    return {"id": c["id"], "docket": c["docket"], "title": c.get("title") or "Untitled comment", "status": c.get("status", "draft"),
            "demo": bool(c.get("demo")), "updated_at": c.get("updated_at"), "submitted_on": c.get("submitted_on"), "tracking": c.get("tracking"),
            "org_slug": c.get("org_slug"), "words": len((c.get("body") or "").split()),
            "points": {"done": sum(1 for p in pts if p.get("done")), "total": len(pts)},
            "rule": {k: r.get(k) for k in ("key", "short", "title", "status", "stage", "final", "final_on", "comments_close", "days_left", "demo_close", "href")},
            "outcome": _tally(asks) if asks is not None else None}  # fmt: skip


def _own_comment(cid: str, u: dict) -> dict:
    c = _get("comment", cid)
    if not c or c["owner"] != u["id"]:
        raise HTTPException(404, "No such comment")
    return c


@router.get("/api/comments")
def my_comments(request: Request) -> dict:
    u = _need(request)
    rows = {r["docket"]: r for r in catalog(u)}
    items = [_comment_row(c, rows) for c in _all("comment", owner=u["id"])]
    items.sort(key=lambda c: (c["status"] != "draft", c["submitted_on"] or "", c["updated_at"] or ""), reverse=False)
    subs = [c for c in items if c["status"] == "submitted"]
    tot = {"won": 0, "partly": 0, "lost": 0, "no_change": 0, "total": 0, "changed": 0}
    for c in subs:
        for k in tot:
            tot[k] += (c["outcome"] or {}).get(k, 0)
    dec = tot["won"] + tot["partly"] + tot["lost"]
    return {"comments": items,
            "record": {**tot, "decided": dec, "share": (tot["won"] + 0.5 * tot["partly"]) / dec if dec else None,
                       "submitted": len(subs), "with_outcome": sum(1 for c in subs if c["outcome"] and c["outcome"]["total"]),
                       "drafts": len(items) - len(subs)}}  # fmt: skip


@router.get("/api/comments/{cid}")
def one_comment(cid: str, request: Request) -> dict:
    u = _need(request)
    c = _own_comment(cid, u)
    asks = _comment_asks(c) if c.get("status") == "submitted" else None
    org = hub.org_index()["orgs"].get(c.get("org_slug") or "")
    return {**_comment_row(c), "body": c.get("body") or "", "point_list": c.get("points") or [],
            "org": org and {"slug": org["slug"], "name": org["name"]}, "asks": asks}  # fmt: skip


def _clean_comment(body: CommentIn, old: dict | None = None) -> dict:
    d = {k: (old or {}).get(k) for k in ("docket", "title", "body", "points", "status", "submitted_on", "tracking", "org_slug", "ask_ids", "demo")}
    if body.docket:
        d["docket"] = _rule(body.docket)["docket"]
    if body.title is not None:
        d["title"] = body.title.strip()[:140]
    if body.body is not None:
        d["body"] = body.body[:40000]
    if body.points is not None:
        d["points"] = [{"label": p.label.strip()[:160], "section": (p.section or "").strip()[:40] or None, "done": p.done}
                       for p in body.points[:30] if p.label.strip()]  # fmt: skip
    if body.status in ("draft", "submitted"):
        d["status"] = body.status
        if body.status == "submitted" and not (body.submitted_on or d.get("submitted_on")):
            d["submitted_on"] = str(date.today())
    if body.submitted_on is not None:
        d["submitted_on"] = body.submitted_on[:10] or None
    if body.tracking is not None:
        d["tracking"] = body.tracking.strip()[:60] or None
    if body.org_slug is not None:
        if body.org_slug and body.org_slug not in hub.org_index()["orgs"]:
            raise HTTPException(404, "No such organization")
        d["org_slug"] = body.org_slug or None
        d["ask_ids"] = None
    if body.ask_ids is not None:
        d["ask_ids"] = body.ask_ids[:400] or None
    d["status"] = d.get("status") or "draft"
    return d


@router.post("/api/comments")
def new_comment(body: CommentIn, request: Request) -> dict:
    u = _need(request)
    if not body.docket:
        raise HTTPException(400, "Pick a rule.")
    c = _put("comment", secrets.token_hex(6), _clean_comment(body), owner=u["id"])
    return one_comment(c["id"], request)


@router.put("/api/comments/{cid}")
def save_comment(cid: str, body: CommentIn, request: Request) -> dict:
    u = _need(request)
    old = _own_comment(cid, u)
    _put("comment", cid, _clean_comment(body, old), owner=u["id"])
    return one_comment(cid, request)


@router.delete("/api/comments/{cid}")
def delete_comment(cid: str, request: Request) -> dict:
    u = _need(request)
    _own_comment(cid, u)
    _del("comment", cid)
    return {"ok": True}


# ------------------------------------------------------------------ organization claims
class Claim(BaseModel):
    slug: str
    on: bool = True


@router.post("/api/org-claim")
def claim_org(body: Claim, request: Request) -> dict:
    """Says "this is my organization". A prototype: nothing verifies the claim yet."""
    u = _need(request)
    team = _team(u)
    cid = f"team:{team['id']}" if team else f"user:{u['id']}"
    if not body.on:
        _del("claim", cid)
        _del("claim", f"user:{u['id']}")
    else:
        if body.slug not in hub.org_index()["orgs"]:
            raise HTTPException(404, "No such organization")
        _put("claim", cid, {"slug": body.slug, "by": u["name"]}, owner=u["id"], team=team and team["id"])
    return platform_me(request)


@router.get("/api/org-claimed/{slug}")
def org_claimed(slug: str, request: Request) -> dict:
    u = _who(request)
    team = u and _team(u)
    mine = u and _claim(u, team)
    n = sum(1 for c in _all("claim") if c["slug"] == slug)
    return {"claims": n, "mine": bool(mine and mine["slug"] == slug), "scope": mine and mine["scope"], "team": team and team["name"],
            "demo": bool(mine and mine.get("demo"))}  # fmt: skip


# ------------------------------------------------------------------ team workspace
class AssignIn(BaseModel):
    docket: str | None = None
    section: str | None = None
    owner_id: str | None = None
    status: str | None = None
    due: str | None = None


class Memo(BaseModel):
    body: str


ASSIGN_STATUS = ["Not started", "Reading", "Drafting", "In review", "Done"]


def _need_team(request: Request) -> tuple[dict, dict]:
    u = _need(request)
    team = _team(u)
    if not team:
        raise HTTPException(400, "Join or start a team first.")
    return u, team


def _assign_rows(team: dict, rows: dict[str, dict], members: list[dict]) -> list[dict]:
    names = {m["id"]: m["name"] for m in members}
    out = []
    for a in _all("assign", team=team["id"]):
        r = rows.get(a["docket"]) or {}
        sec = None
        if r.get("has", {}).get("sections"):
            sec = next((s for s in _sections(a["docket"])["sections"] if s["label"] == a["section"]), None)
        out.append({"id": a["id"], "docket": a["docket"], "rule": r.get("short") or r.get("title") or a["docket"], "rule_key": r.get("key"),
                    "section": a["section"], "title": (sec or {}).get("title") or "", "passages": (sec or {}).get("passages"),
                    "owner_id": a.get("owner_id"), "owner": names.get(a.get("owner_id")), "status": a.get("status") or ASSIGN_STATUS[0],
                    "due": a.get("due"), "demo": bool(a.get("demo")),
                    "href": f"/rule/{r.get('key')}/sections?ref={a['section'].replace('§', '').strip()}" if sec else r.get("href")})  # fmt: skip
    out.sort(key=lambda a: (a["due"] or "9999", a["section"]))
    return out


@router.get("/api/team/workspace")
def workspace(request: Request, docket: str | None = None) -> dict:
    u = _need(request)
    team = _team(u)
    if not team:
        return {"me": u, "team": None}
    cat = catalog(u)
    rows = {r["docket"]: r for r in cat}
    members = teams._members(team["id"])
    assigns = _assign_rows(team, rows, members)
    if docket:
        docket = _rule(docket)["docket"]
        assigns = [a for a in assigns if a["docket"] == docket]
    memo = _get("memo", f"team:{team['id']}")
    drafts = []
    for m in members:
        for c in _all("comment", owner=m["id"]):
            if c.get("status") != "submitted" and (not docket or c["docket"] == docket):
                row = _comment_row(c, rows)
                drafts.append({"id": row["id"], "by": m["name"], "by_id": m["id"], "title": row["title"], "rule": row["rule"], "points": row["points"],
                               "updated_at": row["updated_at"], "demo": row["demo"]})  # fmt: skip
    feed = teams._feed(team["id"])
    if docket:
        short = rows[docket].get("short") or docket
        feed = [f for f in feed if f"/rule/{short}" in ((f.get("item") or {}).get("href") or "")]
    return {"me": u, "team": team, "members": members, "feed": feed[:12], "assignments": assigns, "statuses": ASSIGN_STATUS,
            "memo": memo and {"body": memo.get("body") or "", "by": memo.get("by"), "at": memo.get("updated_at"), "demo": bool(memo.get("demo"))},
            "watch": _watch_rows(_all("watch", team=team["id"]), cat), "drafts": drafts, "claim": _claim(u, team),
            "section_rules": [{"key": r["key"], "docket": r["docket"], "title": r["title"]} for r in cat if r["has"]["sections"]]}  # fmt: skip


@router.post("/api/team/assignments")
def add_assignment(body: AssignIn, request: Request) -> dict:
    u, team = _need_team(request)
    if not body.docket or not (body.section or "").strip():
        raise HTTPException(400, "Pick a rule and a section.")
    r = _rule(body.docket)
    _put("assign", secrets.token_hex(5), {"docket": r["docket"], "section": body.section.strip()[:60], "owner_id": body.owner_id or None,
                                          "status": body.status if body.status in ASSIGN_STATUS else ASSIGN_STATUS[0],
                                          "due": (body.due or "")[:10] or None, "by": u["name"]}, team=team["id"])  # fmt: skip
    teams._post(team["id"], u, "note", {"label": f"assigned {body.section.strip()} on {r.get('short') or r['title']}", "href": "/teams"})
    return workspace(request)


@router.put("/api/team/assignments/{aid}")
def edit_assignment(aid: str, body: AssignIn, request: Request) -> dict:
    _, team = _need_team(request)
    a = _get("assign", aid)
    if not a or a["team_id"] != team["id"]:
        raise HTTPException(404, "No such assignment")
    d = {k: a.get(k) for k in ("docket", "section", "owner_id", "status", "due", "by", "demo")}
    if body.owner_id is not None:
        d["owner_id"] = body.owner_id or None
    if body.status in ASSIGN_STATUS:
        d["status"] = body.status
    if body.due is not None:
        d["due"] = body.due[:10] or None
    _put("assign", aid, d, team=team["id"])
    return workspace(request)


@router.delete("/api/team/assignments/{aid}")
def del_assignment(aid: str, request: Request) -> dict:
    _, team = _need_team(request)
    a = _get("assign", aid)
    if a and a["team_id"] == team["id"]:
        _del("assign", aid)
    return workspace(request)


@router.put("/api/team/memo")
def save_memo(body: Memo, request: Request) -> dict:
    u, team = _need_team(request)
    _put("memo", f"team:{team['id']}", {"body": body.body[:20000], "by": u["name"]}, team=team["id"])
    return workspace(request)


# ------------------------------------------------------------------ rule requests and the admin queue
class RequestIn(BaseModel):
    docket: str
    why: str | None = None
    org: str | None = None


class Advance(BaseModel):
    action: str  # approve | build | reject | advance | reopen


def _request_admin(q: dict, rows: dict[str, dict]) -> dict:
    r = rows.get(q["id"]) or {}
    return {"docket": q["id"], "title": r.get("title") or q.get("title") or q["id"], "href": r.get("href"), "stage": r.get("stage"),
            "state": q["state"], "label": _pipe_label(q), "requesters": q.get("requesters") or [], "history": q.get("history") or [],
            "demo": bool(q.get("demo")), "created_at": q.get("created_at"), "updated_at": q.get("updated_at"),
            "built": request_queue.is_built(q), "can_build": request_queue.can_approve_build(q),
            "build_approved": request_queue.build_approved(q)}  # fmt: skip


MAX_OPEN_REQUESTS = 3  # per account: requests still waiting or running
CLOSED = ("ready", "rejected", "failed")  # a request in one of these states no longer counts as open


def _open_requests(u: dict) -> list[dict]:
    """This person's requests that are still waiting or running."""
    return [q for q in _all("request")
            if q["state"] not in CLOSED and any(w["id"] == u["id"] for w in q.get("requesters") or [])]  # fmt: skip


def _holds_open(u: dict, q: dict) -> bool:
    """Whether this person is already a requester on this request and it is still open. Only then is
    asking again free: re-asking for a closed request opens it again, which takes a slot."""
    return q["state"] not in CLOSED and any(w["id"] == u["id"] for w in q.get("requesters") or [])


def _check_open_requests(u: dict) -> None:
    if len(_open_requests(u)) >= MAX_OPEN_REQUESTS:
        raise HTTPException(409, f"You already have {MAX_OPEN_REQUESTS} open requests. You can ask for another "
                                 "once one of them is ready, rejected or stopped.")  # fmt: skip


def _follow(u: dict, docket: str) -> None:
    """Requesting a rule follows it, so the watcher's notifications (and email digest) reach the
    requester when its status changes. Only signed-in accounts have a row to follow with."""
    if db.enabled() and not str(u["id"]).startswith("dev:"):
        db.follow(u["id"], docket, True)


def record_pipeline(docket: str, note: str, state: str | None = None, **marks: bool) -> dict | None:
    """Add a pipeline note to a request's history, and move it to `state` if given. None when there is
    no request for the docket. marks (building, built) are kept on the entry for request_queue.py."""
    q = _get("request", docket)
    if not q:
        return None
    s = state or q["state"]
    hist = (q.get("history") or []) + [{"state": s, "at": _now(), "by": "pipeline", "note": note, **marks}]
    return _put("request", docket, {"title": q.get("title"), "state": s, "requesters": q.get("requesters") or [],
                                    "history": hist, "demo": q.get("demo")})  # fmt: skip


def _list_from_federal_register(docket: str) -> dict:
    """Look a docket up on the Federal Register and add it to the catalog (the rules table, or memory
    without a database). 404 if the Federal Register has no rule under that docket. A docket that
    exists only as notices gets its own 404: the record is there, and there is nothing to build."""
    key = docket.strip().upper()
    try:
        row = federal_register.lookup(key)
        if not row and federal_register.has_documents(key):
            raise HTTPException(404, f"{key} is on the Federal Register, but it has no proposed or final rule. "
                                      "Its documents are notices, so there is nothing to build.")  # fmt: skip
    except federal_register.SearchFailed as e:
        raise HTTPException(502, "The Federal Register did not answer. Try again in a minute.") from e
    if not row:
        raise HTTPException(404, f"No rule {docket} in the catalog or on the Federal Register.")
    if db.enabled():
        db.upsert_rule(row)
    else:
        _put("listed", row["docket"], row)
    return row


@router.post("/api/requests")
def request_rule(body: RequestIn, request: Request) -> dict:
    """Ask for a rule to be processed. A second request for the same rule joins the first. A docket
    that is not in the catalog is looked up on the Federal Register and listed first. Each account can
    have at most MAX_OPEN_REQUESTS open at once; re-asking for one you already made is free."""
    u = _need(request)
    try:
        r = _rule(body.docket, u)
    except HTTPException:  # not in the catalog yet: find it on the Federal Register and list it
        _check_open_requests(u)
        row = _list_from_federal_register(body.docket)
        # Not _rule() yet: the catalog only shows a rule from before 2019 once someone has asked for it,
        # so the request below has to exist before the row can be loaded back.
        r = {"docket": row["docket"], "title": row["title"], "status": "summary"}
    if r["status"] == "ready":
        raise HTTPException(400, "That rule is already built.")
    q = _get("request", r["docket"]) or {"state": "waiting", "requesters": [], "history": [{"state": "waiting", "at": _now(), "by": u["name"]}]}
    if not _holds_open(u, q):
        _check_open_requests(u)
    who = [w for w in q.get("requesters", []) if w["id"] != u["id"]]
    who.append({"id": u["id"], "name": u["name"], "org": (body.org or "").strip()[:80] or None, "why": (body.why or "").strip()[:400] or None, "at": _now()})
    if q["state"] in ("rejected", "failed"):  # asking again reopens it, and it takes a slot again (see _holds_open)
        q["state"] = "waiting"
        q.setdefault("history", []).append({"state": "waiting", "at": _now(), "by": u["name"]})
    _put("request", r["docket"], {"title": r["title"], "state": q["state"], "requesters": who, "history": q.get("history") or [], "demo": q.get("demo")})
    _follow(u, r["docket"])
    return {"rule": _rule(r["docket"], u)}


@router.get("/api/requests")
def my_requests(request: Request) -> dict:
    u = _need(request)
    rows = {r["docket"]: r for r in catalog(u)}
    mine = [q for q in _all("request") if any(w["id"] == u["id"] for w in q.get("requesters") or [])]
    return {"requests": [_request_admin(q, rows) for q in mine], "pipeline": PIPELINE, "labels": PIPE_LABEL}


@router.get("/api/admin/requests")
def admin_requests(request: Request) -> dict:
    u = _need(request)
    if not _is_admin(u):
        raise HTTPException(403, "This page is for admins.")
    rows = {r["docket"]: r for r in catalog(u)}
    items = [_request_admin(q, rows) for q in _all("request")]
    items.sort(key=lambda q: (PIPELINE.index(q["state"]) if q["state"] in PIPELINE else 9, q["created_at"] or ""))
    count = lambda *s: sum(1 for q in items if q["state"] in s)
    return {"requests": items, "pipeline": PIPELINE, "labels": PIPE_LABEL,
            "counts": {"waiting": count("waiting"), "running": count("collect", "split", "link"), "ready": count("ready"), "rejected": count("rejected"),
                       "failed": count("failed")},
            "manual": SEEDED or not db.enabled(), "schedule": request_queue.schedule()}  # fmt: skip


@router.post("/api/admin/requests/{docket}")
def admin_advance(docket: str, body: Advance, request: Request) -> dict:
    """Approve or reject a request, approve its build (model calls, so it is a separate yes), or reopen
    it. The hourly job (jobs/process_request.py) does the rest. "advance" moves a request along by hand,
    which only the prototype without a database needs."""
    u = _need(request)
    if not _is_admin(u):
        raise HTTPException(403, "This page is for admins.")
    q = _get("request", docket)
    if not q:
        raise HTTPException(404, "No such request")
    s, extra = q["state"], {}
    if body.action == "approve" and s == "waiting":
        s = "collect"
    elif body.action == "build" and request_queue.can_approve_build(q):
        extra = {"build": True, "note": "Build approved. It starts at the next hourly run."}
    elif body.action == "reject" and s != "ready":
        s = "rejected"
    elif body.action == "advance" and s in PIPELINE[1:-1]:
        s = PIPELINE[PIPELINE.index(s) + 1]
    elif body.action == "reopen" and s in ("rejected", "failed"):
        s = "waiting"
    else:
        raise HTTPException(400, f"Can't {body.action} a request that is {PIPE_LABEL[q['state']].lower()}.")
    hist = (q.get("history") or []) + [{"state": s, "at": _now(), "by": u["name"], **extra}]
    _put("request", docket, {"title": q.get("title"), "state": s, "requesters": q.get("requesters") or [], "history": hist, "demo": q.get("demo")})
    return admin_requests(request)


# ------------------------------------------------------------------ home: the personal feed
@router.get("/api/home")
def home(request: Request) -> dict:
    u = _need(request)
    team = _team(u)
    cat = catalog(u)
    rows = {r["docket"]: r for r in cat}
    comments = [_comment_row(c, rows) for c in _all("comment", owner=u["id"])]
    watch = _all("watch", owner=u["id"]) + (_all("watch", team=team["id"]) if team else [])
    feed: list[dict] = []
    # 1. deadlines on drafts
    for c in comments:
        r = c["rule"]
        if c["status"] == "draft":
            p = c["points"]
            done = f"Your draft has {p['done']} of {p['total']} points written ({round(100 * p['done'] / p['total'])}%)." if p["total"] else f"Your draft is {c['words']} words."
            if r.get("days_left") is not None:
                feed.append({"kind": "deadline", "title": f"Comments close in {r['days_left']} day{'s' if r['days_left'] != 1 else ''}: {r['title']}",
                             "body": done, "href": f"/comments?c={c['id']}", "when": r["comments_close"], "demo": c["demo"] or bool(r.get("demo_close")), "rank": 0})  # fmt: skip
            else:
                feed.append({"kind": "draft", "title": f"Draft in progress: {r['title']}", "body": done, "href": f"/comments?c={c['id']}",
                             "when": (c["updated_at"] or "")[:10], "demo": c["demo"], "rank": 3})  # fmt: skip
    # 2. outcomes on submitted comments
    for c in comments:
        o, r = c["outcome"], c["rule"]
        if c["status"] == "submitted" and o and o["total"]:
            part = f", {o['partly']} partly" if o["partly"] else ""
            feed.append({"kind": "outcome", "title": f"{r.get('short') or r['title']} final rule is out: {o['won']} of {o['total']} asks you took a side on went your way{part}",
                         "body": f"EPA declined or overrode {o['lost']}. " + (f"{o['no_change']} got an explanation with no decision. " if o['no_change'] else "") + f"{o['changed']} of your asks changed the final rule text.",
                         "href": f"/comments?c={c['id']}", "when": r.get("final_on") or r.get("final"), "demo": c["demo"], "rank": 1})  # fmt: skip
        elif c["status"] == "submitted":
            feed.append({"kind": "waiting", "title": f"Submitted, no final rule yet: {r['title']}", "body": "You get an update here when the final rule and the response document are out.",
                         "href": f"/comments?c={c['id']}", "when": c["submitted_on"], "demo": c["demo"], "rank": 4})  # fmt: skip
    # 3. rules that match a followed topic or agency, newest first, not already followed
    followed = {w["key"] for w in watch if w["kind"] == "rule"}
    seen: set[str] = set()
    for w in watch:
        hits = _topic_hits(w["key"], cat) if w["kind"] == "topic" else []
        for r in hits:
            if r["docket"] in followed or r["docket"] in seen or r["status"] == "ready" or len(seen) >= 3 \
                    or (r.get("proposed_on") or "") < str(date.today() - timedelta(days=365)):  # only proposals from the last year are news
                continue
            seen.add(r["docket"])
            state = {"open": "Open for comment", "closed": "Comment period closed", "final": "Final rule published"}[r["stage"]]
            feed.append({"kind": "new_rule", "title": f"New EPA rule in your topics: {r['title']}",
                         "body": f"Matches your topic \"{w['key']}\". Proposed {_d(r['proposed_on'])}. {state}.", "href": r["href"], "when": r["proposed_on"],
                         "demo": False, "rank": 2})  # fmt: skip
    # 4. requests I made
    for q in _all("request"):
        if any(x["id"] == u["id"] for x in q.get("requesters") or []):
            feed.append({"kind": "request", "title": f"Your rule request: {q.get('title') or q['id']}", "body": _pipe_label(q) + ".",
                         "href": f"/rule/{q['id']}/overview", "when": (q.get("updated_at") or "")[:10], "demo": bool(q.get("demo")), "rank": 5})  # fmt: skip
    # 5. assignments that are mine
    assigns = []
    if team:
        members = teams._members(team["id"])
        assigns = [a for a in _assign_rows(team, rows, members) if a["owner_id"] == u["id"] and a["status"] != "Done"]
        for a in assigns:
            feed.append({"kind": "assignment", "title": f"Assigned to you: {a['section']} {a['title']}".strip(), "body": f"{a['rule']} · {a['status']}" + (f" · due {_d(a['due'])}" if a["due"] else ""),
                         "href": a["href"] or "/teams", "when": a["due"], "demo": a["demo"], "rank": 2.5})  # fmt: skip
    feed.sort(key=lambda f: (f["rank"], f.get("when") or ""))
    rec = my_comments(request)["record"]
    deadlines = sorted(({"title": r["title"], "href": r["href"], "date": r["comments_close"], "days_left": r["days_left"], "demo": bool(r.get("demo_close")),
                         "followed": r["docket"] in followed} for r in cat if r["days_left"] is not None), key=lambda d: d["date"])  # fmt: skip
    return {"me": u, "team": team, "claim": _claim(u, team), "feed": feed, "record": rec, "deadlines": deadlines,
            "drafts": [c for c in comments if c["status"] == "draft"],
            "counts": {"watch": len(_all("watch", owner=u["id"])), "comments": len(comments), "assignments": len(assigns)},
            "team_feed": teams._feed(team["id"], 5) if team else []}  # fmt: skip


# ------------------------------------------------------------------ developers
# ------------------------------------------------------------------ the map
# One payload for the single-canvas home: every rule as a node, what ties rules together, the
# organizations that commented on more than one built rule, and this person's overlays.
_SUBJECTS = {"lead": r"\blead\b", "pfas": r"\bpfas\b", "perchlorate": r"perchlorate", "ccl": r"contaminant candidate list",
             "determinations": r"regulatory determinations"}  # fmt: skip


def _rule_links(rows: list[dict]) -> list[dict]:
    """Rules on the same subject, chained in date order (LCRR, then its review, then LCRI)."""
    when = lambda r: r.get("proposed_on") or r.get("final_on") or ""
    links, seen = [], set()
    for subject, pat in _SUBJECTS.items():
        group = sorted((r for r in rows if re.search(pat, r["title"], re.IGNORECASE)), key=when)
        for a, b in itertools.pairwise(group):
            if (a["key"], b["key"]) not in seen:
                seen.add((a["key"], b["key"]))
                links.append({"a": a["key"], "b": b["key"], "subject": subject})
    return links


def _short_title(r: dict) -> str:
    """A node label: the rule's short name, else its title without the boilerplate, cut at a word."""
    if r.get("short"):
        return r["short"]
    t = r["title"]
    hit = re.search(r"\((UCMR \d+|LCRR|CCL \d+)\)", t)
    if hit:
        return ("Review of " if t.startswith("Review") else "") + hit.group(1)
    year = str(r.get("final_on") or r.get("proposed_on") or "")[:4]
    if "Regulatory Determinations" in t:
        return ("PFAS determinations rescission" if "Rescission" in t else "Regulatory Determinations") + f" {year}"
    hit = re.search(r"(\w+) Review of Existing", t)
    if hit:
        return f"{hit.group(1)} Review of Standards"
    t = re.sub(r"^(National Primary Drinking Water Regulations?(: |; | for )?|Drinking Water: |Drinking Water (?=Contaminant)|Announcement of (the )?|Use of )", "", t)
    t = re.sub(r"^(Announcement of (the )?)", "", t)
    t = t[0].upper() + t[1:]
    if len(t) > 36:
        t = t[:36].rsplit(" ", 1)[0].rstrip(",;:") + "…"
    return t


def _presence(u: dict, team: dict, shorts: dict[str, str]) -> list[dict]:
    """Where each teammate is right now, from the team heartbeat: a rule, and a node on it if known."""
    out = []
    for m in teams._members(team["id"]):
        st = m.get("status") or {}
        if m["id"] == u["id"] or not (m["online"] or st.get("demo")):
            continue
        key = st.get("docket")
        if not key:
            hit = re.match(r"/rule/([^/?#]+)", st.get("href") or "")
            key = hit and hit.group(1)
        if not key:
            continue
        key = shorts.get(key.lower(), key)
        node = st["detail"] if st.get("page") == "map" and re.match(r"^(sec|ask|topic|org):", st.get("detail") or "") else None
        out.append({"name": m["name"], "rule": key, "node": node, "label": st.get("label"), "demo": bool(st.get("demo"))})
    return out


@router.get("/api/map")
def the_map(request: Request) -> dict:
    u = _who(request)
    rows = catalog(u)
    shorts = {r["docket"].lower(): r["key"] for r in rows} | {r["key"].lower(): r["key"] for r in rows}
    rules = [{"key": r["key"], "docket": r["docket"], "title": r["title"], "label": _short_title(r), "status": r["status"], "stage": r["stage"],
              "asks": r.get("asks"), "changed": r.get("changed"), "final": r.get("final") or _d(r.get("final_on"))[:3] + _d(r.get("final_on"))[-5:] if r.get("final_on") else None,
              "proposed": r.get("proposed") or (_d(r.get("proposed_on")) if r.get("proposed_on") else None),
              "days_left": r.get("days_left"), "demo_close": bool(r.get("demo_close")), "fr_url": r.get("fr_url"),
              "sections": bool(r["has"]["sections"]), **({"docket_letters": r["docket_letters"]} if "docket_letters" in r else {}),
              "request": r.get("request") and {**r["request"], "step": PIPELINE.index(r["request"]["state"]) if r["request"]["state"] in PIPELINE else 0}}
             for r in rows]  # fmt: skip
    orgs = [{"slug": o["slug"], "name": o["name"], "acronym": o.get("acronym"), "group": o.get("group"), "rules": sorted(o["rules"]),
             "asks": o["asks"], "decided": o["decided"], "share": o["share"]}
            for o in hub.org_index()["orgs"].values() if len(o["rules"]) > 1]  # fmt: skip
    orgs.sort(key=lambda o: -o["asks"])
    out = {"rules": rules, "links": _rule_links(rows), "orgs": orgs[:28], "me": None, "pipeline": PIPELINE[:-1]}
    if not u:
        return out
    team = _team(u)
    mine = {w["key"]: w["id"] for w in _all("watch", owner=u["id"])}
    by_docket = {r["docket"]: r["key"] for r in rows}
    me = {"name": u["name"], "admin": _is_admin(u), "team": team and {"id": team["id"], "name": team["name"]},
          "follow": {by_docket[w["key"]]: w["id"] for w in _all("watch", owner=u["id"]) if w["kind"] == "rule" and w["key"] in by_docket},
          "follow_orgs": {w["key"]: w["id"] for w in _all("watch", owner=u["id"]) if w["kind"] == "org"},
          "team_watch": [by_docket[w["key"]] for w in _all("watch", team=team["id"]) if w["kind"] == "rule" and w["key"] in by_docket] if team else [],
          "presence": _presence(u, team, shorts) if team else [], "asks": {}, "drafts": {}, "demo": False,
          "org": (_claim(u, team) or {}).get("slug")}  # fmt: skip
    del mine
    for c in _all("comment", owner=u["id"]):
        key = by_docket.get(c["docket"])
        if not key:
            continue
        me["demo"] = me["demo"] or bool(c.get("demo"))
        if c.get("status") != "submitted":
            me["drafts"][key] = c["id"]
            continue
        for a in _comment_asks(c) or []:
            me["asks"].setdefault(key, {})[a["id"]] = a["outcome"]
    out["me"] = me
    return out



@router.get("/api/developers")
def developers(request: Request) -> dict:
    base = str(request.base_url).rstrip("/")
    hide = ("/admin", "/me", "/metrics", "/review", "/team", "/home", "/watch", "/comments", "/requests", "/notifications",
            "/conversations", "/drafts", "/left", "/config", "/health", "/platform", "/developers", "/org-claimed", "/rules", "/prepare")  # fmt: skip
    public = []
    for path, ops in request.app.openapi().get("paths", {}).items():  # includes every router, on any FastAPI version
        if "get" in ops and path.startswith("/api/") and not any(x in path for x in hide):
            public.append({"method": "GET", "path": path, "doc": (ops["get"].get("description") or "").strip().split("\n")[0]})
    public.sort(key=lambda r: r["path"])
    built = [r for r in catalog() if r["status"] == "ready"]
    exports = []
    for r in built:
        exports.append({"rule": r["short"], "what": "Asks and EPA's verdicts", "rows": r["asks"], "href": f"/api/export/{r['key']}/asks.csv"})
        if r["has"]["sections"]:
            exports.append({"rule": r["short"], "what": "Sections and citing passages", "rows": len(_sections(r["docket"])["sections"]), "href": f"/api/export/{r['key']}/sections.csv"})
        if r["has"]["campaigns"]:
            exports.append({"rule": r["short"], "what": "Form-letter campaigns", "rows": len(_campaigns(r["docket"])["campaigns"]), "href": f"/api/export/{r['key']}/campaigns.csv"})
    return {"base": base, "endpoints": public, "exports": exports, "mcp": f"{base}/mcp/", "calendar": f"{base}/calendar.ics",
            "calendar_events": len(calendar_rows())}  # fmt: skip


def calendar_rows() -> list[dict]:
    """Rows for /calendar.ics when there is no database: the catalog's dated rules."""
    out = []
    for r in catalog():
        d = lambda k, r=r: date.fromisoformat(r[k]) if r.get(k) else None
        if r.get("demo_close"):
            continue  # a made-up deadline must not reach anyone's calendar
        out.append({"docket": r["docket"], "title": r["title"], "comments_close": d("comments_close"), "final_on": d("final_on")})
    return out


# ------------------------------------------------------------------ DEMO SEED (local dev, no database)
# Everything below is made up for the demo, except that it points at real rules, real sections and
# a real commenter in the outcome graph. Each row carries "demo": True.
DEMO_TEAM = "demo-undersigned"
DEMO_PEOPLE = ["Aidan", "Aadil", "Livia", "Rishi", "Andrew"]
DEMO_ORG = "association-of-metropolitan-water-agencies"  # the commenter the demo team "claims" (AMWA, the first-user persona)
DEMO_OPEN_DOCKET = "EPA-HQ-OW-2024-0592"  # perchlorate proposal; its real comment window closed 2026-03-09, and nothing pretends otherwise
LCRI, PFAS = "EPA-HQ-OW-2022-0801", "EPA-HQ-OW-2022-0114"


def seed_demo() -> None:
    if not SEEDED or DEMO_TEAM in teams._M["teams"]:
        return
    uid = lambda n: f"dev:{n.lower()}"
    ago = lambda **kw: (datetime.now(UTC) - timedelta(**kw)).isoformat()
    day = lambda n: str(date.today() + timedelta(days=n))
    T = teams._M
    T["teams"][DEMO_TEAM] = {"id": DEMO_TEAM, "name": "Undersigned", "org": "Harvard SEAS · AC215"}
    T["members"][DEMO_TEAM] = {uid(n): {"id": uid(n), "user_id": uid(n), "name": n, "email": f"{n.lower()}@example.test", "org_type": None,
                                        "photo": None, "role": "owner" if i == 0 else "member", "joined_at": ago(days=20 - i)}
                               for i, n in enumerate(DEMO_PEOPLE)}  # fmt: skip
    posts = [("Aidan", "joined", "started Undersigned", None, None, 20 * 24),
             ("Livia", "find", "Passages that cite § 141.85 Public education", "LCRI · Sections", "/rule/LCRI/sections?ref=141.85", 50),
             ("Rishi", "note", "Requested the perchlorate proposal. Waiting on approval before we can see sections.", None, "/rule/EPA-HQ-OW-2024-0592/overview", 30),
             ("Aadil", "draft", "Perchlorate comment, first pass", "2 of 4 points written", "/comments", 7),
             ("Andrew", "find", "Largest form-letter campaign on LCRI", "LCRI · Campaigns", "/rule/LCRI/campaigns", 3)]  # fmt: skip
    for i, (n, kind, label, detail, href, hours) in enumerate(posts):
        T["feed"].append({"id": i + 1, "team_id": DEMO_TEAM, "user_id": uid(n), "name": n, "kind": kind,
                          "item": {"label": label, "detail": detail, "href": href, "demo": True}, "at": ago(hours=hours)})  # fmt: skip
    # DEMO: where two teammates "are" on the map. Real heartbeats replace these as soon as that person opens a page.
    for n, st in (("Livia", {"page": "map", "label": "§ 141.85 Public education", "detail": "sec:141.85", "docket": "LCRI"}),
                  ("Rishi", {"page": "map", "label": "Perchlorate proposal", "detail": None, "docket": DEMO_OPEN_DOCKET})):
        T["status"][uid(n)] = {"status": {**st, "href": "/home", "demo": True}, "at": ago(hours=2)}
    D = {"demo": True}
    # No claim, watches or saved views are seeded: those come from the first-run flow, or from ?seed=demo,
    # which makes the same API calls a person would (web/src/chrome.js).
    note = "Demo text. This draft is placeholder wording for the prototype, not a real comment."
    _put("comment", "demo-pfas", {"docket": PFAS, "title": "Comment on the proposed PFAS standard", "status": "submitted", "submitted_on": "2023-05-30",
                                  "tracking": None, "org_slug": DEMO_ORG, "ask_ids": None, "body": note, "points": [], **D}, owner=uid("Aidan"))  # fmt: skip
    _put("comment", "demo-lcri", {"docket": LCRI, "title": "Comment on the proposed Lead and Copper Rule Improvements", "status": "submitted",
                                  "submitted_on": "2024-02-05", "tracking": None, "org_slug": DEMO_ORG, "ask_ids": None, "body": note, "points": [], **D},
         owner=uid("Aidan"))  # fmt: skip
    pts = lambda *xs: [{"label": l, "section": None, "done": d} for l, d in xs]
    _put("comment", "demo-perchlorate", {"docket": DEMO_OPEN_DOCKET, "title": "Comment on the proposed perchlorate regulation", "status": "draft",
                                         "body": note + "\n\n1. Compliance schedule.\n\n2. Monitoring frequency.\n\n3. Cost estimate.\n\n4. Public notification.",
                                         "points": pts(("Compliance schedule for small systems", True), ("Monitoring frequency", True), ("Cost estimate", True),
                                                       ("Public notification wording", True), ("Analytical methods", False)), **D}, owner=uid("Aidan"))  # fmt: skip
    _put("comment", "demo-perchlorate-aadil", {"docket": DEMO_OPEN_DOCKET, "title": "Perchlorate comment, first pass", "status": "draft", "body": note,
                                               "points": pts(("Monitoring waivers", True), ("Laboratory capacity", True), ("Reporting", False), ("State primacy", False)), **D},
         owner=uid("Aadil"))  # fmt: skip
    for i, (sec, who, status, due) in enumerate((("§ 141.84", "Aadil", "Reading", 2), ("§ 141.85", "Livia", "Drafting", 3),
                                                  ("§ 141.86", "Rishi", "In review", 4), ("§ 141.92", "Aidan", "Reading", 4), ("§ 141.90", None, "Not started", 5))):  # fmt: skip
        _put("assign", f"demo-a{i}", {"docket": LCRI, "section": sec, "owner_id": who and uid(who), "status": status, "due": day(due), "by": "Aidan", **D}, team=DEMO_TEAM)
    _put("memo", f"team:{DEMO_TEAM}", {"by": "Livia", **D, "body": (
        "Plan for the perchlorate comment (demo text).\n\n"
        "We read how commenters argued the lead and copper sections first, because the same utilities and states will comment again.\n\n"
        "Aadil reads the passages that cite § 141.84. Livia drafts the public education point from § 141.85. "
        "Rishi checks our wording against EPA's past answers with the coach. Andrew pulls the campaign letters.\n\n"
        "Open question: do we file as one comment or one per section?")}, team=DEMO_TEAM)  # fmt: skip
    def aged(kind: str, id_: str, hours: float) -> None:  # seeded rows should not all read "edited 1 min ago"
        _M[kind][id_]["updated_at"] = _M[kind][id_]["created_at"] = ago(hours=hours)

    for kind, id_, h in (("comment", "demo-perchlorate", 5), ("comment", "demo-perchlorate-aadil", 7), ("memo", f"team:{DEMO_TEAM}", 26),
                         ("comment", "demo-pfas", 24 * 30), ("comment", "demo-lcri", 24 * 30)):  # fmt: skip
        aged(kind, id_, h)
    req = lambda n, why: {"id": uid(n), "name": n, "org": "Harvard SEAS · AC215", "why": why, "at": ago(days=2)}
    hist = lambda *s: [{"state": x, "at": ago(hours=40 - 10 * i), "by": "Aidan" if i else "requester"} for i, x in enumerate(s)]
    _put("request", DEMO_OPEN_DOCKET, {"title": "National Primary Drinking Water Regulation for Perchlorate", "state": "collect", **D,
                                       "requesters": [req("Rishi", "We are drafting a comment and want the sections view."), req("Livia", "Same docket."), req("Andrew", None)],
                                       "history": hist("waiting", "collect")})  # fmt: skip
    _put("request", "EPA-HQ-OW-2023-0469", {"title": "Revisions To Establish the Sixth Unregulated Contaminant Monitoring Rule (UCMR 6) for Public Water Systems",
                                            "state": "waiting", **D, "requesters": [req("Aadil", "Want to see which sections utilities cite.")], "history": hist("waiting")})  # fmt: skip
    _put("request", "EPA-HQ-OW-2022-0946", {"title": "Drinking Water Contaminant Candidate List 6-Draft", "state": "link", **D,
                                            "requesters": [req("Andrew", "Comparing with CCL 5.")], "history": hist("waiting", "collect", "split", "link")})  # fmt: skip
    for id_, h in ((DEMO_OPEN_DOCKET, 26), ("EPA-HQ-OW-2023-0469", 48), ("EPA-HQ-OW-2022-0946", 10)):
        aged("request", id_, h)


seed_demo()
