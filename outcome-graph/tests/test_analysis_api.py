"""The analysis over HTTP: who may read it, the item pages, placing letters by hand, and the public
version a signed-out visitor gets."""

from __future__ import annotations

import shutil

import fakedata
import fakegraph
import pytest
from conftest import AUTH

import analysis_api
import config
import db

KEY = "TST"
ANA, BEN = {"X-Dev-User": "Ana"}, {"X-Dev-User": "Ben"}
A, R = f"/api/analysis/{KEY}", f"/api/raised/{KEY}"


@pytest.fixture(scope="module", autouse=True)
def bundle(tmp_path_factory):
    d = config.DATA_ROOT
    fakegraph.build_bundle(tmp_path_factory.mktemp("g"), d / "analysis" / fakedata.MAIN, d / "outcomes" / fakedata.MAIN)
    yield
    shutil.rmtree(d / "analysis")


@pytest.fixture(autouse=True)
def no_moves():
    analysis_api._M.clear()


@pytest.fixture
def team(client):
    assert client.post("/api/team", json={"name": "Water"}, headers=ANA).status_code == 200
    return client


def get(c, path, **kw):
    r = c.get(path, headers=ANA, **kw)
    assert r.status_code == 200, r.text
    return r.json()


def test_only_team_members_get_the_analysis(client):
    paths = ("", "/sections", "/themes", "/organizations", "/types", "/issues", "/item/issue/I1", "/issue-letters/I1", "/unplaced")
    for p in paths:
        assert client.get(A + p).status_code == 401, p
        assert client.get(A + p, headers=BEN).status_code == 403, p
    assert client.post(A + "/moves", json={"letter_id": "L8"}).status_code == 401


def test_the_five_views(team):
    o = get(team, A)
    assert (o["rule"]["key"], o["coverage"]["outside"]) == (KEY, 2)
    assert len(get(team, A + "/sections")) == 2
    assert len(get(team, A + "/themes")) == 3
    assert len(get(team, A + "/organizations", params={"q": "kids"})) == 1
    assert {t["type"] for t in get(team, A + "/types")} >= {"state", "tribe", "individual"}
    assert get(team, A + "/issues", params={"section": "141.85"})["total"] == 1


def test_item_pages(team):
    g = get(team, A + "/item/section/141.84")
    assert g["graph"]["center"]["label"] == "§ 141.84" and g["issue"] is None
    assert get(team, A + "/item/issue/I3")["issue"]["issue_id"] == "I1"  # an id from before a rebuild
    assert get(team, A + "/issue-letters/I4")["letters"] == 4
    assert team.get(A + "/item/theme/T99", headers=ANA).status_code == 404
    assert team.get(A + "/issue-letters/I999", headers=ANA).status_code == 404
    assert team.get("/api/analysis/OLD", headers=ANA).status_code == 404


def test_the_rest_folds_into_more(team):
    g = get(team, A + "/item/type/utility", params={"cap": 3})["graph"]
    assert g["more"] is None and len(g["spokes"]) == 2


def test_placing_a_letter_and_taking_it_back(team):
    r = team.post(A + "/moves", json={"letter_id": "L8", "issue_id": "I6"}, headers=ANA).json()
    assert (r["coverage"]["outside"], r["coverage"]["manual"]) == (1, 1)
    u = get(team, A + "/unplaced")
    assert [x["letter_id"] for x in u["items"]] == ["L9"]
    assert (u["placed"][0]["label"], u["placed"][0]["by"]) == ("Translate notices into Spanish", "Ana")
    assert "L8" in {x["letter_id"] for x in get(team, A + "/issue-letters/I6")["items"]}
    # another team's view does not change
    team.post("/api/team", json={"name": "Other"}, headers=BEN)
    assert team.get(A, headers=BEN).json()["coverage"]["outside"] == 2
    team.post(A + "/moves", json={"letter_id": "L8"}, headers=ANA)
    assert get(team, A)["coverage"]["outside"] == 2
    assert len(analysis_api._M) == 2  # both steps are kept
    assert team.post(A + "/moves", json={"letter_id": "L8", "issue_id": "I999"}, headers=ANA).status_code == 404
    assert team.post(A + "/moves", json={"letter_id": "nope", "issue_id": "I6"}, headers=ANA).status_code == 404


def test_anyone_reads_the_public_version(client):
    p = client.get(R).json()
    assert p["rule"]["key"] == KEY and "coverage" not in p
    i = client.get(R + "/issues", params={"section": "141.84"}).json()
    assert i["total"] == 2 and "n_claims" not in i["items"][0]
    assert client.get(R + "/issues", params={"q": "spanish"}).json()["total"] == 1
    assert client.get("/api/raised/OLD").status_code == 404
    assert client.get(f"/api/rule/{KEY}").json()["rule"]["has"]["raised"] is True


def test_pages_are_served(client, tmp_path, monkeypatch):
    monkeypatch.setattr(analysis_api, "WEB", tmp_path)
    assert client.get(f"/rule/{KEY}/raised").status_code == 404
    (tmp_path / "analysis.html").write_text("<title>Oversight</title>")
    r = client.get(f"/rule/{KEY}/analysis/issue/I1")
    assert "Comment analysis" in r.text


def test_moves_are_added_to_postgres_never_updated(client, signed_in, monkeypatch):
    import teams

    monkeypatch.setattr(teams, "_team_of", lambda uid: {"id": "t1", "name": "Water", "role": "owner"})
    monkeypatch.setattr(db, "rules", list)
    r = client.post(A + "/moves", json={"letter_id": "L8", "issue_id": "I6"}, headers=AUTH)
    assert r.status_code == 200
    mine = [s for s in signed_in.sql if "analysis_moves" in s]
    assert mine[0].startswith("INSERT INTO analysis_moves")
    assert not any(s.startswith(("UPDATE", "DELETE")) for s in mine)


def test_letter_text_drops_headers_signatures_and_contacts():
    f = analysis_api.without_contacts
    got = f("From: Ida Cole <ida@x.org> Sent: Monday To: LCRI Subject: Pipes Please fix our pipes. "
            "Call 202-555-0101. Thanks Ida Cole 12 Elm Street Caution: This email originated from outside links.")  # fmt: skip
    assert got == "Pipes Please fix our pipes. Call [phone]."
    assert f("Who is responsible? Thank you! Ida Cole, P.E. COLE INC 12 Elm Street Reno, NV") == "Who is responsible?"
    assert f("Thank you") == "Thank you"
    assert f("") == ""
