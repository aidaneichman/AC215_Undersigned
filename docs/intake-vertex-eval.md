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

Run on 12 Dec 2026 with `gemini-3.8-flash`. **Gemini misses the threshold on one line, so `cli` (Opus) stays
the default.** The job has no Opus login, so it runs Gemini, and a map it builds says so under "About this
data".

| Measure, lead and copper | Needed | Gemini | Holds |
|---|---|---|---|
| Gemini quotes verified word for word | 95% | 100% (553 of 553) | yes |
| Opus asks with a matched Gemini ask | 75% | 43.6% (363 of 832) | **no** |
| Verdict agreement on matched asks | 80% | 91.2% | yes |
| assign: same ask as Opus, or both none | 75% | 80.6% of 1,496 excerpts (60 of 268 batches) | yes |
| assign: same side, where the ask is the same | 90% | 99.9% of 786 | yes |
| Cost of extract plus assign | below $26.77 | about $12 (estimate) | yes |

Extract cost $1.73 against $8.77 for Opus. The 60 sampled assign batches cost $2.19 against $3.79 for the
same batches with Opus. The $12 scales that ratio to all 268 batches.

**Why the ask line fails.** Gemini lists fewer asks: 553 against 832. It merges related ones and leaves
some out. Paired one to one, at most 64.5% of the Opus asks could have a partner at any similarity cutoff,
so the line fails whatever cutoff is used. The 43.6% itself is on the low side. Some pairs under 0.85 are
the same ask in other words, for example "Remove the assumption that parent companies will shift resources
across operations" and "Remove statement about shifting resources across operations" (0.82).

Agreement with Opus is not accuracy. Nobody checked by hand which of the two lists is better.

**The larger model gave no result.** Every call to `gemini-4-hydrogen` that finished was refused for quota
(429), so the run was stopped with none of its 39 topics answered.

### Copper smelting

Reported only, as said above. Both models read the same text.

| Measure | Gemini |
|---|---|
| Quotes verified | 100% (95 of 95) |
| Opus asks matched | 8.4% (14 of 166, in 39 topics); at most 57.2% at any cutoff |
| Verdict agreement | 9 of 14 matched asks |
| assign: same ask | 91.2% of 137 excerpts |
| assign: same side | 100% of 125 |
| Cost | $0.33 and $0.37, against $2.14 and $0.68 |

Four more topics (7 Opus asks) were not read: their replies are under the 300 characters `extract.py` asks for.

The map the job built from scratch has fewer asks still, 71 in 33 topics. That is the input, not the model.
50 of the document's 137 replies only point to the final rule's preamble ("See preamble section IV.C.2.c."),
and `response-index` does not follow the pointer. The comparison above used an input where those answers had
been filled in.
