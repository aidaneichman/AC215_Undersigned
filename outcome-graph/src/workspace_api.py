"""The response workspace for agency staff: who is answering which issue, by when, and what they wrote.

A team works on one rule's issues (src/analysis.py). A section can be given to a member, and every
issue in it is then theirs unless the issue itself is given to someone else. Each issue has a status.
Everything here belongs to one team: the caller's own. Signed-out callers get 401, callers without
a team get 403, and no request can name another team.

Rows are platform_items (platform_api.py), one per saved thing, under these kinds:

    ws_plan      <team>:<docket>              the response deadline
    ws_section   <team>:<docket>:<section>    who has a section
    ws_issue     <team>:<docket>:<issue id>   one issue's own assignee and status
    ws_response  <team>:<docket>:<issue id>   the response written for an issue
    ws_edit      <random>                     one rename, merge or split (issue_edits.py)

Issue ids are resolved through analysis.resolve_issue when read, never rewritten. When a rebuild or a
merge puts two saved issues into one, both rows stay: the merged issue shows the row saved under its
own id (or the latest one) and takes the least advanced status, until someone updates it.
"""

from __future__ import annotations

import re
import secrets
from collections import Counter, defaultdict
from datetime import date
from functools import lru_cache
from pathlib import Path

import numpy as np
import pandas as pd
from fastapi import APIRouter, Depends, HTTPException, Request
from fastapi.concurrency import run_in_threadpool
from fastapi.responses import HTMLResponse, Response
from pydantic import BaseModel

import analysis as A
import analysis_api
import config
import db
import hub
import issue_edits
import letter_sources
import platform_api as P
import teams
from docx_out import docx, text_blocks
from store import available


def member(request: Request) -> tuple[dict, dict]:
    """The caller and their team. 401 signed out, 403 without a team."""
    if not hasattr(request.state, "member"):
        u = teams.who(request)
        team = P._team(u)
        if not team:
            raise HTTPException(403, "The response workspace is for teams. Join or start one first.")
        request.state.member = (u, team)
    return request.state.member


def _edit_log(team: dict) -> dict[str, list[dict]]:
    """The team's edits that count, oldest first, per rule."""
    out: dict[str, list[dict]] = defaultdict(list)
    for e in P._all("ws_edit", team=team["id"]):
        if not e.get("undone_by"):
            out[e["docket"]].append(e)
    return out


def _use_edits(log: dict[str, list[dict]]) -> None:
    """From here on, this request's analysis.load() shows these edits."""
    A.EDITS.set(lambda b: issue_edits.view(b, log.get(b.docket, []))[0])


async def staff(request: Request) -> None:
    """Runs before every workspace route. It is async so that the edits it sets reach the route: a
    plain function would set them in a worker thread of its own."""
    _, team = await run_in_threadpool(member, request)
    _use_edits(await run_in_threadpool(_edit_log, team))


async def show_edits(request: Request) -> None:
    """For routers that have their own checks, like the analysis pages: a team sees its own edits, and
    everybody else, and the public pages, see the analysis as it was built."""
    if not request.url.path.startswith("/api/analysis/"):
        return
    try:
        await staff(request)
    except HTTPException:
        return


router = APIRouter(prefix="/api/workspace", dependencies=[Depends(staff)])
STATUS = ["unassigned", "drafting", "in review", "final"]
MAX_BULK = 200
# called with (team, docket, issue ids) before issues become final; each returns the ones that are not
# ready, as [{issue_id, label, failed}]. copilot.py adds the checks on the response text.
BEFORE_FINAL: list = []


# ------------------------------------------------------------------ which rule
def _docket(key: str) -> str:
    k = key.lower()
    built = available(config.DATA_ROOT)
    for d in A.available():
        if k in (d.lower(), str((built.get(d) or {}).get("short") or "").lower()):
            return d
    raise HTTPException(404, f"No analysis for {key} yet.")


def _rule(docket: str) -> dict:
    m = available(config.DATA_ROOT).get(docket) or {}
    return letter_sources.mark({"docket": docket, "key": m.get("short") or docket, "title": m.get("title") or docket})


# ------------------------------------------------------------------ saved work
def _key(team: dict, docket: str, *rest: str) -> str:
    return ":".join([team["id"], docket, *rest])


def _saved(kind: str, team: dict, docket: str) -> list[dict]:
    return [r for r in P._all(kind, team=team["id"]) if r.get("docket") == docket]


def current(rows: list[dict], docket: str) -> dict[str, list[dict]]:
    """Saved rows grouped by the issue they belong to now. The row saved under the issue's own id
    comes first, then the latest. Rows that first row already took in (`covers`) are left out,
    unless they changed since (a merge undone and done again)."""
    out: dict[str, list[dict]] = defaultdict(list)
    for r in rows:
        iid = A.resolve_issue(docket, r["issue_id"])
        if iid:
            out[iid].append(r)
    for iid, rs in out.items():
        rs.sort(key=lambda r: r["updated_at"], reverse=True)
        rs.sort(key=lambda r: r["issue_id"] != iid)
        covered = set(rs[0].get("covers") or [])
        top = rs[0]
        out[iid] = [top] + [r for r in rs[1:] if r["issue_id"] not in covered or r["updated_at"] > top["updated_at"]]
    return dict(out)


class Work:
    """One team's assignments on one rule, with ids resolved to the issues as they are now."""

    def __init__(self, team: dict, docket: str):
        self.team, self.docket = team, docket
        self.names = {m["id"]: m["name"] for m in teams._members(team["id"])}
        self.sections = {r["section_ref"]: r for r in _saved("ws_section", team, docket) if r.get("assignee")}
        self.rows = current(_saved("ws_issue", team, docket), docket)

    def of(self, issue_id: str, section_ref: str) -> dict:
        rows = self.rows.get(issue_id, [])
        own = next((r for r in rows if r.get("assignee")), None)
        src = own or self.sections.get(section_ref)
        if not src:
            return {"status": STATUS[0], "assignee": None, "by_section": False}
        done = [STATUS.index(r["status"]) for r in rows if r.get("status") in STATUS[1:]]
        uid = src["assignee"]
        return {"status": STATUS[min(done)] if done else STATUS[1], "by_section": own is None,
                "assignee": {"id": uid, "name": self.names.get(uid) or src.get("assignee_name") or "Former member",
                             "left": uid not in self.names}}  # fmt: skip

    def column(self, issues: pd.DataFrame) -> list[dict]:
        return [self.of(i, s) for i, s in zip(issues["issue_id"], issues["section_ref"], strict=True)]

    def save(self, issue_id: str, section_ref: str, u: dict, assignee: str | None = None, status: str | None = None) -> None:
        """`assignee` "" gives the issue back to whoever has its section."""
        rows, was = self.rows.get(issue_id, []), self.of(issue_id, section_ref)
        own = next((r for r in rows if r.get("assignee")), {})
        uid, name = own.get("assignee"), own.get("assignee_name")
        st = was["status"] if was["status"] != STATUS[0] else None
        if assignee is not None:
            uid = assignee or None
            name = self.names.get(uid)
        if status == STATUS[0]:
            uid = name = st = None
        elif status:
            st = status
            if not uid and section_ref not in self.sections:  # taking it on makes it yours
                uid, name = u["id"], u["name"]
        if not uid and section_ref not in self.sections:
            st = None
        covers = sorted({c for r in rows for c in [r["issue_id"], *(r.get("covers") or [])]} - {issue_id})
        P._put("ws_issue", _key(self.team, self.docket, issue_id),
               {"docket": self.docket, "issue_id": issue_id, "assignee": uid, "assignee_name": name, "status": st,
                "covers": covers, "by": u["name"]}, team=self.team["id"])  # fmt: skip


def _progress(work: Work, issues: pd.DataFrame) -> dict:
    n = Counter(w["status"] for w in work.column(issues))
    return {s: n.get(s, 0) for s in STATUS}


def _deadline(team: dict, docket: str) -> dict | None:
    r = P._get("ws_plan", _key(team, docket))
    return {"date": r["deadline"], "by": r.get("by")} if r and r.get("deadline") else None


# ------------------------------------------------------------------ the plan: deadline and sections
class DeadlineIn(BaseModel):
    date: str | None = None


class SectionIn(BaseModel):
    section_ref: str
    assignee: str | None = None


class IssuesIn(BaseModel):
    issue_ids: list[str]
    assignee: str | None = None
    status: str | None = None
    despite_checks: bool = False  # final although a check failed: a person read the list and said so


def _href(docket: str) -> str:
    return f"/rule/{_rule(docket)['key']}/workspace"


def _check_member(work: Work, uid: str | None) -> None:
    if uid and uid not in work.names:
        raise HTTPException(400, "That person is not on your team.")


@router.get("")
def rules(request: Request) -> dict:
    """Every rule with an analysis, and how far this team is on it."""
    u, team = member(request)
    out = []
    for d in A.available():
        out.append({**_rule(d), "deadline": _deadline(team, d), "progress": _progress(Work(team, d), A.load(d).issues)})
    return {"me": u, "team": team, "rules": out}


@router.get("/{key}")
def plan(key: str, request: Request) -> dict:
    u, team = member(request)
    docket = _docket(key)
    work, issues = Work(team, docket), A.load(docket).issues
    state = pd.Series([w["status"] for w in work.column(issues)], index=issues.index)
    secs = []
    for s in A.sections(docket):
        n = Counter(state[issues["section_ref"] == s["section_ref"]])
        row = work.sections.get(s["section_ref"])
        uid = row and row["assignee"]
        secs.append({**{k: s[k] for k in ("section_ref", "label", "title", "n_issues", "independent")},
                     "progress": {x: n.get(x, 0) for x in STATUS},
                     "assignee": uid and {"id": uid, "name": work.names.get(uid) or row.get("assignee_name"), "left": uid not in work.names}})  # fmt: skip
    return {"me": u, "team": team, "rule": _rule(docket), "statuses": STATUS, "deadline": _deadline(team, docket),
            "members": [{"id": k, "name": v} for k, v in work.names.items()],
            "progress": {s: int((state == s).sum()) for s in STATUS}, "sections": secs}  # fmt: skip


@router.put("/{key}/deadline")
def set_deadline(key: str, body: DeadlineIn, request: Request) -> dict:
    u, team = member(request)
    docket = _docket(key)
    if body.date:
        try:
            date.fromisoformat(body.date)
        except ValueError as e:
            raise HTTPException(400, "Give the deadline as a date, like 2026-12-15.") from e
    P._put("ws_plan", _key(team, docket), {"docket": docket, "deadline": body.date or None, "by": u["name"]}, team=team["id"])
    return plan(key, request)


@router.put("/{key}/section")
def assign_section(key: str, body: SectionIn, request: Request) -> dict:
    """Give a section to a member. Issues in it with an assignee of their own keep them."""
    u, team = member(request)
    docket = _docket(key)
    sec = next((s for s in A.sections(docket) if s["section_ref"] == body.section_ref), None)
    if not sec:
        raise HTTPException(404, "No such section on this rule.")
    work = Work(team, docket)
    _check_member(work, body.assignee)
    P._put("ws_section", _key(team, docket, body.section_ref),
           {"docket": docket, "section_ref": body.section_ref, "assignee": body.assignee or None,
            "assignee_name": work.names.get(body.assignee), "by": u["name"]}, team=team["id"])  # fmt: skip
    if body.assignee:
        teams._post(team["id"], u, "note", {"label": f"gave {sec['label']} on {_rule(docket)['key']} to {work.names[body.assignee]}", "href": _href(docket)})
    return plan(key, request)


@router.put("/{key}/issues")
def set_issues(key: str, body: IssuesIn, request: Request) -> dict:
    """Assign issues or change their status, up to MAX_BULK at once."""
    u, team = member(request)
    docket = _docket(key)
    if body.status is not None and body.status not in STATUS:
        raise HTTPException(400, f"Status is one of: {', '.join(STATUS)}.")
    if not 0 < len(body.issue_ids) <= MAX_BULK:
        raise HTTPException(400, f"Pick between 1 and {MAX_BULK} issues.")
    ids = list(dict.fromkeys(A.resolve_issue(docket, i) for i in body.issue_ids))
    if None in ids:
        raise HTTPException(404, "No such issue on this rule.")
    work, sec = Work(team, docket), A.load(docket).issue_by_id["section_ref"]
    _check_member(work, body.assignee)
    failed = [x for f in BEFORE_FINAL for x in f(team, docket, ids)] if body.status == "final" else []
    if failed and not body.despite_checks:
        raise HTTPException(409, {"message": "The checks on the response failed." if len(ids) == 1 else f"The checks failed on {len(failed)} of {len(ids)} responses.", "failed": failed})
    for i in ids:
        work.save(i, sec[i], u, body.assignee, body.status)
    work = Work(team, docket)
    for x in failed:
        teams._post(team["id"], u, "note", {"label": f"marked a response on {_rule(docket)['key']} final although a check failed: {', '.join(x['failed']).lower()}", "href": f"{_href(docket)}/issue/{x['issue_id']}"})
    if body.assignee:
        what = f"{len(ids)} issues" if len(ids) > 1 else "an issue"
        teams._post(team["id"], u, "note", {"label": f"gave {what} on {_rule(docket)['key']} to {work.names[body.assignee]}", "href": _href(docket)})
    return {"items": [{"issue_id": i, **work.of(i, sec[i])} for i in ids]}


# ------------------------------------------------------------------ the queue (F3)
# what each sort looks at, largest first; status, assignee and section sort from their first value
SORTS = {"backers": ["backers", "independent"], "opponents": ["opponents", "independent"],
         "copies": ["n_letters_incl_copies", "independent"], "claims": ["n_claims", "independent"]}  # fmt: skip
VIEWS = ("section", "theme", "organization", "type")


@router.get("/{key}/queue")
def queue(
    key: str, request: Request, kind: str = "", id: str = "", q: str = "", status: str = "", assignee: str = "",
    sort: str = "backers", reverse: bool = False, limit: int = 50, offset: int = 0,
) -> dict:  # fmt: skip
    """Issues ranked by independent backers, with status and assignee. `kind` and `id` narrow the list
    to one item of the analysis: a section, theme, organization or commenter type."""
    u, team = member(request)
    docket = _docket(key)
    b, work = A.load(docket), Work(team, docket)
    if sort not in (*SORTS, "status", "assignee", "section"):
        raise HTTPException(400, "Unknown sort.")
    df = b.issues
    if kind:
        if kind not in VIEWS:
            raise HTTPException(400, f"The queue can be narrowed to a {', '.join(VIEWS)}.")
        if kind == "section":  # pages name a section by its number, the bundle by part and number
            id = next((s for s, n in zip(b.sections["section_ref"], b.sections["label"], strict=True) if id in (s, n, n.removeprefix("\u00a7 "))), id)
        df = df[df["issue_id"].isin(A._issue_ids_for(b, kind, id)["issue_id"])]
    if q.strip():
        df = df[df["label"].str.contains(q.strip(), case=False, na=False, regex=False)]
    df = df.sort_values(["backers", "independent", "issue_id"], ascending=[False, False, True])
    df = df.assign(rank=range(1, len(df) + 1))
    state = work.column(df)
    df = df.assign(status=[w["status"] for w in state], who=[w["assignee"]["id"] if w["assignee"] else "" for w in state],
                   who_name=[w["assignee"]["name"].lower() if w["assignee"] else "~" for w in state])  # fmt: skip
    counts = df["status"].value_counts()
    if status:
        df = df[df["status"] == status]
    if assignee:
        df = df[df["who"] == {"me": u["id"], "none": ""}.get(assignee, assignee)]
    if sort in SORTS:
        df = df.sort_values([*SORTS[sort], "rank"], ascending=[reverse, reverse, True])
    elif sort == "section":
        place = {r: i for i, r in enumerate(b.sections["section_ref"])}
        df = df.assign(_k=df["section_ref"].map(place)).sort_values(["_k", "rank"], ascending=[not reverse, True])
    else:
        df = df.assign(_k=df["status"].map(STATUS.index) if sort == "status" else df["who_name"]).sort_values(["_k", "rank"], ascending=[not reverse, True])
    limit, offset = max(1, min(limit, MAX_BULK)), max(0, offset)
    drafted = {i for i, rs in current(_saved("ws_response", team, docket), docket).items() if any((r.get("body") or "").strip() for r in rs)}
    items = []
    for r in df.iloc[offset : offset + limit].to_dict("records"):
        w = work.of(r["issue_id"], r["section_ref"])
        items.append({**A._issue_row(b, r), **w, "rank": r["rank"], "has_response": r["issue_id"] in drafted})
    return {"total": len(df), "offset": offset, "items": items, "statuses": STATUS, "me": u["id"],
            "counts": {s: int(counts.get(s, 0)) for s in STATUS},
            "members": [{"id": k, "name": v} for k, v in work.names.items()]}  # fmt: skip


# ------------------------------------------------------------------ the evidence for one issue (F7)
# what a claim brings, in the order the page shows it (argument-graph's evidence_type)
OFFERS = [("alternative", "Alternatives"), ("data", "Data and studies"), ("cost", "Costs"), ("feasibility", "Feasibility"),
          ("experience", "Experience"), ("legal", "Law")]  # fmt: skip
PRECEDENT_FLOOR = 0.76  # cosine below which two requests rarely share a subject (analysis_build.ASK_CANDIDATE)
_squash = lambda s: " ".join(str(s or "").split())


@lru_cache(maxsize=4)
def _passage_text(path: str, _mtime: float) -> dict[str, str]:
    t = pd.read_parquet(path, columns=["passage_id", "text"])
    return dict(zip(t["passage_id"], t["text"].map(_squash), strict=True))


def quote_check(docket: str, passage_id: str, quote: str) -> bool | None:
    """Is the quote in the letter word for word? Only line breaks and repeated spaces may differ.
    None when the letters' text is not on this server, so nothing can be checked."""
    p = A.data_root() / "passages" / docket / "passages.parquet"
    if not p.exists():
        return None
    text = _passage_text(str(p), p.stat().st_mtime).get(passage_id)
    return bool(_squash(quote)) and text is not None and _squash(quote) in text


def _claims(docket: str, issue_id: str) -> list[dict]:
    """The issue's claims with who made them, quotes checked now against the letters."""
    b = A.load(docket)
    names = dict(zip(b.organizations["org_key"], b.organizations["name"], strict=True))
    size = b.letter_by_id["campaign_size"]
    rows = b.claims.iloc[b.claims_by_issue.get(issue_id, [])]
    fit = dict(zip(rows["claim_id"], rows["fit"], strict=True))
    out = []
    for c in A.claims_for_issue(docket, issue_id):
        org = names.get(c["org_key"])
        out.append({**{k: c[k] for k in ("claim_id", "letter_id", "campaign_id", "side", "ask", "quote", "evidence_type")},
                    "checked": quote_check(docket, c["passage_id"], c["quote"]), "fit": float(fit[c["claim_id"]]),
                    "copies": int(size[c["letter_id"]]) if c["campaign_id"] else 1, "type": c["commenter_type"],
                    "who": org or {"individual": "An individual", "unknown": "Anonymous"}.get(c["commenter_type"], A.TYPE_LABEL.get(c["commenter_type"], "")),
                    "unit": f"campaign:{c['campaign_id']}" if c["campaign_id"] else c["letter_id"]})  # fmt: skip
    return out


def representative(claims: list[dict], n: int = 6) -> list[dict]:
    """Up to `n` quotes that cover who raised the issue: both sides, one per letter or campaign, a new
    kind of commenter before a second of the same kind, the same words only once. Quotes that failed the
    check are never used."""
    pool = [c for c in claims if c["checked"] is not False]
    # a campaign speaks for many; after that, the claims nearest the issue's centre
    pool.sort(key=lambda c: (-c["copies"], -c["fit"], c["claim_id"]))
    words = lambda c: " ".join(re.findall(r"\w+", c["quote"].lower()))
    picked, units, said, kinds = [], set(), set(), Counter()
    while len(picked) < n:
        left = [c for c in pool if c["unit"] not in units and words(c) not in said]
        if not left:
            break
        best = min(left, key=lambda c: kinds[c["side"], c["type"]] + kinds[c["side"]])  # min() keeps the order of ties
        picked.append(best)
        units.add(best["unit"])
        said.add(words(best))
        kinds.update([(best["side"], best["type"]), best["side"]])
    return sorted(picked, key=lambda c: c["side"] != "for")


def _offers(claims: list[dict]) -> list[dict]:
    out = []
    for key, label in OFFERS:
        seen, rows = set(), []
        for c in claims:
            if key in c["evidence_type"] and c["checked"] is not False and c["unit"] not in seen:
                seen.add(c["unit"])
                rows.append(c)
        if rows:
            out.append({"kind": key, "label": label, "items": rows})
    return out


def _letters(docket: str, issue_id: str, moves: dict) -> dict:
    """Every comment ID that raises the issue, with the letters the team placed by hand (`moves`). A
    campaign is one row that carries all its copies."""
    b, r = A.load(docket), A.letters_for_issue(docket, issue_id, moves)
    copies = b.letters.dropna(subset=["campaign_id"]).groupby("campaign_id")["letter_id"].agg(sorted).to_dict()
    for x in r["items"]:
        x["ids"] = copies.get(x["campaign_id"], [x["letter_id"]])
    r["items"].sort(key=lambda x: (-len(x["ids"]), x["organization"] is None, x["letter_id"]))
    return r


@lru_cache(maxsize=4)
def _vecs(path: str, _mtime: float) -> np.ndarray:
    return np.load(path).astype(np.float32)


def issue_vec(docket: str, issue_id: str) -> np.ndarray | None:
    """Mean of the built vectors behind the issue's claims, so merged and split issues have one too."""
    p = A.bundle_dir(docket) / "issue_vecs.npy"
    claims = [c["claim_id"] for c in A.claims_for_issue(docket, issue_id)]
    if not p.exists() or not claims:
        return None
    built = A.built(docket)
    at = {i: n for n, i in enumerate(built.issues["issue_id"])}
    v = _vecs(str(p), p.stat().st_mtime)[[at[built.issue_of_claim[c]] for c in claims]].mean(axis=0)
    return v / (np.linalg.norm(v) + 1e-12)


def precedent(docket: str, issue_id: str, n: int = 6) -> list[dict]:
    """The asks on other built rules closest in wording, with the agency's verdict on each. Closeness is
    about the subject: an ask can be near and want the opposite, so the page says to read it first."""
    v = issue_vec(docket, issue_id)
    if v is None:
        return []
    found = []
    for ix in hub._C(None).idx.values():
        if ix.s.docket == docket:
            continue
        av, ids = ix.ask_vecs
        if len(ids) and av.shape[1] == len(v):
            sims = av @ v
            found += [(float(sims[j]), ix.s, ids[j]) for j in np.argsort(-sims)[:n] if sims[j] >= PRECEDENT_FLOOR]
    out = []
    for score, st, nid in sorted(found, key=lambda x: -x[0])[:n]:
        node, d = st.nodes[nid], st.details.get(nid, {})
        out.append({"id": nid, "rule": st.short, "rule_title": st.meta.get("title"), "final": st.meta.get("final"), "ask": node["label"],
                    "verdict": node["verdict"], "agency_said": d.get("quote"), "page": (st.cites.get(nid) or {}).get("page"),
                    "score": round(score, 3), "href": f"/ask/{st.short}-{nid.removeprefix('ask:').replace(':', '-')}"})  # fmt: skip
    return out


# ------------------------------------------------------------------ the response (F7)
OPTIONS = {"adopt": "Adopt", "partly_adopt": "Partly adopt", "decline": "Decline", "clarify": "Clarify"}
MAX_RESPONSE = 100_000


class ResponseIn(BaseModel):
    body: str
    option: str | None = None
    version: int = 0  # the version the writer started from
    covers: list[str] = []  # drafts of issues merged into this one that the writer has dealt with


def _responses(team: dict, docket: str, issue_id: str) -> dict:
    """The draft to edit, and the drafts of other issues that were merged into this one."""
    rows = current(_saved("ws_response", team, docket), docket).get(issue_id, [])
    pub = lambda r: {"issue_id": r["issue_id"], "body": r.get("body") or "", "option": r.get("option"), "by": r.get("by"), "at": r["updated_at"]}
    if not rows:
        return {"response": {"issue_id": issue_id, "body": "", "option": None, "by": None, "at": None, "version": 0}, "others": []}
    top = rows[0]
    return {"response": {**pub(top), "version": top.get("version", 0) if top["issue_id"] == issue_id else 0},
            "others": [pub(r) for r in rows[1:] if (r.get("body") or "").strip()]}  # fmt: skip


def _swap(id_: str, data: dict, version: int, team: str) -> bool:
    """Save `data` as version + 1, only if `version` is still the saved one. Two people saving at once
    must not lose the first one's text, so this is one statement, not a read and a write."""
    data = {**data, "version": version + 1}
    if db.enabled():
        if version == 0:
            return bool(db.q("""INSERT INTO platform_items (kind, id, team_id, data) VALUES ('ws_response', %s, %s, %s)
                                ON CONFLICT (kind, id) DO NOTHING RETURNING 1""", id_, team, db.J(data)))  # fmt: skip
        return bool(db.q("""UPDATE platform_items SET data = %s, updated_at = now() WHERE kind = 'ws_response'
                            AND id = %s AND team_id = %s AND (data->>'version')::int = %s RETURNING 1""",
                         db.J(data), id_, team, version))  # fmt: skip
    with P._L:
        old = P._M.setdefault("ws_response", {}).get(id_)
        if (old["data"]["version"] if old else 0) != version:
            return False
        P._M["ws_response"][id_] = {"id": id_, "owner": None, "team_id": team, "data": data, "updated_at": P._now(),
                                    "created_at": old["created_at"] if old else P._now()}  # fmt: skip
        return True


def _issue_or_404(docket: str, issue_id: str) -> str:
    iid = A.resolve_issue(docket, issue_id)
    if not iid:
        raise HTTPException(404, "That issue is not in this rule's analysis.")
    return iid


@router.get("/{key}/issue/{issue_id}")
def issue(key: str, issue_id: str, request: Request) -> dict:
    """Everything the workspace shows for one issue, in one call. The Copilot reads the same."""
    u, team = member(request)
    docket = _docket(key)
    iid = _issue_or_404(docket, issue_id)
    x, claims, work = A.issue(docket, iid), _claims(docket, iid), Work(team, docket)
    ask = x["ask"]
    return {
        "me": u, "team": team, "rule": _rule(docket), "statuses": STATUS, "options": OPTIONS, "deadline": _deadline(team, docket),
        "members": [{"id": k, "name": v} for k, v in work.names.items()],
        "issue": {k: x[k] for k in ("issue_id", "label", "section_info", "theme", "backers", "opponents", "independent", "n_claims",
                                    "n_letters_incl_copies", "by_type", "stances")},
        "work": work.of(iid, x["section_ref"]),
        "quotes": representative(claims), "claims": len(claims), "quotes_failed": sum(c["checked"] is False for c in claims),
        "letters": _letters(docket, iid, analysis_api.placements(team["id"], docket)), "offers": _offers(claims),
        # this rule's own response document, when there is one: a similar past ask, not the answer to this issue
        "similar_ask": ask and {**ask, "href": f"/ask/{_rule(docket)['key']}-{ask['ask_id'].removeprefix('ask:').replace(':', '-')}"},
        "precedent": precedent(docket, iid), **_responses(team, docket, iid),
    }  # fmt: skip


@router.get("/{key}/issue/{issue_id}/claims")
def issue_claims(key: str, issue_id: str) -> dict:
    """Every claim in the issue, for the split dialog."""
    docket = _docket(key)
    iid = _issue_or_404(docket, issue_id)
    return {"issue_id": iid, "named_by": "C" + iid.removeprefix("I"), "claims": _claims(docket, iid)}


@router.put("/{key}/issue/{issue_id}/response")
def save_response(key: str, issue_id: str, body: ResponseIn, request: Request) -> dict:
    """Save the draft. 409 with the saved text when someone else saved since `version`."""
    u, team = member(request)
    docket = _docket(key)
    iid = _issue_or_404(docket, issue_id)
    if body.option and body.option not in OPTIONS:
        raise HTTPException(400, f"The options are: {', '.join(OPTIONS)}.")
    if len(body.body) > MAX_RESPONSE:
        raise HTTPException(400, f"A response can be {MAX_RESPONSE:,} characters at most.")
    rows = current(_saved("ws_response", team, docket), docket).get(iid, [])
    covers = {c for r in rows for c in r.get("covers") or []} | set(body.covers)
    if rows and rows[0]["issue_id"] != iid:  # the text on screen came from a merged issue: this save carries it on
        covers.add(rows[0]["issue_id"])
    data = {"docket": docket, "issue_id": iid, "body": body.body, "option": body.option or None, "covers": sorted(covers - {iid}),
            "by": u["name"], "by_id": u["id"]}  # fmt: skip
    if not _swap(_key(team, docket, iid), data, body.version, team["id"]):
        saved = _responses(team, docket, iid)["response"]
        raise HTTPException(409, {"message": f"{saved['by']} saved this response since you opened it.", "saved": saved})
    work, sec = Work(team, docket), A.load(docket).issue_by_id.loc[iid, "section_ref"]
    if body.body.strip() and work.of(iid, sec)["status"] == STATUS[0]:  # writing an unassigned issue takes it
        work.save(iid, sec, u, status="drafting")
        work = Work(team, docket)
    return {**_responses(team, docket, iid), "work": work.of(iid, sec)}


# ------------------------------------------------------------------ the response as a Word document (F9)
def _response_blocks(team: dict, docket: str, iid: str, work: Work, level: int) -> list[tuple[str, str]]:
    """One issue for a Word file: where it stands, the response, the quotes and every comment ID."""
    x, r = A.issue(docket, iid), _responses(team, docket, iid)
    w, draft = work.of(iid, x["section_ref"]), r["response"]
    letters = _letters(docket, iid, analysis_api.placements(team["id"], docket))
    quotes = [q for q in representative(_claims(docket, iid)) if q["checked"]]
    h = f"h{level}"
    count = lambda n, one, many=None: f"{n:,} {one if n == 1 else many or one + 's'}"
    out = [("note", (f"{x['section_info']['label']}. {count(x['backers'], 'independent backer')}, {x['opponents']:,} against, "
                    f"{count(x['n_letters_incl_copies'], 'letter')} counting campaign copies. Decision: {OPTIONS.get(draft['option'], 'undecided').lower()}. Status: {w['status']}.")),
           (h, "Response"), *(text_blocks(draft["body"]) or [("p", "No response written yet.")])]  # fmt: skip
    for o in r["others"]:  # drafts of merged issues nobody has dealt with: never leave one out
        out += [(h, f"Another draft, by {o['by']}, from an issue merged into this one"), *text_blocks(o["body"])]
    if quotes:
        out += [(h, "In commenters' words"), *(("quote", f"\u201c{q['quote']}\u201d ({q['letter_id']})") for q in quotes)]
    ids = sorted(i for g in letters["items"] for i in g["ids"])
    return [*out, (h, f"Comments that raise this issue ({len(ids):,})"), ("p", ", ".join(ids))]


def _word(name: str, title: str, blocks: list[tuple[str, str]]) -> Response:
    return Response(docx(title, blocks), media_type="application/vnd.openxmlformats-officedocument.wordprocessingml.document",
                    headers={"Content-Disposition": f'attachment; filename="{re.sub(r"[^A-Za-z0-9._-]+", "-", name)}.docx"', "Cache-Control": "no-store"})  # fmt: skip


@router.get("/{key}/issue/{issue_id}/response.docx")
def response_docx(key: str, issue_id: str, request: Request) -> Response:
    _, team = member(request)
    docket = _docket(key)
    iid, rule = _issue_or_404(docket, issue_id), _rule(docket)
    return _word(f"{rule['key']}-{iid}-response", A.load(docket).issue_by_id.loc[iid, "label"],
                 [("note", f"{rule['title']}, docket {docket}"), *_response_blocks(team, docket, iid, Work(team, docket), 1)])  # fmt: skip


@router.get("/{key}/responses.docx")
def all_responses_docx(key: str, request: Request, status: str = "") -> Response:
    """Every issue with a response, by section, most backers first. `status=final` leaves drafts out."""
    _, team = member(request)
    docket = _docket(key)
    b, work, rule = A.load(docket), Work(team, docket), _rule(docket)
    written = {i for i, rs in current(_saved("ws_response", team, docket), docket).items() if any((r.get("body") or "").strip() for r in rs)}
    blocks, n = [], 0
    for s in b.sections.to_dict("records"):
        rows = b.issues[(b.issues["section_ref"] == s["section_ref"]) & b.issues["issue_id"].isin(written)]
        rows = rows.sort_values(["backers", "issue_id"], ascending=[False, True])
        rows = [r for r in rows.to_dict("records") if not status or work.of(r["issue_id"], r["section_ref"])["status"] == status]
        if rows:
            blocks.append(("h1", f"{s['label']} {s['title']}".strip()))
        for r in rows:
            blocks += [("h2", r["label"]), *_response_blocks(team, docket, r["issue_id"], work, 3)]
            n += 1
    if not n:
        raise HTTPException(404, "No response is final yet." if status == "final" else "No response has been written yet.")
    return _word(f"{rule['key']}-responses", f"Responses to comments on the {rule['title']}",
                 [("note", f"Docket {docket}. {n} issue{'s' * (n != 1)} with a response."), *blocks])  # fmt: skip


# ------------------------------------------------------------------ rename, merge and split (F4)
class EditIn(BaseModel):
    kind: str
    issue: str | None = None
    issues: list[str] = []
    claims: list[str] = []
    theme: str | None = None
    themes: list[str] = []
    label: str = ""
    built_at: str | None = None  # the analysis the writer was looking at; theme ids change with it


def _edit_data(docket: str, e: EditIn) -> tuple[dict, str]:
    """What to save for an edit, checked, and a line that says what it did."""
    b = A.load(docket)
    label = " ".join(e.label.split())[:300]
    need = lambda ok, msg: None if ok else _bad(msg)
    need(e.kind in issue_edits.KINDS, "Unknown edit.")
    need(label or e.kind.startswith("merge"), "Give it a name.")
    name = lambda i: b.issue_by_id.loc[i, "label"]
    if e.kind.endswith("theme") or e.kind.endswith("themes"):
        if e.built_at and e.built_at != b.manifest.get("built_at"):
            raise HTTPException(409, "The analysis was rebuilt since you opened this page. Reload it and try again.")
        themes = dict(zip(b.themes["theme_id"], b.themes["name"], strict=True))
        members = lambda t: b.issues.loc[b.issues["theme_id"] == t, "issue_id"].tolist()
        if e.kind == "split_theme":
            ids = list(dict.fromkeys(_issue_or_404(docket, i) for i in e.issues))
            need(ids, "Pick the issues that make the new theme.")
            src = {b.issue_by_id.loc[i, "theme_id"] for i in ids}
            need(len(src) > 1 or len(ids) < len(members(next(iter(src)))), "That is the whole theme. Rename it instead.")
            return {"issues": ids, "label": label}, f"Split {len(ids)} issue{'s' * (len(ids) > 1)} from \u201c{themes[next(iter(src))]}\u201d into \u201c{label}\u201d"
        if e.theme not in themes:
            raise HTTPException(404, "No such theme on this rule.")
        if e.kind == "rename_theme":
            return {"members": members(e.theme), "label": label}, f"Renamed the theme \u201c{themes[e.theme]}\u201d to \u201c{label}\u201d"
        others = [t for t in dict.fromkeys(e.themes) if t != e.theme]
        need(others and all(t in themes for t in others), "Pick at least two themes to merge.")
        return ({"members": members(e.theme), "others": [members(t) for t in others], "label": label or None},
                f"Merged {', '.join(f'\u201c{themes[t]}\u201d' for t in others)} into \u201c{label or themes[e.theme]}\u201d")  # fmt: skip
    iid = _issue_or_404(docket, e.issue or "")
    if e.kind == "rename_issue":
        return {"issue": iid, "label": label}, f"Renamed \u201c{name(iid)}\u201d to \u201c{label}\u201d"
    if e.kind == "merge_issues":
        others = [i for i in dict.fromkeys(_issue_or_404(docket, i) for i in e.issues) if i != iid]
        need(0 < len(others) <= MAX_BULK, f"Pick 2 to {MAX_BULK} issues to merge.")
        return ({"issue": iid, "issues": others, "label": label or None},
                f"Merged {f'\u201c{name(others[0])}\u201d' if len(others) == 1 else f'{len(others)} issues'} into \u201c{label or name(iid)}\u201d")  # fmt: skip
    own = {c["claim_id"] for c in A.claims_for_issue(docket, iid)}
    move = sorted(own & set(e.claims))
    need(move, "Pick the claims that make the new issue.")
    need(len(move) < len(own), "That is every claim in the issue. Rename it instead.")
    need("C" + iid.removeprefix("I") not in move, "The claim an issue is named by stays in it. Pick the other claims instead.")
    return {"issue": iid, "claims": move, "label": label}, f"Split {len(move)} claim{'s' * (len(move) > 1)} from \u201c{name(iid)}\u201d into \u201c{label}\u201d"


def _bad(msg: str):
    raise HTTPException(400, msg)


@router.get("/{key}/themes")
def themes(key: str, request: Request) -> dict:
    docket = _docket(key)
    return {"built_at": A.built(docket).manifest.get("built_at"), "themes": A.themes(docket)}


@router.get("/{key}/edits")
def edits(key: str, request: Request) -> dict:
    """The team's edit log, newest first. `skipped` says why an edit does not fit since a rebuild."""
    _, team = member(request)
    docket = _docket(key)
    skipped = issue_edits.view(A.built(docket), _edit_log(team).get(docket, []))[1]
    return {"edits": [{"id": e["id"], "kind": e["kind"], "summary": e["summary"], "by": e["by"], "at": e["created_at"],
                       "undone_by": e.get("undone_by"), "skipped": skipped.get(e["id"])}
                      for e in reversed(_saved("ws_edit", team, docket))]}  # fmt: skip


@router.post("/{key}/edits")
def add_edit(key: str, body: EditIn, request: Request) -> dict:
    u, team = member(request)
    docket = _docket(key)
    data, summary = _edit_data(docket, body)
    eid = secrets.token_hex(6)
    row = {"docket": docket, "kind": body.kind, "summary": summary, "by": u["name"], **data}
    why = issue_edits.view(A.built(docket), [*_edit_log(team).get(docket, []), {**row, "id": eid}])[1].get(eid)
    if why:
        raise HTTPException(400, why)
    P._put("ws_edit", eid, row, team=team["id"])
    _use_edits(_edit_log(team))
    teams._post(team["id"], u, "note", {"label": f"{summary[0].lower()}{summary[1:]}"[:200], "href": f"{_href(docket)}?view=edits"})
    at = "I" + data["claims"][0].removeprefix("C") if data.get("claims") else data.get("issue")  # a split opens the new issue
    return {"id": eid, "summary": summary, "issue": at and A.resolve_issue(docket, at)}


@router.delete("/{key}/edits/{eid}")
def undo_edit(key: str, eid: str, request: Request) -> dict:
    """Take an edit out of the log's effect. The row stays, with who undid it."""
    u, team = member(request)
    e = P._get("ws_edit", eid)
    if not e or e["team_id"] != team["id"] or e["docket"] != _docket(key):
        raise HTTPException(404, "No such edit.")
    if not e.get("undone_by"):
        keep = {k: v for k, v in e.items() if k not in ("id", "owner", "team_id", "created_at", "updated_at")}
        P._put("ws_edit", eid, {**keep, "undone_by": u["name"]}, team=team["id"])
        _use_edits(_edit_log(team))
    return edits(key, request)


# ------------------------------------------------------------------ pages (they ask for the data themselves)
pages = APIRouter()
WEB = Path(__file__).resolve().parent.parent / "web" / "dist"


def _page(name: str, title: str) -> HTMLResponse:
    p = WEB / f"{name}.html"
    if not p.exists():
        raise HTTPException(404, "The page is not built.")
    return HTMLResponse(p.read_text().replace("<title>Oversight</title>", f"<title>{title} \u00b7 Undersigned</title>", 1),
                        headers={"Cache-Control": "no-cache"})  # fmt: skip


@pages.get("/rule/{key}/workspace", include_in_schema=False)
def workspace_page(key: str) -> HTMLResponse:
    return _page("workspace", "Response queue")


@pages.get("/rule/{key}/workspace/issue/{issue_id}", include_in_schema=False)
def response_page(key: str, issue_id: str) -> HTMLResponse:
    return _page("response", "Response")
