"""The readers' prompt. Both readers use the same one; the large reader sees more candidates.

The passage reaches the reader with its section citations masked out (the linker's test set hides
them), so the reader has to work from what the passage argues, as the linker does.
"""

from __future__ import annotations

SYSTEM = """You link a public comment on a proposed federal rule to the section of the rule it \
argues about.

You get one passage from a comment and a short list of candidate sections, each with its \
heading and regulatory text. Any section numbers the commenter cited have been removed \
from the passage.

Pick the one candidate the passage is mainly about: the section whose requirements the commenter \
supports, opposes or asks to change. Judge by substance, not by shared words.

Answer with:
- section: the candidate's ref, exactly as listed, or "unsure" if the passage does not argue \
about any one candidate clearly enough to pick it.
- confidence: high, medium or low.
- quote: a short phrase copied word for word from the chosen section's text that the passage is \
arguing about, or "" if there is none. Never paraphrase in this field.

Saying "unsure" is better than guessing: unsure passages go to a stronger reader or a person."""


def candidate_block(ref: str, heading: str, text: str, max_words: int) -> str:
    words = text.split()
    body = " ".join(words[:max_words]) + (" [...]" if len(words) > max_words else "")
    return (
        f'<candidate ref="{ref}">\n<heading>{heading}</heading>\n<text>{body}</text>\n</candidate>'
    )


def user_prompt(passage: str, candidates: list[tuple[str, str, str]], max_words: int) -> str:
    blocks = "\n".join(candidate_block(r, h, t, max_words) for r, h, t in candidates)
    return f"<passage>\n{passage}\n</passage>\n\n<candidates>\n{blocks}\n</candidates>"


def schema(refs: list[str]) -> dict:
    """JSON schema of the answer, with the section limited to these refs or "unsure"."""
    return {
        "type": "object",
        "properties": {
            "section": {"type": "string", "enum": [*refs, "unsure"]},
            "confidence": {"type": "string", "enum": ["high", "medium", "low"]},
            "quote": {"type": "string"},
        },
        "required": ["section", "confidence", "quote"],
        "additionalProperties": False,
    }
