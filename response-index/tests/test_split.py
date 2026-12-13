"""split.py on small pages shaped like the EPA response documents we sampled: air (Good Neighbor
Plan, copper smelting), waste (hazardous substance response plans), chemicals (carbon tetrachloride)
and water (meat and poultry)."""

from split import heading, record_ids, said_by, split

AIR = """\
Response to Comments on the Good Neighbor Plan
4.2.2.8 NOX Emissions Reduction Assumptions
Comment:
Commenter (0295) states the proposed FIP does not identify specific
facilities proposed for control.
Response:
The EPA was not required to identify specific facilities.
Comments:
Commenter (0360) agrees with other cited commenters that SCR controls
are technically infeasible for EAF.
Response:
These comments are further responded to in Section VI.C.3 of the preamble.
"""


def test_air_comment_and_response_pairs():
    items = split(AIR)
    assert [(it.section, it.title) for it in items] == [
        ("4.2.2.8", "NOX Emissions Reduction Assumptions"),
        ("4.2.2.8", "NOX Emissions Reduction Assumptions"),
    ]
    first, second = items
    assert first.comment == (
        "Commenter (0295) states the proposed FIP does not identify specific facilities proposed for control."
    )
    assert first.response == "The EPA was not required to identify specific facilities."
    assert first.comment_start == "marked"
    assert first.record_ids("EPA-HQ-OAR-2021-0668") == ["EPA-HQ-OAR-2021-0668-0295"]
    assert second.record_ids("EPA-HQ-OAR-2021-0668") == ["EPA-HQ-OAR-2021-0668-0360"]


def test_numbered_comment_with_dashed_commenters():
    text = """\
4.4.1.3 Arsenic
Comment 4.4.1.3‐02: Commenters ‐0192 and ‐0200 were concerned about a single emission limit.
Response: Concerning enforceability, we have proposed robust compliance requirements.
"""
    (item,) = split(text)
    assert (
        item.comment == "Commenters ‐0192 and ‐0200 were concerned about a single emission limit."
    )
    assert item.record_ids("D-1") == ["D-1-0192", "D-1-0200"]


def test_summary_of_several_comments_and_years_are_not_commenters():
    text = """\
3.1.6 Facility
Public Comment Summary:
Several commenters stressed that the definition of facility is unclear (0175, 0187, 0191).
One commenter cited County of Maui v. Hawaii Wildlife Fund, 140 S.Ct. 1462 (2020) (0167).
EPA Response:
EPA considered comments regarding the definition of facility.
3.1.7 Fish, Wildlife, and Sensitive Environments
"""
    (item,) = split(text)
    assert item.record_ids("D-1") == ["D-1-0175", "D-1-0187", "D-1-0191", "D-1-0167"]
    assert item.response == "EPA considered comments regarding the definition of facility."


def test_no_comment_markers_a_line_naming_commenters_starts_the_next_comment():
    text = """\
Section 3.1 – 2020 Risk Evaluation
Some commenters asserted that EPA exceeded its statutory authority (0128, 0129).
EPA Response: The risk evaluation is the best available science (EPA-HQ-OPPT-2019-0499-0061),
and EPA disagrees with the comment (0131) and relies on its memo (EPA-HQ-OPPT-2020-0592-0113).
Two industry trade organizations (0133, 0140) remarked that the limit is below OSHA's.
EPA Response: EPA notes the OSHA limit dates from 1971.
"""
    first, second = split(text)
    assert (first.section, first.title) == ("3.1", "2020 Risk Evaluation")
    assert first.comment_start == "heading" and second.comment_start == "inferred"
    # the response's full IDs are EPA's own documents; its short "(0131)" is a commenter
    d = "EPA-HQ-OPPT-2020-0592"
    assert first.record_ids(d) == [f"{d}-0128", f"{d}-0129", f"{d}-0131"]
    assert second.comment.startswith("Two industry trade organizations (0133, 0140)")
    assert second.record_ids(d) == [f"{d}-0133", f"{d}-0140"]


WATER = """\
24.1 Comment Excerpts and EPA’s General Response
Excerpt from Public Comment EPA-HQ-OW-2021-0736-0873-A1(Koch Foods, Inc.):
The projected closures would increase.
Excerpt from Public Comment EPA-HQ-OW-2021-0736-0677-A1, Excerpt 2(Aaron Poplack):
Twenty years have passed since the last ELGs.
24.1.9 EPA’s General Response: Market Impacts
The EPA agrees that the rule would affect the market.
24.2 Excerpt-Specific Responses
Excerpt from Public Comment EPA-HQ-OW-2021-0736-0858-A1(Baker Commodities):
The proposed rule is not justified.
EPA Response: See general response 1.1.
"""


def test_a_response_heading_answers_the_excerpts_before_it():
    general, specific = split(WATER)
    assert (general.section, general.title) == ("24.1.9", "EPA’s General Response: Market Impacts")
    assert general.record_ids("EPA-HQ-OW-2021-0736") == [
        "EPA-HQ-OW-2021-0736-0873",
        "EPA-HQ-OW-2021-0736-0677",
    ]
    assert general.organization() == "Koch Foods, Inc."
    assert general.response == "The EPA agrees that the rule would affect the market."
    assert specific.organization() == "Baker Commodities"
    assert specific.response == "See general response 1.1."
    # another docket's full ID is a reference, not a commenter
    assert record_ids("see EPA-HQ-OW-2009-0819-1234", "EPA-HQ-OW-2021-0736") == []


def test_running_heads_page_numbers_and_contents_are_left_out():
    head = "Carbon Tetrachloride (CTC); Regulation Under TSCA"
    pages = [
        f"{head}\n{n}\nSome commenters asked for more time (0101).\nEPA Response: Denied."
        for n in range(1, 6)
    ]
    contents = "1.1 General Comments ........................ 1-1\n"
    items = split(contents + "\f".join(pages))
    assert len(items) == 5
    assert all(head not in it.comment and it.response == "Denied." for it in items)
    assert [it.page for it in items] == [1, 2, 3, 4, 5]


def test_headings():
    assert heading("1 General Matters") == ("1", "General Matters")
    assert heading("4.4.1 Process Fugitive Emissions from Roofline Vents") == (
        "4.4.1",
        "Process Fugitive Emissions from Roofline Vents",
    )
    assert heading("Section 5.1 - Workplace Chemical Protection Program (WCPP)") == (
        "5.1",
        "Workplace Chemical Protection Program (WCPP)",
    )
    assert heading("EPA Response to Comment Code 5.9.2") == ("5.9.2", "")
    assert heading("12 Commenters argued that the agency should wait") is None  # a wrapped sentence
    assert heading("Section 1.2 includes excerpts of comments related to Comment Code 1") is None
    assert heading("45 See 33 U.S.C. § 1311(d).") is None  # a footnote
    assert heading("2.0 mg/l is the limit") is None
    assert heading("1.1 General Comments ........................ 1-1") is None  # contents


def test_a_wrapped_citation_is_not_a_heading():
    assert heading("85 Fed. Reg. 42074") is None
    assert heading("42 U.S.C. 7412") is None
    assert heading("4.1 Flaring Emissions") == ("4.1", "Flaring Emissions")


def test_sentences_go_to_the_commenter_they_are_about():
    text = ("Commenter -0134 asked for time. The commenter added costs. Commenter -0105 agreed. "
            "Several commenters objected.")  # fmt: skip
    about = said_by(text, "D-OAR-2020-0430")
    assert about["D-OAR-2020-0430-0134"] == (
        "Commenter -0134 asked for time. The commenter added costs. Several commenters objected."
    )
    assert about["D-OAR-2020-0430-0105"] == (
        "Commenter -0105 agreed. Several commenters objected."
    )
