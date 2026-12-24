"""Step 7: DOCKET's own findings next to ours, for the rules where we have results.

    PYTHONPATH=src uv run python src/eval/versus.py

links      DOCKET matches comment claims to provisions of the proposed rule. Our linker ranks the
           sections of the same proposal for the same claim sentences (a model wrote them for
           DOCKET). Only the matches DOCKET confirmed (llm_label 1) are used.
cited      LCRI only: the sections each letter cites by number, which our passage stage reads with
           plain rules, next to the sections DOCKET links the letter to.
changes    DOCKET's proposed-to-final status of every provision, next to our paragraph diff
           (rule_diff.parquet) and the asks our outcome graph marks as changing the rule. What
           DOCKET calls removed is looked for in the final rule. Reads the committed graph;
           nothing is rebuilt.
responses  how many of DOCKET's agency responses are distinct, and are found in the document they
           are filed under.
labels     20 of the change labels on EPA rules drawn at random, each read against its own reason.
           The reading is label_verdicts.json, keyed by a hash of the row so that no DOCKET text is
           in git. `--sample` writes the rows to read to eval/label_sample.json.

Results go to data/derived_docket/eval/versus.json.
"""

from __future__ import annotations

import argparse
import hashlib
import json
import random
import re
import sys
from collections import Counter
from pathlib import Path

import pandas as pd

from eval.linker import Linker, number, rule_from_diff
from eval.metrics import words
from eval.ours import OURS
from paths import DERIVED, EXTERNAL, LCRI, LCRR, PFAS
from release import CACHE

DOCKETS = (LCRI, LCRR, PFAS)
SECTION = re.compile(r"(\d{1,4}\.\d{1,5})")
SAMPLE, SEED = 20, 215
VERDICTS = Path(__file__).with_name("label_verdicts.json")
SAME, PART = 0.9, 0.6


def section_of(ref: str | None) -> str | None:
    """'§ 141.81(b)(3)(iii)' -> '141.81'."""
    m = SECTION.search(ref if isinstance(ref, str) else "")
    return m.group(1) if m else None


def table(docket: str, name: str, source: Path = EXTERNAL) -> pd.DataFrame:
    return pd.read_parquet(source / docket / "release" / f"{name}.parquet")


# ---------------------------------------------------------------- links
def claims_by_section(pairs: pd.DataFrame) -> list[dict]:
    """One row per claim: its text, and every section DOCKET matched it to, most matches first."""
    out: dict[str, dict] = {}
    for p in pairs[pairs.llm_label == 1].to_dict("records"):
        s = section_of(p["unit_section"])
        if s is None:
            continue
        row = out.setdefault(p["claim_id"], {"text": p["claim_text"], "sections": Counter()})
        row["sections"][s] += 1
    return [
        {"claim_id": k, "text": v["text"], "sections": [s for s, _ in v["sections"].most_common()]}
        for k, v in out.items()
    ]


def link_agreement(claims: list[dict], ranked: list[list[str]]) -> dict:
    """How often our first section, or one of our first five, is one DOCKET matched.

    DOCKET can only match sections it cut units from, so agreement is also given with our ranking
    cut to those sections. `always_the_commonest` is what naming one section every time would
    score.
    """
    offered = Counter(s for c in claims for s in c["sections"])
    within = [[s for s in r if s in offered] for r in ranked]
    n = len(claims)

    def share(rs: list[list[str]], k: int) -> float:
        hits = [bool(set(r[:k]) & set(c["sections"])) for c, r in zip(claims, rs, strict=True)]
        return round(sum(hits) / n, 4)

    by_section = {}
    for s, count in offered.most_common():
        mine = [r for c, r in zip(claims, ranked, strict=True) if s in c["sections"]]
        cut = [r for c, r in zip(claims, within, strict=True) if s in c["sections"]]
        by_section[s] = {
            "claims": count,
            "our_first_section": round(sum(r[0] == s for r in mine) / count, 4),
            "our_first_among_docket_sections": round(sum(r[0] == s for r in cut) / count, 4),
        }
    return {
        "claims": n,
        "sections_docket_offers": len(offered),
        "sections_we_rank": len(ranked[0]) if ranked else 0,
        "top1": share(ranked, 1),
        "top5": share(ranked, 5),
        "top1_among_docket_sections": share(within, 1),
        "always_the_commonest": round(offered.most_common(1)[0][1] / n, 4) if n else None,
        "our_first_section_not_offered_by_docket": round(
            sum(r[0] not in offered for r in ranked) / n, 4
        ),
        "our_first_section": dict(Counter(r[0] for r in ranked).most_common()),
        "by_section": by_section,
    }


def linked_letters(pairs: pd.DataFrame, claims: pd.DataFrame, clusters: pd.DataFrame) -> set:
    """(letter, section) for every confirmed match, given to each letter of the claim's cluster:
    DOCKET reads one letter per group of near-identical ones."""
    hits = pairs[pairs.llm_label == 1].dropna(subset=["claim_key"])
    hits = hits.assign(section=hits.unit_section.map(section_of)).dropna(subset=["section"])
    owner = claims.drop_duplicates("claim_key")[["claim_key", "cluster_key"]]
    found = hits[["claim_key", "section"]].merge(owner, on="claim_key")
    found = found.merge(clusters[["cluster_key", "document_id"]], on="cluster_key")
    return set(zip(found.document_id, found.section, strict=True))


def cited_overlap(cited: set, linked: set) -> dict:
    """Letter and section pairs in both, and in one only."""
    covered = {s for _, s in linked}
    reachable = {p for p in cited if p[1] in covered}
    return {
        "pairs_cited": len(cited),
        "pairs_docket_links": len(linked),
        "in_both": len(cited & linked),
        "share_of_cited_found": round(len(cited & linked) / len(cited), 4) if cited else None,
        "sections_docket_links": sorted(covered),
        "cited_in_those_sections": len(reachable),
        "of_those_found": round(len(reachable & linked) / len(reachable), 4) if reachable else None,
    }


# ---------------------------------------------------------------- changes


def removed_check(rows: pd.DataFrame, proposed: pd.DataFrame, diff: pd.DataFrame) -> dict:
    """Are the provisions DOCKET calls removed gone? Each one's text is looked for in the final
    rule's paragraphs of the same section, by the share of its longer words the best one holds."""
    text = dict(zip(proposed.unit_id, proposed.obligation_text, strict=True))
    kept = diff[diff.final.notna()]
    found = Counter(still_there=0, partly_there=0, not_there=0)
    for r in rows[rows.survival_status == "removed"].itertuples():
        want = long_words(text.get(r.proposed_unit_id))
        near = kept[kept.section == section_of(r.section)].final
        share = max((len(want & long_words(p)) / len(want) for p in near), default=0) if want else 0
        found[
            "still_there" if share >= SAME else "partly_there" if share >= PART else "not_there"
        ] += 1
    return dict(found)


def long_words(text: str | None) -> set[str]:
    return {w for w in words(text if isinstance(text, str) else "") if len(w) > 3}


def change_overlap(rows: pd.DataFrame, diff: pd.DataFrame, graph: dict, details: dict) -> dict:
    changed = diff[diff.op != "unchanged"]
    asks = {n["id"]: n for n in graph["nodes"] if n["kind"] == "ask"}
    about: dict[str, set[str]] = {}
    for e in graph["edges"]:
        if e["kind"] == "about":
            about.setdefault(e["source"], set()).add(e["target"].removeprefix("sec:"))
    with_change = {i for i in asks if (details.get(i) or {}).get("final_rule_change")}
    rows = rows[rows.survival_status != "survived"]
    theirs = Counter(s for s in rows.section.map(section_of) if isinstance(s, str))
    per_section = changed.groupby("section").size()
    in_both = sorted(set(theirs) & set(per_section.index))
    return {
        "docket_changes": len(rows),
        "docket_status": dict(Counter(rows.survival_status)),
        "docket_sections": dict(theirs),
        "changes_in_a_section_we_show_changed": sum(theirs[s] for s in in_both),
        "our_changed_paragraphs": len(changed),
        "our_sections_with_changes": len(per_section),
        "our_changed_paragraphs_in_sections_docket_has": int(per_section[in_both].sum()),
        "sections_only_we_have": {
            s: int(n)
            for s, n in per_section.sort_values(ascending=False).items()
            if s not in theirs
        },
        "sections_only_docket_has": sorted(set(theirs) - set(per_section.index)),
        "our_asks": len(asks),
        "our_asks_that_changed_the_rule": len(with_change),
        "of_those_tied_to_a_section": sum(bool(about.get(i)) for i in with_change),
        "of_those_in_a_section_docket_has": sum(
            bool(about.get(i, set()) & set(theirs)) for i in with_change
        ),
    }


# ---------------------------------------------------------------- responses


def plain(text: str | None) -> str:
    text = re.sub(r"<<PAGE \d+>>", "", text if isinstance(text, str) else "")
    return re.sub(r"[^a-z0-9]+", "", text.lower())


def response_check(rows: pd.DataFrame, documents: pd.DataFrame, links: pd.DataFrame) -> dict:
    """Is each distinct response really in the rule it is filed under? Its first 80 letters and
    digits are looked for there, so line breaks and punctuation do not matter."""
    text = {r.document_id: plain(r.text) for r in documents.itertuples()}
    kept = rows.dropna(subset=["response_to_comment"])
    kept = kept.drop_duplicates(["document_id", "content_of_comment"])
    found = [
        plain(r.content_of_comment)[:80] in text.get(r.document_id, "") for r in kept.itertuples()
    ]
    return {
        "rows": len(rows),
        "distinct": len(kept),
        "found_in_its_document": sum(found),
        "links_to_comments": len(links),
        "links_from_another_docket": int((links.match_scope == "cross_docket").sum()),
        "comments_linked": int(links.document_id.nunique()),
    }


# ---------------------------------------------------------------- labels


def row_key(row: dict) -> str:
    return hashlib.sha1(f"{row['proposed_unit_id']}|{row['final_unit_id']}".encode()).hexdigest()[
        :12
    ]


def draw(rows: list[dict], n: int = SAMPLE, seed: int = SEED) -> list[dict]:
    labelled = sorted((r for r in rows if r["label"]), key=row_key)
    return random.Random(seed).sample(labelled, min(n, len(labelled)))


def label_check(rows: list[dict], verdicts: dict[str, str]) -> dict:
    sample = draw(rows)
    read = [verdicts.get(row_key(r), "unread") for r in sample]
    relabelled = [r["label"] != r["original_label"] for r in sample]
    pairs = list(zip(read, relabelled, strict=True))
    return {
        "rows": len(rows),
        "rows_relabelled_by_docket": sum(r["label"] != r["original_label"] for r in rows),
        "sample": len(sample),
        "verdicts": dict(Counter(read)),
        "sample_relabelled": sum(relabelled),
        "contradictions_among_relabelled": sum(v == "contradicts" and c for v, c in pairs),
        "contradictions_among_the_rest": sum(v == "contradicts" and not c for v, c in pairs),
    }


def labelled_rows(path: Path) -> list[dict]:
    """The change labels DOCKET gives EPA rules, under short names."""
    names = {
        "modification_label": "label",
        "modification_original_label": "original_label",
        "modification_reason": "reason",
    }
    keep = ["docket_id", "proposed_unit_id", "final_unit_id", "section", *names]
    rows = pd.read_parquet(path, columns=keep).rename(columns=names)
    rows = rows[rows.label.notna()]
    return rows.astype(object).where(rows.notna(), None).to_dict("records")


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    ap.add_argument("--sample", action="store_true", help="only write the 20 rows to read")
    args = ap.parse_args(argv)
    out = DERIVED / "eval"
    out.mkdir(parents=True, exist_ok=True)
    epa = "agency=epa"
    link = "links/proposed_to_final_provision"
    labels = labelled_rows(CACHE / link / epa / "proposed_to_final_provision.parquet")
    if args.sample:
        units = pd.concat(
            pd.read_parquet(
                CACHE / f"provisions/{s}" / epa / "units.parquet",
                columns=["unit_id", "obligation_text"],
            )
            for s in ("proposed", "final")
        ).drop_duplicates("unit_id")
        text = dict(zip(units.unit_id, units.obligation_text, strict=True))
        rows = [
            {
                "key": row_key(r),
                **{k: r[k] for k in ("section", "label", "original_label", "reason")},
                "proposed": text.get(r["proposed_unit_id"]),
                "final": text.get(r["final_unit_id"]),
            }
            for r in draw(labels)
        ]
        (out / "label_sample.json").write_text(json.dumps(rows, indent=2) + "\n")
        print(f"{len(rows)} rows in {out / 'label_sample.json'}")
        return 0

    base = OURS / "derived"
    result: dict = {"links": {}, "changes": {}, "responses": {}}
    for d in DOCKETS:
        rule_diff = base / "responses" / d / "rule_diff.parquet"
        diff = pd.read_parquet(rule_diff)
        pairs = table(d, "links_claim_to_proposed_provision")
        claims = claims_by_section(pairs)
        ranked = Linker(rule_from_diff(rule_diff)).ranked([c["text"] for c in claims])
        result["links"][d] = link_agreement(claims, ranked)
        rows = table(d, "links_proposed_to_final_provision")
        folder = base / "outcomes" / d
        result["changes"][d] = change_overlap(
            rows,
            diff,
            json.loads((folder / "graph.json").read_text()),
            json.loads((folder / "details.json").read_text()),
        ) | {"removed_check": removed_check(rows, table(d, "provisions_proposed"), diff)}
        if d == LCRI:
            own = pd.read_parquet(base / "passages" / d / "links.parquet")
            own = own.dropna(subset=["section_ref"])
            cited = set(zip(own.letter_id, own.section_ref.map(number), strict=True))
            linked = linked_letters(pairs, table(d, "claims"), table(d, "comment_clusters"))
            result["cited"] = {"docket_id": d, **cited_overlap(cited, linked)}
    for d in sorted(p.parent.name for p in EXTERNAL.glob("*/release")):
        documents = pd.concat([table(d, "proposals"), table(d, "final_rules")])
        result["responses"][d] = response_check(
            table(d, "responses"), documents, table(d, "links_response_to_comment")
        )
    verdicts = json.loads(VERDICTS.read_text()) if VERDICTS.exists() else {}
    result["labels"] = label_check(labels, verdicts)
    (out / "versus.json").write_text(json.dumps(result, indent=2) + "\n")
    print(json.dumps(result, indent=2))
    return 0


if __name__ == "__main__":
    sys.exit(main())
