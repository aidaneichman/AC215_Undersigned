"""Drafting a campaign plan: where letters start and end in a full-letter attachment."""

import hashlib

from campaign_plan import find_markers, letter_entries, split_pages
from extract import clean_text


def page(*lines, ocr=False):
    raw = "\n".join(lines)
    return {
        "unit": clean_text(raw),
        "top": [" ".join(x.split()) for x in lines if x.strip()][:8],
        "lines": {" ".join(x.split()) for x in lines if x.strip()},
        "ocr": ocr,
        "cover": "Attached are" in raw,
    }


def letter(name, *body):
    return page(name, "Subject: Protect clean water", "Dear Administrator,", *body)


def test_header_lines_are_on_most_pages_and_names_are_not():
    pages = [letter(f"Signer {i}", "Keep the 2015 rule.") for i in range(4)]
    markers = find_markers([pages])
    assert {"Subject: Protect clean water", "Dear Administrator,"} <= markers
    assert not any(m.startswith("Signer") for m in markers)


def test_a_second_page_continues_its_letter_and_a_cover_is_dropped():
    pages = [
        page("Attached are 3 comments from our members"),
        letter("A", "Keep the 2015 rule."),
        letter("B", "Keep the 2015 rule.", "My own words begin here"),
        page("and carry on to a second page."),
        letter("C", "Keep the 2015 rule."),
    ]
    ranges, stats = split_pages(pages, find_markers([pages]))
    assert ranges == [(2, 2), (3, 4), (5, 5)]
    assert stats["cover pages"] == 1 and stats["continuation pages"] == 1


def test_a_sender_who_edits_one_header_line_still_starts_a_letter():
    pages = [letter(f"S{i}", "Keep the 2015 rule.") for i in range(4)]
    pages.append(page("S9", "Subject: my own subject", "Dear Administrator,", "Keep it."))
    ranges, _ = split_pages(pages, find_markers([pages]))
    assert len(ranges) == 5


def test_empty_pages_after_a_letter_are_left_out_of_its_range():
    pages = [letter("A", "Keep the 2015 rule."), page(""), letter("B", "Keep the 2015 rule.")]
    markers = {"Subject: Protect clean water"}
    ranges, stats = split_pages(pages, markers)
    assert ranges == [(1, 1), (3, 3)]
    assert stats["empty pages left out"] == 1


def test_text_sha1_is_what_the_processor_builds_from_the_range():
    pages = [letter("A", "Keep it,"), page("please.")]
    letters, unhashed = letter_entries(pages, [(1, 2)])
    expected = clean_text(" ".join(p["unit"] for p in pages))
    assert letters == [
        {"start": 1, "end": 2, "text_sha1": hashlib.sha1(expected.encode()).hexdigest()}
    ]
    assert unhashed == 0


def test_a_range_the_processor_would_ocr_gets_no_hash():
    letters, unhashed = letter_entries([page("", ocr=True)], [(1, 1)])
    assert letters == [{"start": 1, "end": 1}] and unhashed == 1
