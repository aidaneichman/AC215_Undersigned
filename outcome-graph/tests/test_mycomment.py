"""Find my comment (/api/my-comment): a comment ID or an organization in, EPA's answers out.

The fixture rules quote one comment each, so these tests swap in a few more entries per rule.
"""

import pandas as pd
import pytest
from fakedata import MAIN, OLD

POINTER = "Please see the EPA response to comment code 9.7 in this Response to Comments document."


@pytest.fixture
def rules(server, monkeypatch, tmp_path):
    import mycomment
    import platform_api

    main, old = server.store(MAIN), server.store(OLD)
    e = lambda rid, org, ex, resp, page="9-12", code="9.7": {
        "entry_id": f"{rid}:{page}", "organization": org, "code": code, "excerpt": ex, "response": resp,
        "record_id": rid, "page": page}  # fmt: skip
    monkeypatch.setattr(main, "entries", pd.DataFrame([
        e(f"{MAIN}-0716", "Denver Water", "Please use an average.", POINTER, "9-12"),
        e(f"{MAIN}-0716", "Denver Water", "Twenty years is too long.", POINTER.replace("code", "codes"), "9-14"),
        e(f"{MAIN}-0716", "Denver Water", "Fund the private side.", "The EPA agrees in part.", "9-20"),
        e(f"{MAIN}-0801", "American Water Works Association (AWWA)", "Small systems need time.", None, "9-30"),
        e(f"{MAIN}-0802", "AWWA", "Same point again.", "The EPA disagrees.", "9-31"),
        e(f"{MAIN}-0900", "Denver Water Board", "Another letter.", "Noted.", "9-40"),
    ]))  # fmt: skip
    details = dict(main.details)
    details["org:0"] = {**details["org:0"], "entries": [
        {"record_id": f"{MAIN}-0716", "excerpt": "Please  use an average.", "ask": "ask:9.7:0", "side": "for"},
        {"record_id": f"{MAIN}-0716", "excerpt": "Twenty years is too long.", "ask": "ask:9.7:1", "side": "against"},
    ]}  # fmt: skip
    monkeypatch.setattr(main, "details", details)
    monkeypatch.setattr(old, "entries", pd.DataFrame([e(f"{OLD}-0716", "Unleaded Kids", "Publish it.", "Adopted.", code="6.2")]))
    letters = tmp_path / "letters" / MAIN
    letters.mkdir(parents=True)
    pd.DataFrame({"record_id": [f"{MAIN}-0716", f"{MAIN}-0002"], "text": ["a", "b"]}).to_parquet(letters / "letters.parquet")
    monkeypatch.setattr(platform_api, "_data_root", lambda: tmp_path)
    mycomment._lookup.cache_clear()
    mycomment._letter_ids.cache_clear()
    yield
    mycomment._lookup.cache_clear()
    mycomment._letter_ids.cache_clear()


def get(client, **params):
    r = client.get("/api/my-comment", params=params)
    assert r.status_code == 200
    return r.json()


def test_empty_query_lists_the_searchable_rules(client, rules):
    d = get(client)
    assert d["status"] == "empty" and d["results"] == []
    assert [r["key"] for r in d["rules"]] == ["TST", "OLD"] and d["rules"][0]["entries"] == 6


def test_full_comment_id_groups_entries_by_response(client, rules):
    d = get(client, q=f" {MAIN.lower()}-0716 ")
    assert d["status"] == "found" and d["kind"] == "comment"
    assert d["comment"] == {"id": f"{MAIN}-0716", "url": f"https://www.regulations.gov/comment/{MAIN}-0716", "names": ["Denver Water"]}
    (r,) = d["results"]
    assert r["rule"]["key"] == "TST" and r["entries"] == 3 and r["responses"] == 2
    topic, own = r["groups"]
    # both pointers to topic 9.7 are one answer, with the asks each quote was tied to
    assert topic["pointer"] and topic["response"] is None and topic["code"] == "9.7" and topic["topic"] == "Replacement deadlines"
    assert topic["count"] == 2 and topic["pages"] == ["9-12", "9-14"]
    assert [(a["id"], a["verdict"], a["side"]) for a in topic["asks"]] == [("TST-9.7-0", "adopted", "for"), ("TST-9.7-1", "declined", "against")]
    assert topic["asks"][0]["quote"].startswith("The EPA has adopted") and topic["asks"][0]["pdf_page"] == 12
    assert own["response"] == "The EPA agrees in part." and own["asks"] == [] and own["entries"][0]["excerpt"] == "Fund the private side."


def test_bare_number_needs_the_rule_when_two_rules_have_it(client, rules):
    assert get(client, q="716", rule="tst")["results"][0]["rule"]["docket"] == MAIN
    d = get(client, q="#716")
    assert d["status"] == "choose_rule" and [x["id"] for x in d["ids"]] == [f"{MAIN}-0716", f"{OLD}-0716"]
    assert get(client, q="716", rule="nope")["status"] == "choose_rule"  # an unknown rule searches all


def test_comment_in_the_docket_that_epa_never_quotes(client, rules):
    d = get(client, q="2", rule="TST")
    assert d["status"] == "not_cited" and d["comment"]["id"] == f"{MAIN}-0002" and d["rule"]["key"] == "TST"


def test_comment_not_found(client, rules):
    d = get(client, q=f"{MAIN}-9999")
    assert d["status"] == "not_found" and d["comment"]["id"] == f"{MAIN}-9999" and d["docket_listed"] is True
    d = get(client, q="9999")  # no rule: no single ID to suggest; OLD has no letters to check
    assert d["status"] == "not_found" and d["comment"] is None and d["docket_listed"] is False


def test_unknown_docket_and_rule_without_quotes(client, rules, server, monkeypatch):
    d = get(client, q="EPA-HQ-OAR-2020-0001-0001")
    assert d["status"] == "unknown_rule" and d["docket"] == "EPA-HQ-OAR-2020-0001"
    monkeypatch.setattr(server.store(OLD), "entries", pd.DataFrame(columns=["entry_id", "organization", "record_id"]))
    import mycomment

    mycomment._lookup.cache_clear()
    d = get(client, q=f"{OLD}-0001")
    assert d["status"] == "no_names" and d["rule"]["key"] == "OLD" and [r["key"] for r in d["rules"]] == ["TST"]


def test_organization_by_name_acronym_and_choice(client, rules):
    d = get(client, q="Unleaded Kids")
    assert d["status"] == "found" and d["kind"] == "org" and d["results"][0]["rule"]["key"] == "OLD"
    # "AWWA" alone and the full name are one organization
    d = get(client, q="awwa", rule="TST")
    assert d["status"] == "found" and d["org"]["names"] == ["AWWA", "American Water Works Association (AWWA)"]
    g = d["results"][0]["groups"]
    assert [x["response"] for x in g] == [None, "The EPA disagrees."] and g[0]["pointer"] is False
    # a name inside two organizations' names: pick one, then the key selects it exactly
    d = get(client, q="denver water", rule="TST")
    assert d["status"] == "choose" and [c["name"] for c in d["choices"]] == ["Denver Water", "Denver Water Board"]
    key = d["choices"][1]["key"]
    d = get(client, q="Denver Water", rule="TST", org=key)
    assert d["status"] == "found" and d["org"]["name"] == "Denver Water Board" and d["results"][0]["entries"] == 1


def test_organization_not_found(client, rules):
    d = get(client, q="Nobody Here")
    assert d["status"] == "not_found" and d["kind"] == "org" and {r["key"] for r in d["checked"]} == {"TST", "OLD"}
