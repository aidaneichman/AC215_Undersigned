"""Integration tests: the real API over HTTP, against a real ChromaDB filled by rule-passages.

They run only when API_URL is set (CI's integration job, or a developer with `docker compose up`).
Without it every test here is skipped, so `uv run pytest` stays offline.
"""

import os

import httpx
import pytest

API_URL = os.environ.get("API_URL")
pytestmark = pytest.mark.skipif(not API_URL, reason="API_URL not set; needs a running stack")


@pytest.fixture(scope="module")
def client():
    with httpx.Client(base_url=API_URL, timeout=30) as c:
        yield c


@pytest.fixture(scope="module")
def docket(client):
    body = client.get("/health").json()
    assert body["status"] == "ok"
    assert body["passages"] > 0, "rule-passages left the collection empty"
    return body["dockets"][0]


def test_health_reports_the_indexed_docket(client, docket):
    assert docket.startswith("EPA-")


def test_sections_are_in_reading_order_with_pages(client, docket):
    body = client.get(f"/rules/{docket}/sections").json()
    sections = body["sections"]
    assert len(sections) > 10
    assert all(s["section_ref"] for s in sections)
    pages = [s["page"] for s in sections if s["page"]]
    assert pages == sorted(pages)


def test_retrieve_finds_rule_text_with_the_real_embedder(client, docket):
    body = {"text": "replacing lead service lines", "k": 3, "method": "merged", "docket_id": docket}
    hits = client.post("/retrieve", json=body).json()["hits"]
    assert len(hits) == 3
    assert [h["rank"] for h in hits] == [1, 2, 3]
    assert {h["docket_id"] for h in hits} == {docket}
    assert any("service line" in h["text"].lower() for h in hits)


def test_both_retrievers_answer_on_real_text(client, docket):
    body = {"text": "lead service line", "k": 2, "docket_id": docket}
    hits = client.post("/retrieve", json=body).json()["hits"]
    expected = [("bm25", 1), ("bm25", 2), ("dense", 1), ("dense", 2)]
    assert [(h["retriever"], h["rank"]) for h in hits] == expected


def test_unknown_docket_is_a_404_naming_the_real_one(client, docket):
    r = client.get("/rules/NOT-A-DOCKET/sections")
    assert r.status_code == 404
    assert docket in r.json()["detail"]


def test_link_is_off_without_a_model(client, docket):
    r = client.post("/link", json={"text": "anything", "docket_id": docket})
    assert r.status_code == 503
    assert "LINKER_MODEL_DIR" in r.json()["detail"]
