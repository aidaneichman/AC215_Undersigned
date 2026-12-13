"""The analysis bundle for one rule, as Oversight serves it (plan items F0 to F6 and H3).

src/analysis_build.py writes the bundle from the argument graph; docs/analysis-bundle.md is its
schema. This module only reads it. Every function takes the docket id and returns plain dicts and
lists, so the pages, the response workspace and the Copilot can share it:

    available()                       dockets with a bundle
    overview(docket)                  counts, build facts and the coverage meter
    sections(docket, q)               rule sections, most-argued first by default
    themes(docket)                    the theme grid, with each icon's SVG
    organizations(docket, q)          organizations (never individuals) and what they raised
    commenter_types(docket)           states, utilities, individuals, ...
    issues(docket, ...)               issues filtered by section, theme, organization, type or text
    issue(docket, issue_id)           one issue: backers, opponents, campaigns, nearest agency ask
    claims_for_issue(docket, id)      every claim in an issue, with its quote
    letters_for_issue(docket, id)     every letter in an issue, campaign copies grouped
    item_neighbourhood(docket, kind, id, cap)   the capped radial graph around any item
    coverage(docket, moves)           letters placed in an issue, in "no specific issue", unread
    unplaced_letters(docket, moves)   the letters the meter counts, for staff to place by hand
    resolve_issue(docket, id)         the current id for an issue id saved before a rebuild
    letter(docket, letter_id)         one letter's claims and issues
    public_issues(docket, ...)        the issues a signed-out visitor sees, with checked answers only
    public_view(docket)               H3: what was raised and how the agency answered, no staff data

`moves` is {letter_id: issue_id or None}, the staff's manual placements (analysis_api.py keeps
them in Postgres). An independent backer is a distinct letter, with a campaign's copies counted
as one: the same rule as argument-graph/src/issues.py.
"""

from __future__ import annotations

import json
import re
import threading
from collections.abc import Callable
from contextvars import ContextVar
from dataclasses import dataclass, field
from functools import cached_property
from pathlib import Path

import numpy as np
import pandas as pd

import config
import section_links
from build import stakeholder

ROOT = Path(__file__).resolve().parents[2]
SCHEMA_VERSION = 1

# Commenter types, in the order the page lists them. The keys are build.stakeholder()'s, plus
# "tribe", which states and tribes need for their own analysis.
TYPES = [
    ("state", "States"), ("tribe", "Tribes"), ("local", "Local government"), ("utility", "Utilities"),
    ("trade", "Trade groups"), ("industry", "Industry"), ("advocacy", "Advocacy groups"),
    ("academic", "Academic"), ("federal", "Federal"), ("labor", "Labor"), ("other", "Other organizations"),
    ("individual", "Individuals"), ("unknown", "Anonymous"),
]  # fmt: skip
TYPE_LABEL = dict(TYPES)
TRIBE = re.compile(r"\btrib(e|es|al)\b|\bnation\b|\bpueblo\b|\brancheria\b|\bband of\b|indian community", re.IGNORECASE)
NO_ISSUE = "none"  # the "no specific issue" group
MORE_ITEMS = 200  # how many folded items a graph carries; issues() pages through all of them
KINDS = ("section", "theme", "organization", "type", "issue")


# ------------------------------------------------------------------ who sent a letter
def organization_from_title(title: str) -> str:
    """Regulations.gov titles a comment "Comment submitted by X" or "Mass Comment Campaign sponsored
    by X". Returns X, or "" for anonymous comments and campaigns with no named sponsor."""
    t = (title or "").strip()
    if re.match(r"anonymous", t, re.IGNORECASE) or re.search(r"sponsoring organization unknown", t, re.IGNORECASE):
        return ""
    if re.search(r"public hearing", t, re.IGNORECASE):
        return "Public hearing transcript"
    t = re.sub(r"\s*\((e-?mail|web|paper)\)$", "", t, flags=re.IGNORECASE)
    t = re.sub(r"^(comment submitted (by|bt)|mass comment campaign sponsored by)\s*", "", t, flags=re.IGNORECASE)
    return t.strip()


# The classifier reads two to four capitalized words as a person and everything else unmatched as
# "other". These two checks fix the cases it gets wrong in letter titles, where names are typed by the
# sender: a person in lower case, a couple, or a name with a degree must never be listed as an
# organization, and a few organizations look like names.
ORG_LIKE_NAME = [
    (re.compile(r"\bwater board\b", re.IGNORECASE), "utility"),
    (re.compile(r"^AFT\b"), "labor"),
    (re.compile(r"\b(board|commons|center|committee|club|ministr(y|ies)|project|network)\b|^children's\b", re.IGNORECASE), "other"),
]  # fmt: skip
PERSON = re.compile(
    r"surname|illegible|,?\s(md|m\.d\.|phd|ph\.d\.|rn|esq|jr|sr)\b\.?|^[a-z'\-]+ (and|&) [a-z'\-]+ [a-z'\-]+$", re.IGNORECASE)
# a surname the classifier reads as a chamber of commerce
CHAMBERS = re.compile(r"^[a-z'\-]+( [a-z]\.?)? chambers$", re.IGNORECASE)
ORG_WORD = re.compile(r"\b(of|the|for|on|to|in)\b|\d", re.IGNORECASE)


def commenter_type(org: str) -> str:
    """Oversight's classifier (build.stakeholder), with tribes checked first and people told apart
    from organizations in names the sender typed."""
    if org and TRIBE.search(org):
        return "tribe"
    if org and CHAMBERS.search(org):
        return "individual"
    kind = stakeholder(org)
    if kind == "individual":
        return next((k for rx, k in ORG_LIKE_NAME if rx.search(org)), kind)
    if kind == "other":
        words = org.split()
        if PERSON.search(org) or (
            2 <= len(words) <= 4 and not ORG_WORD.search(org) and any(w[0].islower() for w in words)
        ):
            return "individual"
    return kind


# ------------------------------------------------------------------ loading
def data_root() -> Path:
    return config.DATA_ROOT or ROOT / "data" / "derived"


def bundle_dir(docket: str) -> Path:
    return data_root() / "analysis" / docket


def available() -> list[str]:
    base = data_root() / "analysis"
    return sorted(p.parent.name for p in base.glob("*/manifest.json")) if base.exists() else []


@dataclass
class Bundle:
    docket: str
    dir: Path
    manifest: dict
    claims: pd.DataFrame
    issues: pd.DataFrame
    themes: pd.DataFrame
    sections: pd.DataFrame
    organizations: pd.DataFrame
    letters: pd.DataFrame
    asks: pd.DataFrame
    icons: dict
    extra: dict = field(default_factory=dict)

    @cached_property
    def issue_by_id(self) -> pd.DataFrame:
        return self.issues.set_index("issue_id", drop=False)

    @cached_property
    def claims_by_issue(self) -> dict[str, np.ndarray]:
        return {k: v for k, v in self.claims.groupby("issue_id").indices.items()}

    @cached_property
    def issue_of_claim(self) -> dict[str, str]:
        return dict(zip(self.claims["claim_id"], self.claims["issue_id"], strict=True))

    @cached_property
    def letter_by_id(self) -> pd.DataFrame:
        return self.letters.set_index("letter_id", drop=False)

    @cached_property
    def section_by_ref(self) -> dict[str, dict]:
        cols = ["section_ref", "label", "title"]
        return {r["section_ref"]: r for r in self.sections[cols].to_dict("records")}

    @cached_property
    def ask_by_id(self) -> dict[str, dict]:
        return {r["ask_id"]: r for r in self.asks.to_dict("records")} if len(self.asks) else {}

    @cached_property
    def auto_issues(self) -> dict[str, set[str]]:
        """letter_id -> issues it belongs to from its claims. A campaign is assigned as one: every
        copy gets the issues of every letter in the campaign."""
        by_letter: dict[str, set[str]] = {}
        for lid, iid in zip(self.claims["letter_id"], self.claims["issue_id"], strict=True):
            by_letter.setdefault(lid, set()).add(iid)
        by_campaign: dict[str, set[str]] = {}
        for r in self.letters[self.letters["campaign_id"].notna()].itertuples():
            by_campaign.setdefault(r.campaign_id, set()).update(by_letter.get(r.letter_id, set()))
        out = {}
        for r in self.letters.itertuples():
            own = by_letter.get(r.letter_id, set())
            out[r.letter_id] = own | (by_campaign.get(r.campaign_id, set()) if isinstance(r.campaign_id, str) else set())
        return out


_CACHE: dict[str, tuple[float, Bundle]] = {}
_LOCK = threading.Lock()


# Staff edits (issue_edits.py): a function that takes the built bundle and returns the one this request
# sees. Every function below reads through load(), so every view shows a team's edits.
EDITS: ContextVar[Callable[[Bundle], Bundle] | None] = ContextVar("analysis_edits", default=None)


def load(docket: str) -> Bundle:
    """The bundle, with the calling team's edits when there are any."""
    b, edit = built(docket), EDITS.get()
    return edit(b) if edit else b


def built(docket: str) -> Bundle:
    """The bundle as it was built, kept in memory until its manifest is rewritten (a rebuild)."""
    d = bundle_dir(docket)
    m = d / "manifest.json"
    if not m.exists():
        raise KeyError(docket)
    stamp = m.stat().st_mtime_ns
    with _LOCK:
        hit = _CACHE.get(docket)
        if hit and hit[0] == stamp:
            return hit[1]
    def rd(n):
        t = pd.read_parquet(d / n)
        if "ask" in t.columns:  # a claim with no stated request reads as None, not a float NaN
            t["ask"] = t["ask"].astype(object).where(t["ask"].notna(), None)
        return t
    asks = rd("asks.parquet") if (d / "asks.parquet").exists() else pd.DataFrame(columns=["ask_id", "label", "verdict", "code", "changed"])
    b = Bundle(
        docket=docket, dir=d, manifest=json.loads(m.read_text()), claims=rd("claims.parquet"),
        issues=rd("issues.parquet"), themes=rd("themes.parquet"), sections=rd("sections.parquet"),
        organizations=rd("organizations.parquet"), letters=rd("letters.parquet"), asks=asks,
        icons=json.loads((d / "icons.json").read_text()) if (d / "icons.json").exists() else {},
    )  # fmt: skip
    with _LOCK:
        _CACHE[docket] = (stamp, b)
    return b


# ------------------------------------------------------------------ small helpers
def resolve_issue(docket: str, issue_id: str) -> str | None:
    """The current id for a saved issue id. An issue is named by its lowest claim, so when a rebuild
    merged it into another issue, the claim says which. None when there is no such claim."""
    b = load(docket)
    if issue_id in b.issue_by_id.index:
        return issue_id
    return b.issue_of_claim.get("C" + str(issue_id).removeprefix("I"))


def _units(df: pd.DataFrame) -> pd.Series:
    """Independent unit per claim row: the campaign for a copy, otherwise the letter."""
    c = df["campaign_id"]
    return np.where(c.notna() & (c.astype(str) != ""), "campaign:" + c.astype(str), df["letter_id"])


def _match(q: str | None, *texts) -> bool:
    if not q:
        return True
    q = q.lower()
    return any(q in str(t or "").lower() for t in texts)


def _section_short(b: Bundle, ref: str) -> dict:
    return b.section_by_ref.get(ref) or {"section_ref": ref, "label": ref, "title": ""}


def _ask(b: Bundle, ask_id, match=None) -> dict | None:
    """The agency's nearest ask. `match` says how far to trust it: "same" or "opposite" when a model
    compared the two requests, "unchecked" when only their wording is close."""
    if not isinstance(ask_id, str):
        return None
    a = b.ask_by_id.get(ask_id)
    return a and {"ask_id": ask_id, "label": a["label"], "verdict": a["verdict"], "code": a["code"],
                  "changed": bool(a["changed"]), "match": match if isinstance(match, str) else "unchecked",
                  "quote": a["quote"] if isinstance(a.get("quote"), str) else None}  # fmt: skip


def _issue_row(b: Bundle, r) -> dict:
    r = r if isinstance(r, dict) else r._asdict() if hasattr(r, "_asdict") else dict(r)
    return {
        "issue_id": r["issue_id"], "label": r["label"], "section_ref": r["section_ref"],
        "section": _section_short(b, r["section_ref"])["label"], "theme_id": r["theme_id"],
        "backers": int(r["backers"]), "opponents": int(r["opponents"]), "independent": int(r["independent"]),
        "n_claims": int(r["n_claims"]), "n_letters": int(r["n_letters"]),
        "n_letters_incl_copies": int(r["n_letters_incl_copies"]), "n_campaigns": int(r["n_campaigns"]),
        "significant": bool(r["significant"]), "evidence": list(r["evidence"]) if r["evidence"] is not None else [],
        "ask": _ask(b, r.get("ask_id"), r.get("ask_match")),
    }  # fmt: skip


def _theme_row(b: Bundle, r: dict) -> dict:
    return {"theme_id": r["theme_id"], "name": r["name"], "icon": r["icon"], "svg": b.icons.get(r["icon"], ""),
            "n_issues": int(r["n_issues"]), "independent": int(r["independent"]), "n_letters": int(r["n_letters"]),
            "sections": list(r["sections"])[:4], "samples": list(r["samples"])}  # fmt: skip


# ------------------------------------------------------------------ the five views
def overview(docket: str, moves: dict | None = None) -> dict:
    b = load(docket)
    return {"docket": docket, "built_at": b.manifest.get("built_at"), "counts": b.manifest.get("counts", {}),
            "pairs_judged": b.manifest.get("source", {}).get("pairs_judged", 0),
            "themes_named_by": b.manifest.get("themes", {}).get("names"),
            "coverage": coverage(docket, moves)}  # fmt: skip


def sections(docket: str, q: str | None = None, sort: str = "rule") -> list[dict]:
    b = load(docket)
    top = b.issues.sort_values("independent", ascending=False).groupby("section_ref").head(3)
    tops = top.groupby("section_ref")["label"].agg(list).to_dict()
    out = [
        {"section_ref": r["section_ref"], "label": r["label"], "part": r["part"], "title": r["title"],
         "n_issues": int(r["n_issues"]), "n_claims": int(r["n_claims"]), "independent": int(r["independent"]),
         "n_letters": int(r["n_letters"]), "top_issues": tops.get(r["section_ref"], [])}
        for r in b.sections.to_dict("records")
        if _match(q, r["label"], r["title"], r["section_ref"])
    ]  # fmt: skip
    if sort == "independent":
        out.sort(key=lambda s: -s["independent"])
    return out


def themes(docket: str) -> list[dict]:
    b = load(docket)
    return [_theme_row(b, r) for r in b.themes.sort_values("independent", ascending=False).to_dict("records")]


def organizations(docket: str, q: str | None = None, limit: int = 500) -> list[dict]:
    b = load(docket)
    c = b.claims.dropna(subset=["org_key"])
    n_issues = c.groupby("org_key")["issue_id"].nunique().to_dict()
    out = [
        {"org_key": r["org_key"], "name": r["name"], "commenter_type": r["commenter_type"],
         "type_label": TYPE_LABEL.get(r["commenter_type"], r["commenter_type"]),
         "n_letters": int(r["n_letters"]), "n_issues": int(n_issues.get(r["org_key"], 0))}
        for r in b.organizations.to_dict("records") if _match(q, r["name"], r["org_key"])
    ]  # fmt: skip
    out.sort(key=lambda o: (-o["n_issues"], o["name"]))
    return out[:limit]


def commenter_types(docket: str) -> list[dict]:
    b = load(docket)
    lt = b.letters
    c = b.claims.assign(unit=_units(b.claims))
    out = []
    for key, label in TYPES:
        letters = lt[lt["commenter_type"] == key]
        cc = c[c["commenter_type"] == key]
        out.append({"type": key, "label": label, "n_letters": len(letters),
                    "independent": len(set(np.where(letters["campaign_id"].notna(), "campaign:" + letters["campaign_id"].astype(str), letters["letter_id"]))),
                    "n_organizations": int(letters["org_key"].nunique()), "n_issues": int(cc["issue_id"].nunique())})  # fmt: skip
    return out


def _issue_ids_for(b: Bundle, kind: str, item_id: str) -> pd.DataFrame:
    """Issues touching an item, with the number each is ranked by."""
    c = b.claims
    if kind == "section":
        sub = b.issues[b.issues["section_ref"] == item_id]
        return sub.assign(weight=sub["independent"])
    if kind == "theme":
        sub = b.issues[b.issues["theme_id"] == item_id]
        return sub.assign(weight=sub["independent"])
    if kind in ("organization", "type"):
        col = "org_key" if kind == "organization" else "commenter_type"
        m = c[c[col] == item_id]
        if not len(m):
            return b.issues.iloc[0:0].assign(weight=0, side="for")
        m = m.assign(unit=_units(m))
        w = m.groupby("issue_id")["unit"].nunique().rename("weight")
        side = m.groupby("issue_id")["side"].agg(lambda s: "against" if (s == "against").sum() > (s == "for").sum() else "for")
        sub = b.issue_by_id.loc[w.index].reset_index(drop=True)
        # a type ranks issues by how many of its own commenters raise them; one organization is always
        # one backer, so its issues rank by everyone who backs them
        weight = w.to_numpy() if kind == "type" else sub["independent"].to_numpy()
        return sub.assign(weight=weight, side=side.loc[w.index].to_numpy())
    raise KeyError(kind)


def issues(
    docket: str, *, section: str | None = None, theme: str | None = None, org: str | None = None,
    ctype: str | None = None, q: str | None = None, significant: bool | None = None,
    sort: str = "backers", limit: int = 50, offset: int = 0,
) -> dict:  # fmt: skip
    b = load(docket)
    df = b.issues
    if section:
        df = df[df["section_ref"] == section]
    if theme:
        df = df[df["theme_id"] == theme]
    for kind, val in (("organization", org), ("type", ctype)):
        if val:
            df = df[df["issue_id"].isin(_issue_ids_for(b, kind, val)["issue_id"])]
    if significant is not None:
        df = df[df["significant"] == significant]
    if q:
        df = df[df["label"].str.contains(re.escape(q), case=False, na=False)]
    keys = {"backers": ["backers", "independent"], "independent": ["independent", "backers"],
            "opponents": ["opponents", "independent"], "copies": ["n_letters_incl_copies", "independent"],
            "claims": ["n_claims", "independent"]}.get(sort, ["backers", "independent"])  # fmt: skip
    keys += [k for k in ["n_letters_incl_copies"] if k not in keys]
    df = df.sort_values([*keys, "issue_id"], ascending=[False] * len(keys) + [True])
    return {"total": len(df), "offset": offset,
            "items": [_issue_row(b, r) for r in df.iloc[offset : offset + limit].to_dict("records")]}


# ------------------------------------------------------------------ one issue
def issue(docket: str, issue_id: str) -> dict:
    b = load(docket)
    issue_id = resolve_issue(docket, issue_id) or issue_id
    if issue_id not in b.issue_by_id.index:
        raise KeyError(issue_id)
    r = b.issue_by_id.loc[issue_id].to_dict()
    out = _issue_row(b, r)
    c = b.claims.iloc[b.claims_by_issue.get(issue_id, [])]
    c = c.assign(unit=_units(c))
    th = b.themes[b.themes["theme_id"] == r["theme_id"]]
    out["theme"] = _theme_row(b, th.iloc[0].to_dict()) if len(th) else None
    out["section_info"] = _section_short(b, r["section_ref"])
    out["ask_score"] = float(r.get("ask_score") or 0)
    out["stances"] = json.loads(r["stances"]) if isinstance(r.get("stances"), str) else {}
    out["by_type"] = {s: c[c["side"] == s].groupby("commenter_type")["unit"].nunique().astype(int).to_dict() for s in ("for", "against")}
    orgs = c.dropna(subset=["org_key"]).groupby(["org_key", "side"]).size().reset_index()
    names = dict(zip(b.organizations["org_key"], b.organizations["name"], strict=True))
    out["organizations"] = [{"org_key": o, "name": names.get(o, o), "side": s} for o, s in zip(orgs["org_key"], orgs["side"], strict=True)]
    camps = c.dropna(subset=["campaign_id"]).groupby("campaign_id").size()
    sizes = b.letters.dropna(subset=["campaign_id"]).groupby("campaign_id")["campaign_size"].first().to_dict()
    out["campaigns"] = [{"campaign_id": k, "copies": int(sizes.get(k, 1))} for k in camps.index]
    out["quotes"] = [
        {"claim_id": x["claim_id"], "letter_id": x["letter_id"], "quote": x["quote"], "verified": bool(x["quote_verified"]),
         "side": x["side"], "commenter_type": x["commenter_type"], "org": names.get(x["org_key"]) if isinstance(x["org_key"], str) else None}
        for x in _typical(c, 6).to_dict("records")
    ]  # fmt: skip
    return out


def _typical(c: pd.DataFrame, n: int) -> pd.DataFrame:
    """The claims to quote: word for word in the letter, nearest the issue's centre, one for each
    backer, with at least one opponent when there is one."""
    c = c[c["quote_verified"]].sort_values(["fit", "claim_id"], ascending=[False, True])
    c = c.drop_duplicates("unit").drop_duplicates("quote")
    against = c[c["side"] == "against"].head(2)
    return pd.concat([c[c["side"] == "for"].head(n - len(against)), against])


def claims_for_issue(docket: str, issue_id: str) -> list[dict]:
    b = load(docket)
    issue_id = resolve_issue(docket, issue_id) or issue_id
    c = b.claims.iloc[b.claims_by_issue.get(issue_id, [])]
    cols = ["claim_id", "letter_id", "passage_id", "campaign_id", "side", "stance", "ask", "quote",
            "quote_verified", "evidence_type", "commenter_type", "org_key"]  # fmt: skip
    rows = c[cols].to_dict("records")
    for x in rows:
        x["evidence_type"] = list(x["evidence_type"]) if x["evidence_type"] is not None else []
        x["campaign_id"] = x["campaign_id"] if isinstance(x["campaign_id"], str) else None
        x["org_key"] = x["org_key"] if isinstance(x["org_key"], str) else None
    return rows


def _letter_brief(b: Bundle, lid: str) -> dict:
    r = b.letter_by_id.loc[lid]
    camp = r["campaign_id"] if isinstance(r["campaign_id"], str) else None
    return {"letter_id": lid, "organization": r["organization"] if isinstance(r["organization"], str) else None,
            "org_key": r["org_key"] if isinstance(r["org_key"], str) else None,
            "commenter_type": r["commenter_type"], "type_label": TYPE_LABEL.get(r["commenter_type"], r["commenter_type"]),
            "campaign_id": camp, "campaign_size": int(r["campaign_size"]), "is_campaign_copy": bool(r["is_campaign_copy"]),
            "n_claims": int(r["n_claims"]), "n_passages": int(r["n_passages"])}  # fmt: skip


def _placed(b: Bundle, moves: dict | None) -> dict[str, set[str]]:
    """letter_id -> issues, after the staff's manual moves (a move covers the whole campaign)."""
    out = {k: set(v) for k, v in b.auto_issues.items()}
    if not moves:
        return out
    camp_of = dict(zip(b.letters["letter_id"], b.letters["campaign_id"], strict=True))
    members: dict[str, list[str]] = {}
    for lid, cid in camp_of.items():
        if isinstance(cid, str):
            members.setdefault(cid, []).append(lid)
    for lid, saved in moves.items():
        iid = resolve_issue(b.docket, saved) if saved else None
        if lid not in out or not iid:
            continue
        cid = camp_of.get(lid)
        for x in members.get(cid, [lid]) if isinstance(cid, str) else [lid]:
            out[x].add(iid)
    return out


def letters_for_issue(docket: str, issue_id: str, moves: dict | None = None) -> dict:
    """Letters in an issue. Campaign copies are folded into one row per campaign."""
    b = load(docket)
    issue_id = resolve_issue(docket, issue_id) or issue_id
    placed = _placed(b, moves)
    lids = sorted(lid for lid, s in placed.items() if issue_id in s)
    own = set(b.claims.iloc[b.claims_by_issue.get(issue_id, [])]["letter_id"])
    rows, seen = [], set()
    for lid in lids:
        x = _letter_brief(b, lid)
        if x["campaign_id"]:
            if x["campaign_id"] in seen:
                continue
            seen.add(x["campaign_id"])
        x["how"] = "claim" if lid in own else ("manual" if moves and lid in moves else "campaign")
        rows.append(x)
    return {"issue_id": issue_id, "letters": len(lids), "independent": len(rows), "items": rows}


def letter(docket: str, letter_id: str, moves: dict | None = None) -> dict:
    b = load(docket)
    if letter_id not in b.letter_by_id.index:
        raise KeyError(letter_id)
    out = _letter_brief(b, letter_id)
    c = b.claims[b.claims["letter_id"] == letter_id]
    out["claims"] = [{"claim_id": x["claim_id"], "issue_id": x["issue_id"], "ask": x["ask"], "quote": x["quote"],
                      "side": x["side"], "section_ref": x["section_ref"]} for x in c.to_dict("records")]  # fmt: skip
    out["issues"] = sorted(_placed(b, moves).get(letter_id, set()))
    return out


# ------------------------------------------------------------------ coverage (F6)
def _status(b: Bundle, placed: dict[str, set[str]]) -> dict[str, str]:
    npass = dict(zip(b.letters["letter_id"], b.letters["n_passages"], strict=True))
    return {lid: "issue" if s else ("unread" if npass.get(lid, 0) == 0 else NO_ISSUE) for lid, s in placed.items()}


def coverage(docket: str, moves: dict | None = None) -> dict:
    """How many letters belong to an issue. "no specific issue": read, but no claim in it raises
    a specific point. "unread": no passages were split from it, so nothing was read."""
    b = load(docket)
    placed = _placed(b, moves)
    st = _status(b, placed)
    counts = {k: sum(1 for v in st.values() if v == k) for k in ("issue", NO_ISSUE, "unread")}
    own = set(b.claims["letter_id"])
    via_campaign = sum(1 for lid, s in st.items() if s == "issue" and lid not in own and not (moves and lid in moves))
    manual = sum(1 for lid, i in (moves or {}).items() if lid in st and i and resolve_issue(docket, i))
    total = len(st)
    return {"letters": total, "in_issue": counts["issue"], "no_specific_issue": counts[NO_ISSUE],
            "unread": counts["unread"], "outside": counts[NO_ISSUE] + counts["unread"],
            "share_in_issue": round(counts["issue"] / total, 4) if total else 0.0,
            "via_campaign": via_campaign, "manual": manual}  # fmt: skip


def unplaced_letters(docket: str, moves: dict | None = None, limit: int = 100, offset: int = 0) -> dict:
    b = load(docket)
    st = _status(b, _placed(b, moves))
    lids = sorted(lid for lid, s in st.items() if s != "issue")
    items = []
    for lid in lids[offset : offset + limit]:
        x = _letter_brief(b, lid)
        x["status"] = st[lid]
        items.append(x)
    return {"total": len(lids), "offset": offset, "items": items}


# ------------------------------------------------------------------ the capped graph (F2)
def _node(kind: str, nid: str, label: str, weight: int, **kw) -> dict:
    return {"kind": kind, "id": nid, "label": label, "weight": int(weight), **kw}


def _fold(nodes: list[dict], cap: int) -> tuple[list[dict], dict | None]:
    nodes = sorted(nodes, key=lambda n: (-n["weight"], n["label"]))
    if len(nodes) <= cap:
        return nodes, None
    shown, rest = nodes[: max(cap - 1, 1)], nodes[max(cap - 1, 1) :]
    return shown, {"n": len(rest), "kinds": sorted({n["kind"] for n in rest}), "items": rest}


def _center(b: Bundle, kind: str, item_id: str) -> dict:
    if kind == "section":
        s = _section_short(b, item_id)
        return _node("section", item_id, s["label"], 0, title=s["title"])
    if kind == "theme":
        t = b.themes[b.themes["theme_id"] == item_id]
        if not len(t):
            raise KeyError(item_id)
        return _node("theme", item_id, t.iloc[0]["name"], int(t.iloc[0]["independent"]), icon=t.iloc[0]["icon"])
    if kind == "organization":
        o = b.organizations[b.organizations["org_key"] == item_id]
        if not len(o):
            raise KeyError(item_id)
        return _node("organization", item_id, o.iloc[0]["name"], int(o.iloc[0]["n_letters"]),
                     type=o.iloc[0]["commenter_type"])  # fmt: skip
    if kind == "type":
        if item_id not in TYPE_LABEL:
            raise KeyError(item_id)
        return _node("type", item_id, TYPE_LABEL[item_id], 0)
    if kind == "issue":
        if item_id not in b.issue_by_id.index:
            raise KeyError(item_id)
        r = b.issue_by_id.loc[item_id]
        return _node("issue", item_id, r["label"], int(r["independent"]))
    raise KeyError(kind)


def item_neighbourhood(docket: str, kind: str, item_id: str, cap: int = 10) -> dict:
    """The item at the centre and its spokes, most independent backers first. Spokes are issues
    or groups (sections, organizations, types, campaigns), never single comments. Past `cap`, the
    rest fold into one "+N more" node whose items the page lists."""
    b = load(docket)
    if kind == "section" and item_id not in set(b.sections["section_ref"]):
        raise KeyError(item_id)
    if kind == "issue":
        item_id = resolve_issue(docket, item_id) or item_id
    center = _center(b, kind, item_id)
    cap = max(3, min(int(cap), 40))
    spokes: list[dict] = []
    if kind == "issue":
        r = b.issue_by_id.loc[item_id]
        c = b.claims.iloc[b.claims_by_issue.get(item_id, [])]
        c = c.assign(unit=_units(c))
        s = _section_short(b, r["section_ref"])
        spokes.append(_node("section", r["section_ref"], s["label"], int(r["independent"]), title=s["title"]))
        if section_links.available(docket):  # sections the linker tied to this issue's passages
            for e in section_links.issue_edges(docket, c["passage_id"], home=r["section_ref"])[:3]:
                s = _section_short(b, e["section_ref"])
                spokes.append(_node("section", e["section_ref"], e["label"], e["letters"], title=s["title"],
                                    how="model", score=e["score"], passages=e["passages"]))  # fmt: skip
        names = dict(zip(b.organizations["org_key"], b.organizations["name"], strict=True))
        for (o, side), g in c.dropna(subset=["org_key"]).groupby(["org_key", "side"]):
            kind_of = g["commenter_type"].iloc[0]
            spokes.append(_node("organization", o, names.get(o, o), g["unit"].nunique(), side=side,
                                type_label=TYPE_LABEL.get(kind_of, kind_of)))  # fmt: skip
        no_org = c[c["org_key"].isna() & c["campaign_id"].isna()]
        for (t, side), g in no_org.groupby(["commenter_type", "side"]):
            spokes.append(_node("type", t, TYPE_LABEL.get(t, t), g["unit"].nunique(), side=side))
        sizes = b.letters.dropna(subset=["campaign_id"]).groupby("campaign_id")["campaign_size"].first().to_dict()
        for cid, g in c.dropna(subset=["campaign_id"]).groupby("campaign_id"):
            side = g["side"].mode().iloc[0]
            spokes.append(_node("campaign", cid, f"Campaign of {int(sizes.get(cid, 1))} letters", 1,
                                side=side, copies=int(sizes.get(cid, 1))))  # fmt: skip
        ask = _ask(b, r.get("ask_id"), r.get("ask_match"))
        if ask:
            spokes.append(_node("ask", ask["ask_id"], ask["label"], 0, verdict=ask["verdict"], match=ask["match"],
                                score=float(r.get("ask_score") or 0)))  # fmt: skip
        fixed = [n for n in spokes if n["kind"] in ("section", "ask")]
        rest, more = _fold([n for n in spokes if n["kind"] not in ("section", "ask")], cap - len(fixed))
        return {"center": center, "spokes": fixed + rest, "more": more, "links": []}

    sub = _issue_ids_for(b, kind, item_id).sort_values(
        ["weight", "independent", "n_letters_incl_copies", "issue_id"], ascending=[False, False, False, True])
    n_shown = len(sub) if len(sub) <= cap else cap - 1
    nodes = [
        _node("issue", r["issue_id"], r["label"], r["weight"], backers=int(r["backers"]),
              side=r.get("side", "for"), section=_section_short(b, r["section_ref"])["label"])
        for r in sub.head(n_shown + MORE_ITEMS).to_dict("records")
    ]  # fmt: skip
    shown, rest = nodes[:n_shown], nodes[n_shown:]
    more = {"n": len(sub) - n_shown, "kinds": ["issue"], "items": rest} if rest else None
    # second ring: the groups behind the shown issues (types for a section, sections otherwise)
    ids = [n["id"] for n in shown]
    c = b.claims[b.claims["issue_id"].isin(ids)]
    c = c.assign(unit=_units(c))
    groups, links = [], []
    if kind == "section":
        # who is behind the shown issues: types first, then the organizations that raise the most
        names = dict(zip(b.organizations["org_key"], b.organizations["name"], strict=True))
        for k, col, label in (("type", "commenter_type", TYPE_LABEL), ("organization", "org_key", names)):
            part = []
            for v, g in c.dropna(subset=[col]).groupby(col):
                part.append(_node(k, v, label.get(v, v), g["issue_id"].nunique() if k == "organization" else g["unit"].nunique()))
                links += [{"source": i, "target": f"{k}:{v}"} for i in g["issue_id"].unique()]
            groups += sorted(part, key=lambda n: (-n["weight"], n["label"]))[: 4 if k == "type" else 3]
    else:
        for ref, g in c.groupby("section_ref"):
            s = _section_short(b, ref)
            groups.append(_node("section", ref, s["label"], g["unit"].nunique(), title=s["title"]))
            links += [{"source": i, "target": f"section:{ref}"} for i in g["issue_id"].unique()]
        groups = sorted(groups, key=lambda n: (-n["weight"], n["label"]))[:7]
    keep = {f"{n['kind']}:{n['id']}" for n in groups}
    return {"center": center, "spokes": shown, "more": more, "groups": groups,
            "links": [x for x in links if x["target"] in keep]}  # fmt: skip


# ------------------------------------------------------------------ public version (H3)
PUBLIC_ISSUE = ("issue_id", "label", "section", "backers", "opponents", "independent", "n_letters_incl_copies", "n_campaigns")


def _public_issue(x: dict) -> dict:
    """One issue as the public sees it. The agency's answer appears only when a check found the same
    or the opposite request, never on similar wording alone."""
    a = x["ask"]
    return {**{k: x[k] for k in PUBLIC_ISSUE}, "answer": a if a and a["match"] in ("same", "opposite") else None}


def public_issues(docket: str, *, section: str | None = None, theme: str | None = None, q: str | None = None,
                  limit: int = 20, offset: int = 0) -> dict:  # fmt: skip
    x = issues(docket, section=section, theme=theme, q=q, sort="independent", limit=limit, offset=offset)
    return {**x, "items": [_public_issue(i) for i in x["items"]]}


def public_view(docket: str) -> dict:
    """What commenters raised, by section and theme, and how often the agency's answer is known. Only
    published facts: no staff moves, notes, status or assignees, and no individual's name."""
    b = load(docket)
    known = b.issues["ask_match"].isin(["same", "opposite"])
    cov = coverage(docket)
    return {
        "docket": docket, "built_at": b.manifest.get("built_at"), "has_response": bool(len(b.asks)),
        "counts": {"letters": cov["letters"], "in_issue": cov["in_issue"], "issues": len(b.issues),
                   "issues_answered": int(known.sum()), "organizations": len(b.organizations)},
        "sections": [{k: s[k] for k in ("section_ref", "label", "title", "n_issues", "independent", "n_letters")} for s in sections(docket)],
        "themes": [{k: t[k] for k in ("theme_id", "name", "svg", "n_issues", "independent")} for t in themes(docket)],
        "types": [{k: t[k] for k in ("type", "label", "n_letters", "n_issues")} for t in commenter_types(docket) if t["n_letters"]],
    }  # fmt: skip
