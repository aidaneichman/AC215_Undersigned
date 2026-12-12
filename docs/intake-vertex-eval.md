# Gemini on Vertex AI for extract and assign (E2)

The cloud build job cannot use `claude -p`, so `extract.py` and `assign.py` gained a `--backend vertex`
option (Gemini through `google-genai`, E1). This page decides whether Gemini can replace Claude Opus
as the default for those two steps.

## What is compared

The reference is the lead and copper map (`EPA-HQ-OW-2022-0801`) as built with Opus through
`claude -p`: 138 topics in `raw/*.json` and 268 batches in `assign/*.json`. The bucket copy under
`gs://ac215-undersigned-data/oversight/data/` and the local copy are the same files. As a second check
the copper smelting map (`EPA-HQ-OAR-2020-0430`, also built with Opus, 43 topics) is compared the same
way.

Both runs read the same `codes.parquet` and `entries.parquet` the Opus runs read.

| Step | How it is run | What is measured |
|---|---|---|
| extract | Gemini reads every topic | quotes verified word for word; Opus asks matched; verdict agreement on matched asks |
| assign | Gemini reads every batch, given the Opus asks | same ask as Opus (or both none); same side where the ask is the same |

Assign is given the Opus asks so that its score measures assign alone. A matched ask is a pair of
asks in the same topic, one from each model, paired one to one by the cosine similarity of their
`ask` text (`BAAI/bge-small-en-v1.5`, greedy, highest first). Pairs at or above 0.85 count as
matched.

Candidate model: `gemini-3.8-flash`, the newest generally available Flash model on the project's
Vertex AI (global endpoint). Cost is computed from token counts with the price table in
`outcome-graph/src/model_calls.py` (read 12 Dec 2026).

## Threshold, set before running

Gemini becomes the default backend if every line holds on the lead and copper map.

| Measure | Switch if |
|---|---|
| Gemini quotes verified word for word | at least 95% |
| Opus asks with a matched Gemini ask | at least 75% |
| Verdict agreement on matched asks | at least 80% |
| assign: same ask as Opus, or both none | at least 75% of excerpts |
| assign: same side, where the ask is the same | at least 90% |
| Cost of extract plus assign | below the Opus cost for the same map |

If a line fails, `cli` (Opus through `claude -p`) stays the default for laptop runs, and the job runs
Gemini only with the gap written next to its output. The copper smelting numbers are reported but do
not decide the switch. These numbers are not changed after the runs.

## Changes made while running

The threshold above did not change. Two things about the runs did, and both were written here before the
runs they affect.

- **assign runs on a sample.** The first 14 batches cost $0.046 each, mostly thinking tokens, so all 268
  would have cost about $12 of the $15 set aside. By then extract had already missed the threshold (44% of
  Opus asks matched on 133 topics), so the full run could not change the decision. Assign is scored on 60
  batches from 38 topics, drawn at random (seed 0).
- **A second model.** `gemini-4-hydrogen` runs extract too, at twice the price, to see whether a larger
  model closes the gap. It is held to the same threshold.

## Results

Filled in after the runs.
