"""Getting an approved request ready to build: confirm the rule is final, find the agency's
response-to-comments document in its docket, and download it to data/raw/<docket>/rtc/rtc.pdf,
where response-index reads it.

Every outcome is a plain result the admin can read:
    downloaded              the response document is on disk; the build can run
    already_on_disk         a response document was already there; nothing downloaded
    not_final               no final rule yet, so no agency response to read (comments side: MS5)
    no_response_document    final, but no response document in the docket; the agency probably
                            answered in the final rule's preamble (reading that is MS5)
    not_found               the Federal Register has no rule under this docket
"""

from __future__ import annotations

import json
from collections.abc import Callable
from pathlib import Path

import federal_register
import regulations_gov

# Results that cannot go further yet.
STOPPED = ("not_found", "not_final", "no_response_document", "error")


def next_state(result: str, built: bool | None = None) -> str | None:
    """The request's state after a run: "failed" when it cannot go further (yet) or the build failed,
    "ready" after a successful build, and None (unchanged) otherwise, e.g. downloaded but not built."""
    if result in STOPPED or built is False:
        return "failed"
    if built:
        return "ready"
    return None


def rtc_path(raw_dir: Path, docket: str) -> Path:
    return raw_dir / docket / "rtc" / "rtc.pdf"


def prepare(
    docket: str,
    raw_dir: Path,
    lookup: Callable[[str], dict | None] = federal_register.lookup,
    documents: Callable[[str], list[dict]] = regulations_gov.supporting_documents,
    pdf_url: Callable[[str], str | None] = regulations_gov.pdf_url,
    download: Callable[[str, Path], int] = regulations_gov.download,
    find_only: bool = False,
) -> dict:
    """Find, and unless find_only, download the response document. Returns {"result", "note", ...}."""
    path = rtc_path(raw_dir, docket)
    if path.exists():
        return {"result": "already_on_disk", "note": f"Response document already on disk ({path.stat().st_size:,} bytes).",
                "path": str(path)}  # fmt: skip
    rule = lookup(docket)
    if not rule:
        return {"result": "not_found", "note": f"The Federal Register has no rule under {docket}."}
    if not rule.get("final_on"):
        return {
            "result": "not_final",
            "note": "No final rule yet, so there is no agency response to read. Collecting the comments comes later (MS5).",
        }
    doc = regulations_gov.pick_response_document(documents(docket), rule["title"], rule["final_on"])
    if not doc:
        return {"result": "no_response_document",
                "note": "Final rule found, but no response-to-comments document in the docket. The agency probably answered in the final rule's preamble; reading that comes later (MS5)."}  # fmt: skip
    found = {"document_id": doc["id"], "title": doc["title"], "posted": doc.get("posted")}
    url = pdf_url(doc["id"])
    if not url:
        return {
            "result": "no_response_document",
            "note": f"{doc['id']} looks like the response document but has no PDF.",
            **found,
        }
    if find_only:
        return {
            "result": "found",
            "note": f"Found {doc['id']}: {doc['title'][:120]}",
            "url": url,
            **found,
        }
    size = download(url, path)
    (path.parent / "source.json").write_text(
        json.dumps({**found, "url": url, "bytes": size}, indent=1)
    )
    return {"result": "downloaded", "note": f"Downloaded {doc['id']} ({size / 1e6:.1f} MB): {doc['title'][:120]}",
            "path": str(path), "url": url, **found}  # fmt: skip
