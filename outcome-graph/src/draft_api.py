"""The draft workspace, /rule/<docket>/draft: asks pinned to sections of a proposed rule, co-signers per
ask, the prior record for each ask, and a joint letter export.

None of the three rules with an outcome record is open for comment, so the workspace drafts against a
real proposal whose period has closed ("practice"). The outline is the proposed rule's own sections
(the paragraphs the proposal had, from the proposed-to-final diff), and the prior record includes that
rule's outcomes, so the page says so.

State lives in the platform store (memory in dev, Postgres when accounts are on), one record per draft,
shared by everyone who opens it. Co-signer invites are tokens bound to one ask: opening the link as
another user and accepting adds them to that ask's signers. The Teams invite joins a whole team and
moves you out of yours, so it does not fit a per-ask signature.
"""

from __future__ import annotations

import re
import secrets
import threading
from collections import defaultdict

from fastapi import APIRouter, HTTPException, Request
from pydantic import BaseModel

import config
import hub
import platform_api as P
import teams
from asks_api import _WORD, _docket, _index, _rule_head, _sec_num, _sec_title
from store import available

router = APIRouter()
_L = threading.Lock()

CHANGED = ("adopted", "partly_adopted")
NON_ANSWER = ("clarified", "already_required")
BIG = 3  # "3+ backers"
# the graph keeps only the first line of a wrapped CFR heading; these are the full headings
FULL_TITLE = {
    "141.81": "Applicability of corrosion control treatment steps to small, medium-size and large water systems",
    "141.85": "Public education and supplemental monitoring and mitigation requirements",
    "141.92": "Monitoring for lead in schools and child care facilities",
    "141.202": "Tier 1 Public Notice, form, manner, and frequency of notice",
    "142.19": "EPA review of State implementation of national primary drinking water regulations for lead and copper",
}
TYPE_NOUN = {"utility": "utilities", "trade": "trade groups", "state": "state agencies", "local": "local governments", "advocacy": "advocacy groups",
             "industry": "industry", "academic": "academics", "labor": "labor groups", "federal": "federal agencies", "other": "other organizations"}  # fmt: skip
_num_key = lambda n: [int(x) if x.isdigit() else 0 for x in n.split(".")]


def _title(num: str, node: dict) -> str:
    return FULL_TITLE.get(num) or _sec_title(node)


# ------------------------------------------------------------------ the proposed outline
def _outline(docket: str) -> list[dict]:
    """Sections the proposal had text in: any paragraph that is not 'added' in the final rule."""
    st = hub._S(docket)
    prior = _prior_counts()
    out = []
    for n in st.nodes.values():
        if n["kind"] != "section":
            continue
        diff = st.details.get(n["id"], {}).get("diff", [])
        paras = sum(e.get("op") != "added" for e in diff)
        if not paras:
            continue
        num = _sec_num(n["id"])
        out.append({"num": num, "title": _title(num, n), "paragraphs": paras, "prior": prior.get(num, 0)})
    return sorted(out, key=lambda s: _num_key(s["num"]))


def _all_rows() -> list[dict]:
    return [r for d in available(config.DATA_ROOT) for r in _index(d)["rows"]]


def _prior_counts() -> dict[str, int]:
    c: dict[str, int] = defaultdict(int)
    for r in _all_rows():
        if r["sec"]:
            c[r["sec"]] += 1
    return c


def _backed_keys() -> set[str]:
    """Rules whose record links backers to asks (LCRR has no organization records)."""
    return {d_rows[0]["key"] for d in available(config.DATA_ROOT) if (d_rows := _index(d)["rows"]) and any(r["backers"] for r in d_rows)}


# ------------------------------------------------------------------ the coach: numbers from the record, never a rewrite
def _rate(rows: list[dict]) -> dict:
    n = len(rows)
    a = sum(r["verdict"] in CHANGED for r in rows)
    return {"a": a, "n": n, "pct": round(100 * a / n) if n else None}


_SPECIFIC = re.compile(r"\(\s*[a-z0-9]{1,4}\s*\)|§|\bparagraph\b|\bsec(tion)?\.?\s*\d", re.IGNORECASE)
_HAS_NUM = re.compile(r"\d")


def coach(rows: list[dict], num: str, ask: dict, backed: set[str]) -> dict:
    """Pure: adoption rates on this section by backer count and type, and the three things to add.

    rows: every ask row from the record (asks_api._index rows). ask: the draft ask (text, evidence, signers).
    """
    here = [r for r in rows if r["sec"] == num]
    here_b = [r for r in here if r["key"] in backed]
    scope, pool = "section", here_b
    big = [r for r in pool if r["backers"] >= BIG]
    small = [r for r in pool if r["backers"] < BIG]
    if len(big) < 5 or len(small) < 5:  # too few on this section to say anything: use every backed rule
        scope, pool = "rules", [r for r in rows if r["key"] in backed]
        big = [r for r in pool if r["backers"] >= BIG]
        small = [r for r in pool if r["backers"] < BIG]
    types: dict[str, list] = defaultdict(list)
    for r in pool:
        if r["btype"] in TYPE_NOUN:
            types[r["btype"]].append(r)
    by_type = sorted(({"type": t, **_rate(rs)} for t, rs in types.items() if len(rs) >= 5), key=lambda x: (-(x["pct"] or 0), -x["n"]))
    nums = _rate([r for r in pool if _HAS_NUM.search(r["text"])])
    plain = _rate([r for r in pool if not _HAS_NUM.search(r["text"])])
    non = sum(r["verdict"] in NON_ANSWER for r in here)

    every = [r for r in rows if r["key"] in backed]
    overall = {"big": _rate([r for r in every if r["backers"] >= BIG]), "small": _rate([r for r in every if r["backers"] < BIG]),
               "rules": sorted({r["key"] for r in every})}  # fmt: skip
    lift = (_rate(big)["pct"] or 0) > (_rate(small)["pct"] or 0)
    best = by_type[0] if by_type else None

    signers = len(ask.get("signers") or [])
    text = ask.get("text") or ""
    ev = len(ask.get("evidence") or [])
    s_word = f"{signers} {'signer' if signers == 1 else 'signers'}"
    if lift:
        b_say = f"{s_word}. In the 3+ group." if signers >= BIG else f"{s_word}. Invite {BIG - signers} more to reach 3."
    else:
        b_say = f"{s_word}. Count alone did not help here" + (f", so pick co-signers by type: {TYPE_NOUN[best['type']]} led the best record." if best else ".")
    specific = bool(_SPECIFIC.search(text))
    num_lift = nums["n"] >= 10 and (nums["pct"] or 0) - (plain["pct"] or 0) >= 5
    todo = [
        {"what": "backers", "done": signers >= BIG, "say": b_say},
        {"what": "specificity", "done": specific,
         "say": "Names a paragraph." if specific else f"Name the paragraph in § {num} and the text you want instead."},
        {"what": "data", "done": ev > 0,
         "say": (f"{ev} evidence {'item' if ev == 1 else 'items'} attached." if ev
                 else "Attach the data behind it: costs, sample counts, number of systems affected.")},
    ]  # fmt: skip
    return {"scope": scope, "rules": sorted({r["key"] for r in pool}), "pool": len(pool), "section_asks": len(here),
            "big": _rate(big), "small": _rate(small), "types": by_type[:3], "numbers": nums, "plain": plain,
            "non_answer": {"k": non, "n": len(here)}, "todo": todo,
            "overall": overall, "lift": lift, "num_lift": num_lift}  # fmt: skip


def similar(rows: list[dict], num: str, text: str, title: str, limit: int = 8) -> list[dict]:
    """Asks on the same section number in any of the rules, closest wording first; topped up by wording alone."""
    want = set(_WORD.findall(f"{text} {title}".lower()))
    score = lambda r: len(want & set(_WORD.findall(r["text"].lower())))
    same = sorted((r for r in rows if r["sec"] == num), key=lambda r: (-score(r), -r["backers"], r["id"]))
    pick = [(r, "section") for r in same[:limit]]
    if len(pick) < 5 and text.strip():
        seen = {r["id"] for r, _ in pick}
        extra = sorted((r for r in rows if r["id"] not in seen and score(r) >= 3), key=lambda r: (-score(r), -r["backers"]))
        pick += [(r, "wording") for r in extra[: limit - len(pick)]]
    return [{"id": r["id"], "key": r["key"], "text": r["text"], "verdict": r["verdict"], "changed": r["changed"], "backers": r["backers"],
             "btype": r["btype"], "top": r["top"][:1], "sec": r["sec"], "why": why} for r, why in pick]  # fmt: skip


# ------------------------------------------------------------------ state
def _key(key: str) -> tuple[str, str]:
    d = _docket(key)
    return d, _index(d)["short"]


def _load(short: str) -> dict:
    return P._get("draft", short) or {"id": short, "key": short, "asks": [], "rev": 0}


def _save(short: str, d: dict) -> dict:
    d = {k: v for k, v in d.items() if k not in ("id", "owner", "team_id", "created_at", "updated_at")}
    d["rev"] = int(d.get("rev") or 0) + 1
    return P._put("draft", short, d)


def _signer(u: dict, role: str, demo: bool = False) -> dict:
    return {"id": u["id"], "name": u["name"], "role": role, "at": P._now(), **({"demo": True} if demo else {})}


def _find(d: dict, aid: str) -> dict:
    a = next((a for a in d["asks"] if a["id"] == aid), None)
    if not a:
        raise HTTPException(404, "No such draft ask")
    return a


def _view(docket: str, short: str, d: dict, u: dict | None) -> dict:
    head = _rule_head(docket)
    titles = {s["num"]: s["title"] for s in _outline(docket)}
    asks = sorted(d["asks"], key=lambda a: _num_key(a["sec"]))
    for a in asks:
        a["title"] = titles.get(a["sec"], "")
        a["mine"] = bool(u and any(s["id"] == u["id"] for s in a["signers"]))
    people = {s["id"]: s["name"] for a in asks for s in a["signers"]}
    return {"rule": head, "practice": True, "outline": _outline(docket), "asks": asks, "rev": d.get("rev", 0), "signers": len(people),
            "me": u and {"id": u["id"], "name": u["name"]}, "dev": teams.DEV, "demo": any(a.get("demo") for a in asks)}  # fmt: skip


@router.get("/api/draft/{key}")
def get_draft(key: str, request: Request) -> dict:
    docket, short = _key(key)
    return _view(docket, short, _load(short), P._who(request))


class NewAsk(BaseModel):
    sec: str


@router.post("/api/draft/{key}/asks")
def new_ask(key: str, body: NewAsk, request: Request) -> dict:
    u = P._need(request)
    docket, short = _key(key)
    if body.sec not in {s["num"] for s in _outline(docket)}:
        raise HTTPException(400, "That section is not in the proposed rule.")
    with _L:
        d = _load(short)
        a = next((a for a in d["asks"] if a["sec"] == body.sec), None)  # one ask per section
        if not a:
            a = {"id": secrets.token_hex(4), "sec": body.sec, "text": "", "evidence": [], "signers": [_signer(u, "author")], "by": u["name"]}
            d["asks"].append(a)
            d = _save(short, d)
    return {"id": a["id"], **_view(docket, short, d, u)}


class AskEdit(BaseModel):
    text: str


@router.patch("/api/draft/{key}/asks/{aid}")
def edit_ask(key: str, aid: str, body: AskEdit, request: Request) -> dict:
    P._need(request)
    _, short = _key(key)
    with _L:
        d = _load(short)
        _find(d, aid)["text"] = body.text[:2000]
        d = _save(short, d)
    return {"rev": d["rev"]}


@router.delete("/api/draft/{key}/asks/{aid}")
def delete_ask(key: str, aid: str, request: Request) -> dict:
    u = P._need(request)
    docket, short = _key(key)
    with _L:
        d = _load(short)
        a = _find(d, aid)
        if a["signers"] and a["signers"][0]["id"] != u["id"]:
            raise HTTPException(403, f"Only {a['signers'][0]['name']} can remove this ask.")
        d["asks"] = [a for a in d["asks"] if a["id"] != aid]
        d = _save(short, d)
    return _view(docket, short, d, u)


class EvidenceIn(BaseModel):
    text: str


@router.post("/api/draft/{key}/asks/{aid}/evidence")
def add_evidence(key: str, aid: str, body: EvidenceIn, request: Request) -> dict:
    u = P._need(request)
    docket, short = _key(key)
    t = body.text.strip()[:600]
    if not t:
        raise HTTPException(400, "Add a note or a link.")
    url = t if re.match(r"^https?://\S+$", t) else None
    with _L:
        d = _load(short)
        _find(d, aid)["evidence"].append({"id": secrets.token_hex(3), "kind": "link" if url else "text", "text": t, "url": url, "by": u["name"]})
        d = _save(short, d)
    return _view(docket, short, d, u)


@router.delete("/api/draft/{key}/asks/{aid}/evidence/{eid}")
def del_evidence(key: str, aid: str, eid: str, request: Request) -> dict:
    u = P._need(request)
    docket, short = _key(key)
    with _L:
        d = _load(short)
        a = _find(d, aid)
        a["evidence"] = [e for e in a["evidence"] if e["id"] != eid]
        d = _save(short, d)
    return _view(docket, short, d, u)


# ------------------------------------------------------------------ co-signer invites, one ask each
@router.post("/api/draft/{key}/asks/{aid}/invite")
def invite(key: str, aid: str, request: Request) -> dict:
    u = P._need(request)
    _, short = _key(key)
    a = _find(_load(short), aid)
    tok = secrets.token_urlsafe(9)
    P._put("draftinvite", tok, {"key": short, "ask": aid, "sec": a["sec"], "by": u["name"]}, owner=u["id"])
    return {"token": tok, "path": f"/rule/{short}/draft?invite={tok}"}


@router.get("/api/draft/invite/{token}")
def invite_info(token: str, request: Request) -> dict:
    inv = P._get("draftinvite", token)
    if not inv:
        raise HTTPException(404, "This invite link is not valid.")
    u = P._who(request)
    d = _load(inv["key"])
    a = next((a for a in d["asks"] if a["id"] == inv["ask"]), None)
    if not a:
        raise HTTPException(404, "The ask this invite was for has been removed.")
    return {"key": inv["key"], "ask": inv["ask"], "sec": inv["sec"], "by": inv["by"], "text": a["text"],
            "signed": bool(u and any(s["id"] == u["id"] for s in a["signers"]))}  # fmt: skip


class Join(BaseModel):
    token: str


@router.post("/api/draft/{key}/join")
def join(key: str, body: Join, request: Request) -> dict:
    u = P._need(request)
    docket, short = _key(key)
    inv = P._get("draftinvite", body.token)
    if not inv or inv["key"] != short:
        raise HTTPException(404, "This invite link is not valid.")
    with _L:
        d = _load(short)
        a = _find(d, inv["ask"])
        if not any(s["id"] == u["id"] for s in a["signers"]):
            a["signers"].append({**_signer(u, "cosigner"), "via": inv["by"]})
            d = _save(short, d)
    return {"id": inv["ask"], **_view(docket, short, d, u)}


@router.delete("/api/draft/{key}/asks/{aid}/sign")
def unsign(key: str, aid: str, request: Request) -> dict:
    u = P._need(request)
    docket, short = _key(key)
    with _L:
        d = _load(short)
        a = _find(d, aid)
        if a["signers"] and a["signers"][0]["id"] == u["id"]:
            raise HTTPException(400, "The author cannot withdraw. Remove the ask instead.")
        a["signers"] = [s for s in a["signers"] if s["id"] != u["id"]]
        d = _save(short, d)
    return _view(docket, short, d, u)


# ------------------------------------------------------------------ prior record for one draft ask
@router.get("/api/draft/{key}/asks/{aid}/record")
def record(key: str, aid: str) -> dict:
    docket, short = _key(key)
    a = _find(_load(short), aid)
    rows = _all_rows()
    title = next((s["title"] for s in _outline(docket) if s["num"] == a["sec"]), "")
    return {"sec": a["sec"], "title": title, "similar": similar(rows, a["sec"], a.get("text") or "", title),
            "coach": coach(rows, a["sec"], a, _backed_keys())}  # fmt: skip


# ------------------------------------------------------------------ the joint letter
def letter(head: dict, asks: list[dict], fmt: str = "md") -> str:
    md = fmt == "md"
    h1 = (lambda s: f"# {s}") if md else (lambda s: f"{s}\n{'=' * len(s)}")
    h2 = (lambda s: f"## {s}") if md else (lambda s: f"{s}\n{'-' * len(s)}")
    people: dict[str, dict] = {}
    for i, a in enumerate(asks, 1):
        for s in a["signers"]:
            people.setdefault(s["id"], {"name": s["name"], "asks": []})["asks"].append(i)
    out = [h1(f"Joint comments on the proposed {head['title']}"), "",
           f"Docket {head['docket']}. Proposed rule {head.get('fr_cite') or ''}, published {P._d(head.get('proposed_on'))}.".replace("  ", " "),
           f"Practice draft. The comment period closed {P._d(head.get('comments_close'))}.", "",
           f"The undersigned submit the following {len(asks)} {'request' if len(asks) == 1 else 'requests'}, one per section of the proposed rule.", ""]  # fmt: skip
    for i, a in enumerate(asks, 1):
        out += [h2(f"{i}. § {a['sec']} {a.get('title') or ''}".rstrip()), "", (a.get("text") or "").strip() or "(No text yet.)", ""]
        if a["evidence"]:
            out += ["Supporting evidence:" if not md else "**Supporting evidence**", ""]
            out += [f"- {e['url'] or e['text']}" for e in a["evidence"]] + [""]
        names = ", ".join(s["name"] for s in a["signers"])
        out += [f"{'**Signed:** ' if md else 'Signed: '}{names}", ""]
    out += [h2("Signatories"), ""]
    out += [f"- {p['name']} (requests {', '.join(map(str, p['asks']))})" for p in people.values()] + [""]
    return "\n".join(out)


@router.get("/api/draft/{key}/letter")
def get_letter(key: str) -> dict:
    docket, short = _key(key)
    head = _rule_head(docket)
    v = _view(docket, short, _load(short), None)
    return {"filename": f"{short}-joint-comments", "md": letter(head, v["asks"], "md"), "txt": letter(head, v["asks"], "txt"),
            "asks": len(v["asks"]), "signers": v["signers"]}  # fmt: skip


# ------------------------------------------------------------------ DEMO SEED (dev only): three asks for screenshots and walkthroughs
DEMO_ASKS = [
    ("141.84", "Aidan", "In paragraph (d)(5), let systems count a galvanized line with no lead connector upstream as replaced once it is confirmed non-lead.",
     ["Member survey, 41 systems: 18% of galvanized lines had no lead upstream on excavation."], ["Rishi"]),
    ("141.86", "Aidan", "Keep first-liter sampling as an option for systems with no known lead service lines.", [], ["Aadil"]),
    ("141.85", "Aidan", "Extend the 24-hour customer notice to 3 business days for systems serving 3,300 people or fewer.", [], []),
]  # fmt: skip


@router.post("/api/draft/{key}/demo")
def seed(key: str, mode: str = "full") -> dict:
    if not teams.DEV:
        raise HTTPException(404, "Not found")
    _, short = _key(key)
    who = lambda n: {"id": f"dev:{n.lower()}", "name": n}
    asks = []
    if mode == "full":
        for sec, by, text, ev, cos in DEMO_ASKS:
            asks.append({"id": f"demo{sec.replace('.', '')}", "sec": sec, "text": text, "by": by, "demo": True,
                         "evidence": [{"id": f"e{i}", "kind": "text", "text": t, "url": None, "by": by} for i, t in enumerate(ev)],
                         "signers": [_signer(who(by), "author", True)] + [_signer(who(c), "cosigner", True) for c in cos]})  # fmt: skip
    with _L:
        d = _save(short, {"key": short, "asks": asks, "rev": _load(short).get("rev", 0)})
    return {"rev": d["rev"], "asks": len(asks)}
