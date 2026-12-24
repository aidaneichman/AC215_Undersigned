import pytest

import commenters_out
from paths import borrow

ORGANIZATION = "Company/Organization Comment"


def read(title, subtype="Public Comment", filed_as=True):
    row = {"Document ID": "R-1", "Title": title, "Document Subtype": subtype}
    [found] = commenters_out.commenter_rows([row], filed_as)
    return found["organization"], found["kind"], found["method"]


@pytest.mark.parametrize(
    "title, subtype, expected",
    [
        ("Comment submitted by Toy Water Works Association (TWWA)", ORGANIZATION,
         ("Toy Water Works Association", "organization", "title_rules")),
        ("Mass Comment Campaign sponsored by Toy Rivers Network. (web)", "Mass Mail Campaign",
         ("Mass comment campaign sponsored by Toy Rivers Network", "campaign", "title_rules")),
        ("Anonymous public comment", "Public Comment", (None, "anonymous", "title_rules")),
        ("Comment submitted by Pat Sample", "Public Comment", (None, "individual", "unresolved")),
        # nothing in the name says organization, but the agency filed it as one
        ("Comment submitted by Toyblue et al.", ORGANIZATION,
         ("Toyblue", "organization", "filed_as")),
        ("Comment submitted by Toytown Water, Texas", "Government Local",
         ("Toytown Water, Texas", "organization", "filed_as")),
        # never a person's name, whatever the comment is filed as
        ("Comment submitted by P. Sample", ORGANIZATION, (None, "individual", "unresolved")),
        ("Comment submitted by Pat Sample, Toyblue", ORGANIZATION,
         (None, "individual", "unresolved")),
        ("Comment submitted by Pat Sample, Director, Toyblue", ORGANIZATION,
         (None, "individual", "unresolved")),
        ("Comment submitted by Pat Sample", ORGANIZATION, (None, "individual", "unresolved")),
        ("Comment submitted by Pat Q. Sample [W-99-16-VI-G1-12]", ORGANIZATION,
         (None, "individual", "unresolved")),
        ("Comment submitted by Governor of Toyland Pat Sample", "Government State",
         (None, "individual", "unresolved")),
        ("Comment submitted by Toyland Attorney General Pat Q. Sample", "Government State",
         (None, "individual", "unresolved")),
        ("Comment submitted by Pat Sample Plumbing", ORGANIZATION,
         ("Pat Sample Plumbing", "organization", "filed_as")),
        # the number of a paper filing is not part of the name
        ("Comment submitted by Toyblue [304-H-1]", ORGANIZATION,
         ("Toyblue", "organization", "filed_as")),
        ("Comment submitted by Toy Water Works Association [1664-DCN-20077]", ORGANIZATION,
         ("Toy Water Works Association", "organization", "title_rules")),
    ],
)  # fmt: skip
def test_titles(title, subtype, expected):
    assert read(title, subtype) == expected


def test_what_the_rules_cannot_resolve_stays_null_without_filed_as():
    assert read("Comment submitted by Toyblue", ORGANIZATION, filed_as=False) == (
        None,
        "individual",
        "unresolved",
    )


def test_a_person_run_into_an_organization_is_not_written():
    titles = ["Comment submitted by Pat Sample Toy Pipes and Policy Shop"]
    titles += ["Comment submitted by Toy Pipes & Policy Shop"]
    rows = [{"Document ID": f"R-{i}", "Title": t, "Document Subtype": ORGANIZATION}
            for i, t in enumerate(titles)]  # fmt: skip
    found = commenters_out.commenter_rows(rows)
    assert [r["organization"] for r in found] == [None, "Toy Pipes & Policy Shop"]
    assert [r["method"] for r in found] == ["unresolved", "filed_as"]


def test_columns_are_the_processors_plus_method():
    theirs = borrow("data-processor", "commenters").COMMENTER_SCHEMA.names
    assert commenters_out.SCHEMA.names == [*theirs, "method"]
