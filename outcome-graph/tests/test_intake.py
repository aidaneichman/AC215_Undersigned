"""intake.prepare: each outcome for an approved request, with the Federal Register and Regulations.gov
replaced by small functions, and files written under tmp_path."""

from __future__ import annotations

import json

import intake

FINAL = {
    "docket": "D-2022-0001",
    "title": "Lead and Copper Rule Improvements",
    "final_on": "2024-10-30",
}
PROPOSED = {"docket": "D-2026-0002", "title": "Pipeline leaks", "final_on": None}
RTC = {
    "id": "D-2022-0001-0009",
    "posted": "2024-10-30",
    "title": "Response to Public Comments on the Lead and Copper Rule Improvements",
}
OTHER = {"id": "D-2022-0001-0003", "posted": "2024-10-30", "title": "Economic analysis"}


def fakes(rules=(FINAL, PROPOSED), docs=(OTHER, RTC), url="https://dl.test/rtc.pdf"):
    calls = {"downloads": []}

    def download(u, path):
        calls["downloads"].append(u)
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_bytes(b"x" * 2_500_000)
        return 2_500_000

    kw = {"lookup": lambda d: next((r for r in rules if r["docket"] == d), None),
          "documents": lambda d: list(docs), "pdf_url": lambda i: url, "download": download}  # fmt: skip
    return kw, calls


def test_downloads_the_response_document(tmp_path):
    kw, calls = fakes()
    out = intake.prepare("D-2022-0001", tmp_path, **kw)
    assert out["result"] == "downloaded" and out["document_id"] == "D-2022-0001-0009"
    assert out["note"].startswith("Downloaded D-2022-0001-0009 (2.5 MB)")
    path = tmp_path / "D-2022-0001" / "rtc" / "rtc.pdf"
    assert out["path"] == str(path) and path.exists()
    source = json.loads((path.parent / "source.json").read_text())
    assert source == {"document_id": "D-2022-0001-0009", "title": RTC["title"], "posted": "2024-10-30",
                      "url": "https://dl.test/rtc.pdf", "bytes": 2_500_000}  # fmt: skip
    again = intake.prepare("D-2022-0001", tmp_path, **kw)
    assert again["result"] == "already_on_disk" and calls["downloads"] == [
        "https://dl.test/rtc.pdf"
    ]


def test_find_only_downloads_nothing(tmp_path):
    kw, calls = fakes()
    out = intake.prepare("D-2022-0001", tmp_path, find_only=True, **kw)
    assert out["result"] == "found" and out["url"] == "https://dl.test/rtc.pdf"
    assert calls["downloads"] == [] and not (tmp_path / "D-2022-0001").exists()


def test_outcomes_that_cannot_build_yet(tmp_path):
    kw, _ = fakes()
    assert intake.prepare("NOPE-0000", tmp_path, **kw)["result"] == "not_found"
    not_final = intake.prepare("D-2026-0002", tmp_path, **kw)
    assert not_final["result"] == "not_final" and "MS5" in not_final["note"]
    kw, _ = fakes(docs=(OTHER,))
    none = intake.prepare("D-2022-0001", tmp_path, **kw)
    assert none["result"] == "no_response_document" and "preamble" in none["note"]
    kw, _ = fakes(url=None)
    no_pdf = intake.prepare("D-2022-0001", tmp_path, **kw)
    assert (
        no_pdf["result"] == "no_response_document" and no_pdf["document_id"] == "D-2022-0001-0009"
    )


def test_next_state_after_a_run():
    for stopped in ("not_found", "not_final", "no_response_document", "error"):
        assert intake.next_state(stopped) == "failed"
    assert intake.next_state("downloaded") is None  # on disk, not built yet: no change
    assert intake.next_state("already_on_disk") is None
    assert intake.next_state("downloaded", built=True) == "ready"
    assert intake.next_state("already_on_disk", built=False) == "failed"
