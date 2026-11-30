"""Shared setup: a tiny outcome record on disk, no database, no model, no network.

The environment is set before any app module is imported, because config.py and teams.py read it
at import time.
"""

from __future__ import annotations

import os
import sys
import tempfile
from pathlib import Path

import pytest

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent / "src"))
sys.path.insert(0, str(HERE))

import fakedata

DATA = Path(tempfile.mkdtemp(prefix="oversight-test-"))
fakedata.write(DATA)

os.environ.update({
    "OUTCOME_DATA_ROOT": str(DATA),
    "DOCKET": fakedata.MAIN,
    "DEV_TEAMS": "1",
    "AGENT": "0",
    "LLM_BACKEND": "vertex",
    "ADMIN_EMAILS": "admin@example.test",
})  # fmt: skip
for k in ("DATABASE_URL", "FIREBASE_AUTH_EMULATOR_HOST", "ANTHROPIC_API_KEY"):
    os.environ.pop(k, None)

import store

# No embedding model in tests: every Store embeds with the hashed bag of words.
store.Store._embedder = property(lambda self: fakedata.FakeEmbedder())


@pytest.fixture(scope="session")
def server():
    import server as srv

    return srv


@pytest.fixture
def client(server):
    from fastapi.testclient import TestClient

    return TestClient(server.app)


@pytest.fixture(autouse=True)
def _fresh_teams():
    import teams

    teams._M.update({"teams": {}, "members": {}, "invites": {}, "status": {}, "feed": []})
    yield


class FakeDB:
    """Stands in for the Postgres helpers the signed-in endpoints call."""

    def __init__(self):
        self.user = {"id": "u1", "email": "admin@example.test", "name": "Ada", "org_type": "utility",
                     "org_name": "Denver Water", "profile": {"title": "Engineer"},
                     "created_at": "2026-01-02T00:00:00"}  # fmt: skip
        self.follows: list[str] = []
        self.drafts = [{"id": "d1", "docket": fakedata.MAIN, "title": "My draft", "runs": 0}]
        self.convs = [{"id": "c1", "docket": fakedata.MAIN, "title": "Earlier chat", "n": 2}]
        self.sql: list[str] = []
        self.taken: dict[str, int] = {}


@pytest.fixture
def signed_in(monkeypatch):
    """Turn accounts on and sign in one user. Firebase verification and every db call are faked."""
    import auth
    import db

    f = FakeDB()

    def verify(token, app=None):
        if token != "good":
            raise ValueError("bad token")
        return {"uid": "firebase-1", "email": f.user["email"], "name": f.user["name"]}

    def q(sql, *args):
        f.sql.append(" ".join(sql.split()))
        return []

    def take(who, kind, limit):
        f.taken[who] = f.taken.get(who, 0) + 1
        return f.taken[who] <= limit

    monkeypatch.setattr(db, "enabled", lambda: True)
    monkeypatch.setattr(auth, "_firebase", lambda: None)
    monkeypatch.setattr(auth.fb_auth, "verify_id_token", verify)
    monkeypatch.setattr(db, "upsert_user", lambda uid, email, name: f.user)
    monkeypatch.setattr(db, "used", lambda who: {"ask": 1})
    monkeypatch.setattr(db, "follows", lambda uid: list(f.follows))
    monkeypatch.setattr(
        db, "follow", lambda uid, d, on: f.follows.append(d) if on else f.follows.remove(d)
    )
    monkeypatch.setattr(db, "drafts", lambda uid, docket=None: list(f.drafts))
    monkeypatch.setattr(db, "conversations", lambda uid, docket=None, limit=30: list(f.convs))
    monkeypatch.setattr(db, "take", take)
    monkeypatch.setattr(db, "give_back", lambda who, kind: None)
    monkeypatch.setattr(db, "q", q)
    monkeypatch.setattr(db, "one", lambda sql, *a: (q(sql, *a), f.user)[1])
    return f


AUTH = {"Authorization": "Bearer good"}
