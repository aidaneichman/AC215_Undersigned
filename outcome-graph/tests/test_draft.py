"""The draft workspace's coach and letter on hand-made rows, so no data is needed."""

import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "src"))

from draft_api import coach, letter, similar


def row(
    i, sec, backers, verdict, key="LCRI", btype="utility", text="Allow more time for replacement"
):
    return {"id": f"{key}-1.1-{i}", "key": key, "sec": sec, "backers": backers, "verdict": verdict, "btype": btype, "text": text,
            "changed": verdict == "adopted", "top": []}  # fmt: skip


ROWS = (
    [
        row(i, "141.84", 4, "adopted" if i < 3 else "declined") for i in range(6)
    ]  # 3+ backers: 3 of 6
    + [
        row(10 + i, "141.84", 1, "adopted" if i < 1 else "clarified") for i in range(5)
    ]  # fewer: 1 of 5
    + [
        row(20 + i, "141.84", 0, "declined", key="LCRR", btype="none") for i in range(4)
    ]  # no backer records
)


def test_coach_rates_and_todo():
    ask = {"text": "Extend the deadline.", "evidence": [], "signers": [{"id": "a", "name": "A"}]}
    c = coach(ROWS, "141.84", ask, backed={"LCRI"})
    assert c["scope"] == "section" and c["rules"] == ["LCRI"]
    assert (c["big"]["a"], c["big"]["n"], c["big"]["pct"]) == (3, 6, 50)
    assert (c["small"]["a"], c["small"]["n"], c["small"]["pct"]) == (1, 5, 20)
    assert c["lift"] is True
    assert c["non_answer"] == {"k": 4, "n": 15}
    todo = {t["what"]: t for t in c["todo"]}
    assert not todo["backers"]["done"] and "Invite 2 more" in todo["backers"]["say"]
    assert not todo["specificity"]["done"] and not todo["data"]["done"]


def test_coach_never_returns_the_ask_text():
    text = "In paragraph (d)(5), count confirmed non-lead galvanized lines."
    ask = {"text": text, "evidence": [{"id": "e"}], "signers": [{"id": x} for x in "abc"]}
    c = coach(ROWS, "141.84", ask, backed={"LCRI"})
    assert all(t["done"] for t in c["todo"])
    assert text not in repr(c)


def test_coach_falls_back_when_section_is_thin():
    c = coach(ROWS, "141.90", {"text": "", "evidence": [], "signers": []}, backed={"LCRI"})
    assert c["scope"] == "rules" and c["big"]["n"] == 6


def test_similar_same_section_first():
    s = similar(ROWS, "141.84", "replacement time", "Service lines")
    assert s and all(x["sec"] == "141.84" for x in s) and len(s) == 8


def test_letter_has_a_heading_per_ask_and_signatories():
    head = {"title": "Lead and Copper Rule Improvements", "docket": "EPA-HQ-OW-2022-0801", "fr_cite": "88 FR 84878",
            "proposed_on": "2023-12-06", "comments_close": "2024-02-05"}  # fmt: skip
    asks = [{"sec": "141.84", "title": "Service lines", "text": "Ask one.", "evidence": [], "signers": [{"id": "a", "name": "Ann"}]},
            {"sec": "141.86", "title": "Monitoring", "text": "Ask two.", "evidence": [{"url": None, "text": "Data"}],
             "signers": [{"id": "a", "name": "Ann"}, {"id": "b", "name": "Bo"}]}]  # fmt: skip
    md = letter(head, asks, "md")
    assert "## 1. § 141.84 Service lines" in md and "## 2. § 141.86 Monitoring" in md
    assert "- Ann (requests 1, 2)" in md and "- Bo (requests 2)" in md
    assert "closed Feb 5, 2024" in md
    txt = letter(head, asks, "txt")
    assert "#" not in txt and "Signatories\n-----------" in txt
