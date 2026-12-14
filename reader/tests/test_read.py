import json

import pytest

from reader.backends import FakeBackend, Reply, make_backend
from reader.checks import check_answer, quote_ok
from reader.read import Candidate, ReaderConfig, decide, read

SECTIONS = {
    "141.84": "Each system must replace every lead service line within ten years of the deadline.",
    "141.81": "Systems must install corrosion control treatment after a lead level exceedance.",
    "141.85": "Systems must deliver public education materials to every customer served.",
    "141.86": "Systems must collect first-draw tap samples at sites served by lead service lines.",
    "141.90": "Systems must report sampling results to the state within ten days.",
}
CANDS = [
    Candidate(ref, f"Heading {ref}", text, i) for i, (ref, text) in enumerate(SECTIONS.items(), 1)
]
PASSAGE = "Ten years is far too short to replace every lead line in a city our size."


def scripted(small: dict, large: dict | None = None) -> FakeBackend:
    def answer(model: str, user: str) -> dict:
        if "haiku" in model:
            return small
        assert large is not None, "the large reader should not have been called"
        return large

    return FakeBackend(answer, tokens=(2000, 100))


def ans(section, confidence="high", quote=""):
    return {"section": section, "confidence": confidence, "quote": quote}


def test_confident_small_reader_settles_it():
    fake = scripted(ans("141.81"))
    d = read(PASSAGE, CANDS, fake)
    assert (d.section, d.decided_by, d.needs_human) == ("141.81", "reader_small", False)
    assert d.ranking[:3] == ["141.81", "141.84", "141.85"]
    assert len(fake.calls) == 1


def test_small_reader_sees_top_three_large_sees_top_five():
    fake = scripted(ans("unsure", "low"), ans("141.84"))
    read(PASSAGE, CANDS, fake)
    (_, small_prompt), (_, large_prompt) = fake.calls
    assert small_prompt.count("<candidate ") == 3 and large_prompt.count("<candidate ") == 5


@pytest.mark.parametrize("small", [ans("unsure", "low"), ans("141.84", "low")])
def test_unsure_or_low_confidence_goes_to_large_reader(small):
    d = read(PASSAGE, CANDS, scripted(small, ans("141.81", "medium")))
    assert (d.section, d.decided_by) == ("141.81", "reader_large")
    assert [s.level for s in d.steps] == ["reader_small", "reader_large"]


def test_low_confidence_kept_when_escalation_off():
    config = ReaderConfig(escalate_low_confidence=False)
    d = read(PASSAGE, CANDS, scripted(ans("141.84", "low")), config)
    assert d.decided_by == "reader_small"


def test_both_unsure_goes_to_human_with_linker_answer():
    d = read(PASSAGE, CANDS, scripted(ans("unsure", "low"), ans("unsure", "low")))
    assert d.needs_human and d.decided_by == "human"
    assert (d.human_reason, d.section, d.provisional_from) == ("readers_unsure", "141.84", "linker")


def test_large_reader_far_from_linker_goes_to_human():
    # 141.86 is the linker's 4th: three ranks from its first, more than the allowed one.
    d = read(PASSAGE, CANDS, scripted(ans("unsure", "low"), ans("141.86")))
    assert d.needs_human and d.human_reason == "large_reader_far_from_linker"
    assert (d.section, d.provisional_from) == ("141.86", "reader_large")


def test_large_reader_one_rank_away_is_final():
    d = read(PASSAGE, CANDS, scripted(ans("unsure", "low"), ans("141.81")))
    assert (d.decided_by, d.needs_human) == ("reader_large", False)


def test_section_outside_the_candidates_is_rejected():
    # 141.90 is 5th, so the small reader never saw it: picking it fails the check.
    d = read(PASSAGE, CANDS, scripted(ans("141.90"), ans("141.84")))
    assert d.steps[0].check == "section_not_a_candidate"
    assert d.decided_by == "reader_large"


def test_made_up_quote_is_rejected_real_quote_passes():
    real = ans("141.84", quote="replace every lead service line within ten years")
    assert read(PASSAGE, CANDS, scripted(real)).decided_by == "reader_small"
    fake_quote = ans("141.84", quote="replace lead lines within five years at no cost")
    d = read(PASSAGE, CANDS, scripted(fake_quote, ans("141.84")))
    assert d.steps[0].check == "quote_not_in_section" and d.decided_by == "reader_large"


def test_refusal_bad_json_and_errors_count_as_unsure():
    class Odd:
        name = "odd"

        def __init__(self):
            self.n = 0

        def ask(self, model, system, user, schema, effort):
            self.n += 1
            if self.n == 1:
                return Reply("", model, stop_reason="refusal")
            raise TimeoutError("network")

    d = read(PASSAGE, CANDS, Odd())
    assert [s.check for s in d.steps] == ["refused", "call_failed:TimeoutError"]
    assert d.needs_human and d.section == "141.84"

    class NotJson(Odd):
        def ask(self, model, system, user, schema, effort):
            return Reply("Section 141.84, I think", model)

    assert read(PASSAGE, CANDS, NotJson()).steps[0].check == "not_json"


def test_sure_linker_answer_skips_the_readers():
    fake = scripted(ans("141.81"))
    d = decide(PASSAGE, CANDS, margin=0.05, cutoff=0.0265, backend=fake)
    assert (d.decided_by, d.section) == ("linker", "141.84") and not fake.calls
    d = decide(PASSAGE, CANDS, margin=0.01, cutoff=0.0265, backend=fake)
    assert d.decided_by == "reader_small"


def test_cost_and_log_lines():
    events = []
    d = read(PASSAGE, CANDS, scripted(ans("unsure", "low"), ans("141.84")), on_step=events.append)
    assert [e["level"] for e in events] == ["reader_small", "reader_large"]
    assert all(e["event"] == "reader_step" and "latency_s" in e for e in events)
    assert d.cost_usd > 0 and json.dumps(d.to_dict())


def test_default_fake_answers_first_candidate():
    d = read(PASSAGE, CANDS, make_backend("fake"))
    assert (d.section, d.decided_by) == ("141.84", "reader_small")


def test_schema_limits_section_to_candidates():
    from reader.prompts import schema

    s = schema(["141.84", "141.81"])
    assert s["properties"]["section"]["enum"] == ["141.84", "141.81", "unsure"]
    assert s["additionalProperties"] is False


def test_checks():
    texts = {"141.84": SECTIONS["141.84"]}
    assert check_answer(ans("unsure", "low"), texts) is None
    assert check_answer(ans("141.84", "certain"), texts) == "bad_confidence"
    assert quote_ok("Replace  every lead\nservice line.", SECTIONS["141.84"])  # case, spaces
    assert not quote_ok("lead", SECTIONS["141.84"])  # too short to count as a quote


def test_unknown_backend_and_missing_key(monkeypatch):
    with pytest.raises(ValueError):
        make_backend("openai")
    monkeypatch.delenv("ANTHROPIC_API_KEY", raising=False)
    with pytest.raises(RuntimeError):
        make_backend("anthropic")


def test_large_only_goes_straight_to_the_large_reader():
    fake = scripted(small=None, large=ans("141.81"))  # type: ignore[arg-type]
    d = read(PASSAGE, CANDS, fake, ReaderConfig(use_small=False))
    assert (d.section, d.decided_by) == ("141.81", "reader_large")
    assert [s.level for s in d.steps] == ["reader_large"]
    assert all("sonnet" in model for model, _ in fake.calls)


def test_needs_two_candidates():
    with pytest.raises(ValueError):
        read(PASSAGE, CANDS[:1], FakeBackend())
