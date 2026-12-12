"""The response workspace for agency staff: who is answering which issue, by when, and what they wrote.

A team works on one rule's issues (src/analysis.py). A section can be given to a member, and every
issue in it is then theirs unless the issue itself is given to someone else. Each issue has a status.
Everything here belongs to one team: the caller's own. Signed-out callers get 401, callers without
a team get 403, and no request can name another team.

Rows are platform_items (platform_api.py), one per saved thing, under these kinds:

    ws_plan      <team>:<docket>              the response deadline
    ws_section   <team>:<docket>:<section>    who has a section
    ws_issue     <team>:<docket>:<issue id>   one issue's own assignee and status

Issue ids are resolved through analysis.resolve_issue when read, never rewritten. When a rebuild or a
merge puts two saved issues into one, both rows stay: the merged issue shows the row saved under its
own id (or the latest one) and takes the least advanced status, until someone updates it.
"""

from __future__ import annotations

from collections import Counter, defaultdict
from datetime import date
from pathlib import Path

import pandas as pd
from fastapi import APIRouter, Depends, HTTPException, Request
from fastapi.responses import HTMLResponse
from pydantic import BaseModel

import analysis as A
import config
import platform_api as P
import teams
from store import available


def member(request: Request) -> tuple[dict, dict]:
    """The caller and their team. 401 signed out, 403 without a team. Runs before every route."""
    if not hasattr(request.state, "member"):
        u = teams.who(request)
        team = P._team(u)
        if not team:
            raise HTTPException(403, "The response workspace is for teams. Join or start one first.")
        request.state.member = (u, team)
    return request.state.member


router = APIRouter(prefix="/api/workspace", dependencies=[Depends(member)])
STATUS = ["unassigned", "drafting", "in review", "final"]
MAX_BULK = 200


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
    return {"docket": docket, "key": m.get("short") or docket, "title": m.get("title") or docket}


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
    for i in ids:
        work.save(i, sec[i], u, body.assignee, body.status)
    work = Work(team, docket)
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
