"""Find my comment: what EPA said back to one commenter, at /my-comment.

EPA's response-to-comments document is organized by topic, not by commenter. Each rule's
entries.parquet already has one row per quoted comment with its Regulations.gov ID, so a commenter
can type their comment ID (or just its number, with a rule picked) or their organization's name and
get every entry that cites them, grouped by EPA's response.

Where Oversight tied an entry to an ask (the org records in details.json), the group links to that
ask and its verdict. A comment ID that is in the docket's letters but never quoted is reported as
not answered individually; an ID we cannot find at all is reported as not found.
"""

from __future__ import annotations

import math
import re
from collections import defaultdict
from functools import lru_cache

import pandas as pd
from fastapi import APIRouter

import asks_api as A
import config
import hub
import letter_sources
import platform_api as P
from store import available, org_key

router = APIRouter()

EXCERPT_CHARS = 1500
RESPONSE_CHARS = 4000
MAX_CHOICES = 20

# "Please see the EPA response to comment code 9.7 in this ..." (LCRI) and
# "Please see section 15.1 of the EPA response in this ..." (PFAS): the answer is the topic's own response.
_POINTER = re.compile(r"^\s*Please see (?:the EPA responses? to comment codes?|section)\s+([0-9][0-9.]*[0-9])", re.IGNORECASE)
_ID = re.compile(r"^(?P<docket>[A-Za-z0-9]+(?:-[A-Za-z0-9]+)*?)-(?P<n>\d{1,6})$")
_NUM = re.compile(r"^#?\s*(?P<n>\d{1,6})$")


def _norm(s) -> str:
    return "" if s is None or (isinstance(s, float) and math.isnan(s)) else " ".join(str(s).split())


def _num(record_id) -> int | None:
    m = re.search(r"-(\d+)$", str(record_id or ""))
    return int(m.group(1)) if m else None


def rules() -> list[dict]:
    """Rules whose response document quotes commenters by ID: the ones this page can search."""
    out = []
    for d, m in available(config.DATA_ROOT).items():
        n = len(hub._S(d).entries)
        if n:
            out.append({"key": m.get("short") or d, "docket": d, "title": m.get("title") or d, "entries": n})
    return sorted(out, key=lambda r: -r["entries"])


# ------------------------------------------------------------------ per-rule lookups, built once
@lru_cache(maxsize=8)
def _lookup(docket: str) -> dict:
    st = hub._S(docket)
    e = st.entries.reset_index(drop=True)
    by_num: dict[int, list[int]] = defaultdict(list)
    for i, r in enumerate(e["record_id"].tolist() if "record_id" in e else []):
        n = _num(r)
        if n is not None and str(r).upper().startswith(docket.upper()):
            by_num[n].append(i)
    # the ask each quoted excerpt was tied to, from the organization records
    asks: dict[tuple[str, str], list[tuple[str, str]]] = defaultdict(list)
    for nid, n in st.nodes.items():
        if n["kind"] != "org":
            continue
        for x in st.details.get(nid, {}).get("entries", []):
            if x.get("ask") and x.get("record_id"):
                asks[(x["record_id"], _norm(x.get("excerpt")))].append((x["ask"], x.get("side") or "for"))
    by_org: dict[str, list[int]] = defaultdict(list)
    for i, o in enumerate(e["organization"].tolist() if "organization" in e else []):
        by_org[str(o)].append(i)
    return {"entries": e, "by_num": by_num, "asks": asks, "by_org": by_org}


def _docket_ids(docket: str) -> set[str] | None:
    """Every comment ID we hold letters for on this docket, or None when we hold none."""
    p = P._data_root() / "letters" / docket / "letters.parquet"
    if not p.exists():
        return None
    return _letter_ids(str(p))


@lru_cache(maxsize=4)
def _letter_ids(path: str) -> set[str]:
    return set(pd.read_parquet(path, columns=["record_id"])["record_id"].dropna().astype(str))


def _ask(docket: str, nid: str, side: str) -> dict | None:
    ix = A._index(docket)
    row = ix["by_id"].get(A._pub(ix["short"], nid))
    if not row:
        return None
    cite = hub._S(docket).cites.get(nid) or {}
    return {"id": row["id"], "text": row["text"], "verdict": row["verdict"], "side": side,
            "quote": _norm(row.get("quote")) or None, "pdf_page": cite.get("page")}  # fmt: skip


def _groups(docket: str, idx: list[int]) -> list[dict]:
    """The entries at these rows, one group per distinct EPA response, in document order."""
    L = _lookup(docket)
    st = hub._S(docket)
    e = L["entries"]
    groups: dict[str, dict] = {}
    for i in sorted(set(idx)):
        r = e.iloc[i]
        resp = _norm(r.get("response"))
        m = _POINTER.match(resp)
        key = f"topic:{m.group(1)}" if m else resp  # every pointer to one topic response is that one answer
        g = groups.get(key)
        if g is None:
            code = m.group(1) if m else _norm(r.get("code")) or None
            topic = st.nodes.get(f"topic:{code}", {}).get("label") if code else None
            g = groups[key] = {"response": None if m else resp[:RESPONSE_CHARS] or None, "cut": len(resp) > RESPONSE_CHARS,
                                "pointer": bool(m), "code": code, "topic": topic, "count": 0, "pages": [], "asks": [], "entries": []}  # fmt: skip
        page = _norm(r.get("page")) or None
        if page and page not in g["pages"]:
            g["pages"].append(page)
        rid = _norm(r.get("record_id")) or None
        for nid, side in L["asks"].get((rid, _norm(r.get("excerpt"))), []):
            a = _ask(docket, nid, side)
            if a and a["id"] not in {x["id"] for x in g["asks"]}:
                g["asks"].append(a)
        ex = _norm(r.get("excerpt"))
        g["entries"].append({"excerpt": ex[:EXCERPT_CHARS], "cut": len(ex) > EXCERPT_CHARS, "page": page, "record_id": rid,
                             "organization": _norm(r.get("organization")) or None, "code": _norm(r.get("code")) or None})  # fmt: skip
        g["count"] += 1
    return list(groups.values())


def _rule_head(docket: str) -> dict:
    st = hub._S(docket)
    return letter_sources.mark({"key": st.short, "docket": docket, "title": st.meta.get("title") or docket,
                                "pdf": (st.dir / "rtc.pdf").exists()})  # fmt: skip


def _result(docket: str, idx: list[int]) -> dict:
    gs = _groups(docket, idx)
    return {"rule": _rule_head(docket), "entries": sum(g["count"] for g in gs), "responses": len(gs), "groups": gs}


# ------------------------------------------------------------------ the three kinds of query
def _by_comment(dockets: list[str], n: int) -> dict:
    found = []
    for d in dockets:
        idx = _lookup(d)["by_num"].get(n, [])
        if idx:
            found.append(_result(d, idx))
    if len(found) > 1:  # the same number on two dockets is two different comments
        ids = [next(x["record_id"] for g in r["groups"] for x in g["entries"] if x["record_id"]) for r in found]
        return {"status": "choose_rule", "kind": "comment", "ids": [{"id": i, "rule": r["rule"]} for i, r in zip(ids, found)], "results": []}
    if found:
        rids = [x["record_id"] for r in found for g in r["groups"] for x in g["entries"] if x["record_id"]]
        names = sorted({x["organization"] for r in found for g in r["groups"] for x in g["entries"] if x["organization"]})
        return {"status": "found", "kind": "comment", "comment": _comment(rids[0], names), "results": found}
    # not quoted: is it in the docket at all?
    for d in dockets:
        ids = _docket_ids(d) or set()
        rid = next((x for x in (f"{d}-{n:04d}", f"{d}-{n}") if x in ids), None)
        if rid:
            return {"status": "not_cited", "kind": "comment", "comment": _comment(rid, []), "rule": _rule_head(d), "results": []}
    rid = f"{dockets[0]}-{n:04d}" if len(dockets) == 1 else None
    return {"status": "not_found", "kind": "comment", "comment": rid and _comment(rid, []), "results": [],
            "checked": [_rule_head(d) for d in dockets],
            "docket_listed": all(_docket_ids(d) is not None for d in dockets)}  # fmt: skip


def _comment(rid: str, names: list[str]) -> dict:
    return {"id": rid, "url": f"https://www.regulations.gov/comment/{rid}", "names": names}


def _by_org(dockets: list[str], q: str, key: str | None = None) -> dict:
    """Entries filed under one organization. A query that fits several organizations returns them to
    choose from; each choice carries the key that selects it exactly."""
    acr = hub.org_index()["acronyms"]
    canon = lambda name: acr.get(org_key(name), org_key(name))  # "AWWA" alone is the AWWA
    ql = q.lower()
    target = key or acr.get(ql.replace(".", ""), org_key(q))
    pick: dict[str, list[tuple[str, str]]] = defaultdict(list)
    for d in dockets:
        for name in _lookup(d)["by_org"]:
            c = canon(name)
            if c and (c == target if key else (c == target or ql in name.lower())):
                pick[c].append((d, name))
    if not pick:
        return {"status": "not_found", "kind": "org", "query": q, "results": [], "checked": [_rule_head(d) for d in dockets]}
    size = lambda names: sum(len(_lookup(d)["by_org"][n]) for d, n in names)
    if len(pick) > 1:
        choices = [{"key": c, "name": max(names, key=lambda x: len(_lookup(x[0])["by_org"][x[1]]))[1], "entries": size(names),
                    "rules": sorted({hub._S(d).short for d, _ in names})} for c, names in pick.items()]  # fmt: skip
        choices.sort(key=lambda c: -c["entries"])
        return {"status": "choose", "kind": "org", "query": q, "choices": choices[:MAX_CHOICES],
                "more": max(0, len(choices) - MAX_CHOICES), "results": []}  # fmt: skip
    c, names = next(iter(pick.items()))
    found = []
    for d in dockets:
        idx = [i for dd, n in names if dd == d for i in _lookup(d)["by_org"][n]]
        if idx:
            found.append(_result(d, idx))
    label = max(names, key=lambda x: len(_lookup(x[0])["by_org"][x[1]]))[1]
    return {"status": "found", "kind": "org", "query": q, "org": {"key": c, "name": label, "names": sorted({n for _, n in names})}, "results": found}


def find(q: str, rule: str | None = None, org: str | None = None) -> dict:
    q = _norm(q)
    rs = rules()
    base = {"query": q, "rules": rs}
    if not q:
        return {**base, "status": "empty", "results": []}
    every = [r["docket"] for r in rs]
    picked = None
    if rule:
        try:
            picked = A._docket(rule)
        except Exception:  # noqa: BLE001 (an unknown rule key searches every rule)
            picked = None
    m = _ID.match(q)
    if m and not m.group("docket").isdigit() and "-" in m.group("docket"):
        docket = next((d for d in available(config.DATA_ROOT) if d.lower() == m.group("docket").lower()), None)
        if not docket:
            return {**base, "status": "unknown_rule", "kind": "comment", "docket": m.group("docket").upper(),
                    "comment": _comment(q.upper(), []), "results": []}  # fmt: skip
        if docket not in every:
            return {**base, "status": "no_names", "kind": "comment", "rule": _rule_head(docket),
                    "comment": _comment(q.upper(), []), "results": []}  # fmt: skip
        return {**base, **_by_comment([docket], int(m.group("n")))}
    m = _NUM.match(q)
    if m:
        return {**base, **_by_comment([picked] if picked in every else every, int(m.group("n")))}
    return {**base, **_by_org([picked] if picked in every else every, q, org or None)}


@router.get("/api/my-comment")
def my_comment(q: str = "", rule: str | None = None, org: str | None = None) -> dict:
    """Every response entry in EPA's document that cites a comment ID or an organization.
    q: a full comment ID, its trailing number (with rule), or a name. org: a key from a choice."""
    return find(q, rule, org)
