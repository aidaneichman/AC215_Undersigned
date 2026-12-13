# The agreement ceiling: what the two labelers do

Two people mark, for the same 60 passages, every section each passage concerns. Their agreement bounds what a model can reach, and their labels show how often a passage concerns a section it does not cite. This is G7 of the [MS5 plan](../../docs/ms5-plan.md), issue #174. No labels exist yet.

## The sample

60 lead and copper passages from 34 letters, in shuffled order. At most 4 come from one letter. The linker was not trained on any of these letters.

| Passages | Count |
|---|---|
| Cite two or more sections | 25 |
| Cite one section | 20 |
| Cite none | 15 |

`sample.json` holds the passage ids. The letter text stays out of git. `label.html` is made from DVC data by the command below, and it is the same on every machine.

## Step 1. One person makes the page

From `linker-train/`:

```bash
uv run python src/main.py agreement-sample \
  --passages ../data/derived/passages/EPA-HQ-OW-2022-0801
```

This writes `out/agreement/label.html`. Send that one file to both labelers.

## Step 2. Each labeler works alone

1. Open `label.html` in a browser. It needs no internet connection.
2. Type your name at the top.
3. Read the passage. Tick every section whose requirements it argues about, asks to change or asks a question about. A section only mentioned in passing does not count.
4. If it concerns no section, tick "None of these sections".
5. To see what a section covers, open "Start of the proposed text" under it.
6. Do all 60. Answers are kept in the browser, so you can stop and come back in the same browser.
7. Press "Download my labels". Send the file, `labels-<your name>.json`, to whoever runs step 3.

Do not discuss passages until both files are in. Do not look the letter up, and do not use Oversight or an AI tool to decide. The page does not say which sections a passage cites, because knowing would make the labels follow the citations.

Two people who did not build the linker are best.

## Step 3. Score

With the files saved as `out/agreement/first.json` and `out/agreement/second.json`:

```bash
uv run python src/main.py agreement-score out/agreement/first.json out/agreement/second.json \
  --passages ../data/derived/passages/EPA-HQ-OW-2022-0801 \
  --scores out/multilabel/scores.npz \
  --out ../docs/evidence/linker-train/multi-label/agreement.json
```

`--scores` is optional. It comes from `main.py multilabel` and adds the linker's own score against each labeler.

| In the result | What it says |
|---|---|
| `agreement.f1` | One labeler scored against the other, per passage. The ceiling to compare with the linker's F1 |
| `agreement.exact` | Share of passages where both picked the same set |
| `kappa_passage_by_section` | Agreement beyond chance, over every passage and section pair |
| `concerns_a_section_it_does_not_cite` | Share of citing passages where a labeler marked an uncited section, and where both marked the same one |
| `cited_sections_the_labeler_marked` | Share of the cited sections each labeler also marked |
| `no_citation` | Of the 15 passages that cite nothing, how many both say concern no section |
| `linker_readout_f1` | The linker against each labeler |

Report the numbers with the sample size, 60 passages. The sample has more multi-citation passages than the docket does, so do not read its averages as docket averages.
