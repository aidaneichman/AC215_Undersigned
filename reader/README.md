# reader: the reader cascade (plan 1)

`/link` flags its least sure answers (`needs_reader: true`, margin under 0.0265 for the served model).
This folder gives those passages a second reader. Plan: [`docs/ms4-agent-plans.md`](../docs/ms4-agent-plans.md), section 1.

1. **Small reader** (`claude-haiku-5-5`) sees the passage and the linker's top 3 sections. A confident
   answer is final.
2. **Large reader** (`claude-sonnet-5-5`) gets what the small reader is unsure of, with the top 5.
3. **Human queue** gets passages both readers are unsure of, and large-reader picks more than one
   rank away from the linker's first section.

Every answer is checked in code before it counts: the section must be one of the candidates, and any
quote must be in that section's text word for word (`quote_ok`, copied from outcome-graph). Each
decision says who made it (`decided_by`: `linker`, `reader_small`, `reader_large` or `human`), and
each model call is logged as one JSON line (model, tokens, cost, latency, check result).

| File | What it is |
|---|---|
| `src/reader/read.py` | `read()` and `decide()`: the cascade |
| `src/reader/backends.py` | Where calls go: `fake`, `anthropic` or `vertex` (`READER_BACKEND`) |
| `src/reader/prompts.py` | The prompt and the answer schema |
| `src/reader/checks.py` | The code checks |
| `src/reader/costs.py` | Dollars per call from token counts (Anthropic list prices) |
| `src/reader/evaluate.py` | Scores the cascade on the 490 frozen test passages |

## Run it

```bash
uv run dvc pull data/linking.dvc                 # from the repo root, once
cd reader
uv sync --extra gcs                              # gcs: read the linker's predictions from the bucket
export GOOGLE_APPLICATION_CREDENTIALS=...        # the team key, for the bucket
uv run pytest -q                                 # no network, no key

uv run python -m reader.evaluate                 # fake model: checks the plumbing, costs nothing
READER_BACKEND=anthropic ANTHROPIC_API_KEY=... uv run python -m reader.evaluate --sample 10
READER_BACKEND=anthropic ANTHROPIC_API_KEY=... uv run python -m reader.evaluate
```

The eval writes `report.md`, `report.json`, `decisions.jsonl`, `steps.jsonl` and `human_queue.jsonl`
to `reader/out/` (ignored by git).

With the fake model the linker's own numbers reproduce the README's: 65.5% top-1 (60.6 to 70.5) and
90.2% top-5 on the 490 passages, 98 of them flagged. The fake model answers each flagged passage
with the linker's first section, so the cascade rows match the linker until a real model runs.

## Results (frozen test set, 2026-12-13)

All 490 frozen test passages, 98 of them flagged. Small reader Haiku 5.5, large reader Sonnet 5.5.
Cost is per 1,000 passages of the whole set, at Anthropic list prices.

| Method | Top-1 (95% interval) | Top-5 | $ per 1,000 |
|---|---|---|---|
| Linker alone | 65.5% (60.6 to 70.5) | 90.2% | 0.00 |
| Linker + Haiku | 67.8% (63.0 to 72.4) | 90.2% | 0.08 |
| Linker + Haiku, then Sonnet (cascade) | 68.4% (63.5 to 72.9) | 90.2% | 0.90 |
| Linker + Sonnet only (`--large-only`) | 67.8% (62.9 to 72.3) | 90.2% | 2.16 |

- The cascade adds 2.9 points of top-1 over the linker, but the 95% intervals overlap, so the
  gain is not yet significant. It is below the offline replay in `docs/ms5-plan.md` (70.7% at $1.33).
- In the cascade, Haiku settled 61 of the 98 flagged passages and Sonnet settled 12. The other 25
  went to the human queue: 13 because both readers were unsure, and 12 because Sonnet's pick was
  more than one rank from the linker's. Queued passages are scored on their provisional answer.
- Sending everything to Sonnet costs 2.4 times as much as the cascade and is no more accurate.
- The quote check rejected 4 answers in the cascade (6 with Sonnet only); those answers counted as
  unsure.

Top-5 does not move because the readers only reorder the linker's candidates.

## Not built yet

- `POST /link/read` in api-service.
- A batch Cloud Run job that runs the cascade on flagged passages and writes the human queue to GCS
  (it is a local JSONL file for now). Per `docs/ms5-plan.md` G1, the reader stays a batch job rather
  than Pub/Sub + KEDA workers.
- A page in Oversight to review the human queue.
- The `vertex` backend has not run: the project has no Vertex quota for Claude yet.
- Prompt tuning (GEPA) on the training passages.
