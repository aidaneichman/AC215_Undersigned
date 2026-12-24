import json
from pathlib import Path

import pandas as pd
import pytest

import route
from conftest import WATER
from paths import REPO, borrow

SEGMENT = json.loads((Path(__file__).parent / "fixtures" / "attachments.json").read_text())
URL = "https://example.test/x/attachment_"


def row(form, *names, files=""):
    text = form + "".join(f"\n\n<<ATTACHMENT {i}>>\n{SEGMENT[n]}" for i, n in enumerate(names, 1))
    return {"canonical_text": text, "Attachment Files": files}


@pytest.mark.parametrize(
    "record, expected",
    [
        (row("Replace every pipe."), ("ok", "form_only")),
        (row("See attached", "comment", files=f"{URL}1.pdf"), ("ok", "only_letter")),
        (row("See attached"), ("weak", "no_text")),
        (row(""), ("weak", "no_text")),
        (row("See attached", "pointer", files=f"{URL}1.pdf"), ("weak", "attachment_blank")),
        (row("See attached", "blank", files=f"{URL}1.pdf"), ("weak", "attachment_blank")),
        (
            row("Our long cover note about the scan. " * 20, "blank", files=f"{URL}1.pdf"),
            ("weak", "attachment_blank"),
        ),
        (row("See attached", files=f"{URL}1.docx"), ("unparsed_type", "word_file_not_read")),
        (
            row("Replace every pipe.", "exhibit", files=f"{URL}1.docx,{URL}2.pdf"),
            ("unparsed_type", "word_file_not_read"),
        ),
        (
            row("See attached", files=f"{URL}1.jpg"),
            ("unparsed_type", "image_or_sheet_is_the_comment"),
        ),
        (row("Replace every pipe.", files=f"{URL}1.xlsx"), ("ok", "image_or_sheet_not_read")),
        (
            row("See attached", "cover", "blank", files=f"{URL}1.pdf,{URL}2.pdf"),
            ("weak", "only_a_cover"),
        ),
        (row("See attached", "signers", files=f"{URL}1.pdf"), ("weak", "signer_list_only")),
    ],
)
def test_classes(record, expected):
    assert route.classify(record) == expected


def test_a_long_report_beside_a_blank_scan_is_not_the_comment():
    record = row("See attached", "blank", "comment", files=f"{URL}1.pdf,{URL}2.pdf")
    assert route.classify(record)[0] == "ok"
    record["canonical_text"] += " pipe" * route.CAP
    assert route.classify(record) == ("weak", "oversized_beside_blank")


def test_a_docx_with_a_pdf_copy_is_one_attachment():
    assert route.attachment_formats(f"{URL}1.docx, {URL}1.pdf,{URL}2.xlsx") == [
        {"docx", "pdf"},
        {"xlsx"},
    ]


@pytest.fixture
def run(released, tmp_path):
    raw = tmp_path / "raw"
    (raw / WATER).mkdir(parents=True)
    known = [f"{WATER}-{n}" for n in ("0002", "0003", "0004", "0005", "0777")]
    (raw / WATER / "comments_index.jsonl").write_text(
        "".join(json.dumps({"id": i}) + "\n" for i in known)
    )

    def go(*extra):
        args = ["--docket", WATER, "--snapshot", released, "--raw", raw, "--ours", tmp_path]
        args += ["--eval", tmp_path / "eval", "--out", tmp_path / "route"]
        assert route.main([str(a) for a in [*args, "--root", tmp_path / "fallback", *extra]]) == 0
        return tmp_path / "route" / WATER

    return go


def test_main_lists_the_weak_and_the_missing(run, tmp_path):
    (tmp_path / "eval").mkdir()
    pd.DataFrame(
        {
            "record_id": [f"{WATER}-0002", f"{WATER}-0003", f"{WATER}-0005"],
            "text_source": "body",
            "jaccard": [0.2, 0.9, 0.1],
            "words_ours": 5,
            "words_docket": 5,
        }
    ).to_parquet(tmp_path / "eval" / f"text_agreement_{WATER}.parquet")
    folder = run()
    report = json.loads((folder / "route.json").read_text())
    assert report["counts"] == {"ok": 2, "weak": 2, "missing": 1}  # 0003 has 71 characters
    assert report["reasons"]["missing"] == {"in_our_index_only": 1}
    # an ok record that is not ok, for a person to look at; the weak one is already routed
    assert [r["record_id"] for r in report["ok_but_under_half_of_ours"]] == [f"{WATER}-0002"]


def test_the_id_file_is_what_the_collector_and_processor_read(run):
    ids = run() / "fallback_ids.txt"
    wanted = [f"{WATER}-0003", f"{WATER}-0005", f"{WATER}-0777"]
    collector, processor = borrow("data-collector", "main"), borrow("data-processor", "main")
    assert collector.read_record_ids(ids) == wanted
    assert processor.read_record_ids(ids) == wanted
    assert collector.check_record_ids(wanted, [WATER]) == []


def test_nothing_runs_without_fetch(run, capsys, monkeypatch):
    calls = []
    monkeypatch.setattr(route.subprocess, "run", lambda *a, **k: calls.append((a, k)))
    run()
    out = capsys.readouterr().out
    assert calls == [] and "dry run" in out
    assert "data-collector" in out and "RECORD_IDS_FILE=" in out and "--data-root" in out


def test_fetch_runs_the_collector_then_the_processor_outside_data_raw(run, monkeypatch, tmp_path):
    calls = []
    monkeypatch.setattr(route.subprocess, "run", lambda *a, **k: calls.append((a[0], k)))
    run("--fetch")
    assert [k["cwd"] for _, k in calls] == [REPO / "data-collector", REPO / "data-processor"]
    assert calls[0][1]["env"]["DATA_DIR"] == str((tmp_path / "fallback").resolve())
    assert calls[0][1]["env"]["DOCKET_IDS"] == WATER
    assert str((tmp_path / "fallback").resolve()) in calls[1][0]


def test_main_needs_a_snapshot(tmp_path):
    assert route.main(["--docket", WATER, "--snapshot", str(tmp_path)]) == 1


def test_dropped_lists_only_what_the_merge_dropped(run, tmp_path, monkeypatch, capsys):
    calls = []
    monkeypatch.setattr(route.subprocess, "run", lambda *a, **k: calls.append(k["env"]))
    merged = tmp_path / "merged" / WATER
    assert route.main(["--docket", WATER, "--dropped", "--merged", str(tmp_path / "merged")]) == 1
    merged.mkdir(parents=True)
    dropped = [{"record_id": f"{WATER}-0005", "reason": "weak: attachment_blank, not collected"}]
    (merged / "merge_report.json").write_text(json.dumps({"dropped": dropped}))
    folder = run("--dropped", "--merged", str(tmp_path / "merged"))
    assert calls == [] and "dry run" in capsys.readouterr().out
    collector = borrow("data-collector", "main")
    assert collector.read_record_ids(folder / "dropped_ids.txt") == [f"{WATER}-0005"]
    run("--dropped", "--merged", str(tmp_path / "merged"), "--fetch")
    assert {c["RECORD_IDS_FILE"] for c in calls} == {str((folder / "dropped_ids.txt").resolve())}


def test_a_listing_from_regulations_gov_finds_missing_records(run, tmp_path):
    listed = tmp_path / "listing" / WATER
    listed.mkdir(parents=True)
    (listed / "comments_index.jsonl").write_text(json.dumps({"id": f"{WATER}-0888"}) + "\n")
    table = pd.read_parquet(run("--listing", str(tmp_path / "listing")) / "route.parquet")
    assert set(table.record_id[table.route == "missing"]) == {f"{WATER}-0777", f"{WATER}-0888"}
