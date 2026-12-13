import json

from linker.zeroshot import MISS, Cache, Reply, Run, mrr_at, parse_answer, ranks_for, user_prompt

REFS = ["1.1", "1.2", "1.3", "1.4", "1.5", "1.6"]


def test_a_good_answer_passes():
    got, bad = parse_answer('{"p1": ["1.2", "1.1", "1.3", "1.4", "1.5"]}', ["p1"], {"p1": REFS})
    assert got == {"p1": ["1.2", "1.1", "1.3", "1.4", "1.5"]} and bad == {}


def test_section_signs_and_prose_around_the_json_are_tolerated():
    text = 'Here you go:\n{"p1": ["§ 1.2", "1.1", "1.3", "1.4", "1.5"]}\nDone.'
    got, bad = parse_answer(text, ["p1"], {"p1": REFS})
    assert got["p1"][0] == "1.2" and bad == {}


def test_an_unknown_section_is_flagged_and_dropped():
    got, bad = parse_answer('{"p1": ["9.9", "1.1", "1.2", "1.3", "1.4"]}', ["p1"], {"p1": REFS})
    assert bad == {"p1": "not_a_candidate"} and got["p1"] == ["1.1", "1.2", "1.3", "1.4"]


def test_duplicates_missing_and_garbage():
    got, bad = parse_answer(
        '{"p1": ["1.1", "1.1", "1.2", "1.3", "1.4"]}', ["p1", "p2"], {"p1": REFS, "p2": REFS}
    )
    assert bad == {"p1": "duplicate", "p2": "missing"}
    _, bad = parse_answer("no json here", ["p1"], {"p1": REFS})
    assert bad == {"p1": "unparseable"}


def test_rerank_only_allows_the_passages_own_list():
    _, bad = parse_answer('{"p1": ["1.6", "1.1", "1.2", "1.3", "1.4"]}', ["p1"], {"p1": REFS[:5]})
    assert bad == {"p1": "not_a_candidate"}


def test_ranks_and_mrr():
    test = [{"qid": "a", "section": "1.3"}, {"qid": "b", "section": "1.6"}]
    answers = {"a": ["1.1", "1.2", "1.3", "1.4", "1.5"], "b": ["1.1", "1.2", "1.3", "1.4", "1.5"]}
    assert ranks_for(test, answers) == [3, MISS]
    tail = {"a": REFS, "b": REFS}  # the linker's list fills in after the model's five
    assert ranks_for(test, answers, tail) == [3, 6]
    assert mrr_at([1, 2, MISS], 5) == round((1 + 0.5) / 3, 4)


def test_prompt_never_carries_ids_labels_or_the_allowed_list_unless_asked():
    items = [("p1", "the passage text", REFS)]
    assert "1.1" not in user_prompt(items, show_allowed=False)
    assert "1.1, 1.2" in user_prompt(items, show_allowed=True)


class FakeModel:
    """Answers the first five allowed refs; the first time, gets passage p2 wrong."""

    def __init__(self):
        self.calls = 0

    def __call__(self, system, user):
        self.calls += 1
        ids = [s.split('"')[0] for s in user.split('<passage id="')[1:]]
        ans = {i: REFS[:5] for i in ids}
        if self.calls == 1 and "p2" in ans:
            ans["p2"] = ["nope"]
        return Reply(json.dumps(ans), 0.5, 1.0, {}, "fake")


def test_one_reask_for_bad_passages_and_cache_makes_rerun_free(tmp_path):
    items = [("qa", "text a", REFS), ("qb", "text b", REFS)]
    model = FakeModel()
    run = Run(model, Cache(tmp_path), model="fake")
    answers, problems = run.batch("full", "D", "system", items)
    assert problems == {} and answers["qb"] == REFS[:5]
    assert model.calls == 2 and run.spent == 1.0
    assert [e["passages"] for e in run.ledger] == [2, 1]  # the re-ask carries only the bad one

    again = Run(model, Cache(tmp_path), model="fake")
    again.batch("full", "D", "system", items)
    assert model.calls == 2 and again.spent == 0.0


def test_budget_stops_new_calls(tmp_path):
    run = Run(FakeModel(), Cache(tmp_path), model="fake", budget=0.0)
    answers, problems = run.batch("full", "D", "system", [("qa", "text a", REFS)])
    assert run.stopped and answers == {} and problems == {"qa": "not_asked"}
