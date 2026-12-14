"""The cascade: linker, then a small reader, then a large reader, then a person.

/link flags its least sure answers (`needs_reader`: the margin between its first two sections is
under the cutoff stored with the model). For a flagged passage:

1. The small reader (Haiku) sees the linker's top 3 sections. A usable answer that is not "unsure"
   and not low confidence is final (decided_by "reader_small").
2. Otherwise the large reader (Sonnet) sees the top 5. A usable answer is final (decided_by
   "reader_large"), unless its pick is more than one rank away from the linker's first section.
3. Those, and passages both readers were unsure of, go to the human review queue (decided_by
   "human", needs_human true). Until a person decides, `section` holds a provisional answer: the
   large reader's pick if it made one, else the linker's first section. `provisional_from` says
   which.

"Usable" means the code checks in checks.py pass: the section is one of the candidates and any quote
is in that section's text word for word. A call that fails a check, errors or is refused counts as
unsure.
"""

from __future__ import annotations

import json
import logging
from collections.abc import Callable
from dataclasses import asdict, dataclass, field

from reader import prompts
from reader.backends import Backend
from reader.checks import check_answer
from reader.costs import cost_usd

log = logging.getLogger("reader")


@dataclass
class Candidate:
    ref: str
    heading: str
    text: str
    rank: int  # the linker's rank, from 1


@dataclass
class ReaderConfig:
    small_model: str = "claude-haiku-5-5"
    large_model: str = "claude-sonnet-5-5"
    small_k: int = 3
    large_k: int = 5
    small_effort: str = "low"
    large_effort: str = "medium"
    escalate_low_confidence: bool = True
    # False skips the small reader: every flagged passage goes to the large reader. The baseline
    # that tells whether the small step earns its place.
    use_small: bool = True
    # Words of each candidate section's text shown to a reader. Sections run to thousands of words
    # (p90 about 1,560 across the seven test rules); the opening carries what a section requires.
    max_section_words: int = 600
    # The large reader's pick goes to a person when it is more than this many ranks below the
    # linker's first section.
    human_rank_gap: int = 1


@dataclass
class Step:
    level: str  # reader_small | reader_large
    model: str
    section: str | None  # a candidate ref, "unsure", or None when the call failed
    confidence: str | None
    quote: str
    check: str | None  # None when the answer passed the checks, else the reason it failed
    cost_usd: float
    input_tokens: int
    output_tokens: int
    latency_s: float
    stop_reason: str

    @property
    def usable(self) -> bool:
        return self.check is None and self.section not in (None, "unsure")


@dataclass
class Decision:
    section: str
    decided_by: str  # linker | reader_small | reader_large | human
    ranking: list[str]  # the decided section first, then the linker's order
    needs_human: bool = False
    human_reason: str | None = None
    provisional_from: str | None = None  # whose answer `section` is while a person has not decided
    steps: list[Step] = field(default_factory=list)

    @property
    def cost_usd(self) -> float:
        return sum(s.cost_usd for s in self.steps)

    def to_dict(self) -> dict:
        return {**asdict(self), "cost_usd": round(self.cost_usd, 6)}


def _ranking(first: str, candidates: list[Candidate]) -> list[str]:
    return [first, *[c.ref for c in candidates if c.ref != first]]


def _ask(
    level: str,
    model: str,
    effort: str,
    passage: str,
    cands: list[Candidate],
    backend: Backend,
    config: ReaderConfig,
) -> Step:
    refs = [c.ref for c in cands]
    user = prompts.user_prompt(
        passage, [(c.ref, c.heading, c.text) for c in cands], config.max_section_words
    )
    texts = {c.ref: c.text for c in cands}
    try:
        reply = backend.ask(model, prompts.SYSTEM, user, prompts.schema(refs), effort)
    except Exception as e:  # noqa: BLE001 - after the SDK's own retries; the cascade moves on
        return Step(
            level, model, None, None, "", f"call_failed:{type(e).__name__}", 0.0, 0, 0, 0.0, ""
        )
    cost = cost_usd(
        model,
        reply.input_tokens,
        reply.output_tokens,
        reply.cache_write_tokens,
        reply.cache_read_tokens,
    )
    base = dict(
        level=level, model=model, cost_usd=round(cost, 6), input_tokens=reply.input_tokens,
        output_tokens=reply.output_tokens, latency_s=reply.latency_s, stop_reason=reply.stop_reason,
    )  # fmt: skip
    if reply.stop_reason == "refusal":
        return Step(section=None, confidence=None, quote="", check="refused", **base)
    try:
        answer = json.loads(reply.text)
    except (json.JSONDecodeError, TypeError):
        return Step(section=None, confidence=None, quote="", check="not_json", **base)
    return Step(
        section=answer.get("section"),
        confidence=answer.get("confidence"),
        quote=answer.get("quote") or "",
        check=check_answer(answer, texts),
        **base,
    )


def read(
    passage: str,
    candidates: list[Candidate],
    backend: Backend,
    config: ReaderConfig | None = None,
    on_step: Callable[[dict], None] | None = None,
) -> Decision:
    """The readers' decision for one flagged passage. candidates are the linker's, best first."""
    config = config or ReaderConfig()
    candidates = sorted(candidates, key=lambda c: c.rank)
    if len(candidates) < 2:
        raise ValueError("the readers need at least two candidate sections")
    steps: list[Step] = []

    def record(step: Step) -> Step:
        steps.append(step)
        event = {"event": "reader_step", **asdict(step)}
        log.info(json.dumps(event))
        if on_step:
            on_step(event)
        return step

    if config.use_small:
        small = record(
            _ask("reader_small", config.small_model, config.small_effort, passage,
                 candidates[: config.small_k], backend, config)
        )  # fmt: skip
        if small.usable and not (config.escalate_low_confidence and small.confidence == "low"):
            return Decision(
                small.section, "reader_small", _ranking(small.section, candidates), steps=steps
            )

    large = record(
        _ask("reader_large", config.large_model, config.large_effort, passage,
             candidates[: config.large_k], backend, config)
    )  # fmt: skip
    if large.usable:
        rank = next(c.rank for c in candidates if c.ref == large.section)
        ranking = _ranking(large.section, candidates)
        if rank - 1 > config.human_rank_gap:
            return Decision(large.section, "human", ranking, True, "large_reader_far_from_linker",
                            "reader_large", steps)  # fmt: skip
        return Decision(large.section, "reader_large", ranking, steps=steps)

    top = candidates[0].ref
    return Decision(
        top, "human", _ranking(top, candidates), True, "readers_unsure", "linker", steps
    )


def decide(
    passage: str,
    candidates: list[Candidate],
    margin: float,
    cutoff: float,
    backend: Backend,
    config: ReaderConfig | None = None,
    on_step: Callable[[dict], None] | None = None,
) -> Decision:
    """The linker's answer when it is sure (margin at or above the cutoff), else the readers'."""
    candidates = sorted(candidates, key=lambda c: c.rank)
    if margin >= cutoff:
        return Decision(candidates[0].ref, "linker", [c.ref for c in candidates])
    return read(passage, candidates, backend, config, on_step)
