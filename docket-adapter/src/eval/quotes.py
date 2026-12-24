"""Does DOCKET's text hold the words the agency quoted?

EPA's response documents for LCRI and PFAS quote each comment and give its record number. That is a
check on DOCKET's text that does not depend on our own collection, and for PFAS it is the only one,
since no PFAS letters are committed here. Each quote is looked for in the record's DOCKET text, with
the function response-index uses (the share of the quote's 8-word pieces found word for word).

    PYTHONPATH=src uv run python src/eval/quotes.py

Quotes are the committed copies, with contact details masked, so DOCKET's text is masked the same
way first. "docket" searches every attachment (letters_full). "docket_first" and "docket_main"
search only what --text primary and --text main read, a check on that choice that does not use our
letters. For LCRI the same quotes are looked for in our own letters. Writes
data/derived_docket/eval/quotes.json.
"""

from __future__ import annotations

import json
import sys

import pandas as pd

from eval.ours import OURS, masked_like_ours
from paths import DERIVED, LCRI, PFAS, borrow

FOUND = 0.9
# Every attachment, then one per record: the first, or the one attachments.py picks.
FOLDERS = {"docket": "letters_full", "docket_first": "letters_primary", "docket_main": "letters"}


def shares(quotes: pd.DataFrame, texts: dict[str, str]) -> pd.Series:
    """Per quote, the share found in its record's text; null when the record has no text."""
    located = borrow("response-index", "locate")
    norm = {i: located.normalize(texts[i]) for i in set(quotes.record_id) & set(texts)}
    return pd.Series(
        [
            located.locate(q.excerpt, texts[q.record_id], norm[q.record_id])["share"]
            if q.record_id in norm
            else None
            for q in quotes.itertuples()
        ],
        index=quotes.index,
        dtype=float,
    )


def summarize(quotes: pd.DataFrame, share: pd.Series) -> dict:
    return {
        "quotes": len(quotes),
        "records_quoted": int(quotes.record_id.nunique()),
        "records_with_text": int(quotes.record_id[share.notna()].nunique()),
        "quotes_found": int((share >= FOUND).sum()),
        "share_found": round(float((share >= FOUND).mean()), 4),
        "share_partly_found": round(float(((share > 0) & (share < FOUND)).mean()), 4),
        "share_not_found": round(float((share.fillna(0) == 0).mean()), 4),
    }


def main() -> int:
    result: dict = {}
    for d in (LCRI, PFAS):
        quotes = pd.read_parquet(OURS / "derived" / "responses" / d / "entries.parquet")
        quotes = quotes[quotes.excerpt.fillna("").str.split().str.len() >= 8]
        result[d] = {}
        for name, folder in FOLDERS.items():
            path = DERIVED / folder / d / "letters.parquet"
            if not path.exists():
                continue
            theirs = pd.read_parquet(path)
            wanted = theirs[theirs.record_id.isin(set(quotes.record_id))]
            texts = {r.record_id: masked_like_ours(r.text) for r in wanted.itertuples()}
            result[d][name] = summarize(quotes, shares(quotes, texts))
        mine = OURS / "derived" / "letters" / d / "letters.parquet"
        if mine.exists():
            m = pd.read_parquet(mine)
            own = shares(quotes, dict(zip(m.record_id, m.text, strict=True)))
            result[d]["ours"] = summarize(quotes, own)
    path = DERIVED / "eval" / "quotes.json"
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(result, indent=2) + "\n")
    print(json.dumps(result, indent=2))
    return 0


if __name__ == "__main__":
    sys.exit(main())
