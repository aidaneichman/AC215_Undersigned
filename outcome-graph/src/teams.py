"""Teams: people who work on the same rules together. A team has members, invite links, a live
"what is everyone doing" status per member (each page reports a heartbeat), and a shared feed of
work: asks someone stood with, notes, drafts they shared.

Storage is Postgres when accounts are on. Without a database (local dev) everything lives in memory,
and DEV_TEAMS=1 lets a browser pick an identity with the X-Dev-User header so two windows can play
two teammates. DEV_TEAMS is never set in deploy.sh."""

from __future__ import annotations

import os
import re
import secrets
import threading
import time
from datetime import UTC, datetime

from fastapi import APIRouter, HTTPException, Request
from pydantic import BaseModel

import db
from auth import caller

router = APIRouter()
DEV = os.environ.get("DEV_TEAMS") == "1"
ONLINE_S = 25  # a member counts as online if their last heartbeat is this recent

SCHEMA = """
CREATE TABLE IF NOT EXISTS teams (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(), name text NOT NULL, org text,
    created_by uuid, created_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE IF NOT EXISTS team_members (
    team_id uuid NOT NULL REFERENCES teams(id) ON DELETE CASCADE, user_id text NOT NULL,
    name text, email text, photo text, org_type text, role text NOT NULL DEFAULT 'member',
    joined_at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY (team_id, user_id));
CREATE TABLE IF NOT EXISTS team_invites (
    token text PRIMARY KEY, team_id uuid NOT NULL REFERENCES teams(id) ON DELETE CASCADE,
    email text, created_by text, created_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE IF NOT EXISTS team_status (
    user_id text PRIMARY KEY, status jsonb NOT NULL DEFAULT '{}'::jsonb, at timestamptz NOT NULL DEFAULT now());
CREATE TABLE IF NOT EXISTS team_feed (
    id bigserial PRIMARY KEY, team_id uuid NOT NULL REFERENCES teams(id) ON DELETE CASCADE,
    user_id text NOT NULL, kind text NOT NULL, item jsonb NOT NULL DEFAULT '{}'::jsonb,
    at timestamptz NOT NULL DEFAULT now());
CREATE INDEX IF NOT EXISTS team_feed_team ON team_feed (team_id, at DESC);
"""


def migrate() -> None:
    if db.enabled():
        with db.pool().connection() as c:
            c.execute(SCHEMA)


# ------------------------------------------------------------------ who is asking
def who(request: Request) -> dict:
    c = caller(request)
    if c.signed_in:
        u = c.user
        return {"id": str(u["id"]), "name": u.get("name") or (u.get("email") or "Member").split("@")[0],
                "email": u.get("email"), "org_type": u.get("org_type")}
    dev = request.headers.get("x-dev-user", "").strip()
    if DEV and dev:
        slug = re.sub(r"[^a-z0-9]+", "-", dev.lower()).strip("-")[:30] or "dev"
        return {"id": f"dev:{slug}", "name": dev[:40], "email": f"{slug}@example.test", "org_type": None}
    raise HTTPException(401, "Sign in to use teams.")


# ------------------------------------------------------------------ storage: memory (dev) or Postgres
_L = threading.Lock()
_M: dict = {"teams": {}, "members": {}, "invites": {}, "status": {}, "feed": []}
_now = lambda: datetime.now(UTC).isoformat()


def _team_of(uid: str) -> dict | None:
    if db.enabled():
        return db.one("""SELECT t.*, m.role FROM team_members m JOIN teams t ON t.id = m.team_id
                         WHERE m.user_id = %s ORDER BY m.joined_at DESC LIMIT 1""", uid)
    with _L:
        for tid, ms in _M["members"].items():
            if uid in ms:
                return {**_M["teams"][tid], "role": ms[uid]["role"]}
    return None


def _add_member(tid: str, u: dict, role: str, photo: str | None) -> None:
    if db.enabled():
        db.q("""INSERT INTO team_members (team_id, user_id, name, email, photo, org_type, role)
                VALUES (%s,%s,%s,%s,%s,%s,%s) ON CONFLICT (team_id, user_id) DO UPDATE
                SET name = EXCLUDED.name, photo = COALESCE(EXCLUDED.photo, team_members.photo) RETURNING 1""",
             tid, u["id"], u["name"], u["email"], photo, u.get("org_type"), role)
        return
    with _L:
        _M["members"].setdefault(tid, {})[u["id"]] = {**u, "user_id": u["id"], "photo": photo, "role": role, "joined_at": _now()}


def _leave_all(uid: str) -> None:
    if db.enabled():
        db.q("DELETE FROM team_members WHERE user_id = %s RETURNING 1", uid)
        return
    with _L:
        for ms in _M["members"].values():
            ms.pop(uid, None)


def _members(tid: str) -> list[dict]:
    if db.enabled():
        rows = db.q("""SELECT m.*, s.status, s.at FROM team_members m LEFT JOIN team_status s ON s.user_id = m.user_id
                       WHERE m.team_id = %s ORDER BY m.joined_at""", tid)
    else:
        with _L:
            rows = [{**m, **(_M["status"].get(uid) or {})} for uid, m in _M["members"].get(tid, {}).items()]
    out = []
    for r in rows:
        at = r.get("at")
        ts = at.timestamp() if hasattr(at, "timestamp") else (datetime.fromisoformat(at).timestamp() if at else 0)
        out.append({"id": r["user_id"], "name": r.get("name"), "email": r.get("email"), "photo": r.get("photo"),
                    "org_type": r.get("org_type"), "role": r.get("role"), "status": _safe_link(r.get("status") or {}),
                    "seen": ts or None, "online": bool(ts) and time.time() - ts < ONLINE_S})
    return out


def _feed(tid: str, limit: int = 40) -> list[dict]:
    if db.enabled():
        rows = db.q("""SELECT f.*, m.name FROM team_feed f LEFT JOIN team_members m
                       ON m.team_id = f.team_id AND m.user_id = f.user_id
                       WHERE f.team_id = %s ORDER BY f.at DESC LIMIT %s""", tid, limit)
        return [{"id": r["id"], "user_id": r["user_id"], "name": r.get("name"), "kind": r["kind"],
                 "item": _safe_link(r["item"]), "at": r["at"].isoformat()} for r in rows]
    with _L:
        return [{**f, "item": _safe_link(f["item"])} for f in reversed(_M["feed"]) if f["team_id"] == tid][:limit]


def _post(tid: str, u: dict, kind: str, item: dict) -> dict:
    if db.enabled():
        r = db.one("INSERT INTO team_feed (team_id, user_id, kind, item) VALUES (%s,%s,%s,%s) RETURNING id, at",
                   tid, u["id"], kind, db.J(item))
        return {"id": r["id"], "user_id": u["id"], "name": u["name"], "kind": kind, "item": item, "at": r["at"].isoformat()}
    with _L:
        f = {"id": len(_M["feed"]) + 1, "team_id": tid, "user_id": u["id"], "name": u["name"], "kind": kind, "item": item, "at": _now()}
        _M["feed"].append(f)
        return f


# ------------------------------------------------------------------ API
class NewTeam(BaseModel):
    name: str
    org: str | None = None
    photo: str | None = None


class Invite(BaseModel):
    email: str | None = None


class Join(BaseModel):
    token: str
    photo: str | None = None


class Beat(BaseModel):
    page: str
    label: str | None = None
    detail: str | None = None
    href: str | None = None
    docket: str | None = None
    photo: str | None = None
    pos: list[float] | None = None  # where this person's character stands in the team room (x, z)
    emote: str | None = None


class Post(BaseModel):
    kind: str  # stand | note | draft | find
    label: str
    detail: str | None = None
    href: str | None = None


def _clip(s: str | None, n: int) -> str | None:
    return s.strip()[:n] if isinstance(s, str) and s.strip() else None


def _site_path(s: str | None) -> str | None:
    """A link to a page on this site, or None. Teammates click these, and escaping HTML does not stop
    `javascript:` or another site's address. Browsers read a backslash as a slash and skip tabs and
    newlines, so `/\\evil.com` and `/<tab>/evil.com` would leave the site too."""
    s = _clip(s, 300)
    return s if s and re.match(r"/(?!/)[^\\\x00-\x1f]*\Z", s) else None


def _safe_link(d: dict) -> dict:
    """The same check on the way out, for links saved before there was one."""
    return {**d, "href": _site_path(d["href"])} if "href" in d else d


@router.get("/api/team")
def my_team(request: Request) -> dict:
    u = who(request)
    t = _team_of(u["id"])
    if not t:
        return {"me": u, "team": None}
    tid = str(t["id"])
    return {"me": u, "team": {"id": tid, "name": t["name"], "org": t.get("org"), "role": t.get("role")},
            "members": _members(tid), "feed": _feed(tid)}


@router.post("/api/team")
def create_team(body: NewTeam, request: Request) -> dict:
    u = who(request)
    name = _clip(body.name, 60)
    if not name:
        raise HTTPException(400, "Give the team a name.")
    _leave_all(u["id"])
    if db.enabled():
        tid = str(db.one("INSERT INTO teams (name, org) VALUES (%s, %s) RETURNING id", name, _clip(body.org, 80))["id"])
    else:
        tid = secrets.token_hex(6)
        with _L:
            _M["teams"][tid] = {"id": tid, "name": name, "org": _clip(body.org, 80)}
    _add_member(tid, u, "owner", _clip(body.photo, 500))
    _post(tid, u, "joined", {"label": f"started {name}"})
    return my_team(request)


@router.post("/api/team/invite")
def invite(body: Invite, request: Request) -> dict:
    u = who(request)
    t = _team_of(u["id"])
    if not t:
        raise HTTPException(400, "Join or start a team first.")
    token = secrets.token_urlsafe(9)
    email = _clip(body.email, 200)
    if db.enabled():
        db.q("INSERT INTO team_invites (token, team_id, email, created_by) VALUES (%s,%s,%s,%s) RETURNING 1",
             token, str(t["id"]), email, u["id"])
    else:
        with _L:
            _M["invites"][token] = {"team_id": str(t["id"]), "email": email}
    base = str(request.base_url).rstrip("/")
    return {"token": token, "url": f"{base}/team?join={token}", "team": t["name"], "email": email}


@router.get("/api/team/invite/{token}")
def invite_info(token: str) -> dict:
    if db.enabled():
        r = db.one("""SELECT t.id, t.name, t.org, (SELECT count(*) FROM team_members m WHERE m.team_id = t.id) AS n
                      FROM team_invites i JOIN teams t ON t.id = i.team_id WHERE i.token = %s""", token)
    else:
        with _L:
            i = _M["invites"].get(token)
            r = i and {**_M["teams"][i["team_id"]], "n": len(_M["members"].get(i["team_id"], {}))}
    if not r:
        raise HTTPException(404, "That invite link is not valid.")
    return {"team": r["name"], "org": r.get("org"), "members": int(r["n"])}


@router.post("/api/team/join")
def join(body: Join, request: Request) -> dict:
    u = who(request)
    if db.enabled():
        r = db.one("SELECT team_id FROM team_invites WHERE token = %s", body.token)
    else:
        with _L:
            r = _M["invites"].get(body.token)
    if not r:
        raise HTTPException(404, "That invite link is not valid.")
    tid = str(r["team_id"])
    _leave_all(u["id"])
    _add_member(tid, u, "member", _clip(body.photo, 500))
    _post(tid, u, "joined", {"label": "joined the team"})
    return my_team(request)


@router.post("/api/team/leave")
def leave(request: Request) -> dict:
    u = who(request)
    _leave_all(u["id"])
    return {"ok": True}


@router.post("/api/team/beat")
def beat(body: Beat, request: Request) -> dict:
    """What this person is doing right now. Every page sends one on load and every ~10 s."""
    u = who(request)
    st = {"page": _clip(body.page, 30), "label": _clip(body.label, 140), "detail": _clip(body.detail, 200),
          "href": _site_path(body.href), "docket": _clip(body.docket, 40)}
    if body.pos and len(body.pos) == 2 and all(isinstance(v, (int, float)) and abs(v) < 1e4 for v in body.pos):
        st["pos"] = [round(float(v), 2) for v in body.pos]
    if body.emote:
        st["emote"] = _clip(body.emote, 16)
        st["emote_at"] = time.time()
    photo = _clip(body.photo, 500)
    if db.enabled():
        db.q("""INSERT INTO team_status (user_id, status, at) VALUES (%s, %s, now())
                ON CONFLICT (user_id) DO UPDATE SET status = EXCLUDED.status, at = now() RETURNING 1""", u["id"], db.J(st))
        if photo:
            db.q("UPDATE team_members SET photo = %s WHERE user_id = %s RETURNING 1", photo, u["id"])
    else:
        with _L:
            _M["status"][u["id"]] = {"status": st, "at": _now()}
            for ms in _M["members"].values():
                if u["id"] in ms and photo:
                    ms[u["id"]]["photo"] = photo
    return {"ok": True}


@router.post("/api/team/post")
def post(body: Post, request: Request) -> dict:
    u = who(request)
    t = _team_of(u["id"])
    if not t:
        raise HTTPException(400, "Join or start a team first.")
    if body.kind not in ("stand", "note", "draft", "find"):
        raise HTTPException(400, "Unknown kind.")
    return _post(str(t["id"]), u, body.kind, {"label": _clip(body.label, 200), "detail": _clip(body.detail, 600),
                                              "href": _site_path(body.href)})
