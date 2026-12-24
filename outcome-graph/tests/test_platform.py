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


def test_catalog_says_who_listed_each_rule(client):
    d = client.get("/api/catalog").json()
    assert {r["source"] for r in d["rules"]} == {"federal_register"} and "DOCKET" not in d["scope"]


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


def test_platform_me_counts_open_requests(client):
    assert "requests" not in client.get("/api/platform/me").json()
    assert client.get("/api/platform/me", headers=ANA).json()["requests"] == {"open": 0, "max": 3}
    request(client, "TST-2025-0001", ANA)
    assert client.get("/api/platform/me", headers=ANA).json()["requests"] == {"open": 1, "max": 3}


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
    assert d["counts"] == {"waiting": 0, "running": 0, "ready": 1, "rejected": 0, "failed": 0}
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


# ------------------------------------------------------------------ rules from any agency
TITLE_IX = {
    "docket": "ED-2021-OCR-0166",
    "title": "Nondiscrimination on the Basis of Sex in Education Programs",
    "agency": "Education Department",
    "status": "awaiting_rtc",
    "proposed_on": "2022-07-12",
    "final_on": "2024-04-29",
    "comments_close": "2022-09-12",
    "fr_url": None,
    "abstract": "Title IX.",
    "comments": 240203,
    "short": None,
    "bundle_version": None,
    "asks": None,
    "changed": None,
}


@pytest.fixture
def federal_register(monkeypatch):
    """The Federal Register, answered from TITLE_IX. Records what was asked."""
    import federal_register as fr

    calls = {"search": [], "lookup": [], "has_documents": [], "notices": False}

    def search(term, sort="relevance", today=None, skip=frozenset()):
        calls["search"].append((term, sort, set(skip)))
        return [r for r in [TITLE_IX] if r["docket"] not in skip]

    def lookup(docket, today=None):
        calls["lookup"].append(docket)
        return dict(TITLE_IX) if docket == TITLE_IX["docket"] else None

    def has_documents(docket):
        calls["has_documents"].append(docket)
        return calls["notices"]

    monkeypatch.setattr(fr, "search", search)
    monkeypatch.setattr(fr, "lookup", lookup)
    monkeypatch.setattr(fr, "has_documents", has_documents)
    return calls


def test_federal_register_search_lists_rules_not_in_the_catalog(client, federal_register):
    d = client.get("/api/catalog/federal-register", params={"q": "title ix", "sort": "date"}).json()
    assert (
        dockets(d["rules"]) == ["ED-2021-OCR-0166"] and d["rules"][0]["key"] == "ED-2021-OCR-0166"
    )
    term, sort, skip = federal_register["search"][-1]
    assert (term, sort) == ("title ix", "date") and {"TEST-0001", "TST-2025-0001"} <= skip
    assert client.get("/api/catalog/federal-register", params={"q": " "}).status_code == 400
    assert (
        client.get(
            "/api/catalog/federal-register", params={"q": "x", "sort": "popular"}
        ).status_code
        == 400
    )


def test_federal_register_search_failure_is_a_502(client, monkeypatch):
    import federal_register as fr

    def down(*a, **k):
        raise fr.SearchFailed("timed out")

    monkeypatch.setattr(fr, "search", down)
    assert client.get("/api/catalog/federal-register", params={"q": "lead"}).status_code == 502


def test_requesting_a_rule_from_another_agency_lists_it(client, federal_register):
    r = request(client, "ed-2021-ocr-0166", ANA)  # case does not matter
    assert r.status_code == 200 and r.json()["rule"]["status"] == "requested"
    assert federal_register["lookup"] == ["ED-2021-OCR-0166"]
    row = {x["docket"]: x for x in client.get("/api/catalog").json()["rules"]}["ED-2021-OCR-0166"]
    assert (row["agency"], row["comments"], row["stage"]) == (
        "Education Department",
        240203,
        "final",
    )
    assert (
        request(client, "ED-2021-OCR-0166", BEN).status_code == 200
    )  # now listed: no second lookup
    assert federal_register["lookup"] == ["ED-2021-OCR-0166"]


def test_unknown_docket_and_the_limit_before_any_lookup(client, federal_register):
    missing = request(client, "NOPE-2026-0001", ANA)
    assert missing.status_code == 404 and "Federal Register" in missing.json()["detail"]
    for d in ("TST-2025-0001", "TST-2026-0002", "TST-2021-0003"):
        request(client, d, ANA)
    assert request(client, "ED-2021-OCR-0166", ANA).status_code == 409
    assert federal_register["lookup"] == [
        "NOPE-2026-0001"
    ]  # the full account was refused without asking
    assert federal_register["has_documents"] == ["NOPE-2026-0001"]


def test_a_docket_of_notices_is_not_a_rule(client, federal_register):
    federal_register["notices"] = True
    missing = request(client, "faa-2013-0259", ANA)
    assert missing.status_code == 404
    assert missing.json()["detail"] == (
        "FAA-2013-0259 is on the Federal Register, but it has no proposed or final rule. "
        "Its documents are notices, so there is nothing to build."
    )
    assert federal_register["has_documents"] == ["FAA-2013-0259"]
    assert platform_api._get("request", "FAA-2013-0259") is None


def test_old_rules_stay_listed_once_requested(client, monkeypatch, federal_register):
    old = {**TITLE_IX, "docket": "ED-2008-OCR-0001", "proposed_on": "2008-01-01", "final_on": "2008-06-01",
           "comments_close": "2008-03-01"}  # fmt: skip
    monkeypatch.setattr(
        platform_api, "_fr_snapshot", lambda: {**SNAPSHOT, "rules": [*SNAPSHOT["rules"], old]}
    )
    assert "ED-2008-OCR-0001" not in dockets(
        client.get("/api/catalog").json()["rules"]
    )  # before 2019: hidden
    platform_api._put(
        "request",
        "ED-2008-OCR-0001",
        {"title": old["title"], "state": "waiting", "requesters": [], "history": []},
    )
    assert "ED-2008-OCR-0001" in dockets(client.get("/api/catalog").json()["rules"])


def test_requesting_a_rule_from_before_2019(client, monkeypatch, federal_register):
    # Rishi on #105: the row was listed, then loaded back before the request existed, so the catalog
    # (which hides pre-2019 rules nobody asked for) answered 404, and every retry did the same.
    import federal_register as fr

    old = {**TITLE_IX, "docket": "ED-2008-OCR-0001", "proposed_on": "2008-01-01", "final_on": "2008-06-01",
           "comments_close": "2008-03-01"}  # fmt: skip
    monkeypatch.setattr(fr, "lookup", lambda docket, today=None: dict(old) if docket == old["docket"] else None)
    r = request(client, "ED-2008-OCR-0001", ANA)
    assert r.status_code == 200 and r.json()["rule"]["status"] == "requested"
    assert "ED-2008-OCR-0001" in dockets(client.get("/api/catalog").json()["rules"])


# ------------------------------------------------------------------ the pipeline's results on a request
def test_record_pipeline_notes_and_moves_the_request(client):
    request(client, "TST-2025-0001", ANA)
    advance(client, "TST-2025-0001", "approve")
    q = platform_api.record_pipeline("TST-2025-0001", "Downloaded the response document.")
    assert (
        q["state"] == "collect" and q["history"][-1]["note"] == "Downloaded the response document."
    )
    q = platform_api.record_pipeline("TST-2025-0001", "No final rule yet.", "failed")
    assert q["state"] == "failed" and q["history"][-1]["by"] == "pipeline"
    assert platform_api.record_pipeline("NOPE-0000", "x") is None


def test_a_failed_request_frees_a_slot_and_can_be_reopened(client):
    for d in ("TST-2025-0001", "TST-2026-0002", "TST-2021-0003"):
        request(client, d, ANA)
    platform_api.record_pipeline("TST-2025-0001", "Build failed.", "failed")
    assert (
        request(client, "TST-2020-0004", ANA).status_code == 200
    )  # failed no longer counts as open
    d = client.get("/api/admin/requests", headers=ADMIN).json()
    assert d["counts"]["failed"] == 1 and d["labels"]["failed"] == "Couldn't build"
    assert advance(client, "TST-2025-0001", "reopen").json()["counts"]["failed"] == 0


def test_asking_again_for_a_failed_request_reopens_it(client):
    request(client, "TST-2025-0001", ANA)
    platform_api.record_pipeline("TST-2025-0001", "Build failed.", "failed")
    assert request(client, "TST-2025-0001", ANA).status_code == 200
    q = platform_api._get("request", "TST-2025-0001")
    assert q["state"] == "waiting" and q["history"][-1]["state"] == "waiting" and q["history"][-1]["by"] == "Ana"
    mine = client.get("/api/requests", headers=ANA).json()["requests"]
    assert [r["state"] for r in mine] == ["waiting"]  # open again, so it holds a slot


def test_reopening_a_failed_request_counts_against_the_cap(client):
    for d in ("TST-2025-0001", "TST-2026-0002", "TST-2021-0003"):
        request(client, d, ANA)
    platform_api.record_pipeline("TST-2025-0001", "Build failed.", "failed")
    assert request(client, "TST-2020-0004", ANA).status_code == 200  # three open again
    assert request(client, "TST-2025-0001", ANA).status_code == 409
    assert platform_api._get("request", "TST-2025-0001")["state"] == "failed"


def test_requesting_follows_the_rule(client, monkeypatch):
    followed = []
    monkeypatch.setattr(
        platform_api, "_follow", lambda u, docket: followed.append((u["name"], docket))
    )
    request(client, "TST-2025-0001", ANA)
    assert followed == [("Ana", "TST-2025-0001")]


def test_follow_only_for_signed_in_accounts_with_a_database(monkeypatch):
    calls = []
    monkeypatch.setattr(
        platform_api.db, "follow", lambda uid, docket, on: calls.append((uid, docket, on))
    )
    monkeypatch.setattr(platform_api.db, "enabled", lambda: False)
    platform_api._follow({"id": "u1"}, "D-1")
    monkeypatch.setattr(platform_api.db, "enabled", lambda: True)
    platform_api._follow({"id": "dev:ana"}, "D-1")  # a dev identity has no users row to follow with
    platform_api._follow({"id": "u1"}, "D-1")
    assert calls == [("u1", "D-1", True)]


# ------------------------------------------------------------------ the small map for previews
def test_ring_has_every_ask_inside_the_unit_circle(client):
    d = client.get("/api/rule/TEST-0001/ring").json()
    assert d["asks"] == len(d["dots"]) > 0
    assert all(x * x + y * y <= 1.0001 for x, y, _, _ in d["dots"])  # scaled so the outer edge is 1
    assert {v for _, _, v, _ in d["dots"]} <= set(range(5))
    assert d["changed"] == sum(c for *_, c in d["dots"])
    assert d["order"] == ["adopted", "partly_adopted", "already_required", "clarified", "declined"]
    assert all(c["label"] for c in d["chapters"])


def test_ring_is_only_for_rules_with_an_outcome_map(client):
    r = client.get("/api/rule/TST-2025-0001/ring")  # listed from the Federal Register only
    assert r.status_code == 404
