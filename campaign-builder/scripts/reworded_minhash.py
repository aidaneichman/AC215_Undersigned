"""Every number in docs/evidence/campaign-builder/reworded.md: grouping on LLM-reworded letters.

    cd campaign-builder
    DATA_DIR=<data folder> uv run python scripts/reworded_minhash.py            # measure
    DATA_DIR=<data folder> uv run python scripts/reworded_minhash.py --reword   # rewrites first

Reads the 40-record sample's letters, DATA_DIR/derived/letters/EPA-HQ-OW-2022-0801/letters.parquet,
and its two campaigns from data-collector/samples/ms2_ids.txt. The letters reworded are the campaign
letters the default grouper groups (18). Rewrites are kept in
DATA_DIR/samples/reworded/EPA-HQ-OW-2022-0801.jsonl, which git ignores, so a rerun calls no model.

--reword asks `claude -p` (no tools, the --model given) for each missing letter and strength, at
most --max-calls calls, and stops early once the costs it reports pass --max-usd. Prints markdown;
no letter text.
"""

from __future__ import annotations

import argparse
import html
import json
import os
import subprocess
import sys
import tempfile
from pathlib import Path

import pandas as pd

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "src"))

from evaluate_containment import campaigns_in, predicted  # noqa: E402

import containment as C  # noqa: E402
import reworded as R  # noqa: E402
from exact_match import HTML_TAG  # noqa: E402
from minhash_grouping import group_minhash  # noqa: E402

DOCKET = "EPA-HQ-OW-2022-0801"
IDS = Path(__file__).resolve().parents[2] / "data-collector" / "samples" / "ms2_ids.txt"

GROUPERS = {
    "MinHash, Jaccard 0.5": lambda letters: predicted(group_minhash(letters, threshold=0.5)),
    "MinHash, Jaccard 0.8": lambda letters: predicted(group_minhash(letters, threshold=0.8)),
    "Containment 0.5 (default)": lambda letters: predicted(C.group_containment(letters)),
}

SYSTEM = (
    "You reword public comment letters for a text-similarity test. Reply with the reworded letter "
    "only: no preface, no notes, no quotation marks."
)
ASK = {
    "light": "Lightly paraphrase this letter: change some words and phrases, but keep every "
    "sentence, their order and their meaning. Keep about the same length.",
    "medium": "Rewrite every sentence of this letter in your own words. Keep the sentences in the "
    "same order, keep every point, and keep about the same length.",
    "heavy": "Rewrite this letter freely, as a different person would write it: new wording, new "
    "sentence structure, and the points in any order. Keep the same argument and requests, and "
    "about the same length.",
}


def reword(text: str, strength: str, model: str) -> tuple[str, float]:
    """The rewrite and the cost claude reports for it."""
    plain = html.unescape(HTML_TAG.sub("\n", text)).strip()
    prompt = f"{ASK[strength]}\n\nLetter:\n{plain}"
    command = ["claude", "-p", "--tools", "", "--model", model, "--system-prompt", SYSTEM]
    command += ["--output-format", "json", "--no-session-persistence", "--max-budget-usd", "1"]
    # An empty folder, so no project instructions are read along with the letter.
    with tempfile.TemporaryDirectory() as empty:
        done = subprocess.run(command, input=prompt, capture_output=True, text=True, cwd=empty)
    if done.returncode != 0:
        raise RuntimeError(f"claude -p failed: {done.stderr.strip() or done.stdout.strip()}")
    reply = json.loads(done.stdout)
    if reply.get("is_error") or not reply.get("result", "").strip():
        raise RuntimeError(f"claude -p returned no rewrite: {reply.get('result')}")
    return reply["result"].strip(), float(reply.get("total_cost_usd") or 0.0)


def load_rewrites(path: Path) -> pd.DataFrame:
    if not path.exists():
        return pd.DataFrame(columns=["letter_id", "strength", "model", "text", "cost_usd"])
    return pd.DataFrame([json.loads(line) for line in path.read_text().splitlines() if line])


def make_rewrites(letters, sources, path: Path, model: str, max_calls: int, max_usd: float):
    rewrites = load_rewrites(path)
    done = set(zip(rewrites.letter_id, rewrites.strength, strict=True))
    spent = float(rewrites.cost_usd.sum()) if len(rewrites) else 0.0
    text_of = dict(zip(letters.letter_id, letters.text, strict=True))
    path.parent.mkdir(parents=True, exist_ok=True)
    pairs = R.todo(sources, done, max_calls)
    print(f"Rewording {len(pairs)} pairs; ${spent:.2f} spent before.", file=sys.stderr)
    for letter_id, strength in pairs:
        if spent >= max_usd:
            print(f"Stopped: ${spent:.2f} spent, cap ${max_usd:.2f}.", file=sys.stderr)
            break
        text, cost = reword(text_of[letter_id], strength, model)
        spent += cost
        row = {"letter_id": letter_id, "strength": strength, "model": model, "text": text}
        row["cost_usd"] = round(cost, 4)
        with path.open("a") as out:
            out.write(json.dumps(row) + "\n")
        print(f"  {letter_id} {strength}: ${cost:.3f}", file=sys.stderr)


def report(letters, gold, rewrites) -> None:
    models = ", ".join(sorted(set(rewrites.model)))
    n = rewrites.letter_id.nunique()
    print(f"Sample: {len(letters)} letters; {n} campaign letters reworded")
    print(f"Rewrites by: {models}; cost reported ${rewrites.cost_usd.sum():.2f}\n")
    print("How close each rewrite stays to its letter (median over rewrites, five-word phrases):\n")
    print("| Strength | Rewrites | Jaccard | Containment |")
    print("|---|---|---|---|")
    for r in R.closeness(letters, rewrites):
        print(f"| {r['strength']} | {r['n']} | {r['jaccard']:.2f} | {r['containment']:.2f} |")
    print("\nFound: grouped with a letter of its own campaign. Wrongly grouped: letters in a group")
    print("with a letter of another campaign or of none.\n")
    print(
        "| Grouper | Strength | Rewrites added: found | Wrongly grouped "
        "| Letters replaced: found | Wrongly grouped |"
    )
    print("|---|---|---|---|---|---|")
    for r in R.measure(letters, gold, rewrites, GROUPERS):
        n = r["reworded"]
        if r["strength"] == "none":
            print(
                f"| {r['grouper']} | originals | {r['added_found']} of {n} | {r['added_wrong']} "
                f"| | |"
            )
        else:
            print(
                f"| {r['grouper']} | {r['strength']} | {r['added_found']} of {n} "
                f"| {r['added_wrong']} | {r['replaced_found']} of {n} | {r['replaced_wrong']} |"
            )


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--data-dir", type=Path, default=Path(os.getenv("DATA_DIR", "../data")))
    parser.add_argument("--ids", type=Path, default=IDS)
    parser.add_argument("--reword", action="store_true", help="make missing rewrites first")
    parser.add_argument("--model", default="sonnet")
    parser.add_argument("--max-calls", type=int, default=60)
    parser.add_argument("--max-usd", type=float, default=10.0)
    args = parser.parse_args()

    letters = pd.read_parquet(args.data_dir / "derived" / "letters" / DOCKET / "letters.parquet")
    gold = campaigns_in(args.ids)
    grouped = predicted(C.group_containment(letters))
    sources = sorted(i for i in gold if grouped.get(i) is not None)
    path = args.data_dir / "samples" / "reworded" / f"{DOCKET}.jsonl"
    if args.reword:
        make_rewrites(letters, sources, path, args.model, args.max_calls, args.max_usd)
    rewrites = load_rewrites(path)
    if rewrites.empty:
        sys.exit(f"No rewrites at {path}; run with --reword first.")
    report(letters, gold, rewrites)


if __name__ == "__main__":
    main()
