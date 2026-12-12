"""The stage end to end: a response document and letters in, codes, entries and a summary out."""

import json

import pandas as pd

import main as m
from test_parse import DOC

DOCKET = "EPA-HQ-OW-2022-0801"


def test_run_writes_entries_with_spans(tmp_path, monkeypatch):
    (tmp_path / "raw" / DOCKET / "rtc").mkdir(parents=True)
    (tmp_path / "raw" / DOCKET / "rtc" / "rtc.pdf").write_bytes(b"%PDF stand-in")
    letters_dir = tmp_path / "derived" / "letters" / DOCKET
    letters_dir.mkdir(parents=True)
    pd.DataFrame(
        {
            "letter_id": [f"{DOCKET}-0800", f"{DOCKET}-1378#1"],
            "record_id": [f"{DOCKET}-0800", f"{DOCKET}-1378"],
            "text": [
                "Dear EPA. We support the proposed rule but ask for more time. Thanks.",
                "Something unrelated to the excerpt.",
            ],
        }
    ).to_parquet(letters_dir / "letters.parquet", index=False)
    monkeypatch.setattr(m, "pdf_text", lambda pdf: DOC)

    summary = m.run(DOCKET, tmp_path)

    out = tmp_path / "derived" / "responses" / DOCKET
    entries = pd.read_parquet(out / "entries.parquet")
    codes = pd.read_parquet(out / "codes.parquet")
    assert list(codes["code"]) == ["1.1", "5.9.2"]
    assert len(entries) == 3
    first = entries.iloc[0]
    letter = "Dear EPA. We support the proposed rule but ask for more time. Thanks."
    assert first["letter_id"] == f"{DOCKET}-0800"
    assert letter[int(first["span_start"]) : int(first["span_end"])] == (
        "We support the proposed rule but ask for more time"
    )
    assert list(first["response_refs"]) == ["1.1"]
    assert entries.iloc[1]["span_start"] is None or pd.isna(entries.iloc[1]["span_start"])
    assert not entries.iloc[2]["has_letter"]
    assert summary["entries_located"] == 1 and summary["entries_with_letter"] == 2
    assert json.loads((out / "summary.json").read_text())["codes"] == 2
    assert summary["layout"] == "lcri"


def test_docket_without_document_is_skipped(tmp_path):
    assert m.run(DOCKET, tmp_path) is None


GENERAL_DOCKET = "EPA-HQ-OAR-2021-0668"
GENERAL = """\
4.2.2.8 NOX Emissions Reduction Assumptions
Comment:
Commenter (0295) states the proposed FIP does not identify specific facilities.
Response:
The EPA was not required to identify specific facilities.
Comment:
Commenters (0300, 0301) said the cost per ton is too low.
Response:
The EPA explains its cost threshold in Section VI.
4.2.2.9 Cement Kilns
Comment:
Commenter (0360) asks for an exemption for cement kilns.
Response:
The final rule does not exempt cement kilns.
"""


def test_a_layout_parse_does_not_know_goes_through_the_splitter(tmp_path, monkeypatch):
    (tmp_path / "raw" / GENERAL_DOCKET / "rtc").mkdir(parents=True)
    (tmp_path / "raw" / GENERAL_DOCKET / "rtc" / "rtc.pdf").write_bytes(b"%PDF stand-in")
    monkeypatch.setattr(m, "pdf_text", lambda pdf: GENERAL)

    summary = m.run(GENERAL_DOCKET, tmp_path)  # no letters collected for this rule

    out = tmp_path / "derived" / "responses" / GENERAL_DOCKET
    codes = pd.read_parquet(out / "codes.parquet")
    entries = pd.read_parquet(out / "entries.parquet")
    assert list(codes["code"]) == ["4.2.2.8", "4.2.2.9"]
    assert list(codes["summary_response"]) == ["", ""]  # extract.py reads the replies instead
    assert list(entries["code"]) == ["4.2.2.8", "4.2.2.8", "4.2.2.9"]
    second = entries.iloc[1]
    assert list(second["record_ids"]) == [f"{GENERAL_DOCKET}-0300", f"{GENERAL_DOCKET}-0301"]
    assert second["record_id"] == f"{GENERAL_DOCKET}-0300" and second["doc_number"] == 300
    assert second["response"] == "The EPA explains its cost threshold in Section VI."
    assert not entries["has_letter"].any() and entries["letter_id"].isna().all()
    assert summary["layout"] == "general" and summary["entries"] == 3
    assert summary["letters_file"] is None


def test_a_verbatim_excerpt_is_found_in_its_letter(tmp_path, monkeypatch):
    (tmp_path / "raw" / GENERAL_DOCKET / "rtc").mkdir(parents=True)
    (tmp_path / "raw" / GENERAL_DOCKET / "rtc" / "rtc.pdf").write_bytes(b"%PDF stand-in")
    letters_dir = tmp_path / "derived" / "letters" / GENERAL_DOCKET
    letters_dir.mkdir(parents=True)
    letter = "To EPA. Commenter (0360) asks for an exemption for cement kilns. Regards."
    pd.DataFrame(
        {
            "letter_id": [f"{GENERAL_DOCKET}-0360"],
            "record_id": [f"{GENERAL_DOCKET}-0360"],
            "text": [letter],
        }
    ).to_parquet(letters_dir / "letters.parquet", index=False)
    monkeypatch.setattr(m, "pdf_text", lambda pdf: GENERAL)

    summary = m.run(GENERAL_DOCKET, tmp_path)

    entries = pd.read_parquet(
        tmp_path / "derived" / "responses" / GENERAL_DOCKET / "entries.parquet"
    )
    kilns = entries.iloc[2]
    assert kilns["letter_id"] == f"{GENERAL_DOCKET}-0360"
    assert letter[int(kilns["span_start"]) : int(kilns["span_end"])].startswith(
        "Commenter (0360) asks"
    )
    assert summary["entries_with_letter"] == 1 and summary["entries_located"] == 1


def test_rule_pair_takes_the_final_rule_that_printed_the_most_sections(tmp_path):
    rule_dir = tmp_path / "raw" / "federal_register" / GENERAL_DOCKET
    rule_dir.mkdir(parents=True)
    reg = "PART 63--AIR\n\n" + "".join(
        f"Sec.  63.{n}  Title {n}.\n\n    (a) Text.\n" for n in range(1, 6)
    )
    docs = {
        "p1": ("2022-01-01", "Proposed Rule", reg),
        "p2": ("2023-01-01", "Proposed Rule", "No regulatory text in this notice."),
        "f1": ("2024-01-01", "Rule", reg),  # the rule itself: five sections
        "f2": (
            "2024-06-01",
            "Rule",
            "PART 63--AIR\n\nSec.  63.3  Title 3.\n\n    (a) Text.\n",
        ),  # a correction
    }
    for number, (date, kind, text) in docs.items():
        (rule_dir / f"{number}.json").write_text(
            json.dumps({"publication_date": date, "type": kind})
        )
        (rule_dir / f"{number}.txt").write_text(text)
    proposed, final = m.rule_pair(GENERAL_DOCKET, tmp_path)
    assert (proposed.stem, final.stem) == ("p1", "f1")
    (rule_dir / "p1.txt").unlink()  # no proposal with regulatory text: no diff
    assert m.rule_pair(GENERAL_DOCKET, tmp_path) is None


# --------------------------------------------------------------------------- naming the senders

SHARED = """\
4.2.2.8 NOX Emissions Reduction Assumptions
Comment:
Commenter -0295 states the plan names no facilities. The commenter adds that dates are missing. Commenter -0301 supports the plan.
Response:
The EPA disagrees and lists the facilities in the docket.
"""


def test_unnamed_entries_take_the_sender_from_the_comment_records(tmp_path, monkeypatch):
    folder = tmp_path / "raw" / GENERAL_DOCKET / "rtc"
    folder.mkdir(parents=True)
    (folder / "rtc.pdf").write_bytes(b"%PDF stand-in")
    monkeypatch.setattr(m, "pdf_text", lambda pdf: SHARED)
    before = m.run(GENERAL_DOCKET, tmp_path)
    assert before["entries"] == 1 and before["entries_without_a_sender"] == 1

    letters = tmp_path / "derived" / "letters" / GENERAL_DOCKET
    letters.mkdir(parents=True)
    pd.DataFrame({"record_id": [f"{GENERAL_DOCKET}-0295", f"{GENERAL_DOCKET}-0301"],
                  "organization": ["Sierra Club", None],
                  "kind": ["organization", "individual"]}).to_parquet(letters / "commenters.parquet")  # fmt: skip
    after = m.run(GENERAL_DOCKET, tmp_path)
    e = pd.read_parquet(tmp_path / "derived" / "responses" / GENERAL_DOCKET / "entries.parquet")
    assert list(e["organization"]) == ["Sierra Club", "Individual commenter"]
    assert e["entry_id"].is_unique and "dates are missing" in e["excerpt"][0]
    assert "dates are missing" not in e["excerpt"][1] and "supports the plan" in e["excerpt"][1]
    assert set(e["response"]) == {"The EPA disagrees and lists the facilities in the docket."}
    assert (after["organizations"], after["entries_without_a_sender"]) == (1, 0)
