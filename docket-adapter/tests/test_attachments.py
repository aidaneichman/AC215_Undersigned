import json
from pathlib import Path

import pytest

import attachments
import letters

SEGMENT = json.loads((Path(__file__).parent / "fixtures" / "attachments.json").read_text())


def pick(body, *names):
    number, why = attachments.choose(body, [SEGMENT[n] for n in names])
    return (None if number is None else names[number]), why


@pytest.mark.parametrize(
    "name, kind",
    [
        ("cover", "cover"),
        ("comment", "letter"),
        ("exhibit", "exhibit"),
        ("report", "other"),
        ("signers", "signers"),
        ("pointer", "empty"),
        ("blank", "empty"),
        ("stamp", "empty"),
    ],
)
def test_the_opening_tells_what_an_attachment_is(name, kind):
    assert attachments.kind_of(SEGMENT[name]) == kind


def test_the_comment_is_picked_between_a_cover_and_an_exhibit():
    for order in (("cover", "exhibit", "comment"), ("exhibit", "comment", "cover")):
        assert pick(None, *order) == ("comment", "only_one_not_cover_or_exhibit")
    assert pick(None, "report", "comment", "cover") == ("comment", "letter")


def test_pointer_only_and_blank_segments_are_skipped():
    assert pick(None, "pointer", "blank", "comment") == ("comment", "only_letter")
    assert pick(None, "blank", "pointer") == (None, "no_attachment_text")
    assert pick(None) == (None, "form_only")


def test_a_scrap_is_kept_only_when_there_is_nothing_else():
    assert pick(None, "blank", "stamp") == ("stamp", "only_scraps")
    assert pick("We object to the rule.", "stamp") == (None, "no_attachment_text")


def test_of_two_letters_the_one_the_form_text_is_about():
    about_schools = SEGMENT["comment"] + " Schools and daycares come first."
    longer = SEGMENT["comment"] + " Copper. " * 20
    both = [longer, about_schools]
    assert attachments.choose("Our letter on schools and daycares", both)[0] == 1
    assert attachments.choose(None, both)[0] == 0  # nothing to go by: the longest


def test_a_letter_over_the_cap_loses_to_one_under_it():
    huge = SEGMENT["comment"] + " pipe" * attachments.CAP
    assert attachments.choose(None, [huge, SEGMENT["comment"]])[0] == 1


def test_a_comment_in_the_form_keeps_exhibits_out():
    assert pick("These are our exhibits.", "exhibit", "exhibit") == (None, "form_is_the_comment")
    assert pick("word " * 60, "report", "report") == (None, "form_is_the_comment")
    assert pick(None, "exhibit", "report", "report") == ("report", "longest_other")


def row(text, copies="1.0", title="Comment submitted by Pat Sample"):
    return {"canonical_text": text, "Duplicate Comments": copies, "Title": title}


def release_text(form, *names):
    return form + "".join(f"\n\n<<ATTACHMENT {i}>>\n{SEGMENT[n]}" for i, n in enumerate(names, 1))


def test_letters_read_the_main_attachment_by_default():
    record = row(release_text("See attached", "cover", "comment", "exhibit"))
    assert letters.letter_text(record).startswith("January 2, 2099 Toy Docket Center")
    assert "Exhibit" not in letters.letter_text(record)
    assert letters.letter_text(record, "primary").startswith("From: Pat Sample")
    assert "Exhibit A" in letters.letter_text(record, "full")


def test_a_campaign_keeps_the_letter_and_not_its_signers():
    body = (
        "Dear EPA, we ask that you finish the toy pipe rule for all of us.\nSincerely, Pat Sample"
    )
    text = (
        f"See attached\n\n<<ATTACHMENT 1>>\n<<PAGE 1>>\n{body}\n<<PAGE 2>>\n{SEGMENT['names_page']}"
    )
    got = letters.letter_text(row(text, "500.0", "Mass Comment Campaign"))
    assert got == "Dear EPA, we ask that you finish the toy pipe rule for all of us."
    listed = row(release_text("See attached", "signers"), "500.0", "Mass Comment Campaign")
    assert letters.letter_text(listed) is None


def test_a_very_long_campaign_text_is_cut_to_page_one_or_dropped():
    page = "We ask that you finish the toy pipe rule for all of us. "
    many = "".join(f"<<PAGE {i}>>\n{page * 100}" for i in range(1, 9))
    record = row(f"See attached\n\n<<ATTACHMENT 1>>\n{many}", "500.0")
    assert letters.letter_text(record) == (page * 100).strip()
    one = row(f"See attached\n\n<<ATTACHMENT 1>>\n<<PAGE 1>>\n{page * 900}", "500.0")
    assert letters.letter_text(one) is None


def test_a_signer_list_never_becomes_text_whatever_it_stands_beside():
    for beside in ((), ("comment",), ("cover",), ("blank",), ("exhibit", "report")):
        for form in ("See attached", "Please finish the toy pipe rule."):
            for order in (("signers", *beside), (*beside, "signers")):
                got = letters.letter_text(row(release_text(form, *order))) or ""
                assert "Robin" not in got and "Placeholder" not in got, order
