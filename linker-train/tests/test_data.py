"""The frozen linking set: masking, query text, rule windows, and the by-comment split."""

import json

from linker import data as D


def test_clean_drops_mask_tokens_and_collapses_whitespace():
    assert D.clean("Under [CITATION] the  [NUM]-year\n deadline") == "Under the -year deadline"
    assert D.clean("[PART] [HEADING] [PARA]") == ""


def test_query_text_has_the_serving_prefix_and_a_word_cap():
    long = " ".join(f"w{i}" for i in range(D.QUERY_MAX_WORDS + 50))
    q = D.query_text({"masked": long})
    assert q.startswith(D.QUERY_PREFIX)
    assert len(q[len(D.QUERY_PREFIX) :].split()) == D.QUERY_MAX_WORDS


def test_split_by_comment_never_puts_one_letter_on_both_sides():
    passages = [{"comment": f"c{i % 5}", "i": i} for i in range(20)]
    train, held = D.split_by_comment(passages, share=0.4, seed=1)
    assert len(train) + len(held) == 20
    assert {p["comment"] for p in train}.isdisjoint({p["comment"] for p in held})
    assert len({p["comment"] for p in held}) == 2
    # the same seed gives the same split
    assert D.split_by_comment(passages, share=0.4, seed=1) == (train, held)


def test_split_holds_out_at_least_one_comment():
    passages = [{"comment": "a"}, {"comment": "b"}]
    train, held = D.split_by_comment(passages, share=0.01, seed=0)
    assert len(held) == 1 and len(train) == 1


def test_scored_keeps_multi_section_rules_with_a_known_label():
    class R:
        def __init__(self, s):
            self.sections = s

    rules = {"LCRI": R({"141.84", "141.85"}), "WOTUS": R({"328.3"})}
    passages = [
        {"docket": "LCRI", "section": "141.84"},
        {"docket": "LCRI", "section": "999"},  # label not in the rule
        {"docket": "LCRI"},  # no label
        {"docket": "WOTUS", "section": "328.3"},  # single-section rule
    ]
    assert D.scored(passages, rules) == [passages[0]]


def test_windows_keep_short_chunks_whole_and_slide_over_long_ones():
    short = {"section": "141.84", "id": "c1", "heading": "Replacement", "text": "ten words " * 5}
    long = {
        "section": "141.85",
        "id": "c2",
        "heading": "Notice",
        "text": " ".join(f"w{i}" for i in range(500)),
    }
    ws = D.windows({"chunks": [short, long]})
    assert ws[0].section == "141.84" and ws[0].chunk_id == "c1"
    assert ws[0].text.startswith("Replacement. ten words")
    # 500 words, 220-word windows every 180 words: starts at 0, 180, 360
    long_ws = [w for w in ws if w.chunk_id == "c2"]
    assert len(long_ws) == 3
    assert all(w.text.startswith("Notice. ") for w in long_ws)
    assert len(long_ws[0].text.split()) == 1 + D.WINDOW_WORDS
    assert long_ws[1].text.split()[1] == "w180"


def _write_rule(root, docket, chunks, sections):
    (root / "rules").mkdir(exist_ok=True)
    (root / "rules" / f"{docket}.json").write_text(json.dumps({"chunks": chunks, "sections": sections}))


def test_load_rule_orders_sections_by_first_appearance_and_keeps_headings(tmp_path):
    _write_rule(
        tmp_path,
        "LCRI",
        [
            {"section": "141.85", "id": "a", "heading": "Notice", "text": "x"},
            {"section": "141.84", "id": "b", "heading": "Replacement", "text": "y"},
            {"section": "141.85", "id": "c", "heading": "Notice", "text": "z"},
        ],
        [{"section": "141.84", "heading": "Replacement"}, {"section": "141.85", "heading": "Notice"}],
    )
    rule = D.load_rule(tmp_path, "LCRI")
    assert rule.sections == ["141.85", "141.84"]
    assert rule.headings == {"141.84": "Replacement", "141.85": "Notice"}
    assert rule.window_section == [0, 1, 0]


def test_load_rule_keeps_only_the_one_section_of_a_single_section_rule(tmp_path):
    docket = next(iter(D.SINGLE_SECTION))
    keep = D.SINGLE_SECTION[docket]
    _write_rule(
        tmp_path,
        docket,
        [
            {"section": keep, "id": "a", "heading": "H", "text": "x"},
            {"section": "other", "id": "b", "heading": "H", "text": "y"},
        ],
        [{"section": keep, "heading": "H"}],
    )
    rule = D.load_rule(tmp_path, docket)
    assert rule.sections == [keep]
    assert len(rule.windows) == 1


def test_load_reads_the_splits_and_every_docket_they_mention(tmp_path):
    for name, rows in {
        "train": [{"docket": "LCRI", "comment": "c1"}],
        "test": [{"docket": "ED", "comment": "c2"}],
        "uncited": [{"docket": "LCRI", "comment": "c3"}],
    }.items():
        (tmp_path / f"{name}.json").write_text(json.dumps(rows))
    _write_rule(
        tmp_path, "LCRI", [{"section": s, "id": s, "heading": "", "text": "t"} for s in ("1", "2")], []
    )
    _write_rule(tmp_path, "ED", [{"section": "9", "id": "9", "heading": "", "text": "t"}], [])
    ls = D.load(str(tmp_path))
    assert sorted(ls.rules) == ["ED", "LCRI"]
    assert ls.multi_section_dockets == ["LCRI"]
    assert len(ls.train) == len(ls.test) == len(ls.uncited) == 1
