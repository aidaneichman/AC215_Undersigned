"""Candidates for significant comments: ranked by what a claim may bring, confirmed by a person."""

from __future__ import annotations

import test_workspace_api as T

import candidates as C

bundle, storage, team = T.bundle, T.storage, T.team
get, put = T.get, T.put


def test_ranking_counts_a_campaign_once_and_leaves_out_claims_that_bring_nothing(bundle):
    r = C.ranked(T.D)
    assert (r["score"] > 0).all() and list(r["score"]) == sorted(r["score"], reverse=True)
    assert set(r["claim_id"]) == {"C1", "C3", "C4"}  # C5 is the same words from the same campaign


def test_a_person_confirms_or_dismisses_and_can_take_it_back(team):
    d = get(team, "/candidates")
    assert d["counts"] == {"open": 3, "confirmed": 0, "dismissed": 0} and [x["rank"] for x in d["items"]] == [1, 2, 3]
    one = d["items"][0]
    assert one["state"] is None and one["kinds"] and one["issue_id"] in (T.YEARS, T.LINES)
    put(team, f"/candidates/{one['id']}", who=T.BEN, state="confirmed")
    d = get(team, "/candidates?state=confirmed")
    assert [(x["id"], x["by"]) for x in d["items"]] == [(one["id"], "Ben")]
    assert get(team, "/candidates")["counts"] == {"open": 2, "confirmed": 1, "dismissed": 0}
    assert get(team, "/candidates", who=T.CY)["counts"]["open"] == 3  # another team
    put(team, f"/candidates/{one['id']}", state=None)
    assert get(team, "/candidates")["counts"]["open"] == 3


def test_filters_and_bad_input(team):
    assert [x["letter_id"] for x in get(team, "/candidates?kind=data")["items"]] == ["L3"]
    assert get(team, "/candidates?limit=1&offset=1")["items"][0]["rank"] == 2
    get(team, "/candidates?kind=nice", ok=400)
    get(team, "/candidates?state=maybe", ok=400)
    put(team, "/candidates/nope", ok=404, state="confirmed")
    put(team, f"/candidates/{get(team, '/candidates')['items'][0]['id']}", ok=400, state="significant")


def test_every_route_needs_a_member_of_a_team(team):
    for route in C.router.routes:
        path = route.path.replace("{key}", T.D).replace("{cid}", "x")
        for method in route.methods:
            assert team.request(method, path, json={}).status_code == 401
            assert team.request(method, path, json={}, headers=T.OUT).status_code == 403
