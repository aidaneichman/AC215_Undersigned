"""The daily digest while a rule is open for comment: yesterday's new letters, new mass comment
campaigns, and issues nobody had raised before, for the people who follow the rule.

    uv run python src/jobs/comment_digest.py                                    # every followed open rule
    uv run python src/jobs/comment_digest.py --docket EPA-HQ-OW-2025-0322 --dry-run --day 2025-06-02

Each run covers the whole days from the last digest through yesterday, so no letter is counted twice. A day
without new letters sends nothing. The issues come from one model call (Gemini on Vertex AI) over at
most MAX_READ new letters typed into the form; letters sent as attachments are counted but not read, and
the digest says how many were read. An issue is kept only when the model's quote is in the letter word
for word, and neither the quote nor anyone's name is shown.

It lands in the in-app inbox, and by email when that is set up (watch_rules.email_digest). Needs
API_DATA_GOV_KEY, and DATABASE_URL except with --dry-run.
"""

from __future__ import annotations

import argparse
import datetime as dt
import json
import os
import re
import sys
from pathlib import Path

sys.path[:0] = [str(Path(__file__).resolve().parents[1]), str(Path(__file__).resolve().parent)]
import watch_rules

import db
import extract
import model_calls
import regulations_gov as rg

MAX_READ = int(os.environ.get("DIGEST_LETTERS", "40"))  # one request to Regulations.gov each
MAX_PAGES = 4  # of 250 new letters
MAX_DAYS = 14  # how far back a first or late digest looks
MODEL = os.environ.get("DIGEST_MODEL", model_calls.DEFAULT_MODEL["vertex"])
CAMPAIGN = re.compile(r"^\s*mass (?:comment|mail) campaign", re.IGNORECASE)

SCHEMA = """
CREATE TABLE IF NOT EXISTS comment_digests (
    docket text NOT NULL, day date NOT NULL, letters int NOT NULL, campaigns int NOT NULL,
    read int NOT NULL, issues jsonb NOT NULL DEFAULT '[]', usd numeric(8, 4),
    created_at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY (docket, day));
"""

SYSTEM = """You read new public comments on a proposed rule and list the distinct issues they raise \
that are not on the list of issues already raised.

Rules:
- An issue is a concrete concern, request or argument about the rule, in at most 12 plain words, \
starting with a noun or a verb. Merge restatements of one issue.
- Leave out an issue that is already on the list, even in other words.
- Leave out general support or opposition with no reason given.
- Never name or describe a person. Write about the argument, not the writer.
- quote: one sentence copied EXACTLY from the comment that raises the issue.
- letter: that comment's number.
- At most 8 issues, the most substantive first. An empty list is a good answer.

Reply with JSON only: {"issues": [{"issue": ..., "quote": ..., "letter": ...}]}"""
REPLY = {
    "type": "object",
    "properties": {"issues": {"type": "array", "items": {
        "type": "object",
        "properties": {"issue": {"type": "string"}, "quote": {"type": "string"}, "letter": {"type": "integer"}},
        "required": ["issue", "quote", "letter"],
    }}},
    "required": ["issues"],
}  # fmt: skip


def new_comments(docket: str, first: dt.date, last: dt.date) -> list[dict]:
    """Comments posted from first through last: id and title."""
    out: list[dict] = []
    with rg._client() as c:
        for page in range(1, MAX_PAGES + 1):
            d = rg._get(c, "comments", {"filter[docketId]": docket, "filter[postedDate][ge]": str(first),
                                        "filter[postedDate][le]": str(last), "page[size]": 250,
                                        "page[number]": page})  # fmt: skip
            out += [{"id": x["id"], "title": x["attributes"].get("title") or ""} for x in d.get("data") or []]
            if not (d.get("meta") or {}).get("hasNextPage"):
                break
    return out


def letter(comment_id: str) -> dict:
    """The text typed into the form, and the sender's names, kept only to check they do not get out."""
    with rg._client() as c:
        a = rg._get(c, f"comments/{comment_id}", {})["data"]["attributes"]
    text = re.sub(r"<[^>]+>", " ", a.get("comment") or "")
    names = [a.get("firstName"), a.get("lastName")]
    if m := re.search(r"submitted by (.+)$", a.get("title") or "", re.IGNORECASE):
        names += m.group(1).split()
    return {"text": " ".join(text.split()), "names": {n.strip(" ,.").lower() for n in names if n and len(n) > 2}}


def find_issues(title: str, letters: list[dict], known: list[str]) -> tuple[list[str], float]:
    """Issues in these letters that are not among the known ones, each backed by an exact quote."""
    texts = [x for x in letters if len(x["text"]) >= 80]  # "See attached" raises nothing here
    if not texts:
        return [], 0.0
    already = "\n".join(f"- {k}" for k in known) or "(none yet)"
    body = "\n\n".join(f"Comment {i}:\n{x['text'][:4000]}" for i, x in enumerate(texts))
    r = model_calls.call(SYSTEM, f"Rule: {title}\n\nIssues already raised:\n{already}\n\nNew comments:\n\n{body}",
                         backend="vertex", model=MODEL, schema=REPLY)  # fmt: skip
    keep = []
    for it in json.loads(r.text)["issues"]:
        if not 0 <= it["letter"] < len(texts):
            continue
        source = texts[it["letter"]]
        words = set(re.findall(r"[a-z'-]+", it["issue"].lower()))
        capitalised = {w.lower() for w in re.findall(r"\b[A-Z][a-z'-]+", it["issue"])}
        if extract.quote_ok(it["quote"], source["text"]) and words and not capitalised & source["names"]:
            keep.append(" ".join(it["issue"].split()).rstrip("."))
    return keep, r.usd


def _n(n: int, what: str) -> str:
    return f"{n:,} {what}{'' if n == 1 else 's'}"


def message(title: str, d: dict) -> tuple[str, str]:
    """(subject, body) of the inbox item."""
    parts = []
    if d["campaigns"]:
        parts.append(f"{_n(d['campaigns'], 'new mass comment campaign')}.")
    if d["issues"]:
        parts.append(("Issues not raised before: " if d["known"] else "Issues raised: ") + "; ".join(d["issues"]) + ".")
    elif d["read"]:
        parts.append("They raise no new issue." if d["known"] else "They raise no specific issue.")
    if d["read"] < d["letters"]:
        parts.append(f"Issues are from the {d['read']:,} read; attachments are not read.")
    return f"{_n(d['letters'], 'new letter')}: {title[:140]}", " ".join(parts)


def digest(docket: str, title: str, first: dt.date, last: dt.date, known: list[str]) -> dict:
    comments = new_comments(docket, first, last)
    campaigns = [c for c in comments if CAMPAIGN.match(c["title"])]
    singles = [c for c in comments if not CAMPAIGN.match(c["title"])]
    read = [x for x in (letter(c["id"]) for c in singles[:MAX_READ]) if len(x["text"]) >= 80]
    issues, usd = find_issues(title, read, known)
    return {"letters": len(comments), "campaigns": len(campaigns), "read": len(read), "issues": issues,
            "usd": usd, "known": bool(known)}  # fmt: skip


def once(today: dt.date) -> list[str]:
    """One digest for every followed rule whose comment period was open yesterday."""
    db.q(SCHEMA)
    last = today - dt.timedelta(days=1)
    log = []
    for r in db.q("""SELECT r.docket, r.title FROM rules r WHERE r.comments_close >= %s AND r.final_on IS NULL
                     AND EXISTS (SELECT 1 FROM rule_follows f WHERE f.docket = r.docket) ORDER BY r.docket""", last):  # fmt: skip
        docket, title = r["docket"], r["title"]
        past = db.q("SELECT day, issues FROM comment_digests WHERE docket = %s ORDER BY day", docket)
        first = past[-1]["day"] + dt.timedelta(days=1) if past else last
        if first > last:
            continue  # sent already today
        first = max(first, last - dt.timedelta(days=MAX_DAYS))
        try:
            d = digest(docket, title, first, last, [i for p in past for i in p["issues"]])
        except Exception as e:  # noqa: BLE001  (tried again tomorrow, from the same day)
            log.append(f"{docket}: no digest ({type(e).__name__})")
            continue
        new = db.q("""INSERT INTO comment_digests (docket, day, letters, campaigns, read, issues, usd)
                      VALUES (%s, %s, %s, %s, %s, %s, %s) ON CONFLICT DO NOTHING RETURNING day""",
                   docket, last, d["letters"], d["campaigns"], d["read"], db.J(d["issues"]), d["usd"])  # fmt: skip
        sent = 0
        if new and d["letters"]:
            subject, body = message(title, d)
            who = [f["user_id"] for f in db.q("SELECT user_id FROM rule_follows WHERE docket = %s", docket)]
            sent = watch_rules._push(who, "digest", subject, body, f"/prepare/{docket}", f"digest:{docket}:{last}")
        log.append(f"{docket}: {d['letters']} letters, {d['campaigns']} campaigns, {len(d['issues'])} new issues, "
                   f"{sent} people told, ${d['usd']:.3f}")  # fmt: skip
    return log + [watch_rules.email_digest()]


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    ap.add_argument("--docket", help="with --dry-run: print this rule's digest")
    ap.add_argument("--dry-run", action="store_true", help="print, and write nothing")
    ap.add_argument("--day", type=dt.date.fromisoformat, help="with --dry-run: the day to cover (default yesterday)")
    ap.add_argument("--title", default="", help="with --dry-run: the rule's title")
    a = ap.parse_args()
    if a.dry_run:
        if not a.docket:
            ap.error("--dry-run needs --docket")
        day = a.day or dt.date.today() - dt.timedelta(days=1)
        d = digest(a.docket, a.title or a.docket, day, day, [])
        print("\n".join(message(a.title or a.docket, d)) + f"\n(${d['usd']:.3f})")
        return 0
    if not db.enabled():
        sys.exit("needs DATABASE_URL: followers and their inbox are kept in the database")
    db.migrate()
    print("\n".join(once(dt.date.today())), flush=True)
    db.close()
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
