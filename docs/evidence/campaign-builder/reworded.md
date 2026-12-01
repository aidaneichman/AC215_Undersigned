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

## What this does not cover

- One sample, two campaigns and 18 letters, reworded by one model. The model reworded each letter on its
  own, with no memory of the others. Real senders using different tools and prompts would likely vary
  more than this, not less.
- Only phrase-based grouping (MinHash and containment) was measured.
