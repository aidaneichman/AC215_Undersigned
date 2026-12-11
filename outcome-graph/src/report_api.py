"""The org outcome report (/org/<slug>/rule/<docket>), the org's rule list (/org/<slug>) and the Inbox.

The report is one organization on one final rule: every ask it backed, EPA's answer, the outcome,
who else backed each ask, and the petition window. The Inbox turns final rules, comment deadlines,
form-letter campaigns and link checks into one-sentence rows, each opening one object.

Organization matching uses the commenter names in the outcome graph (hub.org_index), so a slug, an
acronym (amwa) or a name fragment ("Natural Resources Defense Council") all resolve to the same org.
"""

from __future__ import annotations

import csv
import io
import re
from collections import Counter
from datetime import UTC, date, datetime, timedelta

from fastapi import APIRouter, HTTPException, Request
from fastapi.responses import Response
from pydantic import BaseModel

import asks_api as A
import hub
import platform_api as P

router = APIRouter()

PETITION_DAYS = 45  # SDWA 1448(a): petitions for review within 45 days of promulgation
ORDER = ["clarified", "declined", "partly_adopted", "adopted", "already_required"]  # what matters for a petition first
LABEL = {"adopted": "Adopted", "partly_adopted": "Partly adopted", "declined": "Declined", "clarified": "Explained",
         "already_required": "Already in rule"}  # fmt: skip


# ------------------------------------------------------------------ resolve an organization
def find_org(key: str) -> dict:
    ix = hub.org_index()
    orgs = ix["orgs"]
    k = key.strip().lower()
    o = orgs.get(k) or orgs.get(ix["acronyms"].get(k.replace(".", ""), ""))
    if o:
        return o
    # an acronym anywhere in a filed name: "Natural Resources Defense Council (NRDC) et al." -> nrdc
    pat = re.compile(r"\(" + re.escape(k) + r"\)", re.IGNORECASE)
    hits = [o for o in orgs.values() if any(pat.search(n) for n in o["names"])]
    if not hits:
        words = k.replace("-", " ")
        hits = [o for o in orgs.values() if words and words in o["name"].lower()]
    if not hits:
        raise HTTPException(404, "No organization by that name in the mapped rules")
    return max(hits, key=lambda o: o["excerpts"])


def _acr(o: dict) -> str | None:
    if o.get("acronym"):
        return o["acronym"]
    for n in o["names"]:
        m = re.search(r"\(([A-Z][A-Za-z&.\-]{1,9})\)", n)
        if m:
            return m.group(1)
    return None


def _org_head(o: dict) -> dict:
    return {"slug": o["slug"], "name": o["name"], "acronym": _acr(o), "group": o["group"], "group_label": hub.GROUP.get(o["group"], o["group"])}


def petition(final_on: str | None, today: date | None = None) -> dict | None:
    """The SDWA petition-for-review window: final rule date plus 45 days."""
    if not final_on:
        return None
    today = today or date.today()
    start = date.fromisoformat(str(final_on)[:10])
    end = start + timedelta(days=PETITION_DAYS)
    left = (end - today).days
    return {"opens": str(start), "closes": str(end), "days": PETITION_DAYS, "open": left >= 0, "days_left": max(left, 0) if left >= 0 else None,
            "closed_days_ago": -left if left < 0 else None, "basis": "SDWA section 1448(a): 45 days from the final rule"}  # fmt: skip


def _one_line(q: str | None) -> str:
    """EPA's quote, cut to its first sentence when that sentence carries the answer."""
    q = " ".join(str(q or "").split())
    m = re.match(r"(.{40,260}?[.;])\s", q + " ")
    return m.group(1) if m else q


# ------------------------------------------------------------------ one org on one rule
def _report(o: dict, docket: str) -> dict:
    ix = A._index(docket)
    st = hub._S(docket)
    N = st.nodes
    r = o["rules"].get(ix["short"])
    head = A._rule_head(docket)
    mine = {nid for _, nid in (r or {}).get("ids", [])}
    asks, opposed = [], []
    for nid, side in (r or {}).get("positions", {}).items():
        row = ix["by_id"].get(A._pub(ix["short"], nid))
        if not row:
            continue
        others = sorted((x for x, e in st.adj.get(nid, []) if e["kind"] == "supports" and x not in mine and N[x].get("slug") != o["slug"]),
                        key=lambda x: (not N[x].get("slug"), -N[x].get("comments", 0)))  # fmt: skip
        named = [{"name": N[x]["label"], "slug": N[x].get("slug"), "type": N[x].get("stakeholder")} for x in others if N[x].get("slug")]
        own = next((x for x in ix["excerpts"].get(nid, []) if x["org"] in mine and x["side"] == side and x["excerpt"].strip()), None)
        item = {"id": row["id"], "text": row["text"], "verdict": row["verdict"], "changed": row["changed"], "tstate": row["tstate"], "sec": row["sec"], "sec_title": row["sec_title"],
                "topic": row["topic"], "code": row["code"], "quote": _one_line(row["quote"]), "quote_full": row["quote"], "frc": row["frc"],
                "cobackers": named, "cobackers_n": len(others), "campaign": row["campaign"],
                "excerpt": own and " ".join(own["excerpt"].split())[:600], "record_id": own and own["record_id"]}  # fmt: skip
        (asks if side == "for" else opposed).append(item)
    rank = {v: i for i, v in enumerate(ORDER)}
    secnum = lambda s: [int(x) if x.isdigit() else 0 for x in (s or "999").split(".")]
    asks.sort(key=lambda a: (rank.get(a["verdict"], 9), secnum(a["sec"]), a["id"]))
    opposed.sort(key=lambda a: (rank.get(a["verdict"], 9), secnum(a["sec"])))
    counts = Counter(a["verdict"] for a in asks)
    peers = Counter()
    for a in asks:
        for c in a["cobackers"]:
            peers[(c["slug"], c["name"], c["type"])] += 1
    top_peers = [{"slug": s, "name": n, "type": t, "shared": k} for (s, n, t), k in peers.most_common(8)]
    return {"org": _org_head(o), "rule": head, "petition": petition(head.get("final_on")),
            "counts": {"asked": len(asks), **{v: counts.get(v, 0) for v in ORDER}, "changed": sum(a["changed"] for a in asks),
                       "edited": sum(a["tstate"] == "edited" for a in asks), "opposed": len(opposed)},
            "asks": asks, "opposed": opposed, "peers": top_peers, "has_backers": bool(ix["excerpts"]) or any(x["backers"] for x in ix["rows"]),
            "other_rules": sorted(k for k in o["rules"] if k != ix["short"])}  # fmt: skip


@router.get("/api/report/{slug}/rule/{key}")
def report(slug: str, key: str) -> dict:
    return _report(find_org(slug), A._docket(key))


@router.get("/api/report/{slug}/rule/{key}/csv")
def report_csv(slug: str, key: str) -> Response:
    o = find_org(slug)
    docket = A._docket(key)
    rep = _report(o, docket)
    buf = io.StringIO()
    w = csv.writer(buf)
    w.writerow(["ask_id", "position", "outcome", "rule_text", "section", "section_title", "epa_topic", "ask", "epa_response",
                "epa_summary_of_change", "co_backers", "co_backer_names", "your_excerpt", "comment_id", "ask_url"])  # fmt: skip
    for side, items in (("backed", rep["asks"]), ("opposed", rep["opposed"])):
        for a in items:
            w.writerow([a["id"], side, LABEL.get(a["verdict"], a["verdict"]), A.TEXT_LABEL[a["tstate"]], a["sec"] and f"§ {a['sec']}", a["sec_title"] or "",
                        f"{a['code']} {a['topic'] or ''}".strip(), a["text"], a["quote_full"] or "", a["frc"] or "", a["cobackers_n"],
                        "; ".join(c["name"] for c in a["cobackers"]), a["excerpt"] or "", a["record_id"] or "", f"/ask/{a['id']}"])  # fmt: skip
    name = f"{(rep['org']['acronym'] or o['slug']).lower()}-{rep['rule']['short'] or docket}-outcomes.csv".lower()
    return Response(buf.getvalue(), media_type="text/csv; charset=utf-8", headers={"Content-Disposition": f'attachment; filename="{name}"'})


@router.get("/api/report/{slug}")
def org_rules(slug: str, request: Request) -> dict:
    o = find_org(slug)
    rules = []
    for r in P.catalog(P._who(request)):
        if r["status"] != "ready" or (r["short"] or r["key"]) not in o["rules"]:
            continue
        rep = _report(o, r["docket"])
        rules.append({"key": r["key"], "docket": r["docket"], "title": r["title"], "final_on": r["final_on"], "proposed_on": r["proposed_on"],
                      "counts": rep["counts"], "petition": rep["petition"], "peers": rep["peers"][:3]})  # fmt: skip
    rules.sort(key=lambda r: r["final_on"] or "", reverse=True)
    u = P._who(request)
    claim = u and P._claim(u, P._team(u))
    return {"org": _org_head(o) | {"names": [n for n, _ in o["names"].most_common(4)]}, "rules": rules,
            "unbuilt": [k for k in o["rules"] if k not in [r["key"] for r in rules]], "claimed": bool(claim and claim["slug"] == o["slug"]),
            "claim_demo": bool(claim and claim["slug"] == o["slug"] and claim["demo"])}  # fmt: skip


# ------------------------------------------------------------------ inbox
def _when(iso: str | None) -> str:
    return str(iso or "")[:10]


def _inbox_rows(u: dict) -> list[dict]:
    team = P._team(u)
    claim = P._claim(u, team)
    cat = P.catalog(u)
    by_docket = {r["docket"]: r for r in cat}
    watch = P._all("watch", owner=u["id"]) + (P._all("watch", team=team["id"]) if team else [])
    watched = {}
    for w in watch:
        if w["kind"] == "rule":
            watched.setdefault(w["key"], bool(w.get("demo")))
    org = None
    if claim:
        try:
            org = find_org(claim["slug"])
        except HTTPException:
            org = None
    rows: list[dict] = []
    today = date.today()

    # 1. final rules: the claimed org's outcome, else the rule's
    for r in cat:
        if r["status"] != "ready" or not r["final_on"]:
            continue
        key = r["key"]
        org_has = bool(org and key in org["rules"])
        if not (org_has or r["docket"] in watched):
            continue
        pet = petition(r["final_on"], today)
        win = f"Petition window {'closes' if pet['open'] else 'closed'} {P._d(pet['closes'])}."
        if org_has:
            rep = _report(org, r["docket"])
            c = rep["counts"]
            if not c["asked"]:
                continue
            short = rep["org"]["acronym"] or org["name"]
            text = (f"EPA finalized {key}. {c['adopted']} of {short}'s {c['asked']} asks adopted, {c['partly_adopted']} partly, "
                    f"{c['clarified']} explained without adopting.")
            rows.append({"id": f"final:{key}:{org['slug']}", "kind": "final", "text": text, "sub": win, "rule": key,
                         "href": f"/org/{org['slug']}/rule/{key}", "opens": "Outcome report", "when": r["final_on"], "demo": False})  # fmt: skip
        else:
            ix = A._index(r["docket"])
            rows.append({"id": f"final:{key}", "kind": "final", "text": f"EPA finalized {key}. {ix['changed']} of {len(ix['rows'])} asks changed the rule text.",
                         "sub": win, "rule": key, "href": f"/rules/{key}", "opens": "Rule grid", "when": r["final_on"], "demo": False})  # fmt: skip

    # 2. comment periods closing on watched rules (the deadline calendar's rows)
    drafts = {c["docket"]: c for c in P._all("comment", owner=u["id"]) if c.get("status") == "draft"}
    for r in cat:
        if r.get("days_left") is None or not (r["docket"] in watched or r["docket"] in drafts):
            continue
        n = r["days_left"]
        name = P._short_title(r)
        tail = " Your draft comment is not submitted yet." if r["docket"] in drafts else ""
        rows.append({"id": f"close:{r['docket']}", "kind": "close", "text": f"Comments on {name} close in {n} day{'s' if n != 1 else ''}.{tail}",
                     "sub": f"Deadline {P._d(r['comments_close'])}." + (f" Real deadline was {P._d(r['comments_close_real'])}." if r.get("demo_close") else ""),
                     "rule": name, "href": f"/rule/{r['docket']}/overview", "opens": "Rule overview", "when": str(today), "demo": bool(r.get("demo_close")),
                     "urgent": n <= 7})  # fmt: skip

    # 2b. draft asks with no co-signer (the draft workspace's store; practice drafts on built rules)
    for d in P._all("draft"):
        try:
            asks = [x for x in d.get("asks") or [] if any(sg.get("id") == u["id"] for sg in x.get("signers") or [])]
            alone = [x for x in asks if len(x.get("signers") or []) < 2]
        except (AttributeError, TypeError):
            continue
        if asks and alone:
            k = d.get("key") or d["id"]
            rows.append({"id": f"draft:{k}", "kind": "draft", "text": f"{len(alone)} of your {len(asks)} draft asks on {k} have no co-signer.",
                         "sub": "Asks with more backers were adopted more often on past rules.", "rule": k, "href": f"/rule/{k}/draft",
                         "opens": "Draft workspace", "when": d.get("updated_at"), "demo": any(x.get("demo") for x in asks)})  # fmt: skip

    # 3. form-letter campaigns on watched rules
    for docket in watched:
        r = by_docket.get(docket)
        if not r or not r["has"]["campaigns"]:
            continue
        ix = A._index(docket)
        for c in P._campaigns(docket)["campaigns"][:3]:
            sec = c["sections"][0]["label"] if c["sections"] else None
            sec_num = sec and sec.replace("§", "").strip()
            if not sec_num:  # the section most of the campaign's asks sit on
                top = Counter(x["sec"] for x in ix["rows"] if x["campaign_id"] == c["id"] and x["sec"]).most_common(1)
                sec_num = top[0][0] if top else None
                sec = sec_num and f"§ {sec_num}"
            where = f" on {sec}" if sec else ""
            q = f"?sec={sec_num}&sort=campaign" if sec_num else "?sort=campaign"
            rows.append({"id": f"camp:{docket}:{c['id']}", "kind": "campaign", "text": f"A {c['n_letters']:,}-letter campaign{where} appeared on {r['key']}.",
                         "sub": f"Letters {P._d(c['first'])} to {P._d(c['last'])}." if c["first"] else "", "rule": r["key"],
                         "href": f"/rules/{r['key']}{q}", "opens": "Rule grid", "when": c["last"] or c["first"], "demo": False})  # fmt: skip

    # 4. link confirmed or flagged on asks the org backed or this person watches
    mine: set[str] = set()
    if org:
        for short, rr in org["rules"].items():
            mine |= {A._pub(short, nid) for nid, side in rr["positions"].items() if side == "for"}
    watched_asks = {w["ask"] for w in P._all("askwatch", owner=u["id"])}
    events: dict[tuple[str, str], list[dict]] = {}
    for v in P._all("verify"):
        if v["owner"] != u["id"] and (v["ask"] in mine or v["ask"] in watched_asks):
            events.setdefault((v["ask"], v["action"]), []).append(v)
    for (pid, action), vs in events.items():  # one row per ask and action: "Livia and Rishi confirmed ..."
        vs.sort(key=lambda v: v.get("updated_at") or "")
        names = [v.get("by") or "A teammate" for v in vs]
        who = names[0] if len(names) == 1 else ", ".join(names[:-1]) + " and " + names[-1]
        whose = "one of your asks" if pid in mine else "an ask you watch"
        verb = "flagged the response link on" if action == "flag" else "confirmed the links on"
        reason = next((v["reason"] for v in vs if v.get("reason")), None)
        sub = f"“{reason}”" if reason else ""
        try:
            d, _ = A._parse(pid)
            sub = sub or A._index(d)["by_id"][pid]["text"]
        except (HTTPException, KeyError):
            pass
        last = vs[-1]
        rows.append({"id": f"verify:{pid}:{action}:{len(vs)}", "kind": "flag" if action == "flag" else "confirm",
                     "text": f"{who} {verb} {whose}, {pid}.", "sub": sub, "rule": pid.split("-")[0], "href": f"/ask/{pid}", "opens": "Ask",
                     "when": last.get("updated_at") or last.get("created_at"), "demo": any(v.get("demo") for v in vs)})  # fmt: skip

    state = {s["id"].removeprefix(f"{u['id']}:"): s for s in P._all("inbox", owner=u["id"])}  # local ids have a ":" too
    for r in rows:
        s = state.get(r["id"]) or {}
        r["done"] = bool(s.get("done"))
        r["read"] = bool(s.get("read") or s.get("done"))
    # deadlines first, then newest first
    urgent = [r for r in rows if r.get("urgent")]
    rest = sorted((r for r in rows if not r.get("urgent")), key=lambda r: _when(r["when"]), reverse=True)
    return urgent + rest


@router.get("/api/inbox")
def inbox(request: Request) -> dict:
    u = P._who(request)
    if not u:
        return {"me": None, "rows": []}
    team = P._team(u)
    claim = P._claim(u, team)
    rows = _inbox_rows(u)
    return {"me": {"name": u["name"]}, "claim": claim, "rows": rows, "unread": sum(not r["read"] and not r["done"] for r in rows),
            "watching": len({w["key"] for w in P._all("watch", owner=u["id"]) if w["kind"] == "rule"})}  # fmt: skip


class Mark(BaseModel):
    id: str
    action: str  # read | done | undone | unread


@router.post("/api/inbox/mark")
def mark(body: Mark, request: Request) -> dict:
    u = P._need(request)
    sid = f"{u['id']}:{body.id}"
    s = P._get("inbox", sid) or {}
    s = {"read": bool(s.get("read")), "done": bool(s.get("done"))}
    if body.action == "read":
        s["read"] = True
    elif body.action == "unread":
        s.update(read=False, done=False)
    elif body.action == "done":
        s.update(read=True, done=True)
    elif body.action == "undone":
        s["done"] = False
    else:
        raise HTTPException(400, "Unknown action")
    P._put("inbox", sid, s, owner=u["id"])
    return {"id": body.id, **s, "at": datetime.now(UTC).isoformat()}
