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

## Not built yet

- `POST /link/read` in api-service.
- Writing the human queue to GCS (it is a local JSONL file for now) and a page to review it.
- The `vertex` backend has not run: the project has no Vertex quota for Claude yet.
- Prompt tuning (GEPA) on the training passages, and Pub/Sub + KEDA workers (MS5).
