"""regulations_gov.py: picking a rule's response-to-comments document from its docket, and the HTTP
calls (answered by httpx.MockTransport, so no network and no key leaves the test)."""

from __future__ import annotations

import httpx
import pytest

import regulations_gov as rg

LCRI = "National Primary Drinking Water Regulations for Lead and Copper: Improvements (LCRI)"

# Real titles from the lead and copper docket's supporting documents (EPA-HQ-OW-2022-0801), Dec 2026.
DOCS = [
    {"id": "EPA-HQ-OW-2022-0801-2413", "posted": "2024-10-30",
     "title": "City of Thornton (2024). Public comment submission from the Water Quality Division in Thornton, Colorado."},
    {"id": "EPA-HQ-OW-2022-0801-2461", "posted": "2024-10-30",
     "title": "USEPA (2024) Responses to Public Comments on Per- and Polyfluoroalkyl Substances (PFAS) National Primary Drinking Water Regulation"},
    {"id": "EPA-HQ-OW-2022-0801-2491", "posted": "2024-10-30",
     "title": "USEPA (2020) Comment Response Document for the Regulation Use of Lead Free Pipes, Fittings, fixtures, Solder, and Flux"},
    {"id": "EPA-HQ-OW-2022-0801-2645", "posted": "2024-10-30",
     "title": "USEPA (2024). Response to Public Comments on the Lead and Copper Rule Improvements, report"},
    {"id": "EPA-HQ-OW-2022-0801-0179", "posted": "2023-12-06",
     "title": "USEPA (2020) Public Comment and Response Document for the Final Lead and Copper Rule Revisions, Report"},
    {"id": "EPA-HQ-OW-2022-0801-0759", "posted": "2024-01-29",
     "title": "CMUA - ACWA - Request for Public Comment Extension -- EPA Response"},
]  # fmt: skip


def test_distinctive_words_leave_out_generic_ones():
    assert rg.distinctive(LCRI) == {"lead", "copper", "improvements", "lcri"}


def test_score_needs_a_response_title_and_shared_words():
    # lead, copper, improvements shared (3), and the final rule's year (+1)
    assert rg.score(DOCS[3]["title"], LCRI, "2024") == 4
    assert rg.score(DOCS[4]["title"], LCRI, "2024") == 2  # the 2020 lead rule: lead, copper
    assert (
        rg.score(DOCS[1]["title"], LCRI, "2024") == 0
    )  # PFAS: nothing shared once generic words go
    assert rg.score(DOCS[2]["title"], LCRI, "2024") == 0  # lead-free pipes: only "lead"
    assert rg.score(DOCS[5]["title"], LCRI, "2024") == 0  # not a response-to-comments document


def test_pick_the_rules_own_response_document():
    assert rg.pick_response_document(DOCS, LCRI, "2024-10-30")["id"] == "EPA-HQ-OW-2022-0801-2645"
    assert rg.pick_response_document(DOCS[:3], LCRI, "2024-10-30") is None
    assert rg.pick_response_document([], LCRI, None) is None
    # equal scores: the most recently posted wins
    a = {"id": "a", "posted": "2024-01-01", "title": "Response to Comments on Lead and Copper"}
    b = {"id": "b", "posted": "2024-06-01", "title": "Response to Comments on Lead and Copper"}
    assert rg.pick_response_document([a, b], LCRI, None)["id"] == "b"


@pytest.fixture
def server(monkeypatch):
    """A fake Regulations.gov. routes maps a path to a function of the request returning a Response."""
    state = {"routes": {}, "seen": []}

    def handler(request: httpx.Request) -> httpx.Response:
        state["seen"].append(request)
        return state["routes"][request.url.path](request)

    monkeypatch.setenv("API_DATA_GOV_KEY", "test-key")
    monkeypatch.setattr(rg, "_client", lambda: httpx.Client(transport=httpx.MockTransport(handler)))
    return state


def page(ids, more):
    return httpx.Response(200, json={"data": [{"id": i, "attributes": {"title": f"T {i}", "postedDate": "2024-10-30T04:00:00Z"}} for i in ids],
                                     "meta": {"hasNextPage": more}})  # fmt: skip


def test_supporting_documents_follow_every_page(server):
    pages = {"1": page(["a", "b"], True), "2": page(["c"], False)}
    server["routes"]["/v4/documents"] = lambda r: pages[r.url.params["page[number]"]]
    docs = rg.supporting_documents("EPA-HQ-OW-2022-0801")
    assert [d["id"] for d in docs] == ["a", "b", "c"] and docs[0]["posted"] == "2024-10-30"
    sent = server["seen"][0].url.params
    assert (
        sent["filter[docketId]"] == "EPA-HQ-OW-2022-0801"
        and sent["filter[documentType]"] == "Supporting & Related Material"
    )
    assert sent["api_key"] == "test-key"


def test_pdf_url_from_the_document_or_its_attachments(server):
    own = {
        "data": {
            "attributes": {"fileFormats": [{"format": "pdf", "fileUrl": "https://dl.test/own.pdf"}]}
        }
    }
    att = {"data": {"attributes": {"fileFormats": []}},
           "included": [{"attributes": {"fileFormats": [{"format": "docx", "fileUrl": "https://dl.test/a.docx"},
                                                        {"format": "pdf", "fileUrl": "https://dl.test/a.pdf"}]}}]}  # fmt: skip
    server["routes"]["/v4/documents/X-1"] = lambda r: httpx.Response(200, json=own)
    server["routes"]["/v4/documents/X-2"] = lambda r: httpx.Response(200, json=att)
    server["routes"]["/v4/documents/X-3"] = lambda r: httpx.Response(
        200, json={"data": {"attributes": {}}}
    )
    assert rg.pdf_url("X-1") == "https://dl.test/own.pdf"
    assert rg.pdf_url("X-2") == "https://dl.test/a.pdf"
    assert rg.pdf_url("X-3") is None


def test_download_writes_whole_or_nothing(server, tmp_path):
    server["routes"]["/ok.pdf"] = lambda r: httpx.Response(200, content=b"%PDF-1.7 hello")
    server["routes"]["/gone.pdf"] = lambda r: httpx.Response(404)
    path = tmp_path / "rtc" / "rtc.pdf"
    assert (
        rg.download("https://dl.test/ok.pdf", path) == 14 and path.read_bytes() == b"%PDF-1.7 hello"
    )
    other = tmp_path / "rtc2" / "rtc.pdf"
    with pytest.raises(rg.RegulationsGovFailed):
        rg.download("https://dl.test/gone.pdf", other)
    assert not other.exists() and not list(other.parent.iterdir())  # no half-written .part file


def test_errors_and_a_missing_key(server, monkeypatch):
    server["routes"]["/v4/documents"] = lambda r: httpx.Response(503)
    with pytest.raises(rg.RegulationsGovFailed) as e:
        rg.supporting_documents("X")
    assert "test-key" not in str(
        e.value
    )  # the key is in the URL; it must not reach messages or logs
    monkeypatch.delenv("API_DATA_GOV_KEY")
    with pytest.raises(rg.RegulationsGovFailed, match="API_DATA_GOV_KEY"):
        rg.supporting_documents("X")
