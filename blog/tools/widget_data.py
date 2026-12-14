"""Build the data for the blog's widgets and write the finished widget pages.

Reads the lead and copper (LCRI) bundles that Oversight ships on the showcase-calm branch:
- the analysis bundle (outcome-graph/demo/analysis.tgz), for issues and their backers;
- the extras bundle (outcome-graph/demo/extras.tgz), for letter text;
- the reworded letters from the campaign-builder test (data/samples/reworded/);
- the outcome map's graph.json and details.json, for the requests EPA found in one letter.

Each template in blog/widgets/ holds the placeholder /*DATA*/. This script replaces it with the
data as JSON and writes the page to blog/undersigned/, so each widget is one self-contained file.

Usage (needs pandas and pyarrow, e.g. through campaign-builder's environment):
  uv run --project campaign-builder python blog/tools/widget_data.py \
      --analysis <folder with EPA-HQ-OW-2022-0801/issues.parquet> \
      --extras <folder with data/letters/EPA-HQ-OW-2022-0801/letters.parquet> \
      --reworded <data/samples/reworded/EPA-HQ-OW-2022-0801.jsonl>
"""
import argparse
import json
import re
from pathlib import Path

import pandas as pd

DOCKET = "EPA-HQ-OW-2022-0801"
BLOG = Path(__file__).resolve().parent.parent
TOP = 10

# The two copies of one form letter, and the letter whose AI rewrites are shown.
# Campaign EPA-HQ-OW-2022-0801-1269 ("replace 100% of lead pipes ... by 2037").
COPY_A = "EPA-HQ-OW-2022-0801-1278"
COPY_B = "EPA-HQ-OW-2022-0801-1271"
# An organization's own letter on the same subject (Clean Water Action), for contrast.
OTHER_LETTER = "EPA-HQ-OW-2022-0801-0022"
OTHER_START = "A key component of the regulations"
OTHER_WORDS = 170


def without_signature(text: str) -> str:
    """The letter up to its sign-off, so no signer's name, town or postcode is shown."""
    text = re.split(r"\bSincerely\b", text)[0]
    text = text.replace("█", "")
    return re.sub(r"\s+", " ", text).strip()


def map_asks() -> dict:
    """The requests on the post's own copy of the outcome map, by id."""
    return {a["id"]: a for a in json.loads((BLOG / "undersigned/map/data/asks.json").read_text())}


def backers(ask: dict) -> int:
    """How many different commenters EPA cited in support of a request."""
    return len({name for name, _, stance, _ in ask["orgs"] if stance == "supports"})


# The requests in "What did the EPA decide?", in order, chosen to show the range. Every quote and page was
# checked against EPA's response document. (id, question, short name, what happened in plain words)
GUESS = [
    ("ask:9.6:0", "Make water systems pay to replace the whole lead pipe, so homeowners don't have to.",
     "Water systems pay for the whole pipe", None),
    ("ask:11.5:0", "Give water systems more than three calendar days to send people their lead test results.",
     "More time to send test results", "Three calendar days became three business days, so weekends no longer count."),
    ("ask:9.1:3", "Require copper, not plastic, for the pipes that replace lead.", "Copper, not plastic", None),
    ("ask:7.6:1", "Allow GPS coordinates on the pipe inventory where a property has no street address.",
     "GPS where there is no address", "The rule's text now gives GPS coordinates as an example."),
    ("ask:5.9:2", "Keep the proposed lower limit for action on lead: 10 parts per billion, down from 15.",
     "Act at 10 parts per billion", None),
]


def guess() -> dict:
    asks = map_asks()
    rows = []
    for ask_id, question, short, result in GUESS:
        a = asks[ask_id]
        row = {"ask": question, "short": short, "result": result, "verdict": a["verdict"], "quote": a["quote"],
               "page": a["page"], "backers": backers(a)}
        if row["backers"] == 1:
            name = next(n for n, _, stance, _ in a["orgs"] if stance == "supports")
            row["who"] = f"EPA cited one commenter asking for this: {name}"
        rows.append(row)
    big = [a for a in asks.values() if backers(a) >= 20]
    return {"asks": rows, "totals": {"asks": len(asks), "changed": sum(bool(a["changed"]) for a in asks.values()),
                                     "big": len(big), "big_declined": sum(a["verdict"] == "declined" for a in big)}}


def loudest(analysis: Path) -> dict:
    asks = map_asks()
    issues = pd.read_parquet(analysis / DOCKET / "issues.parquet")
    sections = pd.read_parquet(analysis / DOCKET / "sections.parquet").set_index("section_ref")
    by_copies = issues.sort_values("n_letters_incl_copies", ascending=False).head(TOP)
    by_independent = issues.sort_values("independent", ascending=False).head(TOP)
    chosen = pd.concat([by_copies, by_independent]).drop_duplicates("issue_id")
    rows = []
    for _, r in chosen.iterrows():
        rows.append({
            "id": r.issue_id,
            "label": r.label,
            "section": sections.loc[r.section_ref, "label"],
            "section_title": sections.loc[r.section_ref, "title"],
            "copies": int(r.n_letters_incl_copies),
            "independent": int(r.independent),
            "campaigns": int(r.n_campaigns),
            # only where the point and EPA's request say the same thing, not the opposite
            "epa": {k: asks[r.ask_id][k] for k in ("label", "verdict", "page")} if r.ask_match == "same" else None,
        })
    return {"rows": rows, "letters": int(pd.read_parquet(analysis / DOCKET / "letters.parquet").shape[0])}


def same_letter(extras: Path, reworded: Path) -> dict:
    letters = pd.read_parquet(extras / "data/letters" / DOCKET / "letters.parquet").set_index("letter_id")
    rewrites = {}
    for line in reworded.read_text().splitlines():
        row = json.loads(line)
        if row["letter_id"] == COPY_B:
            rewrites[row["strength"]] = without_signature(row["text"])
    other = letters.loc[OTHER_LETTER, "text"]
    other = other[other.index(OTHER_START):]
    other = " ".join(other.split()[:OTHER_WORDS]) + " …"
    return {
        "a": without_signature(letters.loc[COPY_A, "text"]),
        "choices": [
            {"key": "copy", "label": "Another copy", "text": without_signature(letters.loc[COPY_B, "text"]),
             "note": "A second person sent the same form letter and added a few sentences of their own."},
            {"key": "light", "label": "Reworded lightly by AI", "text": rewrites["light"],
             "note": "The second copy, with some words and phrases changed by an AI model."},
            {"key": "heavy", "label": "Reworded freely by AI", "text": rewrites["heavy"],
             "note": "The second copy, rewritten by an AI model as a different person would write it."},
            {"key": "other", "label": "An organization's own letter", "text": other,
             "note": "Clean Water Action's letter on the same subject: lead pipe replacement."},
        ],
    }


# The letter the "Follow one letter" widget traces: Southeast Florida Utility Council (SEFLUC).
FOLLOW = "EPA-HQ-OW-2022-0801-0816"
FOLLOW_SKIP = {0}  # passage 0 is the letterhead, which lists officers by name


def without_contact(text: str) -> str:
    """The passage without the closing line that gives a person's name, phone number and email."""
    text = re.split(r"\s*Should you have any (?:inquiries|questions)", text)[0]
    for broken, whole in (("T herefore", "Therefore"), ("enhanc e", "enhance"), ("high -risk", "high-risk"),
                          ("non- lead", "non-lead"), ("six -month", "six-month")):  # spaces the PDF reader added
        text = text.replace(broken, whole)
    return text


def follow_letter(analysis: Path, extras: Path, outcomes: Path) -> dict:
    """One organization's letter: its passages, the rule sections each is linked to, and the
    requests EPA quoted from each passage with EPA's verdict and sentence."""
    norm = lambda s: re.sub(r"\W+", " ", (s or "").lower()).strip()  # noqa: E731
    passages = pd.read_parquet(extras / "data/passages" / DOCKET / "passages.parquet")
    claims = pd.read_parquet(analysis / DOCKET / "claims.parquet")
    sections = pd.read_parquet(analysis / DOCKET / "sections.parquet").set_index("section_ref")
    letters = pd.read_parquet(analysis / DOCKET / "letters.parquet").set_index("letter_id")
    graph = json.loads((outcomes / DOCKET / "graph.json").read_text())
    details = json.loads((outcomes / DOCKET / "details.json").read_text())
    nodes = {n["id"]: n for n in graph["nodes"]}
    quoted = [e for k, v in details.items() if k.startswith("org:") for e in v.get("entries", [])
              if e.get("record_id") == FOLLOW and e.get("ask") in nodes]
    out = []
    for _, p in passages[passages.letter_id == FOLLOW].sort_values("index").iterrows():
        if p["index"] in FOLLOW_SKIP:
            continue
        refs = claims[claims.passage_id == p.passage_id].section_ref.dropna().value_counts().index
        asks, seen = [], set()
        for e in quoted:
            if e["ask"] in seen or norm(e["excerpt"])[:60] not in norm(p.text):
                continue
            seen.add(e["ask"])
            n = nodes[e["ask"]]
            asks.append({"label": n["label"], "verdict": n.get("verdict"), "changed": bool(n.get("changed")),
                         "quote": details.get(e["ask"], {}).get("quote")})
        out.append({"text": without_contact(p.text), "sections": [{"ref": sections.loc[r, "label"], "title": sections.loc[r, "title"]} for r in refs],
                    "asks": asks})
    return {"organization": letters.loc[FOLLOW, "organization"], "letters": int(letters.shape[0]), "passages": out}


def write_widget(name: str, data: dict) -> None:
    template = (BLOG / "widgets" / f"{name}.html").read_text()
    page = template.replace("/*DATA*/", json.dumps(data, ensure_ascii=False))
    (BLOG / "undersigned" / f"widget-{name}.html").write_text(page)
    print(f"wrote widget-{name}.html")


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--analysis", type=Path, required=True)
    parser.add_argument("--extras", type=Path, required=True)
    parser.add_argument("--reworded", type=Path, required=True)
    parser.add_argument("--outcomes", type=Path, required=True, help="folder holding <docket>/graph.json")
    args = parser.parse_args()
    write_widget("guess", guess())
    write_widget("loudest", loudest(args.analysis))
    write_widget("follow-letter", follow_letter(args.analysis, args.extras, args.outcomes))


if __name__ == "__main__":
    main()
