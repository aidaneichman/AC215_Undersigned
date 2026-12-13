"""Teams on the in-memory store, with two browsers playing two teammates via X-Dev-User."""

import pytest

ANA = {"X-Dev-User": "Ana Lopez"}
BEN = {"X-Dev-User": "Ben"}


def test_teams_need_an_identity(client):
    assert client.get("/api/team").status_code == 401


def test_create_invite_join_and_feed(client):
    assert client.get("/api/team", headers=ANA).json() == {
        "me": {
            "id": "dev:ana-lopez",
            "name": "Ana Lopez",
            "email": "ana-lopez@example.test",
            "org_type": None,
        },
        "team": None,
    }
    assert client.post("/api/team", json={"name": "   "}, headers=ANA).status_code == 400
    assert client.post("/api/team/invite", json={}, headers=ANA).status_code == 400
    t = client.post("/api/team", json={"name": "Water Watchers", "org": "Kids"}, headers=ANA).json()
    assert t["team"]["name"] == "Water Watchers" and t["team"]["role"] == "owner"
    assert t["feed"][0]["item"]["label"] == "started Water Watchers"

    inv = client.post("/api/team/invite", json={"email": "ben@example.test"}, headers=ANA).json()
    assert inv["url"].endswith(f"/team?join={inv['token']}") and inv["team"] == "Water Watchers"
    assert client.get(f"/api/team/invite/{inv['token']}").json() == {
        "team": "Water Watchers", "org": "Kids", "members": 1,
    }  # fmt: skip
    assert client.get("/api/team/invite/bogus").status_code == 404
    assert client.post("/api/team/join", json={"token": "bogus"}, headers=BEN).status_code == 404

    joined = client.post(
        "/api/team/join", json={"token": inv["token"], "photo": "p.png"}, headers=BEN
    ).json()
    assert joined["team"]["role"] == "member"
    assert [m["id"] for m in joined["members"]] == ["dev:ana-lopez", "dev:ben"]
    assert [f["item"]["label"] for f in joined["feed"]] == [
        "joined the team",
        "started Water Watchers",
    ]

    assert (
        client.post("/api/team/post", json={"kind": "bogus", "label": "x"}, headers=BEN).status_code
        == 400
    )
    p = client.post(
        "/api/team/post",
        json={"kind": "stand", "label": " ask:9.7:0 ", "href": "/rule/TST"},
        headers=BEN,
    )
    assert p.json()["item"] == {"label": "ask:9.7:0", "detail": None, "href": "/rule/TST"}
    assert client.get("/api/team", headers=ANA).json()["feed"][0]["kind"] == "stand"


def test_heartbeat_shows_who_is_online(client):
    client.post("/api/team", json={"name": "T"}, headers=ANA)
    beat = {
        "page": "rule",
        "label": "Reading TST",
        "pos": [1.234, -2],
        "emote": "wave",
        "photo": "a.png",
    }
    assert client.post("/api/team/beat", json=beat, headers=ANA).json() == {"ok": True}
    # Ben is on no team; his far-off position is dropped and nobody sees him
    client.post("/api/team/beat", json={"page": "x", "pos": [1e9, 0]}, headers=BEN)
    me = client.get("/api/team", headers=ANA).json()["members"][0]
    assert me["online"] is True and me["photo"] == "a.png"
    assert me["status"]["pos"] == [1.23, -2.0] and me["status"]["emote"] == "wave"
    assert me["status"]["label"] == "Reading TST"


UNSAFE = [
    "javascript:alert(1)",
    " JavaScript:alert(1)",
    "java\nscript:alert(1)",
    "data:text/html,<script>alert(1)</script>",
    "https://evil.example/rule/TST",
    "//evil.example",
    "/\\evil.example",
    "/\t/evil.example",
    "rule/TST",
]


@pytest.mark.parametrize("href", UNSAFE)
def test_links_that_leave_the_site_are_dropped(client, href):
    client.post("/api/team", json={"name": "T"}, headers=ANA)
    post = {"kind": "note", "label": "look", "href": href}
    p = client.post("/api/team/post", json=post, headers=ANA).json()
    assert p["item"] == {"label": "look", "detail": None, "href": None}  # the note itself stays
    client.post("/api/team/beat", json={"page": "rule", "href": href}, headers=ANA)
    assert client.get("/api/team", headers=ANA).json()["members"][0]["status"]["href"] is None


def test_links_to_this_site_are_kept(client):
    client.post("/api/team", json={"name": "T"}, headers=ANA)
    href = "/rule/TST?n=ask%3A9.7%3A0&tab=ask"
    client.post("/api/team/post", json={"kind": "find", "label": "x", "href": href}, headers=ANA)
    client.post("/api/team/beat", json={"page": "rule", "href": href}, headers=ANA)
    t = client.get("/api/team", headers=ANA).json()
    assert t["feed"][0]["item"]["href"] == href and t["members"][0]["status"]["href"] == href


def test_unsafe_links_saved_earlier_are_not_served(client):
    import teams

    tid = client.post("/api/team", json={"name": "T"}, headers=ANA).json()["team"]["id"]
    teams._post(
        tid,
        {"id": "dev:ana-lopez", "name": "Ana Lopez"},
        "note",
        {"label": "old", "href": UNSAFE[0]},
    )
    teams._M["status"]["dev:ana-lopez"] = {
        "status": {"page": "rule", "href": UNSAFE[0]},
        "at": teams._now(),
    }
    t = client.get("/api/team", headers=ANA).json()
    assert t["feed"][0]["item"] == {"label": "old", "href": None}
    assert t["members"][0]["status"]["href"] is None


def test_leave_and_new_team_replaces_old(client):
    client.post("/api/team", json={"name": "First"}, headers=ANA)
    client.post("/api/team", json={"name": "Second"}, headers=ANA)
    assert client.get("/api/team", headers=ANA).json()["team"]["name"] == "Second"
    assert client.post("/api/team/leave", headers=ANA).json() == {"ok": True}
    assert client.get("/api/team", headers=ANA).json()["team"] is None
    assert (
        client.post("/api/team/post", json={"kind": "note", "label": "x"}, headers=ANA).status_code
        == 400
    )


def test_postgres_path_with_signed_in_user(client, signed_in, monkeypatch):
    from datetime import UTC, datetime

    from conftest import AUTH

    import db

    now = datetime.now(UTC)
    calls = []

    def q(sql, *args):
        calls.append(sql.split()[0])
        if "FROM team_members m LEFT JOIN team_status" in sql:
            return [
                {
                    "user_id": "u1",
                    "name": "Ada",
                    "role": "owner",
                    "status": {"page": "rule"},
                    "at": now,
                }
            ]
        if "FROM team_feed" in sql:
            return [
                {"id": 1, "user_id": "u1", "name": "Ada", "kind": "note", "item": {}, "at": now}
            ]
        return []

    def one(sql, *args):
        if "JOIN teams t" in sql and "team_invites" not in sql:
            return {"id": "t1", "name": "PG team", "org": None, "role": "owner"}
        if "INSERT INTO teams" in sql:
            return {"id": "t1"}
        if "INSERT INTO team_feed" in sql:
            return {"id": 2, "at": now}
        if "FROM team_invites" in sql:
            return {"team_id": "t1", "name": "PG team", "org": None, "n": 3}
        return None

    monkeypatch.setattr(db, "q", q)
    monkeypatch.setattr(db, "one", one)
    signed_in.user["name"] = None
    t = client.get("/api/team", headers=AUTH).json()
    assert t["me"]["name"] == "admin"  # no display name: the email's local part
    assert t["members"][0]["online"] is True and t["feed"][0]["kind"] == "note"
    assert client.post("/api/team", json={"name": "PG team"}, headers=AUTH).status_code == 200
    assert client.post("/api/team/invite", json={}, headers=AUTH).json()["team"] == "PG team"
    assert client.get("/api/team/invite/tok").json()["members"] == 3
    assert client.post("/api/team/join", json={"token": "tok"}, headers=AUTH).status_code == 200
    assert client.post("/api/team/beat", json={"page": "p", "photo": "x"}, headers=AUTH).json() == {
        "ok": True
    }
    assert (
        client.post("/api/team/post", json={"kind": "find", "label": "l"}, headers=AUTH).json()[
            "id"
        ]
        == 2
    )
    assert {"INSERT", "DELETE", "UPDATE"} <= set(calls)
