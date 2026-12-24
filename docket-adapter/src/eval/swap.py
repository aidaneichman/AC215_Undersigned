"""Step 6: put DOCKET's letters through our own stages and see what changes.

Each arm is a throwaway data root under data/derived_docket/root/<arm>/: links to our rule text and
raw folder, and one letters folder. campaign-builder and passage-stage run on it as they are, as
subprocesses, then the promoted linker is scored on the passages from the letters of the 80 frozen
LCRI test passages.

    PYTHONPATH=src uv run python src/eval/swap.py

Arms:
  ours           our committed letters, run again with today's code (checks the comparison itself)
  docket         DOCKET letters as letters.py wrote them: form text and main attachment
  merged         merge.py's letters: DOCKET's where they are good, ours where they are not
  ours_common, docket_common    both, cut to the records present in both, with names and contact
                 details masked in DOCKET's the way they already are in ours
                 (the only two arms for WOTUS, where we hold 5,160 of 11,444 records)
  docket_full    DOCKET letters with every attachment, to show what the exhibits add (no linker)
"""

from __future__ import annotations

import argparse
import json
import os
import subprocess
import sys
from collections import Counter
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import pandas as pd

from eval.linker import Linker, calibrate, number, rule_from_text
from eval.metrics import jaccard, rank_of, top_k
from eval.ours import OURS, masked_like_ours, root_of
from paths import DATA, DERIVED, LCRI, REPO, borrow

PROPOSAL = "2023-26148"
PREDICTIONS = REPO / "docs" / "evidence" / "linker-train" / "in-pre" / "predictions.jsonl"
SAME_PASSAGE = 0.5


def make_root(root: Path, docket: str, letters: pd.DataFrame, data: Path = DATA) -> Path:
    """A data folder with our raw/ inputs linked in and these letters."""
    raw = root / "raw"
    raw.mkdir(parents=True, exist_ok=True)
    for name in ("federal_register", docket):
        link = raw / name
        if not link.is_symlink() and (data / "raw" / name).exists():
            link.symlink_to((data / "raw" / name).resolve())
    folder = root / "derived" / "letters" / docket
    folder.mkdir(parents=True, exist_ok=True)
    letters.to_parquet(folder / "letters.parquet", index=False)
    return root


def run_stage(container: str, root: Path, docket: str, **settings: str) -> None:
    """One of our containers, on that root. Every setting it reads is given here, so a developer's
    .env cannot change the run; no key is passed on."""
    keep = {k: os.environ[k] for k in ("PATH", "HOME", "TMPDIR") if k in os.environ}
    blank = dict.fromkeys(
        ("MEANING_PASS", "RULE_DOCUMENTS", "MINHASH_THRESHOLD", "CONTAINMENT_THRESHOLD"), ""
    )
    path = f"{REPO / container / 'src'}{os.pathsep}{REPO / 'rule-passages' / 'src'}"
    env = keep | blank | {"DATA_DIR": str(root), "DOCKET_IDS": docket, "PYTHONPATH": path}
    script = REPO / container / "src" / "main.py"
    subprocess.run([sys.executable, str(script)], env=env | settings, cwd=root, check=True)


def stages(root: Path, docket: str) -> dict:
    """Both groupers, then the passage stage on the default grouper's result."""
    out = {}
    summary = root / "derived" / "campaigns" / docket / "summary.json"
    for method in ("exact", "containment"):
        run_stage("campaign-builder", root, docket, GROUPING_METHOD=method)
        s = json.loads(summary.read_text())
        out[method] = {k: s[k] for k in ("letters", "groups", "letters_grouped", "bcubed")}
    run_stage("passage-stage", root, docket)
    s = json.loads((root / "derived" / "passages" / docket / "summary.json").read_text())
    out["passages"] = {
        k: s[k]
        for k in ("passages", "passages_with_citation", "links", "links_resolved", "sections_cited")
    }
    return out


def committed(ours: Path, docket: str) -> dict:
    c = json.loads((ours / "derived" / "campaigns" / docket / "summary.json").read_text())
    p = json.loads((ours / "derived" / "passages" / docket / "summary.json").read_text())
    keys = ("passages", "passages_with_citation", "links", "links_resolved", "sections_cited")
    return {
        "containment": {k: c[k] for k in ("letters", "groups", "letters_grouped", "bcubed")},
        "passages": {k: p[k] for k in keys},
    }


def tables(root: Path, docket: str) -> tuple[pd.DataFrame, pd.DataFrame]:
    base = root / "derived" / "passages" / docket
    return pd.read_parquet(base / "passages.parquet"), pd.read_parquet(base / "links.parquet")


def test_items(predictions: Path, docket: str) -> list[dict]:
    rows = [json.loads(line) for line in predictions.read_text().splitlines()]
    return [r for r in rows if r["docket"] == docket and r["split"] == "test"]


def candidates(root: Path, docket: str, wanted: set[tuple[str, str]]) -> dict:
    """(letter, cited section) -> that letter's passages that cite the section."""
    passages, links = tables(root, docket)
    links = links.dropna(subset=["section_ref"]).assign(s=lambda d: d.section_ref.map(number))
    text = passages.set_index("passage_id")
    out: dict[tuple[str, str], list[dict]] = {}
    for r in links.drop_duplicates(["passage_id", "s"]).itertuples():
        if (r.letter_id, r.s) in wanted:
            row = text.loc[r.passage_id]
            out.setdefault((r.letter_id, r.s), []).append(
                {"text": row.text, "masked": row.text_masked}
            )
    return out


def score_test(linker: Linker, items: list[dict], ours: dict, theirs: dict) -> dict:
    """The frozen test passages, on our text and on DOCKET's.

    The frozen passages' own text is in the bucket. What the repository keeps is the letter and the
    section each one cites, so an item stands for the passages of that letter that cite that
    section. An item maps when both sides have such a passage and the closest pair shares half its
    words. Every mapped item is scored on that closest pair."""
    pairs: dict[tuple[str, str], tuple[dict, dict]] = {}
    for key in ours.keys() & theirs.keys():
        best = max(
            ((jaccard(a["text"], b["text"]), a, b) for a in ours[key] for b in theirs[key]),
            key=lambda x: x[0],
        )
        if best[0] >= SAME_PASSAGE:
            pairs[key] = best[1:]
    keys = list(pairs)
    ranks = {}
    for side in (0, 1):
        ranked = linker.ranked([pairs[k][side]["masked"] for k in keys]) if keys else []
        ranks[side] = {k: rank_of(k[1], r) for k, r in zip(keys, ranked, strict=True)}
    mapped = [i for i in items if (i["comment"], i["label"]) in pairs]
    lost = Counter(i["comment"] for i in items if (i["comment"], i["label"]) not in pairs)
    share = lambda r, k: round(top_k(r, k), 4) if r else None  # noqa: E731
    published = [i["rank"] for i in mapped]
    out = {
        "test_passages": len(items),
        "found_in_ours": sum((i["comment"], i["label"]) in ours for i in items),
        "found_in_docket": sum((i["comment"], i["label"]) in theirs for i in items),
        "mapped": len(mapped),
        "distinct_letter_section_pairs": len(keys),
        "unmapped_by_letter": dict(lost),
        "published_all_80": {f"top{k}": share([i["rank"] for i in items], k) for k in (1, 5)},
        "published_same_items": {f"top{k}": share(published, k) for k in (1, 5)},
    }
    for side, name in ((0, "ours"), (1, "docket")):
        weighted = [ranks[side][(i["comment"], i["label"])] for i in mapped]
        out[name] = {f"top{k}": share(weighted, k) for k in (1, 5)}
        out[f"{name}_by_pair"] = {f"top{k}": share(list(ranks[side].values()), k) for k in (1, 5)}
    return out


def grouping_agreement(ours: Path, theirs: Path, docket: str) -> dict:
    """B-cubed of DOCKET's campaigns with ours standing in as the reference. EPA's own grouping is
    absent on this docket, so this says how alike the two are, not which is right."""
    score = borrow("campaign-builder", "bcubed").bcubed
    as_dict = lambda p: {  # noqa: E731
        r.letter_id: None if pd.isna(r.campaign_id) else r.campaign_id
        for r in pd.read_parquet(
            p / "derived" / "campaigns" / docket / "assignments.parquet"
        ).itertuples()
    }
    s = score(as_dict(theirs), as_dict(ours))
    return {
        "letters_scored": s.n_scored,
        "precision": round(s.precision, 4),
        "recall": round(s.recall, 4),
        "f1": round(s.f1, 4),
    }


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    ap.add_argument("--docket", default=LCRI)
    ap.add_argument("--no-full", action="store_true", help="skip the every-attachment arm")
    args = ap.parse_args(argv)
    d, base = args.docket, DERIVED / "root"
    root, masked = root_of(d)
    ours = pd.read_parquet(root / "derived" / "letters" / d / "letters.parquet")
    theirs = pd.read_parquet(DERIVED / "letters" / d / "letters.parquet")
    both = set(ours.letter_id) & set(theirs.letter_id)
    arms = {
        "ours": ours,
        "docket": theirs,
        "ours_common": ours[ours.letter_id.isin(both)],
        "docket_common": theirs[theirs.letter_id.isin(both)].assign(
            text=lambda t: [masked_like_ours(x) if masked else x for x in t.text]
        ),
    }
    merged = DERIVED / "merged" / d / "letters.parquet"
    if merged.exists():
        arms["merged"] = pd.read_parquet(merged)
    if len(theirs) > 2 * len(ours):  # we collected only part of this docket: compare that part
        for arm in ("ours", "docket", "merged"):
            arms.pop(arm, None)
    full = DERIVED / "letters_full" / d / "letters.parquet"
    if full.exists() and not args.no_full:
        arms["docket_full"] = pd.read_parquet(full)
    result: dict = {"docket_id": d}
    if masked:
        result["ours_committed"] = committed(OURS, d)
    with ThreadPoolExecutor(3) as pool:  # each arm has its own root
        done = pool.map(lambda a: stages(make_root(base / a, d, arms[a]), d), arms)
        result["arms"] = dict(zip(arms, done, strict=True))
    result["campaign_agreement_common_letters"] = grouping_agreement(
        base / "ours_common", base / "docket_common", d
    )
    if d == LCRI:
        result |= linker_results(d, base)
    path = DERIVED / "eval" / f"swap_{d}.json"
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(result, indent=2) + "\n")
    print(json.dumps(result, indent=2))
    return 0


def linker_results(d: str, base: Path) -> dict:
    linker = Linker(rule_from_text(d, PROPOSAL, DATA / "raw" / "federal_register"))
    passages, _ = tables(OURS, d)
    links = pd.read_parquet(OURS / "derived" / "model_links" / d / "links.parquet")
    result = {"rebuilt_windows_vs_committed_links": calibrate(linker, passages, links)}
    items = test_items(PREDICTIONS, d)
    wanted = {(i["comment"], i["label"]) for i in items}
    mine = candidates(OURS, d, wanted)
    result["linker_test"] = score_test(linker, items, mine, candidates(base / "docket", d, wanted))
    if (base / "merged").exists():  # its "docket" side is the merged letters
        result["linker_test_merged"] = score_test(
            linker, items, mine, candidates(base / "merged", d, wanted)
        )
    return result


if __name__ == "__main__":
    sys.exit(main())
