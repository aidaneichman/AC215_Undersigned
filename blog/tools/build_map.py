"""Write the data for the blog's read-only copy of the Oversight map (one rule: LCRI).

The live map asks the server for each piece it shows. Here every answer the map can ask for is
computed once, with Oversight's own Store class, and saved as JSON files that the embed's shim
(blog/widgets/map-shim.js) serves in place of the server:

- graph.json: the whole map, with people's names already replaced by the Store (privacy.hide_people);
- nodes-XX.json: the detail panel for every node and every page of it, split into shards so a click
  loads one small file;
- asks.json: what the list view needs to filter asks without a server;
- meta.json: the rule's name and dates, and the switches that turn sign-in and Iris off.

On top of the Store's own scrubbing, a speaker's name after "my name is" and similar phrases is
blanked in excerpts filed under an individual commenter.

Usage, with the outcome-graph environment of a checkout of the showcase-calm branch:
  uv run --project <checkout>/outcome-graph python blog/tools/build_map.py \
      --src <checkout>/outcome-graph --data <folder holding outcomes/EPA-HQ-OW-2022-0801/>
"""
import argparse
import json
import re
import sys
from pathlib import Path

DOCKET = "EPA-HQ-OW-2022-0801"
SHARDS = 64
OUT = Path(__file__).resolve().parent.parent / "undersigned" / "map" / "data"
ORG_PAGE = 12  # excerpts per page of an organization's panel (Store.node)
SECTION_PAGE = 15  # changes per page of a section's panel

# A run of name-like words: capitalized words, initials and blanked names (█).
NAME = r"(?:(?:Dr|Mr|Ms|Mrs)\.?\s+)?(?:(?:[A-Z][\w'’.-]*|[A-Z]\.|█+)[,;]?(?:\s+|$)){1,4}"
INTRO = re.compile(r"(\b(?:[Mm]y name is|[Mm]y name's)\s+)(" + NAME + ")")
INTRO_TWO_WORDS = re.compile(r"(\b(?:[Tt]his is|I am|I'm|I’m)\s+)((?:[A-Z][a-z'’-]+|[A-Z]\.)\s+(?:[A-Z][a-z'’-]+|[A-Z]\.)(?:\s+[A-Z][a-z'’-]+)?)")


def shard(node_id: str) -> int:
    """The shard file for a node: the same sum of character codes the shim computes."""
    return sum(ord(c) for c in node_id) % SHARDS


def blank(match: re.Match) -> str:
    name = match.group(2)
    return match.group(1) + re.sub(r"\S", "█", name.rstrip()) + name[len(name.rstrip()):]


def blank_intros(text: str) -> tuple[str, int]:
    text, a = INTRO.subn(blank, text)
    text, b = INTRO_TWO_WORDS.subn(blank, text)
    return text, a + b


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--src", type=Path, required=True, help="outcome-graph folder of the checkout")
    parser.add_argument("--data", type=Path, required=True, help="folder holding outcomes/<docket>/")
    args = parser.parse_args()
    sys.path.insert(0, str(args.src / "src"))
    from store import Store, available  # noqa: E402  (Oversight's own code)

    st = Store(DOCKET, data_root=args.data)
    # Some excerpts have no EPA response, stored as NaN; Store.node expects text or None.
    nan_fixed = 0
    for d in st.details.values():
        for e in d.get("entries", []):
            for k in ("excerpt", "response"):
                if isinstance(e.get(k), float):
                    e[k] = None
                    nan_fixed += 1
    print(f"{nan_fixed} missing excerpt or response values set to None")
    OUT.mkdir(parents=True, exist_ok=True)
    (OUT / "graph.json").write_bytes(st.graph_json)

    meta = available(args.data)[DOCKET]
    (OUT / "meta.json").write_text(json.dumps({
        "dockets": {"default": DOCKET, "dockets": {DOCKET: meta}},
        "health": {"ok": True, "agent": False, "accounts": False, "rules": 1},
        "config": {"accounts": False, "agent": False},
    }, ensure_ascii=False))

    shards = [dict() for _ in range(SHARDS)]
    blanked = 0
    for nid, n in st.nodes.items():
        if n["kind"] == "org":
            total, step = len(st.details.get(nid, {}).get("entries", [])), ORG_PAGE
        elif n["kind"] == "section":
            total, step = len(st.details.get(nid, {}).get("diff", [])), SECTION_PAGE
        else:
            total, step = 1, 1
        for offset in range(0, max(total, 1), step):
            out = st.node(nid, offset, max_chars=20000)
            if n["kind"] == "org" and n.get("stakeholder") == "individual":
                for e in out.get("excerpts", []):
                    e["excerpt"], k = blank_intros(e.get("excerpt") or "")
                    blanked += k
            shards[shard(nid)][f"{nid}|{offset}"] = out
    for i, s in enumerate(shards):
        (OUT / f"nodes-{i:02d}.json").write_text(json.dumps(s, ensure_ascii=False, separators=(",", ":")))

    asks = []
    for n in st.nodes.values():
        if n["kind"] != "ask":
            continue
        d = st.details.get(n["id"], {})
        orgs = [[st.nodes[o]["label"], st.nodes[o].get("stakeholder"), e["kind"], st.nodes[o].get("comments", 0)]
                for o, e in st.adj[n["id"]] if st.nodes[o]["kind"] == "org"]
        asks.append({"id": n["id"], "label": n["label"], "verdict": n.get("verdict"), "changed": bool(n.get("changed")),
                     "code": n.get("code"), "quote": d.get("quote"), "final_rule_change": d.get("final_rule_change"),
                     "page": st.cites.get(n["id"], {}).get("page"), "orgs": orgs})
    (OUT / "asks.json").write_text(json.dumps(asks, ensure_ascii=False, separators=(",", ":")))
    print(f"wrote {OUT}: {len(st.nodes)} nodes in {SHARDS} shards, {len(asks)} asks, {blanked} names blanked")


if __name__ == "__main__":
    main()
