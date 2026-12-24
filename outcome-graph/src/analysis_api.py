"""The comment analysis over HTTP, and the pages that show it.

/api/analysis/<rule>/...  the five views, item graphs, letters and the coverage meter. Signed-in
                          members of a team only.
/api/raised/<rule>/...    the read-only public version: what was raised and how the agency answered.

Staff can place a letter in an issue by hand. A placement belongs to the team that made it and is
kept as a new row in analysis_moves, never by editing the bundle, so a rebuild keeps it and every
change has a name and a date. The latest row for a letter counts; a row with no issue undoes it.
"""

from __future__ import annotations

import re
import threading
from datetime import UTC, datetime
from functools import lru_cache
from pathlib import Path

import pandas as pd
from fastapi import APIRouter, HTTPException, Request
from fastapi.responses import HTMLResponse
from pydantic import BaseModel

import analysis
import db
import letter_sources
import platform_api

router = APIRouter()
WEB = Path(__file__).resolve().parent.parent / "web" / "dist"

SCHEMA = """
CREATE TABLE IF NOT EXISTS analysis_moves (
    id bigserial PRIMARY KEY, team_id uuid NOT NULL REFERENCES teams(id) ON DELETE CASCADE,
    docket text NOT NULL, letter_id text NOT NULL, issue_id text,
    moved_by text NOT NULL, moved_by_name text, at timestamptz NOT NULL DEFAULT now());
CREATE INDEX IF NOT EXISTS analysis_moves_team ON analysis_moves (team_id, docket, letter_id, id DESC);
"""


def migrate() -> None:
    if db.enabled():
        with db.pool().connection() as c:
            c.execute(SCHEMA)


# ------------------------------------------------------------------ manual placements
_L = threading.Lock()
_M: list[dict] = []  # without a database (local dev), placements live in memory


def moves(team_id: str, docket: str) -> dict[str, dict]:
    """letter_id -> the team's latest placement: {issue_id, moved_by_name, at}."""
    if db.enabled():
        rows = db.q("""SELECT DISTINCT ON (letter_id) letter_id, issue_id, moved_by_name, at FROM analysis_moves
                       WHERE team_id = %s AND docket = %s ORDER BY letter_id, id DESC""", team_id, docket)
    else:
        with _L:
            rows = [m for m in _M if m["team_id"] == team_id and m["docket"] == docket]
    return {r["letter_id"]: {"issue_id": r["issue_id"], "by": r["moved_by_name"], "at": str(r["at"])} for r in rows}


def add_move(team_id: str, docket: str, letter_id: str, issue_id: str | None, user: dict) -> None:
    if db.enabled():
        db.q("""INSERT INTO analysis_moves (team_id, docket, letter_id, issue_id, moved_by, moved_by_name)
                VALUES (%s,%s,%s,%s,%s,%s) RETURNING 1""",
             team_id, docket, letter_id, issue_id, user["id"], user["name"])  # fmt: skip
        return
    with _L:
        _M.append({"team_id": team_id, "docket": docket, "letter_id": letter_id, "issue_id": issue_id,
                   "moved_by_name": user["name"], "at": datetime.now(UTC).isoformat()})  # fmt: skip


def placements(team_id: str, docket: str) -> dict[str, str]:
    """The same, as analysis.py's functions take it: letter_id -> issue_id."""
    return {k: v["issue_id"] for k, v in moves(team_id, docket).items() if v["issue_id"]}


# ------------------------------------------------------------------ which rule, and who may read it
def _rule(key: str) -> dict:
    r = platform_api._rule(key)
    if r["docket"] not in analysis.available():
        raise HTTPException(404, f"The letters on {r['title']} have not been analyzed yet")
    return letter_sources.mark({"docket": r["docket"], "key": r["key"], "title": r["title"]})


def _staff(key: str, request: Request) -> tuple[str, dict, dict]:
    """The docket, the person and their team. 401 signed out, 403 without a team."""
    u = platform_api._need(request)
    team = platform_api._team(u)
    if not team:
        raise HTTPException(403, "Join or start a team first.")
    return _rule(key)["docket"], u, team


def _section_ref(docket: str, item_id: str) -> str:
    """Pages name a section by its number (141.84); the bundle by its part and number."""
    return next((s["section_ref"] for s in analysis.sections(docket)
                 if item_id in (s["section_ref"], s["label"], s["label"].removeprefix("§ "))), item_id)  # fmt: skip


def _or_404(f, *a, **kw):
    try:
        return f(*a, **kw)
    except KeyError as e:
        raise HTTPException(404, "That is not in this rule's analysis.") from e


# ------------------------------------------------------------------ the team's views
@router.get("/api/analysis/{key}")
def get_overview(key: str, request: Request) -> dict:
    docket, _, team = _staff(key, request)
    return {"rule": _rule(key), "team": {"id": team["id"], "name": team["name"]},
            **analysis.overview(docket, placements(team["id"], docket))}  # fmt: skip


@router.get("/api/analysis/{key}/sections")
def get_sections(key: str, request: Request, q: str = "") -> list[dict]:
    return analysis.sections(_staff(key, request)[0], q)


@router.get("/api/analysis/{key}/themes")
def get_themes(key: str, request: Request) -> list[dict]:
    return analysis.themes(_staff(key, request)[0])


@router.get("/api/analysis/{key}/organizations")
def get_organizations(key: str, request: Request, q: str = "") -> list[dict]:
    return analysis.organizations(_staff(key, request)[0], q)


@router.get("/api/analysis/{key}/types")
def get_types(key: str, request: Request) -> list[dict]:
    return analysis.commenter_types(_staff(key, request)[0])


@router.get("/api/analysis/{key}/issues")
def get_issues(
    key: str, request: Request, section: str = "", theme: str = "", org: str = "", type: str = "",
    q: str = "", sort: str = "independent", limit: int = 50, offset: int = 0,
) -> dict:  # fmt: skip
    docket = _staff(key, request)[0]
    return analysis.issues(docket, section=_section_ref(docket, section) if section else None, theme=theme, org=org,
                           ctype=type, q=q.strip(), sort=sort, limit=max(1, min(limit, 200)), offset=max(0, offset))  # fmt: skip


@router.get("/api/analysis/{key}/item/{kind}/{item_id:path}")
def get_item(key: str, kind: str, item_id: str, request: Request, cap: int = 10) -> dict:
    docket = _staff(key, request)[0]
    if kind == "section":
        item_id = _section_ref(docket, item_id)
    g = _or_404(analysis.item_neighbourhood, docket, kind, item_id, cap)
    return {"graph": g, "issue": analysis.issue(docket, item_id) if kind == "issue" else None}


@router.get("/api/analysis/{key}/issue-letters/{issue_id}")
def get_issue_letters(key: str, issue_id: str, request: Request) -> dict:
    docket, _, team = _staff(key, request)
    if not analysis.resolve_issue(docket, issue_id):
        raise HTTPException(404, "That is not in this rule's analysis.")
    return analysis.letters_for_issue(docket, issue_id, placements(team["id"], docket))


# ------------------------------------------------------------------ coverage and placing letters by hand
_HEADER = re.compile(r"^.{0,300}?\bsubject:\s*", re.IGNORECASE | re.DOTALL)
_CLOSING = re.compile(r"\b(many thanks|thanks|thank you|sincerely|(best |kind |warm )?regards|respectfully)\b", re.IGNORECASE)
_EMAIL = re.compile(r"\S+@\S+\.\w+")
_PHONE = re.compile(r"\(?\b\d{3}\)?[\s.\-]?\d{3}[\s.\-]\d{4}\b")
_WARNING = re.compile(r"Caution: This email originated.*?(links\.?|$)", re.IGNORECASE | re.DOTALL)


def without_contacts(text: str) -> str:
    """A letter's text without its email header, signature, addresses and phone numbers. Staff need
    what the letter says to place it, and the full letter is one click away on Regulations.gov."""
    t = _WARNING.sub("", text or "").strip()
    if re.match(r"from:", t, re.IGNORECASE):
        t = _HEADER.sub("", t, count=1)
    t = _PHONE.sub("[phone]", _EMAIL.sub("[email]", t)).strip()
    # cut at the first sign-off in the last 400 characters
    ends = [m.start() for m in _CLOSING.finditer(t) if len(t) - m.start() <= 400 and m.start() > 0]
    return t[: ends[0]].strip() if ends else t


@lru_cache(maxsize=2)
def _letter_text(docket: str) -> dict[str, str]:
    p = analysis.data_root() / "letters" / docket / "letters.parquet"
    if not p.exists():
        return {}
    t = pd.read_parquet(p, columns=["letter_id", "text"])
    return dict(zip(t["letter_id"], t["text"].fillna("").str[:3000], strict=True))


@router.get("/api/analysis/{key}/unplaced")
def get_unplaced(key: str, request: Request, limit: int = 25, offset: int = 0) -> dict:
    """Letters in no issue, with the start of their text, and the ones the team has placed."""
    docket, _, team = _staff(key, request)
    text, mine = _letter_text(docket), moves(team["id"], docket)
    out = analysis.unplaced_letters(docket, placements(team["id"], docket), max(1, min(limit, 100)), max(0, offset))
    for x in out["items"]:
        x["text"] = without_contacts(text.get(x["letter_id"], ""))[:1200]
    out["placed"] = []
    for lid, m in mine.items():
        iid = m["issue_id"] and analysis.resolve_issue(docket, m["issue_id"])
        if iid:
            out["placed"].append({"letter_id": lid, "issue_id": iid, "label": analysis.issue(docket, iid)["label"],
                                  "by": m["by"], "at": m["at"]})  # fmt: skip
    return out


class Move(BaseModel):
    letter_id: str
    issue_id: str | None = None  # None takes the team's placement back


@router.post("/api/analysis/{key}/moves")
def post_move(key: str, body: Move, request: Request) -> dict:
    docket, u, team = _staff(key, request)
    _or_404(analysis.letter, docket, body.letter_id)
    iid = None
    if body.issue_id:
        iid = analysis.resolve_issue(docket, body.issue_id.strip())
        if not iid:
            raise HTTPException(404, "No issue has that number.")
    add_move(team["id"], docket, body.letter_id, iid, u)
    return {"ok": True, "issue_id": iid, "coverage": analysis.coverage(docket, placements(team["id"], docket))}


# ------------------------------------------------------------------ the public version
@router.get("/api/raised/{key}")
def get_raised(key: str) -> dict:
    r = _rule(key)
    return {"rule": r, **analysis.public_view(r["docket"])}


@router.get("/api/raised/{key}/issues")
def get_raised_issues(key: str, section: str = "", theme: str = "", q: str = "", limit: int = 20, offset: int = 0) -> dict:
    docket = _rule(key)["docket"]
    return analysis.public_issues(docket, section=_section_ref(docket, section) if section else None, theme=theme,
                                  q=q.strip(), limit=max(1, min(limit, 100)), offset=max(0, offset))  # fmt: skip


# ------------------------------------------------------------------ pages
def _page(name: str, title: str) -> HTMLResponse:
    p = WEB / f"{name}.html"
    if not p.exists():
        raise HTTPException(404, "The page is not built.")
    return HTMLResponse(p.read_text().replace("<title>Oversight</title>", f"<title>{title} · Undersigned</title>", 1),
                        headers={"Cache-Control": "no-cache"})  # fmt: skip


@router.get("/rule/{key}/analysis", include_in_schema=False)
@router.get("/rule/{key}/analysis/{kind}/{item_id:path}", include_in_schema=False)
def analysis_page(key: str) -> HTMLResponse:
    return _page("analysis", "Comment analysis")


@router.get("/rule/{key}/raised", include_in_schema=False)
def raised_page(key: str) -> HTMLResponse:
    return _page("raised", "What commenters raised")
