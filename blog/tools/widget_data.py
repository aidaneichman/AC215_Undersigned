"""Build the data for the blog's two widgets and write the finished widget pages.

Reads the lead and copper (LCRI) bundles that Oversight ships on the showcase-calm branch:
- the analysis bundle (outcome-graph/demo/analysis.tgz), for issues and their backers;
- the extras bundle (outcome-graph/demo/extras.tgz), for letter text;
- the reworded letters from the campaign-builder test (data/samples/reworded/).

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


def loudest(analysis: Path) -> dict:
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
    args = parser.parse_args()
    write_widget("loudest", loudest(args.analysis))
    write_widget("same-letter", same_letter(args.extras, args.reworded))


if __name__ == "__main__":
    main()
