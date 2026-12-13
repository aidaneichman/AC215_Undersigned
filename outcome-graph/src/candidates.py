"""Comments that may be significant, ranked for a person to confirm or dismiss.

An agency has to answer the significant comments: those that bring data, legal arguments, cost or
feasibility evidence, or an alternative. The argument-graph marks what each claim brings
(`evidence_type`), but that mark was unreliable in its pilot. So it only puts claims in order here.
Nothing is called significant until a member of the team confirms it, and nothing else on the site
reads the mark as a fact.

    GET /{key}/candidates        ranked, with the team's answers
    PUT /{key}/candidates/{id}   {state: "confirmed" | "dismissed" | null}

An answer is saved under the letter and the quote, not under a claim or issue id, so it survives a
rebuild of the analysis. Kind `ws_candidate` in platform_items.
"""

from __future__ import annotations

import hashlib

import pandas as pd
from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import BaseModel

import analysis as A
import platform_api as P
import workspace_api as W

router = APIRouter(prefix="/api/workspace", dependencies=[Depends(W.staff)])

# The four kinds that point to significance most directly count in full. "alternative" is on a quarter of
# all claims, and "experience" is a personal account, so each counts half.
WEIGHT = {"data": 1.0, "legal": 1.0, "cost": 1.0, "feasibility": 1.0, "alternative": 0.5, "experience": 0.5}
LABEL = dict(W.OFFERS)
STATES = ("confirmed", "dismissed")


def _cid(letter_id: str, quote: str) -> str:
    return hashlib.sha1(f"{letter_id}|{W._squash(quote)}".encode()).hexdigest()[:16]


def ranked(docket: str) -> pd.DataFrame:
    """Claims that bring something, most kinds first, then by how many independent commenters raise the
    issue. The same words in a campaign count once. Quotes that are not word for word are left out."""
    b = A.load(docket)
    c = b.claims[b.claims["quote_verified"].astype(bool)]
    kinds = c["evidence_type"].map(lambda e: [k for k in LABEL if e is not None and k in e])
    c = c.assign(kinds=kinds, score=kinds.map(lambda ks: sum(WEIGHT[k] for k in ks)), backers=c["issue_id"].map(b.issue_by_id["backers"]).fillna(0))
    c = c[c["score"] > 0]
    c = c.assign(unit=c["campaign_id"].where(c["campaign_id"].notna(), c["letter_id"]), words=c["quote"].map(W._squash))
    c = c.sort_values(["score", "backers", "claim_id"], ascending=[False, False, True])
    return c.drop_duplicates(["unit", "words"])


def _answers(team: dict, docket: str) -> dict[str, dict]:
    return {r["candidate"]: r for r in W._saved("ws_candidate", team, docket) if r.get("state")}


@router.get("/{key}/candidates")
def candidates(key: str, request: Request, kind: str = "", state: str = "open", limit: int = 25, offset: int = 0) -> dict:
    _, team = W.member(request)
    docket = W._docket(key)
    if kind and kind not in LABEL:
        raise HTTPException(400, f"The kinds are: {', '.join(LABEL)}.")
    if state not in ("open", *STATES):
        raise HTTPException(400, "The state is open, confirmed or dismissed.")
    b, rows, said = A.load(docket), ranked(docket), _answers(team, docket)
    if kind:
        rows = rows[rows["kinds"].map(lambda ks: kind in ks)]
    rows = rows.assign(cid=[_cid(i, q) for i, q in zip(rows["letter_id"], rows["quote"], strict=True)], rank=range(1, len(rows) + 1))
    now = rows["cid"].map(lambda i: said[i]["state"] if i in said else "open")
    page = rows[now == state].iloc[max(0, offset) : max(0, offset) + max(1, min(limit, 100))]
    names = dict(zip(b.organizations["org_key"], b.organizations["name"], strict=True))
    items = []
    for r in page.to_dict("records"):
        issue, a = b.issue_by_id.loc[r["issue_id"]], said.get(r["cid"])
        items.append({"id": r["cid"], "rank": r["rank"], "letter_id": r["letter_id"], "quote": r["quote"], "side": r["side"],
                      "who": names.get(r["org_key"]) or {"individual": "An individual", "unknown": "Anonymous"}.get(r["commenter_type"], A.TYPE_LABEL.get(r["commenter_type"], "")),
                      "kinds": [LABEL[k] for k in r["kinds"]], "issue_id": r["issue_id"], "label": issue["label"], "backers": int(issue["backers"]),
                      "state": a["state"] if a else None, "by": a["by"] if a else None, "at": a["updated_at"] if a else None})  # fmt: skip
    counts = now.value_counts()
    return {"total": int((now == state).sum()), "offset": max(0, offset), "items": items, "kinds": W.OFFERS,
            "counts": {s: int(counts.get(s, 0)) for s in ("open", *STATES)}}  # fmt: skip


class Answer(BaseModel):
    state: str | None = None


@router.put("/{key}/candidates/{cid}")
def answer(key: str, cid: str, body: Answer, request: Request) -> dict:
    u, team = W.member(request)
    docket = W._docket(key)
    if body.state is not None and body.state not in STATES:
        raise HTTPException(400, "Confirm or dismiss a candidate, or send null to take the answer back.")
    if not any(_cid(i, q) == cid for i, q in ranked(docket)[["letter_id", "quote"]].itertuples(index=False)):
        raise HTTPException(404, "No such candidate on this rule.")
    P._put("ws_candidate", W._key(team, docket, cid), {"docket": docket, "candidate": cid, "state": body.state, "by": u["name"]}, team=team["id"])
    return {"id": cid, "state": body.state, "by": u["name"]}
