"""How well do the issues agree with judgments they have not seen?

Hold back a tenth of the judged pairs, group the claims with the rest, and ask whether each
held-back pair landed in one issue. Compares joining every chain of "same" pairs with issues.group.
No model calls.

    uv run python eval/grouping.py DATA_DIR/derived/graph/<docket>
"""

from __future__ import annotations

import sys
from pathlib import Path

import numpy as np
import pandas as pd

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "src"))
from issues import RESOLUTION, group, union_find  # noqa: E402
from pairs import EDGE_VERDICTS  # noqa: E402


def edges(pairs: pd.DataFrame, same: bool) -> list[tuple[str, str]]:
    keep = pairs["verdict"].isin(EDGE_VERDICTS) if same else pairs["verdict"] == "different"
    return list(zip(pairs.loc[keep, "claim_a"], pairs.loc[keep, "claim_b"], strict=True))


def score(groups: dict, held: pd.DataFrame) -> dict:
    together = held["claim_a"].map(groups) == held["claim_b"].map(groups)
    same = held["verdict"].isin(EDGE_VERDICTS)
    sizes = pd.Series(list(groups.values())).value_counts()
    return {
        "precision": round(float(same[together].mean()), 3),
        "recall": round(float(together[same].mean()), 3),
        "issues": len(sizes),
        "with more than one claim": int((sizes > 1).sum()),
        "largest": int(sizes.iloc[0]),
    }


def compare(claims: pd.DataFrame, pairs: pd.DataFrame, seed: int = 0) -> pd.DataFrame:
    ids = list(claims["claim_id"])
    out = np.random.default_rng(seed).random(len(pairs)) < 0.1
    train, held = pairs[~out], pairs[out & (pairs["verdict"] != "unsure")]
    same, different = edges(train, True), edges(train, False)
    rows = {"every chain (before)": score(union_find(ids, same), held)}
    for r in (0, RESOLUTION, 4 * RESOLUTION):
        rows[f"issues.group, resolution {r}"] = score(group(ids, same, different, r), held)
    return pd.DataFrame(rows).T


if __name__ == "__main__":
    root = Path(sys.argv[1])
    claims, pairs = (pd.read_parquet(root / f"{n}.parquet") for n in ("claims", "pairs"))
    for seed in (0, 1, 2):
        print(f"split {seed}\n{compare(claims, pairs, seed).to_string()}\n")
