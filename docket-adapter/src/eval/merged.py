"""Steps 4 and 5, checked on the merged letters.

    PYTHONPATH=src uv run python src/eval/merged.py      # LCRI, after merge.py

  masking      the DOCKET letters in the merged layer against ours, next to the same comparison
               with eval/ours.py's masking. merge.py also masks names from the titles, so a drop
               here would mean it blanks words it should not.
  commenters   whether commenters.parquet names an organization where the agency's response document
               does, and whether every organization we show today is still there; then the same
               with --no-filed-as. filed_as_against_the_agency compares each name that only
               `filed_as` gives with the agency's. Names our published copy of the response
               document hides behind "Individual commenter" cannot be compared, and are listed

Writes data/derived_docket/eval/merged_<docket>.json.
"""

from __future__ import annotations

import argparse
import json
import re
import sys

import pandas as pd

from commenters_out import commenter_rows
from eval.metrics import jaccard
from eval.ours import masked_like_ours, root_of
from gaps import NOT_NAMED
from letters import load_rows
from paths import DERIVED, EXTERNAL, LCRI
from snapshot import PUBLIC_SUBMISSION


def agreement(ours: dict[str, str], theirs: dict[str, str]) -> dict:
    s = pd.Series({i: jaccard(ours[i], theirs[i]) for i in sorted(ours.keys() & theirs.keys())})
    return {
        "letters": len(s),
        "median": round(float(s.median()), 4),
        "mean": round(float(s.mean()), 4),
        "at_least_0.9": round(float((s >= 0.9).mean()), 4),
        "under_0.5": int((s < 0.5).sum()),
    }


def masking(ours: pd.DataFrame, raw: pd.DataFrame, merged: pd.DataFrame, sources: pd.DataFrame):
    ids = set(sources.letter_id[sources.source == "docket"])
    mine = dict(zip(ours.letter_id, ours.text, strict=True))
    before = raw[raw.letter_id.isin(ids)]
    after = merged[merged.letter_id.isin(ids)]
    evaluation = {r.letter_id: masked_like_ours(r.text) for r in before.itertuples()}
    return {
        "docket_letters": len(ids),
        "masked_by_eval_ours": agreement(mine, evaluation),
        "masked_by_merge": agreement(mine, dict(zip(after.letter_id, after.text, strict=True))),
    }


def coverage(
    found: pd.DataFrame, reference: pd.DataFrame | None, shown: pd.DataFrame | None
) -> dict:
    org = found.dropna(subset=["organization"]).set_index("record_id").organization
    out = {"rows": len(found), "with_an_organization": len(org)}
    if reference is not None:
        named = reference.dropna(subset=["organization"])
        named = named[~named.organization.str.contains(NOT_NAMED, case=False, regex=True)]
        ids = set(named.record_id) & set(found.record_id)
        out["named_by_the_agency"] = len(ids)
        out["found"] = len(ids & set(org.index))
        out["share"] = round(out["found"] / len(ids), 4)
    if shown is not None:
        today = shown.dropna(subset=["organization"])
        today = today[today.record_id.isin(set(found.record_id))]
        out["shown_today"] = len(today)
        out["same_name"] = int(
            sum(org.get(i) == o for i, o in zip(today.record_id, today.organization, strict=True))
        )
        out["some_name"] = int(today.record_id.isin(org.index).sum())
    return out


def _same(name: str) -> str:
    name = re.sub(r"\([^)]*\)|,? et al\.?.*$", "", name.casefold())
    return re.sub(r"\W", "", name)


def precision(rows: list[dict], reference: pd.DataFrame | None) -> dict | None:
    """Each name from `filed_as` next to the agency's names for that record."""
    if reference is None:
        return None
    named = reference.dropna(subset=["organization"]).groupby("record_id").organization
    agency = {i: set(g) for i, g in named}
    correct = unnamed = 0
    different, hidden = [], []
    for r in rows:
        if r["method"] != "filed_as":
            continue
        theirs = {n for n in agency.get(r["record_id"], ()) if not re.match(NOT_NAMED, n, re.I)}
        # "City of Toytown, Texas" is the agency's "City of Toytown"
        mine = {_same(r["organization"]), _same(r["organization"].split(",")[0])}
        if r["record_id"] not in agency:
            unnamed += 1
        elif not theirs:
            hidden.append([r["record_id"], r["organization"]])
        elif mine & {_same(n) for n in theirs}:
            correct += 1
        else:
            different.append([r["record_id"], r["organization"], sorted(theirs)])
    return {
        "correct": correct,
        "different_name": different,
        "hidden_in_our_copy": hidden,
        "not_named_by_the_agency": unnamed,
    }


def _read(path) -> pd.DataFrame | None:
    return pd.read_parquet(path) if path.exists() else None


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    ap.add_argument("--docket", default=LCRI)
    d = ap.parse_args(argv).docket
    folder = DERIVED / "merged" / d
    committed = DERIVED / "ours" / "derived"
    reference = _read(committed / "responses" / d / "entries.parquet")
    shown = _read(committed / "analysis" / d / "letters.parquet")
    comments = load_rows(EXTERNAL, d)
    comments = comments[comments["Document Type"] == PUBLIC_SUBMISSION].to_dict("records")
    result = {
        "docket_id": d,
        "commenters": coverage(pd.read_parquet(folder / "commenters.parquet"), reference, shown),
        "commenters_title_rules_only": coverage(
            pd.DataFrame(commenter_rows(comments, filed_as=False)), reference, shown
        ),
        "filed_as_against_the_agency": precision(commenter_rows(comments), reference),
    }
    root, masked = root_of(d)
    ours = _read(root / "derived" / "letters" / d / "letters.parquet")
    if masked and ours is not None:
        result["masking"] = masking(
            ours,
            pd.read_parquet(DERIVED / "letters" / d / "letters.parquet"),
            pd.read_parquet(folder / "letters.parquet"),
            pd.read_parquet(folder / "sources.parquet"),
        )
    (DERIVED / "eval" / f"merged_{d}.json").write_text(json.dumps(result, indent=2) + "\n")
    print(json.dumps(result, indent=2))
    return 0


if __name__ == "__main__":
    sys.exit(main())
