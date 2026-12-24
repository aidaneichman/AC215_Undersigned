import hashlib
import json
from pathlib import Path

import pandas as pd
import pyarrow.parquet as pq
import pytest

import letters
import merge
import people
from conftest import WATER
from test_letters import count, schema_columns

KNOWN = Path(__file__).parent / "fixtures" / "people.txt"
IDS = {n: f"{WATER}-{n}" for n in ("0002", "0003", "0004", "0005", "0006", "0007")}


def letter(rid, text, letter_id=None, **more):
    return letters.records.make_letter(
        rid, WATER, {}, text, None, None, count, kind="individual"
    ) | {"letter_id": letter_id or rid, **more}


def side(*rows, campaigns=()):
    return {
        "letters": pd.DataFrame(rows, columns=merge.TABLES["letters"].names),
        "records": pd.DataFrame(campaigns, columns=merge.TABLES["records"].names),
        "signers": pd.DataFrame(columns=merge.TABLES["signers"].names),
    }


def routes(**by_number):
    rows = [
        {"record_id": IDS[n.strip("r")], "route": r, "reason": "why"} for n, r in by_number.items()
    ]
    return pd.DataFrame(rows, columns=["record_id", "route", "reason"])


def comment(rid, title="Anonymous public comment", subtype="Public Comment"):
    return {"Document ID": rid, "Title": title, "Document Subtype": subtype,
            "Document Type": "Public Submission"}  # fmt: skip


THEIRS = side(
    letter(IDS["0002"], "docket two"),
    letter(IDS["0003"], "docket three, a scrap"),
    letter(IDS["0005"], "docket five, a scrap"),
)
OURS = side(
    letter(IDS["0002"], "ours two"),
    letter(IDS["0003"], "ours three, part one", f"{IDS['0003']}#1"),
    letter(IDS["0003"], "ours three, part two", f"{IDS['0003']}#2"),
    letter(IDS["0004"], "ours four"),
    letter(IDS["0006"], "ours six"),
)
ROUTES = routes(r0002="ok", r0003="weak", r0004="ok", r0005="weak", r0006="missing")


@pytest.fixture
def merged(tmp_path):
    rows = pd.DataFrame([comment(IDS[n]) for n in ("0002", "0003", "0004", "0005")])
    report = merge.build(WATER, rows, ROUTES, THEIRS, [OURS], tmp_path, count)
    return tmp_path / WATER, report


def test_each_rule_decides_its_record(merged):
    folder, report = merged
    t = pd.read_parquet(folder / "letters.parquet").set_index("letter_id").text
    assert t.to_dict() == {
        IDS["0002"]: "docket two",  # ok, although we have it too
        f"{IDS['0003']}#1": "ours three, part one",  # weak, and we have it: whole, both letters
        f"{IDS['0003']}#2": "ours three, part two",
        IDS["0004"]: "ours four",  # ok, but no letter came out of DOCKET
        IDS["0006"]: "ours six",  # missing from DOCKET
    }
    assert report["records_by_source"] == {"collector": 3, "docket": 1}
    # 0005 is weak and we do not have it: dropped, and said so
    assert report["dropped"] == [
        {
            "record_id": IDS["0005"],
            "reason": "weak: why, not collected",
            "docket_has_some_text": True,
        }
    ]


def test_no_record_mixes_sides_and_the_source_is_recorded(merged):
    folder, _ = merged
    s = pd.read_parquet(folder / "sources.parquet")
    t = pd.read_parquet(folder / "letters.parquet")
    assert list(s.letter_id) == list(t.letter_id)
    assert s.groupby("record_id").source.nunique().max() == 1
    for text, source in zip(t.text, s.source, strict=True):
        assert text.startswith("docket" if source == "docket" else "ours")


def test_columns_match_schema_md(merged):
    folder, _ = merged
    for name in ("letters", "records", "signers"):
        table = pq.read_schema(folder / f"{name}.parquet")
        assert table.names == schema_columns(f"{name}.parquet")
    names = pq.read_schema(folder / "commenters.parquet").names
    assert names == [*schema_columns("commenters.parquet"), "method"]


def test_a_record_we_hold_twice_comes_from_the_first_folder():
    fetched = side(letter(IDS["0004"], "fetched four"))
    assert list(merge.join([fetched, OURS])["letters"].text)[0] == "fetched four"
    assert "ours four" not in set(merge.join([fetched, OURS])["letters"].text)
    assert len(merge.join([])["letters"]) == 0


NAMED = "I am Robin Example, robin@example.test, of Toy Rivers Network. Fix the pipes."


def named_run(out, **more):
    campaign = {
        "record_id": IDS["0004"],
        "title": "Mass comment campaign submitted by Pat Sample",
        "copies_claimed": 9,
        "attachment_kind": "sample_letter",
        "n_letters": 1,
        "n_signers": 0,
    }
    theirs = side(
        letter(IDS["0002"], NAMED),
        letter(IDS["0003"], "As Pat Sample told us, fix the pipes."),
        letter(IDS["0004"], "Fix the pipes."),
        campaigns=[campaign],
    )
    rows = pd.DataFrame(
        [
            comment(IDS["0002"], "Comment submitted by Robin Q. Example"),
            comment(IDS["0003"], "Comment submitted by Toy Rivers Network",
                    "Company/Organization Comment"),
            comment(IDS["0004"], campaign["title"], "Mass Mail Campaign"),
        ]
    )  # fmt: skip
    ok = routes(r0002="ok", r0003="ok", r0004="ok")
    return merge.build(WATER, rows, ok, theirs, [], out, count, **more)


def test_names_and_emails_are_gone_from_every_table(tmp_path):
    named_run(tmp_path, also_check=set(KNOWN.read_text().splitlines()))
    tables = {p.stem: pd.read_parquet(p) for p in (tmp_path / WATER).glob("*.parquet")}
    everything = " ".join(t.to_csv() for t in tables.values())
    for gone in ("Robin", "Pat Sample", "example.test"):
        assert gone not in everything
    assert "Toy Rivers Network" in tables["letters"].text[0]
    assert "Toy Rivers Network" in set(tables["commenters"].organization)
    for r in tables["letters"].itertuples():
        assert r.text_sha1 == hashlib.sha1(r.text.encode()).hexdigest()


def test_the_run_fails_and_writes_nothing_if_a_name_survives(tmp_path, monkeypatch):
    with pytest.raises(merge.NameSurvived) as error:
        named_run(tmp_path, also_check={"Toy Rivers Network"})
    assert "Toy Rivers" not in str(error.value)  # counts only
    monkeypatch.setattr(people.Masker, "mask", lambda self, text, *a, **k: text)
    with pytest.raises(merge.NameSurvived, match="letters.text"):
        named_run(tmp_path)
    assert not (tmp_path / WATER).exists()


def test_the_report_is_on_disk(merged):
    folder, report = merged
    assert json.loads((folder / "merge_report.json").read_text())["dropped"] == report["dropped"]


def test_main_asks_for_the_earlier_steps(tmp_path):
    args = ["--docket", WATER, "--snapshot", str(tmp_path), "--tokenizer"]
    assert merge.main([*args, str(tmp_path / "none.json")]) == 1
    (tmp_path / "tokenizer.json").write_text("{}")
