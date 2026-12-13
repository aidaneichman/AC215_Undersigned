"""How often the "Stated revisions" check is right on lead and copper. No model.

For each ask where the EPA's response document says what changed in the final rule, write "The EPA revised
§ X so that <that change>" with a section the ask is linked to (a true statement), and with a section it
is not linked to (a false one). Count how many of each pass.

    uv run python eval/revision_check.py            # at the threshold in use
    uv run python eval/revision_check.py --sweep    # at several thresholds
"""

from __future__ import annotations

import random
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "src"))

import config
import response_checks as RC
import rule_text as R
from store import Store

DOCKET = "EPA-HQ-OW-2022-0801"
TRIES = 6  # an ask can be linked to many sections: try the first six


def main() -> None:
    paras = R.paragraphs(DOCKET)
    facts = RC.Facts(set(), set(), lambda _: None, R.known_sections(DOCKET), paras, True)
    st, have = Store(DOCKET, data_root=config.DATA_ROOT), sorted({p.section for p in paras})

    def linked(i: str) -> list[str]:
        near = lambda n, kind: [o for o, _ in st.adj[n] if st.nodes[o]["kind"] == kind]
        secs = near(i, "section") or [s for t in near(i, "topic") for s in near(t, "section")]
        return [x for x in (st.nodes[s]["label"].removeprefix("§ ") for s in secs) if x in have]

    asks = [(d["final_rule_change"], linked(i)) for i, d in st.details.items()
            if i.startswith("ask:") and d.get("final_rule_change") not in (None, "", "None")]  # fmt: skip
    asks = [(c, s) for c, s in asks if s]
    passes = lambda sec, change: RC.revisions(f"The EPA revised § {sec} so that {change[0].lower()}{change[1:]}", facts)["items"][0]["ok"]
    for cover in (0.2, 0.25, 0.3, 0.34, 0.4, 0.5) if "--sweep" in sys.argv else (RC.COVER,):
        RC.COVER = cover
        random.seed(3)
        true = sum(any(passes(s, c) for s in secs[:TRIES]) for c, secs in asks)
        wrong = [passes(random.choice([x for x in have if x not in secs]), c) for _ in range(5) for c, secs in asks]
        print(f"cover {cover}: {true} of {len(asks)} true statements pass ({true / len(asks):.0%}), {sum(wrong)} of {len(wrong)} false ones ({sum(wrong) / len(wrong):.0%})")


if __name__ == "__main__":
    main()
