# Zero-shot frontier model vs the tuned linker

Same frozen test set as `in-pre`: 490 scored passages (489 distinct; one passage carries two labels), 145 comments, 6 rules. Intervals are 95%, resampling whole comments (2,000 draws, seed 0), as in `linker.metrics`.

## Setup

- **Model:** Claude Opus (`claude-opus-5-5`) through the Claude Code CLI (`claude -p --model opus --output-format json`), no tools, our own system prompt, run from an empty folder. Default effort. Answers averaged about 34 output tokens per passage, so there was little or no reasoning before the answer.
- **Zero-shot:** the system prompt holds the rule's title and every candidate section the linker ranks (18 to 39 per rule), each with its heading and the start of its text. Each rule gets about 6,000 words of section text, split evenly across its sections (153 to 333 words each). The model returns its top 5 for each passage.
- **Rerank:** the same prompt, but each passage lists the linker's top 10 and the model must pick from those. Ranks 6 to 10 are filled from the linker's order.
- **Passage text:** exactly what the linker reads, without its instruction prefix: citations, section numbers and headings masked, cut at 300 words. Labels never reach the prompt.
- **Batching:** 10 passages per call from one rule, shuffled with seed 0 so a call mixes letters. The rule text is cached across calls for the same rule. 49 calls per mode, 6 in parallel.
- **Checks:** every ref must be a candidate (or in the passage's allowed 10), with no repeats and five of them. A failing passage gets one re-ask. None failed.

## Results

| Method | Top-1 | Top-3 | Top-5 | MRR | Top-1 minus linker, points | $ per 1,000 passages | Seconds per passage |
|---|---|---|---|---|---|---|---|
| Tuned linker (`in-pre`) | 65.5% (60.8 to 70.2) | 83.5% (79.9 to 87.0) | 90.2% (87.2 to 93.2) | 0.760 | | 0 | 0.025 (CPU) |
| Opus zero-shot, all sections | **75.9% (71.4 to 80.0)** | 92.5% (90.0 to 94.8) | 95.9% (94.1 to 97.6) | 0.843 | **+10.4 (+6.1 to +14.8)** | 5.36 | 0.36 (3.5 per call of 10) |
| Opus rerank of linker top 10 | 76.1% (71.8 to 80.0) | 91.2% (88.7 to 93.7) | 94.3% (92.2 to 96.1) | 0.840 | +10.6 (+6.6 to +15.0) | 5.61 | 0.35 (3.4 per call of 10) |

Paired differences at top-3 and top-5: zero-shot +9.0 (+6.1 to +12.0) and +5.7 (+3.4 to +8.1); rerank +7.8 (+5.2 to +10.3) and +4.1 (+1.8 to +6.4).

The linker's MRR uses its full ranking. The model's answer stops at 5, so its MRR counts a miss past 5 as zero. Cut at 5, the linker's MRR is 0.750.

### Top-1 by rule

| Rule | n | Linker | Zero-shot | Rerank |
|---|---|---|---|---|
| ED Title IX (ED-2021-OCR-0166) | 100 | 73.0% | 84.0% | 85.0% |
| Clean Power Plan (EPA-HQ-OAR-2017-0355) | 60 | 46.7% | 71.7% | 71.7% |
| Lead and copper (EPA-HQ-OW-2022-0801) | 80 | 52.5% | 68.8% | 70.0% |
| HHS 1557 (HHS-OS-2022-0012) | 100 | 72.0% | 67.0% | 66.0% |
| MSHA silica (MSHA-2023-0001) | 50 | 60.0% | 84.0% | 80.0% |
| PHMSA leak detection (PHMSA-2021-0039) | 100 | 76.0% | 81.0% | 83.0% |

Intervals for each rule are in `metrics.json`.

### Overlap

On top-1, the linker is right where the model is wrong on 32 passages, and the reverse on 83. Taking whichever is right on each passage would score 82.4%. The rerank and zero-shot pick the same first section on 461 of the 490 scored passages.

## Cost and time

- **Spend:** $2.62 zero-shot plus $2.75 rerank, $5.37 in all. These are the list prices the CLI reports. The run itself used the Claude plan.
- **Per 1,000 passages:** $5.36 zero-shot. Batching matters: the earlier Sonnet run sent one passage per call and cost $19.58 per 1,000. At $5.36, the seven dockets' 721,203 passages would cost about $3,900.
- **Latency:** a call of 10 passages takes 3.5 s (median), so one passage waits about 3.5 s. The linker embeds a passage in 0.025 s on a laptop CPU (served ONNX model, one passage at a time). Section windows are embedded once at startup.

## Caveats

- The comments are public on regulations.gov with their citations in place. Opus may have read some of them in training. We cannot rule out that it remembers a letter, which the linker cannot do.
- One prompt and one batch size, not tuned. A different prompt could move the numbers a few points either way.
- The earlier Sonnet run (232 of these passages) got 75.4%, close to Opus here.

## Files

| File | What it is |
|---|---|
| `metrics.json` | All numbers above, with intervals and token counts |
| `predictions.jsonl` | One row per scored passage: label, linker rank, each mode's top 5 and rank |
| `ledger.jsonl` | One row per model call: prompt hash, rule, passages, tokens, cost, latency, the raw answer |

The ledger has the model's answers (section refs only), not the prompts, so no letter text is in git.

## Rerun

From `linker-train/`, with the linking set pulled from DVC:

```bash
uv run python src/main.py zeroshot --rerank --onnx ../data/models/linker
```

Answers are looked up by prompt hash, first in `out/zero-shot-cache/` and then in `ledger.jsonl`, so a rerun with the same data and prompt makes no calls and costs nothing. A changed prompt calls the model again; `--budget` (default $40) stops new calls once spend passes it. `--onnx` is optional and only times the linker.
