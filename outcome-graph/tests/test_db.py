"""The Postgres helpers against a fake connection pool: parameters, row handling, quota logic."""

import pytest


class Cursor:
    def __init__(self, rows):
        self.rows = rows
        self.description = rows is not None

    def fetchall(self):
        return self.rows


class Pool:
    def __init__(self):
        self.calls: list[tuple[str, tuple]] = []
        self.rows: list = []

    def connection(self):
        pool = self

        class Conn:
            def __enter__(self):
                return self

            def __exit__(self, *a):
                return False

            def execute(self, sql, params=None):
                pool.calls.append((" ".join(sql.split()), params))
                return Cursor(pool.rows.pop(0) if pool.rows else None)

        return Conn()


@pytest.fixture
def pool(monkeypatch):
    import db

    p = Pool()
    monkeypatch.setattr(db, "pool", lambda: p)
    return p


def test_q_and_one_pass_params(pool):
    import db

    pool.rows = [[{"n": 1}, {"n": 2}], None, []]
    assert db.q("SELECT n FROM t WHERE a = %s", 5) == [{"n": 1}, {"n": 2}]
    assert pool.calls[-1][1] == (5,)
    assert db.q("UPDATE t SET a = 1") == []  # no result set
    assert db.one("SELECT 1 WHERE false") is None
    db.q("SELECT %(a)s", {"a": 1})
    assert pool.calls[-1][1] == {"a": 1}  # a single dict is passed as named params


def test_quota_take_counts_against_the_limit(pool):
    import db

    pool.rows = [[{"n": 3}], [{"n": 4}]]
    assert db.take("anon:x", "ask", 3) is True
    assert db.take("anon:x", "ask", 3) is False
    db.give_back("anon:x", "ask")
    assert "greatest(n - 1, 0)" in pool.calls[-1][0]
    pool.rows = [[{"kind": "ask", "n": 2}, {"kind": "coach", "n": 1}]]
    assert db.used("anon:x") == {"ask": 2, "coach": 1}


def test_drafts_conversations_and_follows(pool):
    import db

    pool.rows = [
        [],
        [{"id": "d2", "title": "t"}],
    ]  # update finds nothing, so a new draft is inserted
    assert db.save_draft("u1", "D", "  Lead   lines  now ", "d1")["id"] == "d2"
    assert pool.calls[-1][1] == ("u1", "D", "Lead lines now", "  Lead   lines  now ")
    pool.rows = [[{"id": "d1", "body": "b"}], [{"id": 9}]]
    d = db.draft("d1", "u1")
    assert d["runs"] == [{"id": 9}]
    pool.rows = [[{"docket": "A"}, {"docket": "B"}]]
    assert db.follows("u1") == ["A", "B"]
    db.follow("u1", "A", True)
    assert pool.calls[-1][0].startswith("INSERT INTO rule_follows")
    db.follow("u1", "A", False)
    assert pool.calls[-1][0].startswith("DELETE FROM rule_follows")
    pool.rows = [[{"id": "c1"}]]
    assert db.delete_owned("conversations", "c1", "u1") is True
    with pytest.raises(AssertionError):
        db.delete_owned("users", "x", "u1")


def test_messages_runs_rules_and_users(pool):
    import db

    db.add_message("c1", "assistant", "hi", [{"tool": "search"}], 0.01)
    assert pool.calls[-2][1][:3] == ("c1", "assistant", "hi") and "updated_at" in pool.calls[-1][0]
    db.add_coach_run("d1", {"when": object()}, 3, None, 10)  # non-JSON values are stringified
    db.upsert_rule({"docket": "D", "status": "ready"})
    assert pool.calls[-1][1]["docket"] == "D" and pool.calls[-1][1]["short"] is None
    pool.rows = [[{"id": "c"}], [{"id": "u"}], [{"id": "u"}], [], [], [], []]
    assert db.new_conversation("u1", "D", "x" * 300)["id"] == "c"
    assert pool.calls[-1][1][2] == "x" * 120
    assert db.upsert_user("uid", "a@b", "A")["id"] == "u"
    assert db.update_profile("u1", "utility", "DW", None, {"title": "x"})["id"] == "u"
    db.conversations("u1", "D")
    db.messages("c1")
    db.search_history("u1", "lead")
    db.rules()
    assert pool.calls[-4][1] == ("u1", "D", "D", 30)  # docket filter and default limit
    assert pool.calls[-2][1] == ("lead", "u1", "lead", "lead", "u1", "lead", 8)


def test_enabled_follows_database_url(monkeypatch):
    import config
    import db

    monkeypatch.setattr(config, "DATABASE_URL", "")
    assert db.enabled() is False
    monkeypatch.setattr(config, "DATABASE_URL", "postgresql://x")
    assert db.enabled() is True
    db.close()  # no pool was opened: a no-op


def test_anonymous_callers_are_keyed_by_address_and_browser(client):
    from auth import Caller, caller

    class Req:
        def __init__(self, headers):
            self.headers = headers
            self.client = None

    a = caller(Req({"x-forwarded-for": "1.2.3.4, 10.0.0.1", "x-oversight-client": "tab-a"}))
    b = caller(Req({"x-forwarded-for": "1.2.3.4", "x-oversight-client": "tab-b"}))
    assert a.kind == "anon" and not a.signed_in and a.who.startswith("anon:")
    assert a.who != b.who and a.net == b.net  # same network, different browsers
    assert Caller(user={"id": 1}, who="1").kind == "user"
