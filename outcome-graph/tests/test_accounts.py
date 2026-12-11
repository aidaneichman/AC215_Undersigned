"""Sign-in, the account endpoints and daily limits, with Firebase and Postgres faked."""

import pytest
from conftest import AUTH
from fakedata import MAIN
from fastapi import HTTPException


def test_account_endpoints_reject_missing_token(client):
    for path in ("/api/me", "/api/drafts", "/api/conversations", "/api/notifications"):
        r = client.get(path)
        assert r.status_code == 401 and r.json()["detail"] == "Sign in to use this."


def test_bad_token_is_401_and_good_token_signs_in(client, signed_in):
    r = client.get("/api/me", headers={"Authorization": "Bearer expired"})
    assert r.status_code == 401 and "ValueError" in r.json()["detail"]
    me = client.get("/api/me", headers=AUTH).json()
    assert me["user"]["id"] == "u1" and me["user"]["since"] == "2026-01-02"
    assert me["drafts"] == 1 and me["conversations"] == 1
    assert me["left"] == {"ask": 59, "coach": 15}


def test_follow_and_profile_update(client, signed_in, monkeypatch):
    assert client.post("/api/follow", json={"docket": MAIN}, headers=AUTH).json() == {
        "follows": [MAIN]
    }
    assert client.post("/api/follow", json={"docket": MAIN, "on": False}, headers=AUTH).json() == {
        "follows": []
    }
    body = {"name": "Ada", "profile": {"title": "  Engineer ", "linkedin": "linkedin.com/in/ada",
                                       "website": "not a url", "bio": "x" * 500}}  # fmt: skip
    captured = {}
    import db

    monkeypatch.setattr(db, "update_profile", lambda *a: captured.update(profile=a[-1]))
    assert client.put("/api/me", json=body, headers=AUTH).status_code == 200
    p = captured["profile"]
    assert p["title"] == "Engineer" and len(p["bio"]) == 400
    assert p["linkedin"] == "https://linkedin.com/in/ada" and "website" not in p


def test_clean_profile_rejects_non_linkedin_links(server):
    out = server._clean_profile({"linkedin": "https://evil.example.com/ada", "website": "ada.dev"})
    assert out == {"website": "https://ada.dev"}
    assert server._clean_profile(None) is None


def test_drafts_and_conversations_are_owner_scoped(client, signed_in, monkeypatch):
    import db

    monkeypatch.setattr(
        db,
        "draft",
        lambda did, uid: {"id": did, "user_id": uid, "body": "b"} if did == "d1" else None,
    )
    monkeypatch.setattr(
        db, "conversation", lambda cid, uid: {"docket": MAIN, "title": "t"} if cid == "c1" else None
    )
    monkeypatch.setattr(db, "messages", lambda cid: [{"role": "user", "content": "hi"}])
    monkeypatch.setattr(db, "delete_owned", lambda table, rid, uid: rid in ("c1", "d1"))
    assert client.get("/api/drafts", headers=AUTH).json()[0]["id"] == "d1"
    assert client.get("/api/drafts/d1", headers=AUTH).json()["user_id"] is None
    assert client.get("/api/drafts/zz", headers=AUTH).status_code == 404
    assert client.get("/api/conversations", headers=AUTH).json()[0]["user_id"] is None
    assert (
        client.get("/api/conversations/c1", headers=AUTH).json()["messages"][0]["content"] == "hi"
    )
    assert client.get("/api/conversations/zz", headers=AUTH).status_code == 404
    assert client.delete("/api/drafts/d1", headers=AUTH).json() == {"deleted": "d1"}
    assert client.delete("/api/conversations/zz", headers=AUTH).status_code == 404
    assert client.delete("/api/drafts/zz", headers=AUTH).status_code == 404


def test_iris_prompt_includes_who_the_user_is(server, signed_in):
    from auth import Caller

    st = server.store()
    c = Caller(user=signed_in.user, who="u1")
    signed_in.follows = [MAIN]
    text = server.iris_system(st, c)
    assert "Name: Ada" in text and "Organization: Denver Water (utility)" in text
    assert "Role: Engineer" in text and f"Follows: {MAIN}" in text and '"My draft"' in text
    assert "show_on_graph" in text
    assert "About this signed-in user" not in server.iris_system(st, Caller(user=None, who="anon"))


def test_daily_limit_blocks_then_releases(server, signed_in):
    from auth import Caller

    anon = Caller(user=None, who="anon:x", net="net:x")
    release = server._limit(anon, "coach")
    release()
    server._limit(anon, "coach")
    with pytest.raises(HTTPException) as e:
        server._limit(anon, "coach")
    assert e.value.status_code == 429 and "Sign in for 15 a day" in e.value.detail["message"]
    user = Caller(user=signed_in.user, who="u9")
    signed_in.taken["u9"] = 15
    with pytest.raises(HTTPException) as e:
        server._limit(user, "coach")
    assert "today's 15 free comment checks" in e.value.detail["message"]
