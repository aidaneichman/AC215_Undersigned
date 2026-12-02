# Grouping on LLM-reworded letters

Ticket U-17 (#17). 1 Dec 2026, laptop. This checks whether grouping still finds a campaign after an LLM
rewords its letters. That was the project's main open risk. No letter text is reproduced here.

## What was run

- **Letters.** The 40-record sample of the lead and copper docket (EPA-HQ-OW-2022-0801).
  `data-collector/samples/ms2_ids.txt` marks two campaigns of 10 letters each. The default grouper
  (containment 0.5) groups 18 of those 20, and those 18 were reworded.
- **Rewording.** Claude Sonnet through `claude -p` with no tools, one call per letter and strength,
  54 calls in all, $0.62 reported. There were three strengths:
  - *light*: change some words and phrases, keep every sentence in order;
  - *medium*: rewrite every sentence in new words, same order and points;
  - *heavy*: rewrite freely as a different person would, same argument and requests.

  All three kept the length: a median of 233 to 237 words.
- **Groupers.** MinHash at Jaccard 0.5 and 0.8, and the default grouper, containment 0.5.
- **Two tests per strength.**
  - *Added*: the 40 letters plus the 18 rewrites. A rewrite is found when it lands in a group with an
    original letter of its campaign other than the one it was made from.
  - *Replaced*: each of the 18 letters swapped for its rewrite, as if every sender had reworded. A
    rewrite is found when it lands in a group with any other letter of its campaign.

  *Wrongly grouped* counts letters in a group with a letter of another campaign or of no campaign.

## How to reproduce

```
cd campaign-builder
DATA_DIR=<data folder> uv run python scripts/reworded_minhash.py            # the tables below
DATA_DIR=<data folder> uv run python scripts/reworded_minhash.py --reword   # make missing rewrites
```

The rewrites are kept in `DATA_DIR/samples/reworded/EPA-HQ-OW-2022-0801.jsonl`, which git ignores, so a
rerun of the first command calls no model. `--reword` stops at 60 calls (`--max-calls`) or $10
reported (`--max-usd`). The tests are `tests/test_reworded.py`.

## Results

How much of each letter's wording a rewrite keeps (median over 18 rewrites, five-word phrases):

| Strength | Jaccard | Containment |
|---|---|---|
| light | 0.20 | 0.35 |
| medium | 0.04 | 0.08 |
| heavy | 0.02 | 0.04 |

Rewrites found with their campaign, out of 18:

| Grouper | Originals, no rewording | Light, added | Light, replaced | Medium, added | Medium, replaced | Heavy, added | Heavy, replaced |
|---|---|---|---|---|---|---|---|
| MinHash, Jaccard 0.5 | 7 | 0 | 2 | 0 | 0 | 0 | 0 |
| MinHash, Jaccard 0.8 | 2 | 0 | 0 | 0 | 0 | 0 | 0 |
| **Containment 0.5 (default)** | **18** | **2** | **13** | **0** | **3** | **0** | **0** |

Wrongly grouped: 0 in every run.

## Reading

- **Rewording breaks the grouping.** Even a light paraphrase that keeps every sentence leaves only about a
  third of a letter's five-word phrases. Added to the docket, 2 of 18 light rewrites join their campaign
  under the default grouper, and none of the medium or heavy ones do. MinHash finds none at any strength,
  at either threshold. It already found only 7 (at 0.5) and 2 (at 0.8) of the 18 original letters,
  because the campaigns are personalized.
- **Light rewrites group with each other, not with the originals.** In the added run, the default grouper
  puts most light rewrites in groups of their own (7, 2 and 2 rewrites), apart from the originals'
  groups. One model paraphrasing one template keeps choosing similar words. So in the replaced run, 13 of
  18 light rewrites still group, but a campaign comes out as two or three groups, not one. At medium
  strength, 3 group; at heavy, none.
- **Misses, never wrong merges.** No run put a letter in a group with another campaign or with an
  individual comment. When rewording defeats the grouping, the result is a campaign shown as individual
  comments. Its size is understated, and its letters are read one by one.

## Do reworded campaigns occur in the docket?

Yes. On 1 Dec 2026, the whole lead and copper docket was checked: 1,553 letters from the processor, 1,589
records less 36 bundled campaign records. In this run the default grouper puts 467 letters in 51 groups
and leaves 859 ungrouped. (The 16 Oct run in `containment.md` had 459 letters in 48 groups.)

**Method.** `scripts/find_reworded.py` embeds each ungrouped letter with bge-small. It compares each
one with every other ungrouped letter and with each group's representative. It keeps pairs that are
close in meaning, by cosine, but share at most 30% of their five-word phrases. The cutoff comes from the
sample:
- **Rewrites:** every U-17 rewrite stays at cosine 0.933 or higher to its own letter (median 0.990
  light, 0.975 medium, 0.962 heavy).
- **Unrelated letters:** they reach at most 0.903 against each other (median 0.737).

The pairs were joined into clusters, and the opening of each letter in a cluster was read by hand.

| Cosine | Pairs | Letters | What they are |
|---|---|---|---|
| 0.95 and above | 62 | in 16 clusters | Mostly rewordings of campaign templates |
| 0.93–0.95 | 376 | | Mostly letters on the same subject from different templates, and long organization letters |

About 30 ungrouped letters reword at least five campaign templates:

| Template, in brief | Letters in its groups | Reworded letters left ungrouped |
|---|---|---|
| Thanks for stronger rules; harm to low-wealth communities and communities of color | 48 + 3 | about 11 |
| Replace every lead line in 10 years, no exceptions, no cost to households | 14 + 3 + 2 | 8 |
| Replace 100% of lead pipes by 2037 | 160 | 4 |
| The count of people served water above 1 ppb of lead | 64 | 4 |
| Lead's harm to the brain and to young children | 3 | 2 |

Some rewrites read like LLM output, and others like a person paraphrasing; the two can't be told apart
reliably. The first two templates are each split into several groups by containment itself: one group's
template is contained in the other's.

Limits of the count:
- One reader sorted the letters, from each letter's opening (about 45 words).
- Below the 0.95 cutoff, only the pairs matched to the largest groups were read, so the count may be
  low.

To reproduce, with the whole docket's letters in place (`.env`: `RECORD_IDS_FILE=` and `MAX_RECORDS=`
empty, then `docker compose run --rm --no-deps --build data-processor`):

```
cd campaign-builder
DATA_DIR=<data folder> uv run --with fastembed python scripts/find_reworded.py
```

It prints the counts. It writes the pairs, with their text, to
`DATA_DIR/samples/reworded/candidates.jsonl`, which git ignores. It takes about 3 minutes on a laptop.

## A fix: the meaning pass (off by default)

`src/meaning_pass.py` runs after containment when `MEANING_PASS` is set (`1`, `true` or `on`). It embeds
every grouped letter and every ungrouped letter of 20 to 500 words with bge-small. An ungrouped letter
joins a group when all of these hold:
- its cosine to the group's centroid, the mean of its members' embeddings, is at least 0.93;
- that beats the next group by at least 0.01;
- it has at most 500 words;
- it is not more than 4 times longer or shorter than the group's representative.

It never starts a group and never moves a grouped letter. Added letters get `method` `meaning` and their
cosine as `similarity`; `summary.json` records the settings and how many letters were added. The model
is downloaded into the image at build, so the container runs offline.

On the whole lead and copper docket (`scripts/evaluate_meaning_pass.py`, 2 Dec 2026), the pass adds 45
letters to 14 groups:

| Added letters | Count |
|---|---|
| Reworded letters from the hand sort above, to their campaign | 25 of 29 (none to another, 4 not added) |
| Letters marked unsure in the hand sort | 2 of 3 |
| Other letters, read in full: the group's template points in order, often with its sentences | 16 |
| Other letters, borderline: the same point with little of the template | 2 |
| Other letters, wrong | 0 |

With U-17's rewrites added to the docket one strength at a time, it puts 15 light, 13 medium and 9 heavy
of 18 into their own letter's group, and none into another.

How the settings were chosen, and what that means for these numbers:
- **Cutoff.** The cutoff comes from the rewrites: all stay at cosine 0.933 or more to their own letter.
- **Margin.** It keeps letters between two templates out.
- **500 words.** A first run without the limit added 9 long letters wrongly, mostly organizations'
  comments joining small groups of cover letters. All 9 were over 500 words, while the longest reworded
  letter is 420. The limit was set after seeing those errors.
- **The same letters set and scored the settings.** One reader did the sorting, so the counts are a check
  that the pass does what it should, not an independent measure of its error rate.
- **The 4 misses.** They are letters of the two campaigns containment splits into several groups. Their
  split groups score about the same, so no group wins by the margin. Merging those groups is a fix in
  containment and is not part of this one.

To reproduce, with the whole docket's letters in place:

```
cd campaign-builder
DATA_DIR=<data folder> uv run python scripts/evaluate_meaning_pass.py --show
```

`--show` prints any added letter the reading has not covered yet. Embeddings are cached in
`DATA_DIR/samples/reworded/embeddings.npz`, which git ignores.

## What this does not cover

- One sample, two campaigns and 18 letters, reworded by one model. The model reworded each letter on its
  own, with no memory of the others. Real senders using different tools and prompts would likely vary
  more than this, not less.
- The meaning pass was measured on one docket only, and it can't find a campaign whose letters are all
  reworded, because it never starts a group.
