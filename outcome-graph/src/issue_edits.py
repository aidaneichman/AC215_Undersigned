"""Staff edits to themes and issues: rename, merge and split (plan item F4).

Edits are a log, one row per change, replayed on top of the built bundle. The bundle itself is never
changed, so a rebuild keeps the edits and any edit can be undone. Claims keep their ids when a rule is
rebuilt, and issues are named by a claim, so every edit is keyed on one of the two:

    rename_issue   issue, label
    merge_issues   issue (the one that stays), issues
    split_issue    issue, claims (the ones that leave), label
    rename_theme   members, label
    merge_themes   members (the one that stays), others (a member list per theme), label (optional)
    split_theme    issues (the ones that leave), label

Theme ids are renumbered by a rebuild, so a theme is saved as the issues it held (`members`) and found
again as the theme that holds most of them. When a rebuild moved things so far that an edit no longer
fits, the edit is skipped and says why; it is never guessed at.

    apply(bundle, edits) -> (edited bundle, {edit id: why it was skipped})
    view(bundle, edits)  -> the same, cached

analysis.EDITS carries view() for the calling team, so every function in analysis.py shows the result.
"""

from __future__ import annotations

import json
import threading
from collections import Counter, OrderedDict
from dataclasses import replace

import pandas as pd

import analysis as A

SIGNIFICANT = {"data", "legal", "alternative"}  # argument-graph/src/issues.py's rule
GONE = "Its claims are no longer in the analysis."
MOVED = "A rebuild put this issue inside another one."
APART = "A rebuild already separated these claims."
SCATTERED = "A rebuild spread this theme's issues over other themes."


class Skip(Exception):
    """This edit does not fit the bundle any more. The message says why."""


class Replay:
    """The groupings while the log is replayed: which issue a claim is in, which theme an issue is in."""

    def __init__(self, b: A.Bundle):
        self.b = b
        self.claim_issue = dict(b.issue_of_claim)
        self.members = {i: [b.claims["claim_id"].iat[p] for p in pos] for i, pos in b.claims_by_issue.items()}
        self.theme_of = dict(zip(b.issues["issue_id"], b.issues["theme_id"], strict=True))
        self.labels: dict[str, str] = {}
        self.names: dict[str, str] = {}
        self.new_themes: dict[str, str] = {}  # new theme -> the theme it came from
        self.parent: dict[str, str] = {}  # split-off issue -> the issue it came from
        self.dirty: set[str] = set()  # issues whose claims changed

    def issue(self, saved: str) -> str:
        if saved in self.members:
            return saved
        cur = self.claim_issue.get("C" + saved.removeprefix("I"))
        if not cur:
            raise Skip(GONE)
        return cur

    def theme(self, members: list[str]) -> str:
        now = Counter()
        for m in members:
            try:
                now[self.theme_of[self.issue(m)]] += 1
            except Skip:
                continue
        if not now:
            raise Skip(GONE)
        tid, n = now.most_common(1)[0]
        if 2 * n < sum(now.values()):
            raise Skip(SCATTERED)
        return tid

    # ---- one method per kind of edit
    def rename_issue(self, e: dict) -> None:
        if e["issue"] not in self.members:
            self.issue(e["issue"])  # says so when the claims are gone
            raise Skip(MOVED)
        self.labels[e["issue"]] = e["label"]

    def merge_issues(self, e: dict) -> None:
        into, gone = self.issue(e["issue"]), 0
        for saved in e["issues"]:
            try:
                other = self.issue(saved)
            except Skip:
                gone += 1
                continue
            if other == into:
                continue
            for c in self.members[other]:
                self.claim_issue[c] = into
            self.members[into] = self.members[into] + self.members.pop(other)
            self.theme_of.pop(other)
            self.dirty.discard(other)
            self.dirty.add(into)
        if gone == len(e["issues"]):
            raise Skip(GONE)
        if e.get("label"):
            self.labels[into] = e["label"]

    def split_issue(self, e: dict) -> None:
        cur = self.issue(e["issue"])
        move = sorted(c for c in e["claims"] if self.claim_issue.get(c) == cur)
        rest = [c for c in self.members[cur] if c not in set(move)]
        if not move or not rest:
            raise Skip(APART)
        # named by its lowest claim, like any issue, unless an issue already has that name
        new = next((i for i in ("I" + c.removeprefix("C") for c in move) if i not in self.members), None)
        if not new:
            raise Skip(APART)
        self.members[cur], self.members[new] = rest, move
        self.claim_issue.update(dict.fromkeys(move, new))
        self.theme_of[new] = self.theme_of[cur]
        self.labels[new] = e["label"]
        self.parent[new] = self.parent.get(cur, cur)
        self.dirty |= {cur, new}

    def rename_theme(self, e: dict) -> None:
        self.names[self.theme(e["members"])] = e["label"]

    def merge_themes(self, e: dict) -> None:
        into, skipped = self.theme(e["members"]), []
        for members in e["others"]:
            try:
                other = self.theme(members)
            except Skip as why:
                skipped.append(str(why))
                continue
            for i, t in self.theme_of.items():
                if t == other:
                    self.theme_of[i] = into
        if len(skipped) == len(e["others"]):
            raise Skip(skipped[0])
        if e.get("label"):
            self.names[into] = e["label"]

    def split_theme(self, e: dict) -> None:
        move = []
        for saved in e["issues"]:
            try:
                move.append(self.issue(saved))
            except Skip:
                continue
        if not move:
            raise Skip(GONE)
        new = f"T-{e['id']}"
        self.new_themes[new] = Counter(self.theme_of[i] for i in move).most_common(1)[0][0]
        self.names[new] = e["label"]
        self.theme_of.update(dict.fromkeys(move, new))


KINDS = ("rename_issue", "merge_issues", "split_issue", "rename_theme", "merge_themes", "split_theme")


def apply(b: A.Bundle, edits: list[dict]) -> tuple[A.Bundle, dict[str, str]]:
    r, skipped = Replay(b), {}
    for e in edits:
        try:
            if e["kind"] in KINDS:
                getattr(r, e["kind"])(e)
        except Skip as why:
            skipped[e["id"]] = str(why)
    return _rebuild(r), skipped


# ------------------------------------------------------------------ the tables, for what changed
def _issue_row(base: dict, iid: str, g: pd.DataFrame, size: pd.Series) -> tuple[dict, pd.Series]:
    """The counts analysis_build.issue_table keeps for one issue, from its claims."""
    g = g.assign(unit=A._units(g))
    side = g["side"]
    if g.loc[side == "against", "unit"].nunique() > g.loc[side == "for", "unit"].nunique():
        side = side.map({"for": "against", "against": "for"})  # the larger side is "for"
    fo, ag = g[side == "for"], g[side == "against"]
    camps = g.dropna(subset=["campaign_id"]).drop_duplicates("campaign_id")
    evidence = sorted({e for x in g["evidence_type"] for e in (x if x is not None else [])})
    return {
        **base, "issue_id": iid, "n_claims": len(g), "n_letters": int(g["letter_id"].nunique()),
        "n_letters_incl_copies": int(size[camps["letter_id"]].sum()) + int(g.loc[g["campaign_id"].isna(), "letter_id"].nunique()),
        "n_campaigns": len(camps), "backers": int(fo["unit"].nunique()), "opponents": int(ag["unit"].nunique()),
        "independent": int(g["unit"].nunique()), "stances": json.dumps(dict(sorted(Counter(g["stance"].fillna("other")).items()))),
        "evidence": evidence, "significant": bool(SIGNIFICANT & set(evidence)),
    }, side  # fmt: skip


def _rebuild(r: Replay) -> A.Bundle:
    b = r.b
    claims, issues = b.claims, b.issues
    if r.dirty:
        claims = claims.assign(issue_id=claims["claim_id"].map(r.claim_issue))
        size = b.letters.set_index("letter_id")["campaign_size"]
        pos = claims.groupby("issue_id").indices
        rows, sides = [], claims["side"].copy()
        for iid in sorted(r.dirty):
            base = b.issue_by_id.loc[r.parent.get(iid, iid)].to_dict()
            if iid in r.parent:  # nobody compared the new issue with the agency's asks
                base.update(ask_id=None, ask_match=None, ask_score=0.0, label_claim_id=r.members[iid][0])
            row, side = _issue_row(base, iid, claims.iloc[pos[iid]], size)
            rows.append(row)
            sides.loc[side.index] = side
        claims = claims.assign(side=sides)
        same = issues[issues["issue_id"].isin(r.members) & ~issues["issue_id"].isin(r.dirty)]
        issues = pd.concat([same, pd.DataFrame(rows)[list(issues.columns)].astype({"significant": bool})], ignore_index=True)
    else:
        issues = issues.copy()
    issues["theme_id"] = issues["issue_id"].map(r.theme_of)
    if r.labels:
        issues["label"] = issues["issue_id"].map(r.labels).fillna(issues["label"])

    n = issues["section_ref"].value_counts()
    sections = b.sections.assign(n_issues=b.sections["section_ref"].map(n).fillna(0).astype(int))
    themes = _themes(r, claims, issues)
    manifest = {**b.manifest, "counts": {**b.manifest.get("counts", {}), "issues": len(issues), "themes": len(themes)}}
    return replace(b, claims=claims, issues=issues, sections=sections, themes=themes, manifest=manifest, extra={})


def _themes(r: Replay, claims: pd.DataFrame, issues: pd.DataFrame) -> pd.DataFrame:
    """Themes whose issues are the same keep their row; the others are counted again."""
    b = r.b
    was, now = (dict(tuple(d.groupby("theme_id")["issue_id"])) for d in (b.issues, issues))
    rows = []
    theme_claims = claims["issue_id"].map(r.theme_of)
    for tid, ids in now.items():
        src = r.new_themes.get(tid, tid)
        while src in r.new_themes:
            src = r.new_themes[src]
        row = b.themes[b.themes["theme_id"] == src].iloc[0].to_dict()
        if tid not in was or set(was[tid]) != set(ids) or r.dirty & set(ids):
            g = claims[theme_claims == tid]
            top = issues[issues["theme_id"] == tid].sort_values(["independent", "issue_id"], ascending=[False, True])
            row.update(theme_id=tid, n_issues=len(ids), n_claims=len(g), independent=len(set(A._units(g))),
                       n_letters=int(g["letter_id"].nunique()), samples=top["label"].head(5).tolist(),
                       sections=[s for s, _ in Counter(g["section_ref"]).most_common()])  # fmt: skip
        row["name"] = r.names.get(tid, row["name"])
        rows.append(row)
    return pd.DataFrame(rows)[list(b.themes.columns)].sort_values("theme_id").reset_index(drop=True)


# ------------------------------------------------------------------ cached per log
_CACHE: OrderedDict[tuple, tuple[A.Bundle, A.Bundle, dict]] = OrderedDict()
_LOCK = threading.Lock()
KEEP = 8  # edited bundles kept in memory; a few teams work on a rule at once


def view(b: A.Bundle, edits: list[dict]) -> tuple[A.Bundle, dict[str, str]]:
    if not edits:
        return b, {}
    key = (b.docket, *(e["id"] for e in edits))
    with _LOCK:
        hit = _CACHE.get(key)
        if hit and hit[0] is b:  # a rebuild loads a new bundle object
            _CACHE.move_to_end(key)
            return hit[1], hit[2]
    out, skipped = apply(b, edits)
    with _LOCK:
        _CACHE[key] = (b, out, skipped)
        while len(_CACHE) > KEEP:
            _CACHE.popitem(last=False)
    return out, skipped


