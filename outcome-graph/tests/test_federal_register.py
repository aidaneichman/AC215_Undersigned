"""federal_register.py: finding a document's docket, grouping documents into rules, and the HTTP calls
(answered here by httpx.MockTransport, so no network)."""

from __future__ import annotations

import datetime as dt
import json

import httpx
import pytest

import federal_register as fr

TODAY = dt.date(2026, 12, 1)


def doc(number, type_, published, docket=None, docket_ids=(), close=None, title="A rule", agency="Education Department",
        comments=None):  # fmt: skip
    info = {"docket_id": docket, "comments_count": comments} if docket else None
    return {"document_number": number, "type": type_, "publication_date": published, "title": title,
            "docket_ids": list(docket_ids), "comments_close_on": close, "html_url": f"https://fr.test/{number}",
            "abstract": f"Abstract of {number}", "agencies": [{"raw_name": "OFFICE"}, {"name": agency}],
            "regulations_dot_gov_info": info}  # fmt: skip


# ------------------------------------------------------------------ docket_of, agency_of
def test_docket_comes_from_regulations_gov_first():
    d = doc(
        "1", "Proposed Rule", "2022-07-12", docket="ED-2021-OCR-0166", docket_ids=["something else"]
    )
    assert fr.docket_of(d) == "ED-2021-OCR-0166"


def test_docket_falls_back_to_the_free_text_list():
    # the catch-all docket for documents outside a rulemaking is not a rule's docket
    d = doc(
        "1", "Rule", "2020-05-19", docket="ED_FRDOC_0001", docket_ids=["Docket ID ED-2018-OCR-0064"]
    )
    assert fr.docket_of(d) == "ED-2018-OCR-0064"
    # FRL numbers are EPA document numbers, not dockets; EPA-OW is the old form of EPA-HQ-OW
    d = doc("2", "Rule", "2020-05-19", docket_ids=["FRL-5423.2-01-OW", "EPA-OW-2017-0300"])
    assert fr.docket_of(d) == "EPA-HQ-OW-2017-0300"
    assert fr.docket_of(doc("3", "Rule", "2020-05-19", docket_ids=["FRL-5423.2-01-OW"])) is None
    assert fr.docket_of(doc("4", "Rule", "2020-05-19")) is None


def test_agency_skips_unnamed_sub_offices():
    assert fr.agency_of(
        doc("1", "Rule", "2020-01-01", agency="Mine Safety and Health Administration")
    ) == ("Mine Safety and Health Administration")
    assert fr.agency_of({"agencies": []}) is None


# ------------------------------------------------------------------ rules_from
def test_documents_group_into_one_row_per_docket():
    docs = [
        doc("p1", "Proposed Rule", "2022-07-12", docket="ED-2021-OCR-0166", close="2022-09-12", title="Proposed Title IX", comments=240203),
        doc("f1", "Rule", "2024-04-29", docket="ED-2021-OCR-0166", title="Final Title IX", comments=0),
        doc("n1", "Proposed Rule", "2022-08-01", docket="ED-2021-OCR-0166", title="Public meeting on Title IX"),
        doc("p2", "Proposed Rule", "2026-11-20", docket="PHMSA-2026-0001", close="2027-01-20", title="Pipeline leaks"),
        doc("p3", "Proposed Rule", "2025-03-01", docket="MSHA-2025-0002", close="2025-05-01", title="Silica"),
        doc("x1", "Rule", "2025-01-01", docket="ED_FRDOC_0001"),  # no rulemaking docket: dropped
    ]  # fmt: skip
    rows = fr.rules_from(docs, TODAY)
    assert [r["docket"] for r in rows] == ["ED-2021-OCR-0166", "PHMSA-2026-0001", "MSHA-2025-0002"]
    ed, phmsa, msha = rows
    assert (
        ed["status"] == "awaiting_rtc" and ed["title"] == "Final Title IX"
    )  # the latest document names the rule
    assert (ed["proposed_on"], ed["final_on"], ed["comments_close"]) == (
        "2022-07-12",
        "2024-04-29",
        "2022-09-12",
    )
    assert ed["comments"] == 240203 and ed["agency"] == "Education Department"
    assert phmsa["status"] == "open_for_comment"  # closes 2027-01-20, after TODAY
    assert msha["status"] == "proposed"  # closed 2025-05-01
    assert [r["docket"] for r in fr.rules_from(docs, TODAY, skip={"PHMSA-2026-0001"})] == [
        "ED-2021-OCR-0166",
        "MSHA-2025-0002",
    ]


def test_abstract_comes_from_the_newest_document_that_has_one():
    final = doc("f1", "Rule", "2024-04-29", docket="ED-2021-OCR-0166")
    amendment = doc("f2", "Rule", "2024-08-01", docket="ED-2021-OCR-0166")
    amendment["abstract"] = None
    [row] = fr.rules_from([final, amendment], TODAY)
    assert row["fr_url"] == "https://fr.test/f2"  # the newest document is still the one linked
    assert row["abstract"] == "Abstract of f1"


def test_params_ask_for_rules_and_proposed_rules_only():
    p = fr.params([("conditions[term]", "lead")], order="relevance", per_page=50, page=2)
    assert ("conditions[term]", "lead") in p
    assert [v for k, v in p if k == "conditions[type][]"] == ["RULE", "PRORULE"]
    assert ("order", "relevance") in p and ("per_page", "50") in p and ("page", "2") in p
    assert ("fields[]", "regulations_dot_gov_info") in p


# ------------------------------------------------------------------ the HTTP calls, mocked
@pytest.fixture
def answer(monkeypatch):
    """Answer every request with the given pages, and record the query strings sent."""
    state = {"pages": [], "sent": []}

    def handler(request: httpx.Request) -> httpx.Response:
        state["sent"].append(request.url.params)
        page = int(request.url.params.get("page", "1"))
        body = state["pages"][page - 1]
        return httpx.Response(body.pop("_status", 200), json=body)

    monkeypatch.setattr(fr, "_client", lambda: httpx.Client(transport=httpx.MockTransport(handler)))
    return state


def test_fetch_follows_pages_up_to_the_limit(answer):
    answer["pages"] = [{"results": [doc("a", "Rule", "2024-01-01")], "total_pages": 3},
                       {"results": [doc("b", "Rule", "2024-01-02")], "total_pages": 3},
                       {"results": [doc("c", "Rule", "2024-01-03")], "total_pages": 3}]  # fmt: skip
    assert [d["document_number"] for d in fr.fetch([], pages=2)] == ["a", "b"]
    assert len(answer["sent"]) == 2


def test_search_and_lookup(answer):
    answer["pages"] = [
        {
            "results": [
                doc(
                    "p", "Proposed Rule", "2026-11-20", docket="PHMSA-2026-0001", close="2027-01-20"
                )
            ]
        }
    ]
    rows = fr.search("pipeline leaks", "date", today=TODAY)
    assert [r["docket"] for r in rows] == ["PHMSA-2026-0001"]
    assert (
        answer["sent"][-1].get("conditions[term]") == "pipeline leaks"
        and answer["sent"][-1].get("order") == "newest"
    )

    answer["pages"] = [
        {
            "results": [
                doc(
                    "p", "Proposed Rule", "2026-11-20", docket="PHMSA-2026-0001", close="2027-01-20"
                )
            ]
        }
    ]
    assert fr.lookup("PHMSA-2026-0001", TODAY)["status"] == "open_for_comment"
    assert answer["sent"][-1].get("conditions[docket_id]") == "PHMSA-2026-0001"
    answer["pages"] = [{"results": []}]
    assert fr.lookup("NOPE-2026-0001", TODAY) is None


def test_has_documents_sees_notices_that_lookup_skips(answer):
    answer["pages"] = [{"results": [doc("n", "Notice", "2026-05-27", docket="FAA-2013-0259", title="A meeting")]}]
    assert fr.has_documents("FAA-2013-0259") is True
    sent = answer["sent"][-1]
    assert sent.get("conditions[docket_id]") == "FAA-2013-0259"
    assert sent.get("conditions[type][]") is None  # notices are not rules or proposed rules
    answer["pages"] = [{"results": []}]
    assert fr.has_documents("NOPE-2026-0001") is False


def test_errors_become_search_failed(answer):
    answer["pages"] = [{"_status": 503}]
    with pytest.raises(fr.SearchFailed):
        fr.search("lead")


def test_save_rule_texts_writes_text_and_fields_once(tmp_path, monkeypatch):
    sent = []
    listing = {"results": [
        {"document_number": "2023-0001", "type": "Proposed Rule", "publication_date": "2023-02-01",
         "title": "Copper smelting: proposed", "raw_text_url": "https://fr.test/p.txt"},
        {"document_number": "2024-0002", "type": "Rule", "publication_date": "2024-05-01",
         "title": "Copper smelting: final", "raw_text_url": "https://fr.test/f.txt"},
    ]}  # fmt: skip
    texts = {"/p.txt": "PART 63--AIR (proposed)", "/f.txt": "PART 63--AIR (final)"}

    def handler(request: httpx.Request) -> httpx.Response:
        sent.append(request.url)
        if request.url.host == "fr.test":
            return httpx.Response(200, text=texts[request.url.path])
        return httpx.Response(200, json=listing)

    monkeypatch.setattr(fr, "_client", lambda: httpx.Client(transport=httpx.MockTransport(handler)))
    assert fr.save_rule_texts("EPA-HQ-OAR-2020-0430", tmp_path) == ["2023-0001", "2024-0002"]
    folder = tmp_path / "EPA-HQ-OAR-2020-0430"
    assert (folder / "2024-0002.txt").read_text() == "PART 63--AIR (final)"
    meta = json.loads((folder / "2023-0001.json").read_text())
    assert meta["type"] == "Proposed Rule" and meta["publication_date"] == "2023-02-01"
    assert sent[0].params.get("conditions[docket_id]") == "EPA-HQ-OAR-2020-0430"
    assert sent[0].params.get_list("conditions[type][]") == ["RULE", "PRORULE"]
    fr.save_rule_texts("EPA-HQ-OAR-2020-0430", tmp_path)  # again: the listing only, no texts
    assert len(sent) == 4 and sum(u.host == "fr.test" for u in sent) == 2
