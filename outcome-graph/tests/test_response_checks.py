"""The checks on a staff response (response_checks.py), and the two readers they and the Copilot use:
the rule's paragraphs (rule_text.py) and the proposal's preamble (preamble.py)."""

from __future__ import annotations

import json

import pytest

import preamble
import response_checks as RC
import rule_text as R

A1, A2, A3, GONE = "EPA-HQ-OW-2022-0801-0731", "EPA-HQ-OW-2022-0801-1939", "EPA-HQ-OW-2022-0801-0300", "EPA-HQ-OW-2022-0801-9999"
LETTERS = {A1: "Dear EPA. Lower the level to 5 ppb, not 10. It's “safe” only at zero.", A2: "We need twenty years to replace every line.", A3: "Thank you."}
PARAS = (
    R.Para("141.80", "General", "unchanged", "The lead action level is 0.010 mg/L.", "The lead action level is 0.010 mg/L.", "(c)(1)", None),
    R.Para("141.84", "Lines", "modified", "Replace all lead lines within ten years.", "Replace all lead lines within 10 program years.", "(d)(4)",
           "Replace all lead lines within [-ten-] {+10 program+} years."),
    R.Para("141.84", "Lines", "removed", "A system with 10,000 service lines may take longer by replacing 10,000 lines annually.", None, "(d)(5)(v)(A)", None),
    R.Para("141.90", "Reporting", "removed", "The number of years needed to reach the deadline when it does so.", None, "(e)(13)(i)", None),
)  # fmt: skip


def facts(**kw) -> RC.Facts:
    return RC.Facts(**{"raises": {A1, A2}, "letters": set(LETTERS), "letter_text": LETTERS.get, "paras": PARAS, "final": True,
                       "sections": {"141.80": {"(c)", "(c)(1)"}, "141.84": {"(d)", "(d)(4)", "(d)(5)", "(d)(5)(v)(A)"}, "141.90": {"(e)(13)(i)"}, "142.16": set()}} | kw)  # fmt: skip


def row(key: str, body: str, **kw) -> dict:
    return next(r for r in RC.check(body, facts(**kw)) if r["key"] == key)


def test_a_sound_response_passes_every_check():
    body = (f"Commenters asked for a lower level. One wrote: “Lower the level to 5 ppb, not 10.” ({A1}) The EPA declines. "
            "The level stays at 0.010 mg/L (§ 141.80(c)(1)). The EPA revised § 141.84(d)(4) to say 10 program years.")  # fmt: skip
    rows = RC.check(body, facts())
    assert RC.failed(rows) == [] and [r["key"] for r in rows] == list(RC.LABELS)
    assert {r["key"]: r["n"] for r in rows} == {"complete": 1, "comments": 1, "quotes": 1, "sections": 2, "revisions": 1}


def test_no_text_and_staff_notes_are_not_complete():
    assert RC.failed(RC.check("  \n", facts())) == ["Finished text"]
    r = row("complete", "The EPA declines. [staff: the reason] More. [Staff: and\nthis]")
    assert [i["what"] for i in r["items"]] == ["[staff: the reason]", "[Staff: and this]"] and not r["ok"]


@pytest.mark.parametrize(("cid", "why"), [(GONE, "No letter on this rule"), (A3, "does not raise this issue")])
def test_a_cited_comment_must_exist_and_raise_the_issue(cid, why):
    r = row("comments", f"As one said ({cid}).")
    assert not r["ok"] and why in r["items"][0]["why"]


@pytest.mark.parametrize(("body", "ok"), [
    (f"“Lower the level to 5 ppb, not 10.” ({A1})", True),
    (f'"Lower the level to 5 ppb," ({A1})', True),  # the writer's own comma
    (f"“Dear EPA ... not 10” ({A1})", True),
    (f"“It’s “safe” only at zero” ({A1})", True),  # marks inside marks, curly for straight
    (f"“Lower the level to 4 ppb, not 10.” ({A1})", False),
    (f"“Lower the level to 5 ppb, not 10.” ({A2})", False),  # another letter's words
    ("“Lower the level to 5 ppb, not 10.”", False),  # no ID
    (f"“not 10 ... Lower the level” ({A1})", False),  # out of order
    ("“The lead action level is 0.010 mg/L” (§ 141.80(c)(1))", True),
    ("“The lead action level is 0.005 mg/L” (§ 141.80(c)(1))", False),
])  # fmt: skip
def test_quotes_match_word_for_word(body, ok):
    r = row("quotes", body)
    assert r["n"] == 1 and r["ok"] is ok, r


def test_short_terms_are_not_quotes_and_missing_letters_are_said():
    r = row("quotes", "The word “feasible” is used.")
    assert r["ok"] and r["n"] == 0 and "term" in r["note"]
    r = row("quotes", f"“Lower the level to 5 ppb” ({A1})", letter_text=lambda _: None)
    assert not r["ok"] and "could not be checked" in r["items"][0]["why"]


@pytest.mark.parametrize(("cite", "why"), [
    ("§ 141.84(d)(4)", None), ("40 CFR 141.84", None), ("§§ 141.80 and 141.84", None), ("section 142.16", None),
    ("§ 141.999", "There is no § 141.999"), ("§ 141.84(z)", "no paragraph (z)"), ("§ 300.5", "by hand"),
])  # fmt: skip
def test_cited_sections_exist(cite, why):
    r = row("sections", f"See {cite}.")
    assert r["n"] >= 1 and r["ok"] is (why is None)
    assert why is None or why in r["items"][0]["why"]


@pytest.mark.parametrize(("body", "ok"), [
    ("The EPA revised § 141.84(d)(4) to say 10 program years.", True),
    ("The EPA removed the option of replacing 10,000 lines annually (§ 141.84(d)(5)(v)(A)).", True),
    ("The EPA also removed the related reporting provision (§ 141.90(e)(13)(i)).", True),  # the paragraph it names is gone
    ("The EPA revised § 141.80(c)(1) to lower the action level.", False),  # that text never changed
    ("The EPA revised § 141.84(d)(4) to say 25 program years.", False),  # a number no changed paragraph has
    ("The EPA revised § 141.84(d)(4) to fund filters and bottled water in schools.", False),
    ("The EPA revised the final rule to lower the action level.", False),  # names no section
])  # fmt: skip
def test_a_stated_revision_is_in_the_rule_text(body, ok):
    r = row("revisions", body)
    assert r["n"] == 1 and r["ok"] is ok, r


@pytest.mark.parametrize("body", [
    "The EPA is clarifying what § 141.84(d)(4) requires and is making no change.", "The EPA did not revise § 141.84(d)(4).",
    "Commenters asked the EPA to change § 141.84(d)(4).", "The EPA declines.",
])  # fmt: skip
def test_what_is_not_a_claim_of_a_revision(body):
    r = row("revisions", body)
    assert r["ok"] and r["n"] == 0, r


def test_revisions_without_a_final_rule_or_without_its_text():
    body = "The EPA revised § 141.84(d)(4) to say 10 program years."
    assert row("revisions", body, final=False)["n"] == 0
    r = row("revisions", body, paras=())
    assert not r["ok"] and "could not be checked" in r["items"][0]["why"]


# ------------------------------------------------------------------ the rule's paragraphs
def test_paragraph_paths_follow_the_order_of_the_text():
    texts = ["(a) General.", "(1) One.", "(i) First.", "(ii) Second.", "(A) Deep.", "(2) Two.", "no marker", "(b) Additional needs. (1) All systems.", "(2) Next."]
    assert R.paths(texts) == ["(a)", "(a)(1)", "(a)(1)(i)", "(a)(1)(ii)", "(a)(1)(ii)(A)", "(a)(2)", None, "(b)", "(b)(2)"]


def test_known_paths_settle_a_letter_that_is_also_a_numeral():
    texts = ["(h) Eight.", "(1) One.", "(i) Nine."]
    assert R.paths(texts, {"(h)", "(h)(1)", "(i)"}) == ["(h)", "(h)(1)", "(i)"]
    assert R.paths(texts, {"(h)", "(h)(1)", "(h)(1)(i)"}) == ["(h)", "(h)(1)", "(h)(1)(i)"]


def test_the_cfr_list_has_the_rule_it_is_for():
    d = R.cfr()
    assert d["parts"] == {"141", "142"} and "(c)(1)" in d["sections"]["141.80"] and "(d)(4)" in d["sections"]["141.84"]
    assert R.Para("141.84", "", "removed", "old", None, "(b)", None).cite == "§ 141.84(b)"


# ------------------------------------------------------------------ the proposal's preamble
FILLER = "The agency considered many different approaches here and asks for views on each of them, including the cost to small communities and the time that states need."
TEXT = f"""[[Page 100]]

    The action level of ten parts per billion was chosen after the agency looked at treatment data. {FILLER}

[[Page 101]]

    Filters can be given to households while a system works on corrosion control. {FILLER}

List of Subjects in 40 CFR Part 141

    Filters again, in the regulatory text, which is not the preamble. {FILLER}
"""


def test_the_preamble_is_searched_by_words_and_keeps_its_page():
    p = preamble.Preamble("88 FR 1", "https://x", TEXT)
    assert len(p.chunks) == 2
    hit = p.search("give filters to every household", 1)
    assert hit[0].page == 101 and hit[0].text.startswith("Filters can be given")
    assert p.search("zebra crossing", 3) == []


def test_only_the_proposal_is_read_never_the_final_rule(tmp_path):
    for n, (kind, text) in enumerate([("Rule", TEXT * 3), ("Proposed Rule", TEXT), ("Proposed Rule", "A meeting notice.")]):
        (tmp_path / f"{n}.json").write_text(json.dumps({"type": kind, "citation": f"88 FR {n}", "html_url": "u"}))
        (tmp_path / f"{n}.txt").write_text(text)
    assert preamble._load(str(tmp_path)).cite == "88 FR 1"
