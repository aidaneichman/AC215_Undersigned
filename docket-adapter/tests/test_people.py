from pathlib import Path

import pytest

import people

KNOWN = (Path(__file__).parent / "fixtures" / "people.txt").read_text().splitlines()


def title(text, subtype="Public Comment", rid="R-1"):
    return {"Document ID": rid, "Title": text, "Document Subtype": subtype}


@pytest.mark.parametrize(
    "row, found",
    [
        (title("Comment submitted by Pat Sample"), {"Pat Sample"}),
        (title("Comment submitted by P. Sample and Robin Example"), {"P. Sample", "Robin Example"}),
        (title("Comment submitted by Concerned Citizen"), set()),
        (title("Anonymous public comment"), set()),
        (title("Comment submitted by Toytown Catholic Church", "Late Comment"), set()),
        (title("Mass Comment Campaign sponsored by Toy Rivers", "Mass Mail Campaign"), set()),
        (title("Mass comment campaign submitted by Pat Sample", "Mass Mail Campaign"),
         {"Pat Sample"}),
        # an organization's comment: only somebody with a job is a person
        (title("Comment submitted by Trout Unlimited", "Company/Organization Comment"), set()),
        (title("Comment submitted by Tidy and Bond", "Company/Organization Comment"), set()),
        (title("Comment submitted by Pat Sample, Director, Climate Desk, Toy Rivers",
               "Company/Organization Comment"), {"Pat Sample"}),
        # filed as an organization's, and could be a person's
        (title("Comment submitted by Pat Sample", "Company/Organization Comment"), {"Pat Sample"}),
        (title("Comment submitted by Pat Sample Farms", "Company/Organization Comment"), set()),
        (title("Comment submitted by Pat Sample [W-99-16-VI-G1-12]"), {"Pat Sample"}),
    ],
)  # fmt: skip
def test_who_a_title_names(row, found):
    assert people.in_title(row) == found


def test_spellings():
    assert people.spellings("Robin Q. Example") == {
        "Robin Q. Example",
        "Robin Example",
        "Example, Robin",
    }
    assert "Washington, P." not in people.spellings("P. Washington")


def test_names_and_contacts_go_and_the_organization_stays():
    masker = people.Masker(KNOWN)
    text = "Pat Sample of Toy Rivers Network wrote. Mail pat@example.test or call 555-010-1234."
    got = masker.mask(text)
    assert len(got) == len(text) and "Toy Rivers Network" in got
    for gone in ("Pat", "Sample", "example.test", "1234"):
        assert gone not in got
    assert masker.mask("We object. Sincerely, Lee Nobody", sign_off=True).endswith("███ ██████")


def test_an_initial_is_masked_in_the_senders_own_letter_only():
    masker = people.Masker(["Pat Sample"])
    text = "The rule covers U.S. Wetlands and more."
    assert masker.mask(text) == text
    assert "Wetlands" not in masker.mask("I am S. Wetlands of Toytown.", own={"S. Wetlands"})
    assert "Kim L" not in masker.mask("I am Kim L from Toytown.", own={"Kim L"})


def test_names_that_overlap_all_go():
    masker = people.Masker(["Sample, Pat", "Pat Example"])
    got = masker.mask("Signed: Sample, Pat Example")
    assert masker.present(got) == [] and "Sample" not in got


def test_present_finds_what_masking_would_miss():
    masker = people.Masker(KNOWN)
    assert masker.present("a note from PAT  sample today") == ["Pat Sample"]
    assert masker.present("Patrick Samples") == []
    assert people.holds_email("x pat@example.test") and not people.holds_email(None)


def test_contacts_and_names_the_shared_masker_leaves():
    masker = people.Masker(())
    text = "My name is Pat Sample. Call 555/010-1234 or pat @ example.test. Sincerely, Lee Nobody. "
    got = masker.mask(text + "And more words. " * 40, sign_off=True)
    for gone in ("Pat", "Sample", "555", "example", "Lee", "Nobody"):
        assert gone not in got
    kept = "My name is on the list. Sincerely, Toy Rivers Network of Toytown wrote it."
    assert masker.mask(kept) == kept
