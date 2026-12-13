"""Link every comment passage of a rule to the sections it argues about, with the served linker.

Writes <out>/<docket>/links.parquet and summary.json, which src/section_links.py reads for the Sections
tab and the item graph. One row per passage and section:

    passage_id, letter_id, section_ref, rank, score, gap, primary, close_call

The first section is the linker's answer (`primary`). The others are within `margin` of its score.
A passage whose first section scores below `floor` gets no link: on held-out passages the linker is
right less than half the time there. `close_call` marks a first section whose lead over the second is
below the cutoff stored with the model, the least sure 20% of the frozen test set. The margin, the floor
and the shares quoted on the page come from docs/evidence/linker-train/multi-label/metrics.json.

    uv run python src/jobs/model_links.py --docket EPA-HQ-OW-2022-0801 \
        --data ~/Downloads/ac215_Undersigned/data --model DIR

DIR is a copy of gs://ac215-undersigned-data/serving/linker/. `--scores` reads the scores that
`linker-train multilabel` saved instead of running the model again.
"""

from __future__ import annotations

import argparse
import json
import re
import sys
from datetime import UTC, datetime
from pathlib import Path

import numpy as np
import pandas as pd

SRC = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(SRC))
METRICS = SRC.parents[1] / "docs" / "evidence" / "linker-train" / "multi-label" / "metrics.json"
MASK = re.compile(r"\[citation removed\]", re.IGNORECASE)
BATCH = 16


def run_model(texts: list[str], rule: dict, model_dir: Path) -> tuple[list[str], np.ndarray]:
    """(sections, passages x sections): each section's best window, as linker-train scores it."""
    from jobs import link_excerpts as LE

    LE.MODEL_DIR = model_dir
    info = json.loads((model_dir / "linker.json").read_text())
    sections, windows, owner = LE.windows(rule)
    model = LE.embedder(info)
    words = info.get("query_max_words", 300)
    queries = [info["query_prefix"] + " ".join(MASK.sub(" ", t).split()[:words]) for t in texts]
    order = np.argsort([len(q) for q in queries], kind="stable")  # short ones together, less padding
    unit = lambda v: v / (np.linalg.norm(v, axis=1, keepdims=True) + 1e-12)
    W = unit(np.asarray(list(model.embed(windows, batch_size=BATCH)), dtype=np.float32))
    Q = np.empty((len(queries), W.shape[1]), dtype=np.float32)
    Q[order] = np.asarray(list(model.embed([queries[i] for i in order], batch_size=BATCH)), dtype=np.float32)
    cos, own = unit(Q) @ W.T, np.array(owner)
    return sections, np.stack([cos[:, own == s].max(axis=1) for s in range(len(sections))], axis=1)


def rows_from(scores: np.ndarray, refs: list[str], passages: pd.DataFrame, margin: float, floor: float, close: float) -> pd.DataFrame:
    """The read-out: the first section, and the others within `margin` of it."""
    rows = []
    for s, p in zip(scores, passages.itertuples(), strict=True):
        order = np.argsort(-s, kind="stable")
        top = float(s[order[0]])
        if top < floor:
            continue
        for rank, j in enumerate(order, start=1):
            gap = top - float(s[j])
            if gap > margin:
                break
            rows.append((p.passage_id, p.letter_id, refs[j], rank, round(float(s[j]), 4), round(gap, 4),
                         rank == 1, top - float(s[order[1]]) < close))  # fmt: skip
    return pd.DataFrame(rows, columns=["passage_id", "letter_id", "section_ref", "rank", "score", "gap", "primary", "close_call"])


def build(args) -> dict:
    base = args.data / "derived" / "passages" / args.docket
    passages = pd.read_parquet(base / "passages.parquet", columns=["passage_id", "letter_id", "text_masked"])
    info = json.loads((args.model / "linker.json").read_text())
    ev = json.loads(args.metrics.read_text())
    if args.scores:
        z = np.load(args.scores)
        if z["passage_id"].tolist() != passages.passage_id.tolist():
            raise SystemExit("The saved scores are for other passages. Run without --scores.")
        sections, scores = z["sections"].tolist(), z["linker"]
    else:
        rule = json.loads((args.data / "linking" / "rules" / f"{args.docket}.json").read_text())
        sections, scores = run_model(passages.text_masked.tolist(), rule, args.model)
    quality = ev["links_at_margin_served"]
    margin, floor, close = ev["margin_served"], quality["score_floor"], info["margin_cutoff"]
    refs = [f"PART {s.split('.')[0]}/§ {s}" for s in sections]  # the form passage-stage's links use
    df = rows_from(scores, refs, passages, margin, floor, close)
    out = args.out or args.data / "derived" / "model_links"
    (out / args.docket).mkdir(parents=True, exist_ok=True)
    df.to_parquet(out / args.docket / "links.parquet", index=False)
    per = df.groupby("passage_id").size()
    summary = {
        "docket_id": args.docket, "model": {k: info.get(k) for k in ("run", "commit", "test_acc@1")},
        "margin": margin, "floor": floor, "close_call_below": close,
        "passages": len(passages), "passages_linked": len(per), "passages_below_floor": len(passages) - len(per),
        "passages_with_several": int((per > 1).sum()), "links": len(df),
        "close_calls": int(df[df.primary].close_call.sum()),
        "held_out": {"first": quality["first_at_floor"], "added": quality["added_at_floor"]},
        "built_at": datetime.now(UTC).strftime("%Y-%m-%dT%H:%M:%SZ"),
    }  # fmt: skip
    (out / args.docket / "summary.json").write_text(json.dumps(summary, indent=1) + "\n")
    return summary


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    path = lambda p: Path(p).expanduser()
    ap.add_argument("--docket", default="EPA-HQ-OW-2022-0801")
    ap.add_argument("--data", type=path, required=True, help="the data folder, with derived/ and linking/")
    ap.add_argument("--model", type=path, required=True, help="the served linker: model.onnx, linker.json, tokenizer")
    ap.add_argument("--scores", type=path, help="scores.npz from linker-train multilabel")
    ap.add_argument("--metrics", type=path, default=METRICS)
    ap.add_argument("--out", type=path, help="default <data>/derived/model_links")
    print(json.dumps(build(ap.parse_args()), indent=1))


if __name__ == "__main__":
    main()
