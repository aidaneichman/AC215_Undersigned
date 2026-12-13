"""Split each EPA response topic into the asks commenters made and what EPA decided on each.

EPA's summary response for a topic follows a fixed pattern: "Some commenters recommended X. The EPA
does not agree ..." or "... The EPA has adopted Y in the final rule." One model call per topic turns
that text into rows. Every row carries a quote from EPA's own text, and code checks the quote word for
word against the summary, so a verdict can always be traced to the sentence it came from.

Calls go through `claude -p` (--backend cli, the laptop's Claude Code login) or Gemini on Vertex AI
(--backend vertex, with a JSON schema for the reply); see model_calls.py. Results are cached per
topic in raw/<code>.json, so a rerun only calls the model for missing topics. DATA_DIR sets the data
root (default: the repository's data/).

    uv run python src/extract.py --docket EPA-HQ-OW-2022-0801 --budget 25
    uv run python src/extract.py --docket EPA-HQ-OW-2022-0801 --backend vertex --budget 5
"""

from __future__ import annotations

import argparse
import json
import os
import re
import sys
import tempfile
from concurrent.futures import ThreadPoolExecutor, as_completed
from pathlib import Path

import pandas as pd

import model_calls

ROOT = Path(__file__).resolve().parents[2]
DATA = Path(os.environ.get("DATA_DIR") or ROOT / "data")
VERDICTS = ("adopted", "partly_adopted", "declined", "clarified", "already_required")

SYSTEM = """You read one topic of an agency's response-to-comments document and record, as data, \
each distinct thing commenters asked for and what the agency decided.

Rules:
- One row per distinct ask. An ask is a concrete change commenters wanted, or a position they took \
on the proposal ("keep the 10-year deadline", "remove the trigger level"). Merge restatements.
- verdict is one of:
  adopted           the agency did what was asked in the final rule
  partly_adopted    the agency moved toward the ask but not all the way
  declined          the agency kept its approach or refused
  clarified         no rule change; the agency explained, or promised guidance
  already_required  the agency says the proposal or the law already does this
- quote: one or two sentences copied EXACTLY, character for character, from the agency text, \
that show the verdict. No ellipses, no paraphrase. Under 60 words.
- final_rule_change: one short sentence on what changed in the final rule because of this ask, \
or null if nothing changed.
- sections: CFR sections the agency text ties to this ask, like "141.84". Empty list if none named.
- who: the commenter group if the text names one ("States", "water systems", "public health \
groups"), else null.
- ask: under 20 words, plain English, starts with a verb or "Keep"/"Remove"/"Require".
- Cover every ask in the text. Typical topics have 2 to 10.

Reply with JSON only: {"asks": [{"ask": ..., "who": ..., "verdict": ..., "quote": ..., \
"final_rule_change": ..., "sections": [...]}]}"""


def norm(s: str) -> str:
    s = s.replace("’", "'").replace("‘", "'").replace("“", '"').replace("”", '"')
    s = s.replace("–", "-").replace("—", "-").replace("­", "")
    return re.sub(r"\s+", " ", s).strip().lower()


def quote_ok(quote: str, text: str) -> bool:
    q = norm(quote).rstrip(".")
    return len(q) > 15 and q in norm(text)


# The reply shape SYSTEM asks for, as a JSON schema for the vertex backend.
SCHEMA = {
    "type": "object",
    "properties": {"asks": {"type": "array", "items": {
        "type": "object",
        "properties": {
            "ask": {"type": "string"},
            "who": {"type": ["string", "null"]},
            "verdict": {"type": "string", "enum": list(VERDICTS)},
            "quote": {"type": "string"},
            "final_rule_change": {"type": ["string", "null"]},
            "sections": {"type": "array", "items": {"type": "string"}},
        },
        "required": ["ask", "who", "verdict", "quote", "final_rule_change", "sections"],
    }}},
    "required": ["asks"],
}  # fmt: skip


def call(prompt: str, model: str, workdir: Path, backend: str = "cli") -> model_calls.Reply:
    return model_calls.call(SYSTEM, prompt, backend=backend, model=model, schema=SCHEMA,
                            workdir=workdir)  # fmt: skip


def parse(text: str) -> list[dict]:
    m = re.search(r"\{.*\}", text, re.DOTALL)
    data = json.loads(m.group(0))
    return data["asks"]


AGENCY_MARK = "AGENCY RESPONSE:"


def agency_part(text: str) -> str:
    """Where the document mixes a comment summary with the agency's answer (LCRR), only the
    answer parts. Quotes are checked against this, so a commenter's words never pass as a verdict."""
    if AGENCY_MARK not in text:
        return text
    return " ".join(chunk.split("COMMENTS (EPA's summary):")[0] for chunk in text.split(AGENCY_MARK)[1:])


def one_topic(row: dict, model: str, workdir: Path, backend: str = "cli") -> dict:
    note = ""
    if AGENCY_MARK in row["summary_response"]:
        note = ("\nThe text has EPA's summary of the comments, then parts marked AGENCY RESPONSE. "
                "Take the asks from the comment summary. Copy every quote from an AGENCY RESPONSE "
                "part only.\n")  # fmt: skip
    prompt = (
        f"Topic {row['code']}: {row['title'] or '(untitled)'}\n{note}\nAgency text:\n\n"
        f"{row['summary_response']}"
    )
    check = agency_part(row["summary_response"])
    first = call(prompt, model, workdir, backend)
    replies = [first]
    asks = parse(first.text)
    bad = [a for a in asks if not quote_ok(a.get("quote", ""), check)]
    if bad:  # one retry, naming the quotes that were not exact
        fix = "\n".join(f"- {a.get('quote', '')}" for a in bad)
        second = call(
            prompt + "\n\nYour previous answer had quotes that are not exact copies of the "
            f"agency text:\n{fix}\nAnswer again with exact quotes.\n\nPrevious answer:\n"
            f"{first.text}",
            model,
            workdir,
            backend,
        )
        replies.append(second)
        asks = parse(second.text)
    for a in asks:
        a["quote_verified"] = quote_ok(a.get("quote", ""), check)
        if a.get("verdict") not in VERDICTS:
            a["verdict"] = "clarified"
    return {"code": row["code"], "title": row["title"], "asks": asks, "model": model,
            "backend": backend, "usd": sum(r.usd for r in replies), "calls": len(replies),
            "tokens_in": sum(r.tokens_in for r in replies),
            "tokens_out": sum(r.tokens_out for r in replies)}  # fmt: skip


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--docket", default="EPA-HQ-OW-2022-0801")
    ap.add_argument("--backend", choices=model_calls.BACKENDS,
                    default=os.environ.get("BATCH_BACKEND", "cli"))  # fmt: skip
    ap.add_argument("--model", help="default: opus for cli, gemini-3.8-flash for vertex")
    ap.add_argument("--budget", type=float, default=25.0, help="stop starting new calls past this")
    ap.add_argument("--workers", type=int, default=6)
    ap.add_argument("--only", nargs="*", help="topic codes to run (default all)")
    args = ap.parse_args()
    args.model = args.model or model_calls.DEFAULT_MODEL[args.backend]

    codes = pd.read_parquet(DATA / f"derived/responses/{args.docket}/codes.parquet")
    entries = pd.read_parquet(DATA / f"derived/responses/{args.docket}/entries.parquet")
    # A topic with no summary (PFAS's section-by-section topics) is read from EPA's individual
    # replies in it, each distinct reply once, capped so one topic stays one call.
    for i, r in codes.iterrows():
        if len(r["summary_response"] or "") < 300 and len(entries):
            replies = list(dict.fromkeys(entries.loc[entries["code"] == r["code"], "response"].dropna()))
            if replies:
                codes.at[i, "summary_response"] = "EPA's replies to individual comments:\n\n" + "\n\n".join(replies)[:40000]
    codes = codes[codes["summary_response"].fillna("").str.len() >= 300]
    out_dir = DATA / f"derived/outcomes/{args.docket}"
    raw = out_dir / "raw"
    raw.mkdir(parents=True, exist_ok=True)
    workdir = Path(tempfile.mkdtemp(prefix="outcome-graph-"))

    rows = [r for r in codes.to_dict("records") if not args.only or r["code"] in args.only]
    todo = [r for r in rows if not (raw / f"{r['code']}.json").exists()]
    spent = sum(json.loads(p.read_text())["usd"] for p in raw.glob("*.json"))
    print(f"{len(rows)} topics, {len(todo)} to run, ${spent:.2f} already spent", flush=True)

    with ThreadPoolExecutor(args.workers) as pool:
        futs = {}
        it = iter(todo)
        for r in it:
            futs[pool.submit(one_topic, r, args.model, workdir, args.backend)] = r
            if len(futs) >= args.workers:
                break
        while futs:
            for f in as_completed(list(futs)):
                r = futs.pop(f)
                try:
                    res = f.result()
                    (raw / f"{r['code']}.json").write_text(json.dumps(res, indent=1))
                    spent += res["usd"]
                    ok = sum(a["quote_verified"] for a in res["asks"])
                    print(
                        f"{r['code']:>8}  {len(res['asks'])} asks, {ok} quotes exact, "
                        f"${res['usd']:.2f}  total ${spent:.2f}",
                        flush=True,
                    )
                except Exception as e:  # noqa: BLE001
                    print(f"{r['code']:>8}  FAILED {e}", file=sys.stderr, flush=True)
                if spent < args.budget:
                    nxt = next(it, None)
                    if nxt:
                        futs[pool.submit(one_topic, nxt, args.model, workdir, args.backend)] = nxt
                break
    print(f"done, ${spent:.2f}", flush=True)
    left = [r["code"] for r in rows if not (raw / f"{r['code']}.json").exists()]
    if left:  # a map with holes must not pass for a whole one; a rerun picks up where this stopped
        sys.exit(f"{len(left)} not done (budget ${args.budget:.2f} or failed calls): {', '.join(left[:10])}")


if __name__ == "__main__":
    main()
