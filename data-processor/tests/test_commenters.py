"""commenters.parquet names organizations and never a person. Every person here is invented."""

import pytest

from commenters import commenter, commenters, organization
from conftest import DOCKET, put_record
from main import run

# fmt: off
PEOPLE = ["Jane Doe", "Mary Church", "John Q. Public", "Dr. Tom Banks", "Ana Grant Power",
          "JOHN DOE", "Madonna", "Law Office of Jane Doe", "Jane Doe and John Doe",
          "Jane Doe, Flagstaff, Arizona", "Jane Doe (PhD)",
          "Jane Doe, private citizen", "The Doe Family", "J. Doe", "Jane Doe-Smith",
          "jane doe"]
# fmt: on


def title(text, **attrs):
    return {"data": {"id": f"{DOCKET}-0001", "attributes": {"title": text, **attrs}}}


@pytest.mark.parametrize("name", PEOPLE)
def test_a_bare_persons_name_is_an_individual(name):
    for record in (title(f"Comment submitted by {name}"),
                   title("Comment", organization=name, firstName="Jane", lastName="Doe"),
                   title(f"Comment submitted by {name}", organization=name)):  # fmt: skip
        row = commenter(record)
        assert row["organization"] is None and row["kind"] == "individual"


@pytest.mark.parametrize(
    ("name", "org"),
    [
        ("National Tribal Air Association (NTAA)", "National Tribal Air Association"),
        ("Sierra Club and Earthjustice", "Sierra Club and Earthjustice"),
        ("Blue Tribe, Sierra Club, and Earthjustice", "Blue Tribe, Sierra Club and Earthjustice"),
        ("Jane Doe of Sierra Club", "Sierra Club"),
        ("University of Utah", "University of Utah"),
        ("Freeport-McMoRan Miami, Inc. (FMMI)", "Freeport-McMoRan Miami Inc"),
        ("Utah Department of Health (UDH)", "Utah Department of Health"),
        ("U.S. Chamber of Commerce", "U.S. Chamber of Commerce"),
        ("American Lung Association et al.", "American Lung Association et al"),
        ("Clean Water and Air Alliance", "Clean Water and Air Alliance"),
        ("Jane Doe, Director, Sierra Club", "Sierra Club"),
        ("Jane Doe on behalf of Acme Copper LLC", "Acme Copper LLC"),
        ("Jane Doe and Sierra Club", "Sierra Club"),
        ("Sierra Club and Jane Doe", "Sierra Club"),
        ("Sierra Club - Jane Doe", "Sierra Club"),
        ("Jane Doe, Acme Copper, Inc.", "Acme Copper Inc"),
    ],
)  # fmt: skip
def test_an_organization_is_named_without_the_person_beside_it(name, org):
    assert organization(name) == org


def test_anonymous_campaign_and_untitled_records():
    assert commenter(title("Anonymous public comment"))["kind"] == "anonymous"
    assert commenter(title(None))["kind"] == "unknown"
    row = commenter(title("Mass Comment Campaign sponsored by Sierra Club. Sample attached (web)"))
    assert row["kind"] == "campaign" and "Sierra Club" in row["organization"]
    row = commenter(title("Mass Comment Campaign sponsored by Jane Doe"))
    assert row["organization"] == "Mass comment campaign"


def test_one_spelling_per_organization():
    names = ["ASARCO LLC", "Asarco LLC", "ASARCO, LLC"]
    rows = commenters([title(f"Comment submitted by {n}") for n in names])
    assert {r["organization"] for r in rows} == {"ASARCO LLC"}


def test_the_processor_writes_the_table_without_any_persons_name(tmp_path, raw):
    import pandas as pd

    put_record(raw, "0001", title="Comment submitted by Jane Doe", firstName="Jane", lastName="Doe")
    put_record(raw, "0002", title="Comment submitted by Sierra Club")
    run(raw, tmp_path / "out", DOCKET, len, key="k")
    written = pd.read_parquet(tmp_path / "out" / "commenters.parquet")
    assert list(written["kind"]) == ["individual", "organization"]
    assert "Doe" not in written.to_csv() and "Jane" not in written.to_csv()
