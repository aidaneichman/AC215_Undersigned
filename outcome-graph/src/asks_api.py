"""The Ask as a page: one request, its backers, EPA's answer and the text change, at /ask/<id>.

Also the rule grid (/rules/<key>: one row per ask), the command palette search, saved grid views,
confirm/flag on an ask's links, and the one call the shared page chrome makes.

Public ask ids are `<SHORT>-<code>-<n>` (LCRI-9.7-2 is node ask:9.7:2 in the LCRI graph), so a link
reads as what it is and is unique across rules.
"""

from __future__ import annotations

import re
import uuid
from collections import Counter, defaultdict
from functools import lru_cache

import pandas as pd
from fastapi import APIRouter, HTTPException, Request
from pydantic import BaseModel

import config
import hub
import letter_sources
import platform_api as P
from provenance import TEXT_LABEL, VIA_LABEL, linker_view, pick_section, text_state
from store import available

router = APIRouter()

TYPE_LABEL = {"utility": "Utility", "trade": "Trade group", "state": "State", "local": "Local government", "advocacy": "Advocacy",
              "industry": "Industry", "individual": "Individuals", "academic": "Academic", "labor": "Labor", "federal": "Federal",
              "campaign": "Form-letter campaign", "other": "Other", "unknown": "Unknown", "none": "No backers on record"}  # fmt: skip
VERDICTS = ["adopted", "partly_adopted", "declined", "clarified", "already_required"]


def _docket(key: str) -> str:
    k = key.lower()
    for d, m in available(config.DATA_ROOT).items():
        if d.lower() == k or str(m.get("short") or "").lower() == k:
            return d
    raise HTTPException(404, f"No outcome record for {key}")


def _pub(short: str, nid: str) -> str:
    _, code, n = nid.split(":")
    return f"{short}-{code}-{n}"


def _parse(pid: str) -> tuple[str, str]:
    m = re.match(r"^([A-Za-z0-9]+)-([0-9A-Za-z.]+)-(\d+)$", pid)
    if not m:
        raise HTTPException(404, "Not an ask id")
    return _docket(m.group(1)), f"ask:{m.group(2)}:{m.group(3)}"


def _sec_num(sid: str) -> str:
    return sid.split(":", 1)[1]


# 40 CFR headings for sections EPA cited but these rules did not amend, so no Federal Register text in the data carries them
_CFR = {"141.3": "Coverage", "141.23": "Inorganic chemical sampling and analytical requirements", "141.27": "Alternate analytical techniques",
        "141.29": "Monitoring of consecutive public water systems", "141.33": "Record maintenance",
        "141.40": "Monitoring requirements for unregulated contaminants", "141.42": "Special monitoring for corrosivity characteristics",
        "141.62": "Maximum contaminant levels for inorganic contaminants", "141.155": "Report delivery and recordkeeping",
        "141.203": "Tier 2 Public Notice: Form, manner, and frequency of notice", "141.205": "Content of the public notice",
        "142.4": "State and local authority", "142.10": "Requirements for a determination of primary enforcement responsibility",
        "142.11": "Initial determination of primary enforcement responsibility", "142.12": "Revision of State programs"}  # fmt: skip


@lru_cache(maxsize=1)
def _all_headings() -> dict[str, dict[str, str]]:
    """Full section headings per docket ("Sec.  141.81  Applicability of ... to\\nsmall, medium, and large water systems.")
    from the Federal Register text of each rule's proposal and final rule. Within a docket the later document wins."""
    import json

    out: dict[str, dict[str, str]] = defaultdict(dict)
    base = (config.DATA_ROOT or P._data_root()).parent / "raw" / "federal_register"
    docs = []
    for t in base.glob("EPA-HQ-OW-*/*.txt") if base.exists() else []:
        try:
            meta = json.loads(t.with_suffix(".json").read_text())
        except (OSError, ValueError):
            meta = {}
        docs.append((meta.get("publication_date") or "", t))
    for _, t in sorted(docs):
        lines = t.read_text(errors="ignore").splitlines()
        for i, line in enumerate(lines):
            m = re.match(r"^Sec\.\s+(14[12]\.\d+)\s{2,}([A-Z].*)$", line)
            if not m:
                continue
            head = m.group(2).strip()
            j = i + 1
            while not head.endswith(".") and j < len(lines) and lines[j].strip() and j - i < 3:
                head += " " + lines[j].strip()
                j += 1
            head = re.sub(r"\s+", " ", head).replace("--", ": ").rstrip(".").strip()
            if 3 < len(head) < 160:
                out[t.parent.name][m.group(1)] = head
    return dict(out)


def _heading(num: str, docket: str | None) -> str | None:
    H = _all_headings()
    if docket and num in H.get(docket, {}):
        return H[docket][num]
    return next((h[num] for h in H.values() if num in h), None) or _CFR.get(num)


def _sec_title(n: dict, docket: str | None = None) -> str:
    full = _heading(n["id"].split(":", 1)[1], docket)
    if full:
        return full
    t = (n.get("title") or "").rstrip(".")
    return t + " …" if re.search(r"\b(to|and|of|for|in|the)$", t) else t  # the graph keeps the first line of a wrapped heading


def _primary_type(types: Counter) -> str:
    org = {k: v for k, v in types.items() if k not in ("individual", "unknown")}
    if org:
        return max(org.items(), key=lambda kv: (kv[1], kv[0]))[0]
    return "individual" if types else "none"


# ------------------------------------------------------------------ the MS3 section linker's answers (jobs/link_excerpts.py)
def _norm(s: str | None) -> str:
    return " ".join(str(s or "").split())


def _ekey(excerpt: str) -> str:
    import hashlib

    return hashlib.sha1(_norm(excerpt).encode()).hexdigest()[:12]


@lru_cache(maxsize=4)
def _linker(docket: str) -> dict:
    """linker.json next to graph.json, or an empty record when the linker has not run on this rule."""
    import json

    p = hub._S(docket).dir / "linker.json"
    if not p.exists():
        return {"model": None, "sections": 0, "excerpts": {}}
    return json.loads(p.read_text())


def _cutoff(lk: dict) -> float:
    return float((lk.get("model") or {}).get("margin_cutoff") or 0.0)


def _pick_excerpt(N: dict, exs: list[dict]) -> dict | None:
    """The backer excerpt the Ask page shows: organizations before individuals, then the most active
    commenter, then a mid-length excerpt."""
    exs = [x for x in exs if x["side"] == "for" and x["excerpt"].strip()]
    exs.sort(key=lambda x: (not N[x["org"]].get("slug"), -N[x["org"]].get("comments", 0), abs(len(x["excerpt"]) - 500)))
    return exs[0] if exs else None


# ------------------------------------------------------------------ per-rule index, built once
@lru_cache(maxsize=4)
def _index(docket: str) -> dict:
    st = hub._S(docket)
    short = st.short
    N = st.nodes
    chapters = {n["chapter"]: n["label"] for n in N.values() if n["kind"] == "chapter"}
    # what each commenter wrote, per ask, from the organization records (LCRI and PFAS; LCRR has none)
    excerpts: dict[str, list[dict]] = defaultdict(list)
    for nid, n in N.items():
        if n["kind"] != "org":
            continue
        for e in st.details.get(nid, {}).get("entries", []):
            if e.get("ask"):
                excerpts[e["ask"]].append({"org": nid, "record_id": e.get("record_id"), "excerpt": e.get("excerpt") or "", "side": e.get("side")})
    # form-letter campaigns (LCRI): letter id -> campaign size
    camp_of: dict[str, tuple[str, int]] = {}
    base = P._data_root() / "campaigns" / docket
    if (base / "campaigns.parquet").exists():
        camp = pd.read_parquet(base / "campaigns.parquet").set_index("campaign_id").n_letters
        asg = pd.read_parquet(base / "assignments.parquet").dropna(subset=["campaign_id"])
        camp_of = {r.letter_id: (r.campaign_id, int(camp.get(r.campaign_id, 0))) for r in asg.itertuples()}
    lk = _linker(docket)
    cut = _cutoff(lk)
    rows, by_id = [], {}
    for nid, n in N.items():
        if n["kind"] != "ask":
            continue
        adj = st.adj.get(nid, [])
        topic = next((o for o, e in adj if e["kind"] == "asked_in"), None)
        direct = {o: e["weight"] for o, e in adj if e["kind"] == "about"}
        tcand = {o: e["weight"] for o, e in st.adj.get(topic, []) if e["kind"] == "cites" and N[o]["kind"] == "section"} if topic else {}
        words = set(_WORD.findall(n["label"].lower()))

        def order(cand: dict) -> list[str]:  # most cited first, then the heading that shares the most words with the ask
            return sorted(cand, key=lambda sec: (-cand[sec], -len(words & set(_WORD.findall((N[sec].get("title") or "").lower()))),  # noqa: B023 (called within the same iteration)
                                               [int(x) if x.isdigit() else 0 for x in _sec_num(sec).split(".")]))

        shown = _pick_excerpt(N, excerpts.get(nid, []))
        ek = shown and _ekey(shown["excerpt"])
        lx = lk["excerpts"].get(ek) if ek else None
        cited = [f"sec:{c['sec']}" for c in (lx or {}).get("cited") or [] if f"sec:{c['sec']}" in N]
        model = lx and {"top": [[f"sec:{s}", x] for s, x in lx["top"] if f"sec:{s}" in N], "margin": lx["margin"]}
        if model and (not model["top"] or model["top"][0][0] != f"sec:{lx['top'][0][0]}"):
            model = None  # the linker's first pick is not a section in this graph
        sec0, via = pick_section(order(direct), cited, model, order(tcand), cut)
        rest = order(direct) or order(tcand)
        secs = ([sec0] if sec0 else []) + [s for s in rest if s != sec0]
        sup = [o for o, e in adj if e["kind"] == "supports"]
        opp = [o for o, e in adj if e["kind"] == "opposes"]
        types = Counter(N[o].get("stakeholder") or "unknown" for o in sup)
        named = sorted((o for o in sup if N[o].get("slug")), key=lambda o: -N[o].get("comments", 0))
        camps = {camp_of[x["record_id"]] for x in excerpts.get(nid, []) if x["record_id"] in camp_of}
        big = max(camps, key=lambda c: c[1]) if camps else None
        d = st.details.get(nid, {})
        tstate = text_state(n.get("verdict"), d.get("final_rule_change") if "final_rule_change" in d else n.get("changed"))
        row = {"id": _pub(short, nid), "nid": nid, "key": short, "docket": docket, "text": n["label"], "verdict": n.get("verdict"),
               "changed": tstate == "changed", "tstate": tstate, "ekey": ek, "code": n.get("code"), "topic": topic and N[topic]["label"],
               "chapter": chapters.get(n.get("chapter"), ""), "who": n.get("who"),
               "sec": sec0 and _sec_num(sec0), "sec_title": sec0 and _sec_title(N[sec0], docket), "secs": [_sec_num(s) for s in secs],
               "sec_via": via, "backers": len(sup), "opposed": len(opp), "types": dict(types), "btype": _primary_type(types),
               "top": [N[o]["label"] for o in named[:3]], "campaign": big and big[1], "campaign_id": big and big[0],
               "excerpts": n.get("for", 0) + n.get("against", 0), "quote": d.get("quote"), "frc": d.get("final_rule_change")}  # fmt: skip
        rows.append(row)
        by_id[row["id"]] = row
    rows.sort(key=lambda r: ([int(x) if x.isdigit() else 0 for x in (r["code"] or "0").split(".")], int(r["nid"].rsplit(":", 1)[1])))
    by_topic, by_sec = defaultdict(list), defaultdict(list)
    for r in rows:
        by_topic[r["code"]].append(r["id"])
        if r["sec"]:
            by_sec[r["sec"]].append(r["id"])
    return {"rows": rows, "by_id": by_id, "excerpts": excerpts, "by_topic": by_topic, "by_sec": by_sec, "short": short,
            "title": st.meta.get("title"), "changed": sum(r["changed"] for r in rows)}  # fmt: skip


# ------------------------------------------------------------------ verification (confirm / flag), in memory or Postgres
def _verifs() -> dict[str, dict]:
    out: dict[str, dict] = defaultdict(lambda: {"confirm": 0, "flag": 0, "demo": False})
    for v in P._all("verify"):
        o = out[v["ask"]]
        o[v["action"]] += 1
        o["demo"] = o["demo"] or bool(v.get("demo"))
    return out


def _grid_row(r: dict, ver: dict) -> dict:
    v = ver.get(r["id"])
    keep = ("id", "text", "verdict", "changed", "tstate", "sec", "sec_title", "sec_via", "backers", "btype", "top", "campaign", "topic", "code", "who")
    return {**{k: r[k] for k in keep}, "verified": v["confirm"] if v else 0, "flagged": v["flag"] if v else 0, "vdemo": bool(v and v["demo"])}


def _rule_head(docket: str) -> dict:
    r = P._rule(docket)
    return letter_sources.mark({k: r.get(k) for k in ("docket", "key", "short", "title", "agency", "proposed_on", "final_on", "comments_close", "fr_url", "fr_cite", "asks", "verdicts")})


@router.get("/api/grid/{key}")
def grid(key: str) -> dict:
    docket = _docket(key)
    ix = _index(docket)
    ver = _verifs()
    st = hub._S(docket)
    secs = [{"num": _sec_num(n["id"]), "title": _sec_title(n, docket), "changed": n.get("changed") or 0}
            for n in st.nodes.values() if n["kind"] == "section"]  # fmt: skip
    return {"rule": _rule_head(docket), "changed": ix["changed"], "rows": [_grid_row(r, ver) for r in ix["rows"]], "linked": _linked(docket),
            "sections": sorted(secs, key=lambda s: [int(x) if x.isdigit() else 0 for x in s["num"].split(".")]),
            "has_backers": any(r["backers"] for r in ix["rows"]), "has_campaigns": any(r["campaign"] for r in ix["rows"])}  # fmt: skip


def _linked(docket: str, per: int = 3) -> dict:
    """Per section: how many backer passages the linker ranked first there, and the highest-scoring few,
    each with the ask it backs. Empty when the linker has not run on this rule."""
    lk = _linker(docket)
    if not lk["excerpts"]:
        return {"model": None, "sections": {}}
    ix = _index(docket)
    N = hub._S(docket).nodes
    text = {_ekey(x["excerpt"]): x["excerpt"] for xs in ix["excerpts"].values() for x in xs}
    by: dict[str, list] = defaultdict(list)
    for k, x in lk["excerpts"].items():
        asks = [_pub(ix["short"], a) for a in x["asks"] if _pub(ix["short"], a) in ix["by_id"]]
        if asks and x["top"]:
            by[x["top"][0][0]].append((x["top"][0][1], k, x, asks))
    out = {}
    for sec, xs in by.items():
        xs.sort(key=lambda t: -t[0])
        out[sec] = {"n": len(xs), "sure": sum(x["margin"] >= _cutoff(lk) for _, _, x, _ in xs),
                    "items": [{"ask": asks[0], "org": N.get(x["org"], {}).get("label"), "score": round(sc, 3), "sure": x["margin"] >= _cutoff(lk),
                               "text": _norm(text.get(k))[:220]} for sc, k, x, asks in xs[:per]]}  # fmt: skip
    m = lk["model"] or {}
    return {"model": {"run": m.get("run"), "acc1": (m.get("test_acc@1") or [None])[0], "passages": len(lk["excerpts"]), "of": lk["sections"]}, "sections": out}


# ------------------------------------------------------------------ one ask
def _letter_text(docket: str) -> pd.Series | None:
    p = P._data_root() / "letters" / docket / "letters.parquet"
    if not p.exists():
        return None
    return _letters(str(p))


@lru_cache(maxsize=2)
def _letters(path: str) -> pd.DataFrame:
    return pd.read_parquet(path, columns=["letter_id", "text", "receive_date"]).set_index("letter_id")


def _they_asked(docket: str, ix: dict, row: dict) -> dict:
    """The best comment passage for this ask, in the letter's own text when we have the letter."""
    st = hub._S(docket)
    N = st.nodes
    exs = [x for x in ix["excerpts"].get(row["nid"], []) if x["side"] == "for" and x["excerpt"].strip()]
    x = _pick_excerpt(N, exs)
    if not x:
        return {"kind": "ask", "text": row["text"], "note": "No comment excerpt is linked to this ask. This is the ask as summarized from EPA's response document."}
    org = N[x["org"]]
    out = {"kind": "excerpt", "text": x["excerpt"], "org": org["label"], "slug": org.get("slug"), "record_id": x["record_id"],
           "url": x["record_id"] and f"https://www.regulations.gov/comment/{x['record_id']}", "others": len(exs) - 1,
           "note": "Excerpt as EPA quoted it in the response document."}  # fmt: skip
    L = _letter_text(docket)
    if L is not None and x["record_id"] in L.index:
        text = " ".join(str(L.loc[x["record_id"], "text"]).split())
        probe = " ".join(x["excerpt"].split())[:80]
        i = text.find(probe)
        if i >= 0:
            j = i + len(" ".join(x["excerpt"].split()))
            start = max(0, i - 320)
            s = text.rfind(". ", 0, start + 1)
            a = s + 2 if start > 0 and s >= 0 and start - s < 200 else start
            b = min(len(text), j + 320)
            k = text.find(". ", b)
            b = k + 1 if 0 <= k < b + 160 else b
            out.update(kind="context", before=("… " if a > 0 else "") + text[a:i], text=text[i:j], after=text[j:b] + (" …" if b < len(text) else ""),
                       note="The passage in the comment letter, with EPA's quoted excerpt highlighted.")  # fmt: skip
        when = L.loc[x["record_id"], "receive_date"]
        if pd.notna(when):
            out["date"] = str(when.date())
    return out


_WORD = re.compile(r"[a-z]{4,}")


def _final_text(docket: str, row: dict) -> dict:
    st = hub._S(docket)
    if not row["sec"]:
        return {"state": "nosection"}
    sid = f"sec:{row['sec']}"
    diff = st.details.get(sid, {}).get("diff", [])
    sec = {"num": row["sec"], "title": row["sec_title"], "edits": len(diff)}
    if row["tstate"] == "none":
        return {"state": "unchanged", "section": sec}
    if not diff:
        return {"state": "changed-nodiff" if row["tstate"] == "changed" else "edited-nodiff", "section": sec}
    want = set(_WORD.findall(f"{row['text']} {row['frc'] or ''}".lower()))

    def score(e: dict) -> float:
        t = set(_WORD.findall(" ".join(str(e.get(k) or "") for k in ("diff", "proposed", "final")).lower()))
        return len(want & t) / (len(want) or 1)

    ranked = sorted(diff, key=score, reverse=True)
    pick = [e for e in ranked[:2] if score(e) > 0.12] or ranked[:1]
    clip = lambda s: s if s is None or len(s) < 1400 else s[:1400] + " …"
    return {"state": "changed" if row["tstate"] == "changed" else "edited", "section": sec, "edits": [{k: clip(e.get(k)) for k in ("op", "marker", "diff", "proposed", "final")} for e in pick],
            "more": len(diff) - len(pick)}  # fmt: skip


@router.get("/api/asks/{pid}")
def one_ask(pid: str, request: Request) -> dict:
    return ask_data(pid, P._who(request))


def ask_data(pid: str, u: dict | None = None) -> dict:
    docket, nid = _parse(pid)
    ix = _index(docket)
    row = ix["by_id"].get(pid)
    if not row:
        raise HTTPException(404, "No such ask")
    st = hub._S(docket)
    N = st.nodes
    adj = st.adj.get(nid, [])
    sup = sorted((o for o, e in adj if e["kind"] == "supports"), key=lambda o: (not N[o].get("slug"), -N[o].get("comments", 0)))
    named = [{"name": N[o]["label"], "slug": N[o].get("slug"), "type": N[o].get("stakeholder")} for o in sup if N[o].get("slug")][:6]
    cite = st.cites.get(nid) or {}
    sims = []
    for sid in ix["by_topic"].get(row["code"], []) + [i for s in row["secs"] for i in ix["by_sec"].get(s, [])]:
        if sid != pid and sid not in [s["id"] for s in sims]:
            r = ix["by_id"][sid]
            sims.append({"id": sid, "text": r["text"], "verdict": r["verdict"], "changed": r["changed"], "backers": r["backers"],
                         "org": r["top"][0] if r["top"] else None, "why": "topic" if r["code"] == row["code"] else "section"})  # fmt: skip
        if len(sims) >= 8:
            break
    vs = [v for v in P._all("verify") if v["ask"] == pid]
    mine = next((v["action"] for v in vs if u and v["owner"] == u["id"]), None)
    watching = bool(u and P._get("askwatch", f"{u['id']}:{pid}"))
    head = _rule_head(docket)
    asked = _they_asked(docket, ix, row)
    lk = _linker(docket)
    lx = lk["excerpts"].get(row["ekey"]) if row["ekey"] else None
    if asked["kind"] != "ask":
        asked["link"] = {"cited": [{"sec": c["sec"], "raw": c["raw"], "title": _heading(c["sec"], docket)} for c in (lx or {}).get("cited") or []],
                         "model": linker_view(lx, row["sec"], _cutoff(lk), lk["sections"]),
                         "ran": bool(lk["excerpts"]), "acc1": ((lk.get("model") or {}).get("test_acc@1") or [None])[0]}  # fmt: skip
        if asked["link"]["model"]:
            for t in [asked["link"]["model"], *asked["link"]["model"]["alts"]]:
                t["title"] = _heading(t["sec"], docket)
    return {"id": pid, "nid": nid, "rule": head, "text": row["text"], "verdict": row["verdict"], "changed": row["changed"],
            "tstate": row["tstate"], "tlabel": TEXT_LABEL[row["tstate"]],
            "topic": row["topic"], "code": row["code"], "chapter": row["chapter"], "who": row["who"],
            "section": row["sec"] and {"num": row["sec"], "title": row["sec_title"], "via": row["sec_via"], "via_label": VIA_LABEL[row["sec_via"]],
                                       "all": row["secs"]},
            "backers": {"n": row["backers"], "opposed": row["opposed"], "types": row["types"], "named": named,
                        "excerpts": row["excerpts"], "recorded": bool(ix["excerpts"]) or any(r["backers"] for r in ix["rows"][:50])},
            "campaign": row["campaign"] and {"size": row["campaign"], "id": row["campaign_id"]},
            "asked": asked, "answer": {"quote": row["quote"], "page": cite.get("page"), "context": cite.get("context"),
                                       "pdf": f"/rtc/{row['key']}.pdf#page={cite['page']}" if cite.get("page") and (st.dir / "rtc.pdf").exists() else None,
                                       "frc": row["frc"]},
            "final": _final_text(docket, row), "similar": sims,
            "verify": {"confirm": sum(v["action"] == "confirm" for v in vs), "flag": sum(v["action"] == "flag" for v in vs),
                       "demo": any(v.get("demo") for v in vs), "mine": mine},
            "watching": watching, "signed_in": bool(u)}  # fmt: skip


class Verify(BaseModel):
    action: str  # confirm | flag | clear
    reason: str | None = None


@router.post("/api/asks/{pid}/verify")
def verify(pid: str, body: Verify, request: Request) -> dict:
    u = P._need(request)
    docket, _ = _parse(pid)
    if pid not in _index(docket)["by_id"]:
        raise HTTPException(404, "No such ask")
    vid = f"{pid}:{u['id']}"
    if body.action == "clear":
        P._del("verify", vid)
    elif body.action in ("confirm", "flag"):
        P._put("verify", vid, {"ask": pid, "action": body.action, "reason": (body.reason or "").strip()[:500] or None, "by": u["name"]}, owner=u["id"])
    else:
        raise HTTPException(400, "Unknown action")
    vs = [v for v in P._all("verify") if v["ask"] == pid]
    return {"confirm": sum(v["action"] == "confirm" for v in vs), "flag": sum(v["action"] == "flag" for v in vs),
            "demo": any(v.get("demo") for v in vs), "mine": None if body.action == "clear" else body.action}  # fmt: skip


@router.post("/api/asks/{pid}/watch")
def watch_ask(pid: str, request: Request) -> dict:
    u = P._need(request)
    docket, _ = _parse(pid)
    row = _index(docket)["by_id"].get(pid)
    if not row:
        raise HTTPException(404, "No such ask")
    wid = f"{u['id']}:{pid}"
    if P._get("askwatch", wid):
        P._del("askwatch", wid)
        return {"watching": False}
    P._put("askwatch", wid, {"ask": pid, "text": row["text"]}, owner=u["id"])
    return {"watching": True}


# ------------------------------------------------------------------ saved grid views
class ViewIn(BaseModel):
    name: str
    key: str
    qs: str = ""


@router.post("/api/views")
def save_view(body: ViewIn, request: Request) -> dict:
    u = P._need(request)
    name = body.name.strip()[:80]
    if not name:
        raise HTTPException(400, "Name the view.")
    key = _index(_docket(body.key))["short"]
    vid = uuid.uuid4().hex[:10]
    P._put("view", vid, {"name": name, "key": key, "qs": body.qs.lstrip("?")[:400]}, owner=u["id"])
    return {"id": vid, "views": _views(u)}


@router.delete("/api/views/{vid}")
def del_view(vid: str, request: Request) -> dict:
    u = P._need(request)
    v = P._get("view", vid)
    if not v or v["owner"] != u["id"]:
        raise HTTPException(404, "No such view")
    P._del("view", vid)
    return {"views": _views(u)}


def _views(u: dict) -> list[dict]:
    return [{"id": v["id"], "name": v["name"], "key": v["key"], "href": f"/rules/{v['key']}" + (f"?{v['qs']}" if v["qs"] else "") + ("&" if v["qs"] else "?") + f"view={v['id']}",
             "demo": bool(v.get("demo"))} for v in P._all("view", owner=u["id"])]  # fmt: skip


# ------------------------------------------------------------------ the shared chrome's one call
@router.get("/api/chrome")
def chrome(request: Request) -> dict:
    u = P._who(request)
    rules = [{"key": r["key"], "docket": r["docket"], "title": r["title"], "asks": r["asks"], "changed": _index(r["docket"])["changed"],
              "final_on": r["final_on"], "verdicts": r["verdicts"]}
             for r in P.catalog(u) if r["status"] == "ready"]  # fmt: skip
    out = {"me": None, "rules": rules, "dev": P.teams.DEV}
    if u:
        team = P._team(u)
        ready = {r["docket"]: r for r in rules}
        watched = []
        for w in P._all("watch", owner=u["id"]) + (P._all("watch", team=team["id"]) if team else []):
            if w["kind"] == "rule" and w["key"] not in [x["docket"] for x in watched]:
                r = ready.get(w["key"])
                title = r["title"] if r else next((x["title"] for x in P.catalog(u) if x["docket"] == w["key"]), w["key"])
                watched.append({"docket": w["key"], "key": r["key"] if r else w["key"], "title": title, "ready": bool(r), "demo": bool(w.get("demo"))})
        out.update(me={"name": u["name"], "id": u["id"]}, claim=P._claim(u, team), team=team and team["name"], watched=watched, views=_views(u))
    return out


# ------------------------------------------------------------------ command palette search
@lru_cache(maxsize=1)
def _find_index() -> list[tuple]:
    items = []
    for docket, m in available(config.DATA_ROOT).items():
        short = m.get("short") or docket
        items.append(("rule", f"{m.get('title')} {short} {docket}".lower(), {"label": m.get("title"), "hint": f"{short} · {docket}", "href": f"/rules/{short}"}))
        st = hub._S(docket)
        for n in st.nodes.values():
            if n["kind"] == "section":
                num = _sec_num(n["id"])
                items.append(("section", f"§ {num} {num} {n.get('title') or ''} {short}".lower(),
                              {"label": f"§ {num} {_sec_title(n, docket)}".strip(), "hint": short, "href": f"/rules/{short}?sec={num}"}))
        for r in _index(docket)["rows"]:
            items.append(("ask", f"{r['text']} {r['id']} {r['topic'] or ''}".lower(), {"label": r["text"], "hint": f"{short} · {r['sec'] and '§ ' + r['sec'] or r['topic'] or ''}",
                                                                                         "href": f"/ask/{r['id']}", "verdict": r["verdict"]}))
    for slug, o in hub.org_index()["orgs"].items():
        items.append(("org", f"{o['name']} {o.get('acronym') or ''} {slug.replace('-', ' ')}".lower(),
                      {"label": o["name"] + (f" ({o['acronym']})" if o.get("acronym") else ""), "hint": " · ".join(sorted(o.get("rules") or {})),
                       "href": f"/org/{slug}", "weight": o.get("excerpts", 0)}))
    return items


@router.get("/api/jump")
def jump(q: str = "", limit: int = 6, rule: str = "") -> dict:
    toks = re.findall(r"[a-z0-9§.]+", q.lower())
    if not toks:
        return {"q": q, "groups": []}
    hits: dict[str, list] = defaultdict(list)
    for kind, text, item in _find_index():
        if all(t in text for t in toks):
            word_hits = sum(bool(re.search(r"(^|[^a-z0-9])" + re.escape(t), text)) for t in toks)
            here = bool(rule) and str(item.get("hint", "")).upper().startswith(rule.upper())
            hits[kind].append((-word_hits, not here, -(item.get("weight") or 0), len(text), item))
    groups = []
    for kind, label in (("rule", "Rules"), ("section", "Sections"), ("org", "Organizations"), ("ask", "Asks")):
        h = sorted(hits.get(kind, []), key=lambda x: x[:4])
        if h:
            groups.append({"kind": kind, "label": label, "total": len(h), "items": [x[4] for x in h[: (limit * 2 if kind == "ask" else limit)]]})
    return {"q": q, "groups": groups}
