"""The analysis bundle: who sent each letter, counting backers, themes, icons, coverage and the
capped graph. Built by the real builder from tests/fakegraph.py."""

from __future__ import annotations

import json

import fakedata
import fakegraph
import numpy as np
import pandas as pd
import pytest

import analysis
import analysis_build as ab
import config

D = fakegraph.DOCKET


@pytest.fixture(scope="module")
def bundle(tmp_path_factory):
    out = config.DATA_ROOT / "analysis" / D
    m = fakegraph.build_bundle(
        tmp_path_factory.mktemp("graph"), out, config.DATA_ROOT / "outcomes" / fakedata.MAIN
    )
    yield m
    import shutil

    shutil.rmtree(out.parent)


# ------------------------------------------------------------------ who sent it
@pytest.mark.parametrize(("title", "org", "kind"), [
    ("Comment submitted by Trenton Water Works", "Trenton Water Works", "utility"),
    ("Comment submitted by Navajo Nation EPA", "Navajo Nation EPA", "tribe"),
    ("Comment submitted by Ida Cole", "Ida Cole", "individual"),
    ("Comment submitted by ida cole", "ida cole", "individual"),
    ("Comment submitted by Bill and Ida Cole", "Bill and Ida Cole", "individual"),
    ("Comment submitted by Laura (no surname provided)", "Laura (no surname provided)", "individual"),
    ("Comment submitted by Clarksburg Water Board", "Clarksburg Water Board", "utility"),
    ("Comment submitted by Ecology Center", "Ecology Center", "advocacy"),
    ("Comment submitted by Heal the Bay", "Heal the Bay", "other"),
    ("Anonymous public comment", "", "unknown"),
    ("Mass Comment Campaign sponsoring organization unknown. (web)", "", "unknown"),
    ("Mass Comment Campaign sponsored by Clean Water Action (email)", "Clean Water Action", "advocacy"),
])  # fmt: skip
def test_commenter_from_title(title, org, kind):
    got = analysis.organization_from_title(title)
    assert got == org
    assert analysis.commenter_type(got) == kind


def test_people_are_never_named(bundle):
    names = {o["name"] for o in analysis.organizations(D)}
    assert names == {
        "Denver Water",
        "Unleaded Kids",
        "Texas Commission on Environmental Quality (TCEQ)",
    }
    raw = pd.read_parquet(analysis.bundle_dir(D) / "letters.parquet")
    assert "Jane Smith" not in raw.to_csv()


# ------------------------------------------------------------------ counting
def test_backers_count_a_campaign_once_and_split_sides(bundle):
    by = {i["issue_id"]: i for i in analysis.issues(D)["items"]}
    assert (by["I1"]["backers"], by["I1"]["opponents"]) == (2, 1)
    # two campaign copies and Denver Water: two independent backers, four letters with copies
    assert (by["I4"]["backers"], by["I4"]["n_letters"], by["I4"]["n_letters_incl_copies"]) == (
        2,
        3,
        4,
    )


def test_label_comes_from_the_majority_side():
    claims = pd.DataFrame({
        "claim_id": ["a", "b", "c"], "letter_id": ["1", "2", "3"], "campaign_id": [None] * 3,
        "issue_id": ["I"] * 3, "ask": ["yes", "yes", "no"], "quote": ["q"] * 3, "stance": ["support", "support", "oppose"],
        "evidence_type": [[], [], None],
    })  # fmt: skip
    pairs = pd.DataFrame(
        {
            "claim_a": ["a", "a"],
            "claim_b": ["b", "c"],
            "verdict": ["same_ask", "same_issue_opposite_side"],
        }
    )
    claims["side"] = claims["claim_id"].map(ab.sides(claims, pairs))
    assert claims["side"].tolist() == ["for", "for", "against"]
    issues = pd.DataFrame([{"issue_id": "I", "section_ref": "s", "label": "no", "label_claim_id": "c",
                            "n_letters_incl_copies": 3, "significant": False}])  # fmt: skip
    t, _ = ab.issue_table(issues, claims, np.eye(3, dtype=np.float32))
    assert t.iloc[0]["label"] == "Yes"


def test_no_pairs_yet_means_everyone_is_for():
    claims = pd.DataFrame(
        {"claim_id": ["a"], "letter_id": ["1"], "campaign_id": [None], "issue_id": ["I"]}
    )
    assert ab.sides(claims, pd.DataFrame()) == {"a": "for"}


# ------------------------------------------------------------------ themes and icons
def test_theme_count_is_sensible():
    assert [ab.theme_count(n) for n in (1, 5, 100, 6400, 18230)] == [1, 5, 8, 20, 30]


def test_kmeans_separates_and_repeats():
    rng = np.random.default_rng(1)
    v = ab.unit(np.vstack([rng.normal(c, 0.05, (20, 3)) for c in np.eye(3)]))
    a = ab.kmeans(v, np.ones(60), 3)
    assert len({tuple(a[i : i + 20]) for i in (0, 20, 40)}) == 3
    assert all(len(set(a[i : i + 20])) == 1 for i in (0, 20, 40))
    assert (a == ab.kmeans(v, np.ones(60), 3)).all()


def test_names_are_cached_distinct_and_survive_a_failed_call():
    samples = {0: ["fund private lines"], 1: ["translate notices"]}
    cache: dict = {}
    reply = ({"names": {"0": ["Cost", "Coins"], "1": ["Cost", "globe"]}}, 0.1)
    names, objects, usd, how = ab.name_themes(samples, cache, lambda p: reply)
    assert (names, usd, how) == ({0: "Cost", 1: "Cost (2)"}, 0.1, "model")
    assert objects == {0: "coins", 1: "globe"}

    def boom(prompt):
        raise RuntimeError("offline")

    assert ab.name_themes(samples, cache, boom)[3] == "cache"
    words, _, usd, how = ab.name_themes(samples, {}, boom)
    assert (words[1], usd, how) == ("Translate notices", 0.0, "words")


def test_icons_read_the_cache_first_and_fall_back_below_the_threshold():
    tags = {"languages": ["translate"], "rocket": ["space"]}
    cache = {"old theme": ["pin", 0.9]}
    names = {0: "Old  theme!", 1: "Notices", 2: "Lead"}
    got = ab.match_icons(names, {1: "translate", 2: "pipe"}, tags, fakegraph.embed, cache)
    assert got[0] == ("pin", 0.9)
    assert got[1][0] == "languages"
    assert got[2][0] == ab.GENERIC_ICON
    assert cache["lead"][0] == ab.GENERIC_ICON


def test_asks_are_matched_by_meaning_not_wording():
    iss = pd.DataFrame(
        {"label": ["a b c", "a b d", "x y z"], "section_ref": ["s"] * 3, "independent": [3, 2, 1]}
    )
    asks = pd.DataFrame({"ask_id": ["p", "q"], "label": ["a b c d", "x y z"]})
    idx, score = ab.nearest_asks(
        fakegraph.embed(iss["label"].tolist()), fakegraph.embed(asks["label"].tolist())
    )
    cache: dict = {}

    def model(prompt, model="sonnet"):
        if model == ab.CONFIRM_MODEL:
            assert "PAIR 1 (opposite)" in prompt
            return {"answers": {"1": "yes"}}, 0.3
        return {"answers": {"1": [1, "opposite"], "2": [0, "none"]}}, 0.2

    ids, how, _, usd = ab.check_asks(iss, asks, idx, score, cache, model, 1.0, max_issues=2)
    # the first is the reverse request, the second is dropped, the third was never read
    assert (ids, how, usd) == (["p", None, "q"], ["opposite", None, "unchecked"], 0.5)
    again = ab.check_asks(iss, asks, idx, score, cache, None, 1.0, max_issues=2)
    assert again[0] == ids and again[3] == 0.0


@pytest.mark.parametrize(("second", "want"), [("no", (None, None)), ("?", ("p", "unchecked"))])
def test_a_match_counts_only_when_the_second_model_agrees(second, want):
    iss = pd.DataFrame({"label": ["a b c"], "section_ref": ["s"], "independent": [3]})
    asks = pd.DataFrame({"ask_id": ["p"], "label": ["a b c d"], "quote": [None]})
    idx, score = ab.nearest_asks(fakegraph.embed(["a b c"]), fakegraph.embed(["a b c d"]))
    model = lambda p, model="sonnet": (
        {"answers": {"1": second if model == ab.CONFIRM_MODEL else [1, "same"]}},
        0.1,
    )
    ids, how, _, _ = ab.check_asks(iss, asks, idx, score, {}, model, 1.0)
    assert (ids[0], how[0]) == want


def test_the_spend_cap_stops_the_ask_checks():
    iss = pd.DataFrame({"label": ["a b", "a c"], "section_ref": ["s"] * 2, "independent": [1, 1]})
    asks = pd.DataFrame({"ask_id": ["p"], "label": ["a b c"]})
    idx, score = ab.nearest_asks(fakegraph.embed(["a b", "a c"]), fakegraph.embed(["a b c"]))
    calls = []
    ab.check_asks(
        iss,
        asks,
        idx,
        score,
        {},
        lambda *a: (calls.append(1), ({"answers": {}}, 5.0))[1],
        1.0,
        batch=1,
    )
    assert len(calls) == 1


def test_theme_grid_has_svgs_and_no_licence_comment(bundle):
    ts = analysis.themes(D)
    assert len(ts) == bundle["counts"]["themes"] == 3
    assert all(t["svg"].startswith("<svg") and "class=" not in t["svg"] for t in ts)
    assert (analysis.bundle_dir(D) / "ICONS_LICENSE.txt").exists()


def test_vectors_are_cached_between_builds(tmp_path):
    calls = []
    f = lambda t: (calls.append(len(t)), fakegraph.embed(t))[1]
    for _ in range(2):
        c = ab.VecCache(tmp_path / "v.npz", f)
        assert c(["a", "b", "a"]).shape == (3, 384)
        c.save()
    assert calls == [2]


def test_issue_ids_outlive_a_rebuild(bundle):
    # C3 was an issue of its own before judging; its saved id now finds the issue that absorbed it
    assert analysis.resolve_issue(D, "I3") == "I1"
    assert analysis.issue(D, "I3")["issue_id"] == "I1"
    assert analysis.resolve_issue(D, "I999") is None


# ------------------------------------------------------------------ views
def test_five_views(bundle):
    assert [s["label"] for s in analysis.sections(D)] == ["§ 141.84", "§ 141.85"]
    assert analysis.sections(D, q="replacement")[0]["title"] == "Replacement"
    assert analysis.organizations(D, q="denver")[0]["n_issues"] == 2
    types = {t["type"]: t for t in analysis.commenter_types(D)}
    assert types["individual"]["n_letters"] == 4
    assert types["state"]["n_issues"] == 1
    assert types["tribe"]["n_letters"] == 0
    o = analysis.overview(D)
    assert o["counts"]["claims"] == 7 and o["pairs_judged"] == 5


def test_issue_filters(bundle):
    ids = lambda **k: [i["issue_id"] for i in analysis.issues(D, **k)["items"]]
    assert ids(section=fakegraph.S85) == ["I6"]
    assert ids(org="unleaded-kids") == ["I1"]
    assert set(ids(ctype="utility")) == {"I1", "I4"}
    assert ids(q="SPANISH") == ["I6"]
    assert "I6" not in ids(significant=True)
    assert ids(org="nobody") == []
    assert analysis.issues(D, limit=1, offset=1)["total"] == 3


def test_issue_page_has_sides_quotes_and_the_agency_ask(bundle):
    x = analysis.issue(D, "I1")
    assert x["ask"]["verdict"] == "declined"
    assert {(o["name"], o["side"]) for o in x["organizations"]} == {
        ("Denver Water", "for"),
        ("Unleaded Kids", "against"),
    }
    assert x["by_type"]["against"] == {"advocacy": 1}
    assert analysis.issue(D, "I4")["campaigns"] == [{"campaign_id": "K1", "copies": 3}]
    assert analysis.issue(D, "I6")["ask"] is None
    assert len(analysis.claims_for_issue(D, "I1")) == 3
    with pytest.raises(KeyError):
        analysis.issue(D, "nope")


def test_letters_fold_campaign_copies(bundle):
    x = analysis.letters_for_issue(D, "I4")
    assert (x["letters"], x["independent"]) == (4, 2)
    assert analysis.letter(D, "L6")["issues"] == ["I4"]


# ------------------------------------------------------------------ coverage
def test_coverage_and_manual_moves(bundle):
    c = analysis.coverage(D)
    assert (c["letters"], c["in_issue"], c["no_specific_issue"], c["unread"]) == (9, 7, 1, 1)
    assert c["via_campaign"] == 1
    assert [x["letter_id"] for x in analysis.unplaced_letters(D)["items"]] == ["L8", "L9"]
    moved = analysis.coverage(D, {"L8": "I6"})
    assert (moved["in_issue"], moved["manual"]) == (8, 1)
    assert "L8" in {
        x["letter_id"] for x in analysis.letters_for_issue(D, "I6", {"L8": "I6"})["items"]
    }
    # placing one campaign copy places the whole campaign
    assert analysis.letters_for_issue(D, "I6", {"L6": "I6"})["letters"] == 4


def test_a_move_to_an_issue_that_a_rebuild_removed_is_ignored(bundle):
    assert analysis.coverage(D, {"L8": "I999"})["in_issue"] == 7


# ------------------------------------------------------------------ graph
def test_every_kind_opens_a_graph_of_groups_never_letters(bundle):
    t = analysis.themes(D)[0]["theme_id"]
    for kind, i in (("section", fakegraph.S84), ("theme", t), ("organization", "denver-water"),
                    ("type", "utility"), ("issue", "I1")):  # fmt: skip
        g = analysis.item_neighbourhood(D, kind, i)
        assert g["center"]["kind"] == kind and g["spokes"]
        assert "letter" not in json.dumps([n["kind"] for n in g["spokes"]])
    for kind, i in (
        ("section", "x"),
        ("theme", "x"),
        ("organization", "x"),
        ("type", "x"),
        ("issue", "x"),
        ("y", "x"),
    ):
        with pytest.raises(KeyError):
            analysis.item_neighbourhood(D, kind, i)


def test_fold_keeps_the_most_backed_and_counts_the_rest():
    nodes = [{"kind": "issue", "id": str(i), "label": str(i), "weight": i} for i in range(20)]
    shown, more = analysis._fold(nodes, 6)
    assert [n["weight"] for n in shown] == [19, 18, 17, 16, 15]
    assert more["n"] == 15 and len(shown) + more["n"] == 20


def test_issue_graph_adds_model_linked_sections(bundle):
    """I1 is filed under 141.84. The linker also tied one of its passages to 141.85."""
    import shutil

    import section_links as ML

    root = config.DATA_ROOT
    cite, model = root / "passages" / D, root / "model_links" / D
    cite.mkdir(parents=True, exist_ok=True)
    model.mkdir(parents=True, exist_ok=True)
    try:
        pd.DataFrame({
            "passage_id": ["L1:p000"], "letter_id": ["L1"], "docket_id": D,
            "section_ref": [fakegraph.S84], "citation_raw": ["141.84"], "source": "citation",
        }).to_parquet(cite / "links.parquet")  # fmt: skip
        pd.DataFrame({"passage_id": ["L1:p000"], "letter_id": ["L1"], "text": ["x"]}).to_parquet(
            cite / "passages.parquet")
        (cite / "summary.json").write_text(json.dumps({"letters_read": 1, "passages": 1}))
        pd.DataFrame(
            [("L1:p000", "L1", fakegraph.S84, 1, 0.70, 0.0, True, False),
             ("L1:p000", "L1", fakegraph.S85, 2, 0.68, 0.02, False, False)],
            columns=["passage_id", "letter_id", "section_ref", "rank", "score", "gap", "primary", "close_call"],
        ).to_parquet(model / "links.parquet")  # fmt: skip
        (model / "summary.json").write_text(json.dumps({"model": {"run": "test"}, "margin": 0.03, "floor": 0.5,
                                                        "held_out": {}}))  # fmt: skip
        for f in (ML.links, ML.summary, ML.section_counts, ML._text):
            f.cache_clear()

        g = analysis.item_neighbourhood(D, "issue", "I1")
        home = [n for n in g["spokes"] if n["kind"] == "section" and n["id"] == fakegraph.S84]
        linked = [n for n in g["spokes"] if n["kind"] == "section" and n.get("how") == "model"]
        assert len(home) == 1 and "how" not in home[0]
        assert len(linked) == 1
        assert linked[0]["id"] == fakegraph.S85 and linked[0]["label"] == "§ 141.85"
        assert linked[0]["score"] == 0.68 and linked[0]["passages"] == 1 and linked[0]["weight"] == 1

        (model / "links.parquet").unlink()
        for f in (ML.links, ML.summary, ML.section_counts, ML._text):
            f.cache_clear()
        plain = analysis.item_neighbourhood(D, "issue", "I1")
        assert [n for n in plain["spokes"] if n.get("how") == "model"] == []
    finally:
        shutil.rmtree(cite, ignore_errors=True)
        shutil.rmtree(model, ignore_errors=True)
        for f in (ML.links, ML.summary, ML.section_counts, ML._text):
            f.cache_clear()


# ------------------------------------------------------------------ public version
def test_public_view_has_no_staff_or_personal_data(bundle):
    p = analysis.public_view(D)
    items = analysis.public_issues(D, section=fakegraph.S84)
    assert p["counts"]["letters"] == 9 and items["total"] == 2
    text = json.dumps([p, items], default=str)
    for private in ("letter_id", "quote", "assignee", "moves", "Jane", "Ann Lee"):
        assert private not in text


def test_public_answers_need_a_checked_match(bundle):
    # no model ran for this bundle, so the nearest ask is unchecked and stays off the public page
    assert analysis.issue(D, "I1")["ask"]["match"] == "unchecked"
    assert all(i["answer"] is None for i in analysis.public_issues(D)["items"])
    x = {**analysis.issues(D)["items"][0], "ask": {"label": "x", "match": "same"}}
    assert analysis._public_issue(x)["answer"]["label"] == "x"


def test_a_surname_is_not_a_chamber_of_commerce():
    assert analysis.commenter_type("Ida Chambers") == "individual"
    assert analysis.commenter_type("Ida B. Chambers") == "individual"
    assert analysis.commenter_type("Reno Chamber of Commerce") == "trade"
