# Several sections per passage

The linker ranks a rule's sections for one passage. It used to return only the first. From the same scores it now also returns every section within a margin of the first. The model and its top-1 (65.5% on the frozen test set) are unchanged. This page covers G4, G5 and G6 of the [MS5 plan](../../../ms5-plan.md), issues #172 and #173. All numbers are in `metrics.json`.

## Short answer

| Question | Answer |
|---|---|
| Does adding sections beat returning one, on passages that cite several? | Yes. F1 goes from 0.432 to 0.599, a difference of +0.167 (0.113 to 0.214) |
| Does it beat hybrid search given the same number of guesses, on those passages? | Not clearly. +0.020 in F1 (-0.021 to +0.068), 98 passages |
| On all held-out citing passages? | Yes. +0.067 in F1 (0.031 to 0.098), 406 passages |
| Which margin is served? | 0.03, chosen on all held-out citing passages |
| Retrain with a multi-label loss? | Not yet. Wait for the agreement ceiling (#174) |

## How passages with several citations were entered (G4)

`linker-train/src/linker/data.py` reads the frozen set as it is, one row per passage with one `section`. `linker-train/hill/build.py` copies that field. Neither one picks the label. The 11 Oct linking test did, and its code is not in this repository, so the rule it used has to be read from the rows.

| In the frozen set (train and test) | Rows |
|---|---|
| All rows | 5,265 |
| Rows with more than one citation (`n_cites`) | 963 |
| Rows whose text names two or more of the rule's sections | 116 (2.2%) |
| of those, labeled with the first section named | 48 |
| of those, labeled with the last | 66 |
| of those, labeled with one in between | 2 |
| Passages entered once per section, with a row for each label | 4 |

So a passage is entered once, with one section. Most rows with several citations repeat one section. The few that name several sections are labeled with the first or the last, with no fixed rule we could find.

What this means for the numbers:

- The 65.5% is accuracy at finding the one cited section. It says little about passages that concern several, because the set holds few of them.
- The frozen set cannot score a multi-label result. The gold set below comes from `passage-stage`, which keeps every citation.

## Gold set

Lead and copper passages that cite two or more of the rule's sections, with citations masked.

| Passages | Count |
|---|---|
| Cite a section of the rule | 855 |
| Cite two or more | 184 |
| in letters the linker was trained on, left out | 86 |
| **Scored here** | **98, from 24 letters** |

The plan says 185 of 856. The `passages` and `links` files of 31 Oct give 184 of 855.

Copies of training text are left out too, by the 8-word overlap check in `hill/build.py`. That removed 12 held-out passages, all of which cite one section.

**Margin.** The 24 letters are split in half. The margin with the best F1 on one half is applied to the other, both ways. The reported split was fixed before the run. It chose 0.0925 on both halves. Four other splits chose between 0.0925 and 0.145, and their F1 ran from 0.556 to 0.599, so the reported 0.599 is at the top of that range.

## Results on passages that cite two or more sections

Intervals are 95%, from resampling whole letters. F1, precision and recall are computed per passage and averaged.

| Method | Precision | Recall | F1 | Exact set | Sections predicted |
|---|---|---|---|---|---|
| Linker, first section only | 0.724 | 0.313 | 0.432 (0.392 to 0.485) | 0% | 1 |
| Hybrid search, first section only | 0.755 | 0.330 | 0.454 (0.399 to 0.504) | 0% | 1 |
| **Linker, sections within the margin** | 0.655 | 0.664 | **0.599 (0.541 to 0.666)** | 16.3% | 2.85 |
| Hybrid search, same number of guesses on each passage | 0.635 | 0.642 | 0.579 (0.532 to 0.627) | 13.3% | 2.85 |
| Linker, always two sections | 0.668 | 0.575 | 0.609 (0.551 to 0.652) | 27.6% | 2 |
| Hybrid search, always two | 0.643 | 0.557 | 0.587 (0.525 to 0.641) | 22.4% | 2 |
| Linker, told how many sections to return | 0.622 | 0.622 | 0.622 (0.565 to 0.676) | 33.7% | 2.40 |

The passages cite 2.40 sections on average. Three things follow:

- The margin does no better than always returning two sections.
- Even told the right number, the linker reaches 0.622. The order of the sections limits the result more than the margin does.
- We do not report how often any predicted section matches. That share rises whenever more sections are returned.

## Results on every held-out citing passage

In use, nobody knows how many sections a passage concerns, and most passages cite one. These are the 406 held-out citing passages (308 cite one section, 98 cite more), with the margin chosen on them the same way.

| Method | Precision | Recall | F1 | Exact set | Sections predicted |
|---|---|---|---|---|---|
| Linker, first section only | 0.744 | 0.645 | 0.673 (0.629 to 0.717) | 56.9% | 1 |
| **Linker, sections within the margin** | 0.718 | 0.743 | **0.698 (0.663 to 0.731)** | 50.0% | 1.41 |
| Hybrid search, same number of guesses | 0.652 | 0.674 | 0.631 (0.592 to 0.670) | 43.1% | 1.41 |

Adding sections raises F1 by 0.025 (0.006 to 0.043) and lowers the exact match by 6.9 points.

## What is served

The margin tuned on passages with several citations (0.0925) returns 2.29 sections on passages that cite one, and its precision there is 0.585. We serve **0.03**, the best F1 over all 406 held-out passages. We picked it after seeing both results, and the five splits on this set chose margins from 0.0225 to 0.055.

How good one link is at that margin, on the 406 held-out passages:

| Link | Passages or links | Is a section the author cited |
|---|---|---|
| First section | 406 | 74.4% |
| Added section | 135 | 38.5% |
| First section, score 0.5 or more | 361 | 78.4% |
| Added section, where the first scores 0.5 or more | 89 | 41.6% |
| First section, score under 0.5 | 45 | 42.2% |

Oversight shows no link for a passage whose first section scores under 0.5. An added section that the author did not cite may still be right, because authors do not cite everything they discuss. Only the labels in #174 can say how often.

## Checks

| Check | Result |
|---|---|
| Linker top-1 on the 80 frozen lead and copper passages | 52.5%, the same as the [main README](../../../../README.md) |
| Our hybrid search on the same 80 | 50.0%. The saved 11 Oct run has 51.3%, and the first section is the same on 81.3% |

The 11 Oct hybrid code is not in the repository, so this is a rebuild: BM25 and the untuned bge-small, each by best window per section, fused by reciprocal rank.

## Limits

- One rule, 24 letters in the main table. The intervals are wide.
- Citations are the gold, and they are incomplete.
- Masking removes citations, not section titles. A heading such as "Definitions" can give a section away, to both methods.
- The shares above come from passages that cite something. Accuracy on passages that cite nothing is not measured here.

## Files

| File | What it is |
|---|---|
| `metrics.json` | Every number above, the other splits, and a curve over margins |
| `predictions.jsonl` | One row for each of the 98 passages: cited sections, margin, each method's answer. No letter text |

## Run it again

From `linker-train/`, with the linking set and the lead and copper passages from DVC:

```bash
mkdir -p ../data/models/linker
gcloud storage cp "gs://ac215-undersigned-data/serving/linker/*" ../data/models/linker/
uv run python src/main.py multilabel \
  --passages ../data/derived/passages/EPA-HQ-OW-2022-0801 \
  --out ../docs/evidence/linker-train/multi-label
```

The first run embeds 9,059 passages, about 6 minutes on a laptop CPU, and saves the scores in `out/multilabel/scores.npz`. Later runs read them. No model API is called.
