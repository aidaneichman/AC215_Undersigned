"""People who commented are never named by the app or in the demo bundles (CONTRIBUTING.md)."""

import json

import pandas as pd

import privacy
import store
from build import stakeholder


def _org(i, label, kind):
    return {"id": f"org:{i}", "kind": "org", "label": label, "stakeholder": kind}


def test_people_are_relabeled_and_organizations_are_not():
    nodes = [_org(3, "Pat Example", "individual"), _org(4, "Jo Chambers", "trade"),
             _org(5, "Example Water Association", "trade"), {"id": "ask:1", "kind": "ask", "label": "Pat Example"}]  # fmt: skip
    renamed = privacy.hide_people(nodes)
    assert [n["label"] for n in nodes[:3]] == [
        "Individual commenter 3",
        "Individual commenter 4",
        "Example Water Association",
    ]
    assert nodes[1]["stakeholder"] == "individual"
    assert renamed == {
        "Pat Example": "Individual commenter 3",
        "Jo Chambers": "Individual commenter 4",
    }
    assert privacy.hide_people(nodes) == {}, "a second pass changes nothing"


def test_a_surname_is_not_a_chamber_of_commerce():
    assert stakeholder("Jo Chambers") == "individual"
    assert stakeholder("Example Chamber of Commerce") == "trade"
    assert stakeholder("Individual commenter 12") == "individual"


def test_organizations_that_look_like_names_keep_their_names():
    nodes = [_org(1, "Ecology Center", "individual"), _org(2, "Defend Our Health", "individual")]
    assert privacy.hide_people(nodes) == {}
    assert [(n["label"], n["stakeholder"]) for n in nodes] == [
        ("Ecology Center", "advocacy"),
        ("Defend Our Health", "advocacy"),
    ]
    assert stakeholder("RTI International") == "academic"


def test_people_the_classifier_could_not_place():
    for label in ["pat example", "Pat example", "Pat (no surname provided)", "P. (surname not provided)", "Pat Q. example",
                  "Pat and Jo Example", "Pat Q. and Jo Example", "Pat Example and Jo Sample", "Pat Example - resident"]:  # fmt: skip
        assert stakeholder(label) == "individual", label
    for label in ["Heal the Bay", "Save the Dunes", "First Focus on Children", "Tighe and Bond", "McKim & Creed", "LifeStraw",
                  "Rio Grande Waterkeeper and WildEarth Guardians"]:  # fmt: skip
        assert stakeholder(label) == "other", label


def test_masks_keep_length_and_meaning():
    t = "Replace all lead pipes by 2037. Write to pat@example.org or 555-010-1234, 12 Example Street."
    out = privacy.mask_text(t)
    assert len(out) == len(t) and out.startswith("Replace all lead pipes by 2037.")
    assert "pat" not in out and "1234" not in out and "Example Street" not in out
    rx = privacy.names_pattern(["Pat Example", "Al"])
    assert privacy.mask_text("As Pat Example said, also all.", rx).endswith("said, also all.")
    signed = "Ban PVC pipes.\nSincerely,\nPat Example\nSometown"
    assert privacy.mask_text(signed, sign_off=True).startswith("Ban PVC pipes.\nSincerely,\n")
    assert "Sometown" not in privacy.mask_text(signed, sign_off=True)
    assert privacy.mask_text(None) is None


def test_the_store_serves_no_names(tmp_path):
    out, resp = tmp_path / "outcomes/D-1", tmp_path / "responses/D-1"
    out.mkdir(parents=True)
    resp.mkdir(parents=True)
    g = {
        "stats": {},
        "edges": [],
        "nodes": [
            _org(1, "Pat Example", "individual"),
            _org(2, "Example Water Association", "trade"),
        ],
    }
    (out / "graph.json").write_text(json.dumps(g))
    (out / "details.json").write_text("{}")
    pd.DataFrame({"entry_id": ["1", "2"], "organization": ["Pat Example ", "Example Water Association"], "code": ["1", "1"],
                  "excerpt": ["a", "b"], "response": ["", ""], "record_id": ["", ""]}).to_parquet(resp / "entries.parquet")  # fmt: skip
    s = store.Store("D-1", tmp_path)
    assert b"Pat Example" not in s.graph_json
    assert list(s.entries.organization) == ["Individual commenter 1", "Example Water Association"]
    assert s.org_by_name["Individual commenter 1"] == "org:1"
