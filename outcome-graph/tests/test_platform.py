"""The rules catalog (search and sort), rule requests, and the admin queue.

No database: platform_api keeps requests in memory. The Federal Register snapshot is replaced with
five hand-written rules, so every expected order below can be checked by eye. The two built rules
come from fakedata: TEST-0001 "Lead Rule Improvements" (TST) and TEST-0002 "Lead Rule Revisions" (OLD).
"""

from __future__ import annotations

import pytest

import catalog_search
import platform_api

ANA = {"X-Dev-User": "Ana"}
BEN = {"X-Dev-User": "Ben"}
ADMIN = {"X-Dev-User": "admin"}  # admin@example.test is in ADMIN_EMAILS (conftest)

SNAPSHOT = {
    "fetched_on": "2026-11-30",
    "built": {},
    "rules": [
        {"docket": "TST-2025-0001", "title": "Limits for perchlorate in drinking water",
         "proposed_on": "2025-01-10", "final_on": None, "comments_close": "2025-03-10",
         "abstract": "A proposed limit for perchlorate.", "fr_url": None},
        {"docket": "TST-2026-0002", "title": "Revisions to the lead service line inventory",
         "proposed_on": "2026-06-01", "final_on": None, "comments_close": "2099-01-01",
         "abstract": "Changes to how systems report service lines.", "fr_url": None},
        {"docket": "TST-2021-0003", "title": "Copper monitoring for small systems",
         "proposed_on": "2020-02-01", "final_on": "2021-05-05", "comments_close": "2020-04-01",
         "abstract": "Final rule on sampling for lead and copper.", "fr_url": None},
        {"docket": "TST-2020-0004", "title": "Fluoride reporting",
         "proposed_on": "2020-01-15", "final_on": None, "comments_close": "2020-03-15",
         "abstract": None, "fr_url": None},
        {"docket": "TST-2022-0005", "title": "Arsenic treatment technologies",
         "proposed_on": "2022-09-01", "final_on": None, "comments_close": "2022-11-01",
         "abstract": None, "fr_url": None},
    ],
}  # fmt: skip


@pytest.fixture(autouse=True)
def _catalog(monkeypatch):
    """Fixed Federal Register rows, and an empty request store (no seeded demo requests)."""
    monkeypatch.setattr(platform_api, "_fr_snapshot", lambda: SNAPSHOT)
    saved = {k: dict(v) for k, v in platform_api._M.items()}
    platform_api._M.clear()
    yield
    platform_api._M.clear()
    platform_api._M.update(saved)


def dockets(rows: list[dict]) -> list[str]:
    return [r["docket"] for r in rows]


# ------------------------------------------------------------------ catalog_search, on plain rows
ROWS = [
    {"docket": "A-2020-0001", "short": None, "title": "Lead pipes", "abstract": "About copper too.",
     "status": "summary", "proposed_on": "2020-01-01", "final_on": None, "comments_close": None},
    {"docket": "B-2023-0002", "short": "LEAD", "title": "Copper limits", "abstract": "Nothing on lead.",
     "status": "ready", "proposed_on": "2021-01-01", "final_on": "2023-06-01", "comments_close": None},
    {"docket": "C-2024-0003", "short": None, "title": "Lead and copper sampling", "abstract": None,
     "status": "summary", "proposed_on": "2024-02-01", "final_on": None, "comments_close": "2024-04-01"},
]  # fmt: skip


def test_score_weights_title_above_ids_above_abstract():
    a, b, c = ROWS
    assert catalog_search.score(b, "lead") == 1000  # exact short name
    assert catalog_search.score(a, "lead") == 3  # title
    assert catalog_search.score(a, "copper") == 1  # abstract only
    assert catalog_search.score(c, "lead copper") == 6  # both in the title
    assert catalog_search.score(a, "2020") == 2  # docket word
    assert catalog_search.score(a, "lead fluoride") == 0  # every word must appear
    assert catalog_search.score(a, "") == 0


def test_rank_relevance_then_status_then_date():
    # lead: B is an exact short name (1000), A and C have it in the title (3 each);
    # A and C are both summary, so the newer one (C, 2024) comes first.
    assert dockets(catalog_search.rank(ROWS, "lead")) == [
        "B-2023-0002",
        "C-2024-0003",
        "A-2020-0001",
    ]
    # copper: A only in the abstract (1), B and C in the title (3); B is ready, so it leads.
    assert dockets(catalog_search.rank(ROWS, "copper")) == [
        "B-2023-0002",
        "C-2024-0003",
        "A-2020-0001",
    ]
    assert catalog_search.rank(ROWS, "fluoride") == []


def test_rank_empty_query_and_date_sort():
    assert dockets(catalog_search.rank(ROWS)) == ["B-2023-0002", "C-2024-0003", "A-2020-0001"]
    # newest of each row's dates: C 2024-04-01, B 2023-06-01, A 2020-01-01
    assert dockets(catalog_search.rank(ROWS, sort="date")) == [
        "C-2024-0003",
        "B-2023-0002",
        "A-2020-0001",
    ]
    assert dockets(catalog_search.rank(ROWS, "copper", sort="date")) == [
        "C-2024-0003",
        "B-2023-0002",
        "A-2020-0001",
    ]
    with pytest.raises(ValueError):
        catalog_search.rank(ROWS, sort="popular")


def test_latest_date_uses_the_most_recent_of_three():
    assert catalog_search.latest_date(ROWS[2]) == "2024-04-01"
    assert catalog_search.latest_date({"docket": "X"}) == ""


# ------------------------------------------------------------------ GET /api/catalog
def test_catalog_lists_built_and_summary_rules(client):
    d = client.get("/api/catalog").json()
    statuses = {r["docket"]: r["status"] for r in d["rules"]}
    assert statuses["TEST-0001"] == statuses["TEST-0002"] == "ready"
    assert statuses["TST-2026-0002"] == "summary"
    assert d["counts"] == {"ready": 2, "summary": 5, "requested": 0}
    assert d["rules"][0]["status"] == "ready"  # ready rules first when there is no search


def test_catalog_search_narrows_rows_but_keeps_totals(client):
    d = client.get("/api/catalog", params={"q": "perchlorate"}).json()
    assert dockets(d["rules"]) == ["TST-2025-0001"]
    assert d["counts"] == {"ready": 2, "summary": 5, "requested": 0}
    assert d["q"] == "perchlorate" and d["sort"] == "relevance"
    assert (
        client.get("/api/catalog", params={"q": "TST"}).json()["rules"][0]["docket"] == "TEST-0001"
    )  # exact short name


def test_catalog_sort_by_date_and_bad_sort(client):
    rows = client.get("/api/catalog", params={"sort": "date"}).json()["rules"]
    newest = [catalog_search.latest_date(r) for r in rows]
    assert newest == sorted(newest, reverse=True)
    assert rows[0]["docket"] == "TST-2026-0002"  # comments close 2099
    assert client.get("/api/catalog", params={"sort": "popular"}).status_code == 400


# ------------------------------------------------------------------ POST /api/requests
def request(client, docket: str, who: dict, **extra):
    return client.post("/api/requests", json={"docket": docket, **extra}, headers=who)


def test_requesting_needs_an_identity_and_a_catalog_rule(client):
    assert request(client, "TST-2025-0001", {}).status_code == 401
    assert request(client, "NOPE-0000", ANA).status_code == 404
    built = request(client, "TEST-0001", ANA)
    assert built.status_code == 400 and built.json()["detail"] == "That rule is already built."


def test_second_request_joins_the_first(client):
    r = request(client, "TST-2025-0001", ANA, why=" Drafting a comment ", org="Kids")
    assert r.json()["rule"]["status"] == "requested"
    assert r.json()["rule"]["request"] == {
        "state": "waiting",
        "label": "Waiting for approval",
        "n": 1,
        "demo": False,
        "mine": True,
    }
    request(client, "TST-2025-0001", BEN)
    request(client, "TST-2025-0001", ANA)  # asking again replaces her entry, it does not add one
    q = platform_api._get("request", "TST-2025-0001")
    assert [w["name"] for w in q["requesters"]] == ["Ben", "Ana"]
    assert len(platform_api._all("request")) == 1
    assert client.get("/api/catalog").json()["counts"]["requested"] == 1


def test_at_most_three_open_requests_per_account(client):
    for d in ("TST-2025-0001", "TST-2026-0002", "TST-2021-0003"):
        assert request(client, d, ANA).status_code == 200
    fourth = request(client, "TST-2020-0004", ANA)
    assert fourth.status_code == 409
    assert fourth.json()["detail"].startswith("You already have 3 open requests.")
    assert request(client, "TST-2025-0001", ANA).status_code == 200  # re-asking one of hers is free
    assert request(client, "TST-2020-0004", BEN).status_code == 200  # the limit is per account
    mine = client.get("/api/requests", headers=ANA).json()["requests"]
    assert sorted(dockets(mine)) == ["TST-2021-0003", "TST-2025-0001", "TST-2026-0002"]


def test_a_rejected_request_frees_a_slot(client):
    for d in ("TST-2025-0001", "TST-2026-0002", "TST-2021-0003"):
        request(client, d, ANA)
    advance(client, "TST-2025-0001", "reject")
    assert request(client, "TST-2020-0004", ANA).status_code == 200


def test_reopening_a_rejected_request_counts_against_the_cap(client):
    # Rishi's sequence on #103: reject one of three, request a new rule, then re-request the rejected one.
    for d in ("TST-2025-0001", "TST-2026-0002", "TST-2021-0003"):
        request(client, d, ANA)
    advance(client, "TST-2025-0001", "reject")
    assert request(client, "TST-2020-0004", ANA).status_code == 200  # three open again
    again = request(client, "TST-2025-0001", ANA)
    assert again.status_code == 409
    assert platform_api._get("request", "TST-2025-0001")["state"] == "rejected"  # left as it was
    mine = client.get("/api/requests", headers=ANA).json()["requests"]
    assert sum(q["state"] not in ("ready", "rejected") for q in mine) == 3


# ------------------------------------------------------------------ the admin queue
def advance(client, docket: str, action: str, who: dict = ADMIN):
    return client.post(f"/api/admin/requests/{docket}", json={"action": action}, headers=who)


def test_admin_pages_are_for_admins(client):
    assert client.get("/api/admin/requests").status_code == 401
    assert client.get("/api/admin/requests", headers=ANA).status_code == 403
    assert advance(client, "TST-2025-0001", "approve", ANA).status_code == 403
    assert client.get("/api/admin/requests", headers=ADMIN).json()["requests"] == []


def test_admin_walks_a_request_through_the_states(client):
    request(client, "TST-2025-0001", ANA)
    assert advance(client, "NOPE-0000", "approve").status_code == 404
    assert advance(client, "TST-2025-0001", "advance").status_code == 400  # must be approved first
    states = []
    for action in ("approve", "advance", "advance", "advance"):
        d = advance(client, "TST-2025-0001", action).json()
        states.append(d["requests"][0]["state"])
    assert states == ["collect", "split", "link", "ready"]
    assert d["counts"] == {"waiting": 0, "running": 0, "ready": 1, "rejected": 0}
    assert (
        advance(client, "TST-2025-0001", "reject").status_code == 400
    )  # a ready rule cannot be rejected
    history = [h["state"] for h in platform_api._get("request", "TST-2025-0001")["history"]]
    assert history == ["waiting", "collect", "split", "link", "ready"]


def test_admin_rejects_and_reopens(client):
    request(client, "TST-2026-0002", BEN)
    d = advance(client, "TST-2026-0002", "reject").json()
    assert d["requests"][0]["state"] == "rejected" and d["counts"]["rejected"] == 1
    assert advance(client, "TST-2026-0002", "bogus").status_code == 400
    assert advance(client, "TST-2026-0002", "reopen").json()["requests"][0]["state"] == "waiting"
    history = platform_api._get("request", "TST-2026-0002")["history"]
    assert [(h["state"], h["by"]) for h in history] == [
        ("waiting", "Ben"),
        ("rejected", "admin"),
        ("waiting", "admin"),
    ]
