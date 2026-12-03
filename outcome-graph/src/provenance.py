"""Two small rules the platform pages share, kept free of data loading so tests can call them directly.

1. Where an ask's section came from. A section reaches an ask in one of four ways, and the pages
   name the way instead of presenting every link the same:

   direct  EPA's response names the section for this ask        "Named in EPA's response"
   cited   the commenter's letter cites the section             "Cited in the letter"
   model   the MS3 section linker ranked it first               "Linked by our section linker"
   topic   EPA's response topic cites it (the fallback)         "From EPA's response topic"

   The linker only replaces the topic fallback when it is sure (margin at or above the cutoff stored
   with the model). A topic link is never labelled as a model link.

2. Whether the rule text changed for an ask. The ask's verdict and EPA's change summary can disagree:
   EPA can say no to an ask and still edit the same paragraph ("declined" with a change summary).
   Counting that as "changed the rule text" next to a "Declined" chip reads as a contradiction, so:

   changed  verdict adopted or partly adopted, and EPA summarized a text change
   edited   any other verdict, and EPA summarized a text change: "Text edited, not as asked"
   none     no change summary

   Only "changed" counts toward "N asks changed the rule text".
"""

from __future__ import annotations

ADOPTING = ("adopted", "partly_adopted")
TEXT_LABEL = {"changed": "Rule text changed", "edited": "Text edited, not as asked", "none": "No text change"}
VIA_LABEL = {"direct": "Named in EPA's response", "cited": "Cited in the letter", "model": "Linked by our section linker",
             "topic": "From EPA's response topic"}  # fmt: skip


def text_state(verdict: str | None, change_summary: object) -> str:
    if not change_summary:
        return "none"
    return "changed" if verdict in ADOPTING else "edited"


def pick_section(direct: list[str], cited: list[str], model: dict | None, topic: list[str], cutoff: float) -> tuple[str | None, str | None]:
    """The ask's section and how it was found, in the order of the table above.
    `model` is the linker's answer for the ask's passage: {"top": [[section, score], ...], "margin": float}."""
    if direct:
        return direct[0], "direct"
    if cited:
        return cited[0], "cited"
    if model and model.get("top") and model.get("margin", 0) >= cutoff:
        return model["top"][0][0], "model"
    if topic:
        return topic[0], "topic"
    return None, None


def linker_view(model: dict | None, shown: str | None, cutoff: float, n_sections: int) -> dict | None:
    """What the Ask page says about the linker's answer for a passage: its first pick with score, the
    alternatives, where the section shown on the page sits in its ranking, and whether it was sure."""
    if not model or not model.get("top"):
        return None
    top = [{"sec": s, "score": round(float(x), 3)} for s, x in model["top"]]
    rank = next((i + 1 for i, t in enumerate(top) if t["sec"] == shown), None)
    return {"sec": top[0]["sec"], "score": top[0]["score"], "alts": top[1:4], "margin": round(float(model.get("margin", 0)), 3),
            "sure": float(model.get("margin", 0)) >= cutoff, "shown_rank": rank, "agrees": rank == 1, "of": n_sections}  # fmt: skip
