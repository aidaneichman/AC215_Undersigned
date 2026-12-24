import hashlib
import json
import re

import pandas as pd
import pyarrow as pa
import pyarrow.parquet as pq
import pytest

import letters
from conftest import WATER
from paths import REPO


def count(text):
    return len(text.split())


@pytest.fixture(params=["release", "bulk"])
def source(request):
    """The full release, and the older bulk file, hold the same made-up letters."""
    return request.getfixturevalue("released" if request.param == "release" else "snap")


@pytest.fixture
def built(source, tmp_path):
    out = tmp_path / "letters"
    report = letters.build(
        WATER, source, out, count, bulk=(source / WATER / "rows.parquet").exists()
    )
    return out / WATER, report


def schema_columns(table):
    """The column names schema.md lists for one table of section 2."""
    text = (REPO / "schema.md").read_text(encoding="utf-8")
    section = text.split(f"### `{table}`", 1)[1].split("\n### ", 1)[0]
    cells = [line.split("|")[1] for line in section.splitlines() if line.startswith("| `")]
    return [name for cell in cells for name in re.findall(r"`(\w+)`", cell)]


@pytest.mark.parametrize("name", ["letters", "records", "signers"])
def test_columns_and_order_match_schema_md(built, name):
    folder, _ = built
    assert pq.read_schema(folder / f"{name}.parquet").names == schema_columns(f"{name}.parquet")


def test_types(built):
    folder, _ = built
    schema = pq.read_schema(folder / "letters.parquet")
    assert schema.field("n_tokens").type == pa.int64()
    assert schema.field("receive_date").type == pa.timestamp("us", tz="UTC")
    others = set(schema.names) - {"n_tokens", "receive_date"}
    assert all(schema.field(c).type == pa.string() for c in others)
    assert pq.read_schema(folder / "records.parquet").field("copies_claimed").type == pa.int64()


def test_text_sha1_is_the_hash_of_the_text(built):
    t = pd.read_parquet(built[0] / "letters.parquet")
    assert len(t) == 3
    for text, sha in zip(t.text, t.text_sha1, strict=True):
        assert sha == hashlib.sha1(text.encode()).hexdigest()


def test_wrapper_and_page_marks_are_gone_and_the_first_attachment_is_read(built):
    t = pd.read_parquet(built[0] / "letters.parquet").set_index("record_id")
    assert t.text[f"{WATER}-0002"] == "Pipes should be replaced within ten years."
    assert t.text[f"{WATER}-0003"] == (
        "Our members ask for a longer schedule. Under § 141.84 replacement takes time."
    )
    assert t.kind[f"{WATER}-0003"] == "individual" and t.zip.isna().all()


def test_full_text_keeps_every_attachment(released, tmp_path):
    letters.build(WATER, released, tmp_path / "full", count, policy="full")
    t = pd.read_parquet(tmp_path / "full" / WATER / "letters.parquet").set_index("record_id")
    assert t.text[f"{WATER}-0003"].endswith("Exhibit of old studies.")


def test_a_campaign_record_is_one_sample_letter(built):
    folder, _ = built
    t = pd.read_parquet(folder / "letters.parquet").set_index("record_id")
    assert t.kind[f"{WATER}-0004"] == "campaign_sample"
    assert t.text[f"{WATER}-0004"] == "Dear EPA, protect our water. One"  # a page per copy
    r = pd.read_parquet(folder / "records.parquet").iloc[0]
    assert (r.attachment_kind, r.copies_claimed, r.n_letters) == ("sample_letter", 3, 1)
    assert r.sponsor_epa.startswith("Toy Rivers Network")


def test_a_title_alone_marks_a_campaign():
    assert letters.is_campaign({"Title": "Mass Comment Campaign", "Duplicate Comments": "1"})
    assert not letters.is_campaign({"Title": "Comment submitted by X", "Duplicate Comments": ""})


def test_what_cannot_be_filled_is_null_and_said_so(built):
    folder, report = built
    t = pd.read_parquet(folder / "letters.parquet")
    for column in ("signer_hash", "text_source", "attachment_id", "epa_campaign_id"):
        assert t[column].isna().all()
        assert column in report["cannot_fill"]
    assert pq.read_metadata(folder / "signers.parquet").num_rows == 0


def test_a_record_whose_attachment_was_not_read_fails(built):
    folder, report = built
    assert report["records_failed"] == 1 and report["records_attempted"] == 4
    saved = json.loads((folder / "processing_report.json").read_text())
    failed = [e for e in saved["events"] if e["status"] == "record_failed"]
    assert failed == [
        {"record_id": f"{WATER}-0005", "status": "record_failed", "reason": "no_text"}
    ]


def test_a_letter_that_opens_with_a_number_keeps_it():
    form, attached = letters.segments("<<COMMENT 1>>\nfalse\n\n1\n\n10 years is too long.")
    assert (form, attached) == ("10 years is too long.", [])
    form, attached = letters.segments("Form text\n\n<<ATTACHMENT 1>>\na\n<<ATTACHMENT 2>>\nb")
    assert (form, attached) == ("Form text", ["a", "b"])
    assert letters.segments("no wrapper") == ("no wrapper", [])
    assert letters.segments("<<COMMENT 1>>\nfalse") == ("", [])


def test_main_needs_the_tokenizer_and_a_snapshot(tmp_path):
    args = ["--docket", WATER, "--snapshot", str(tmp_path), "--tokenizer"]
    assert letters.main([*args, str(tmp_path / "none.json")]) == 1
