# Is DOCKET worth adding to Undersigned?

23 December 2026. Branch `docket-eval`, code in [`docket-adapter/`](../docket-adapter/).

DOCKET is a Stanford-led dataset of federal rulemaking comments (arXiv 2611.17914, Hugging Face `docket-dataset-bench/docket-bench`, revision `96904485f20fd7a22b1c798448cdb449ce8a7db2`). This report compares it with what we already have for the lead and copper rules. Everything ran on a laptop. No LLM or embedding API was called, nothing was deployed, and nothing was written to the bucket.

## Recommendation

**Use it only for the catalog and for internal previews. Do not replace the collector with it, and do not use its change labels or its comment-to-provision links.**

- **Its text is good where the source is digital.** On 1,471 LCRI records that both sides have, the median word overlap is 1.0, and 96.3% are at 0.9 or higher. Our campaign, passage and linker stages give close to the same results on it.
- **It has no OCR.** Of our 56 scanned letters, 38 have no text in DOCKET and 15 more share under half their words with ours.
- **It covers few of our rules.** Of the five dockets we checked, only LCRI has a usable set of comments. LCRR, WOTUS and the Clean Power Plan docket have no rows, and PFAS has 3 comments.
- **It never has the document our maps are built from.** The bulk file has no supporting documents, so no agency response to comments.
- **It saves collection time, not money.** For a docket like LCRI that is about 1.6 hours of unattended downloading. Model cost per build does not change.
- **It has no licence.** Until it does, nothing from it can appear on the site, in a public repository or in a demo.

## What DOCKET replaces, and what it does not

| Our step | Replaced? | Evidence |
|---|---|---|
| Collecting comments | Partly, for the dockets it has | LCRI: 1,545 comments against our 1,589. 44 are missing, all posted before 2024 |
| Reading attachments | Partly | Digital PDFs match well (95.2% at 0.9 or higher), Word files less well (50.0%), scans not at all |
| Finding duplicates | No | It gives Regulations.gov's copy count per record. It does not say which separate letters match, so our campaign stage still runs |
| The response document | No | 0 in the file |
| Rule text | No | Rules are listed, but their text field is empty |
| Who commented | Not directly | Name, organization, city and state are blank on every LCRI row. The title names the sender, and our existing title rules read it |
| Our extraction (asks, answers, outcomes) | No | Nothing equivalent |
| Rules open for comment | No | A fixed snapshot |

One thing it adds: text for 36 mass-campaign records that our processor skips (`campaign_requires_reviewed_plan`), 16 of which stand for more than one copy.

### What is in the bulk file

| | |
|---|---|
| Rows | 1,077,066, in 5,571 dockets |
| Public submissions | 1,062,753 |
| Notices | 11,317 |
| Final rules | 1,642 |
| Proposed rules | 1,354 |
| Supporting documents | 0 |
| Posted | 2024 to 2026 only |

The posting dates explain most of the gaps. An older rule is in the file only if something in its docket was posted in 2024 or later.

| Docket | Rows |
|---|---|
| LCRI, EPA-HQ-OW-2022-0801 | 1,546 (1,545 comments, 1 rule) |
| PFAS, EPA-HQ-OW-2022-0114 | 5 (3 comments, 2 rules) |
| LCRR, EPA-HQ-OW-2017-0300 | 0 |
| WOTUS, EPA-HQ-OW-2018-0149 | 0 |
| Clean Power Plan, EPA-HQ-OAR-2017-0355 | 0 |

LCRR is in DOCKET's smaller benchmark files (claims and change labels), but none of its comments are in the bulk file.

### Who commented

The organization column is blank, but all 287 organization names we show for LCRI today are in DOCKET's titles. EPA's response document names an organization for 290 of the records. Our title rules, run on DOCKET, find one for 217 of them (74.8%). The other 73 would need the response document or the letter itself.

### The catalog

[`catalog.py`](../docket-adapter/src/catalog.py) lists 4,126 rules, 50 of them from EPA's Office of Water. Of these, 379 have comment text (29 from the Office of Water), and 45 have 100 comments or more (9 from the Office of Water). This is useful for choosing which rule to build next. Two limits:

- It cannot say whether a rule has a response document. That column is `unknown` until someone looks it up.
- The final rule's date is a posting date, and some old rules were posted again later.

## Time and cost

| | Our collector | DOCKET |
|---|---|---|
| Rate | about 1 hour per 1,000 records per key ([README](../README.md#data-collector)) | the whole file in 1 minute, after a 1.18 GB download |
| LCRI, 1,589 records | about 1.6 hours (estimate) | 1 minute (measured) |
| WOTUS, 11,444 records | about 11 hours (README) | not in the file |

This saving applies to full pulls. An Oversight build fetches only the comments the response document cites, and the README measures 26 of those in 16 seconds. For those builds DOCKET saves minutes at most.

**Model cost per build is unchanged.** Extraction runs on the response document and on the same letters, wherever they come from.

## Text agreement on LCRI

Overlap is the Jaccard index on distinct words. Our letters are the committed copies, which have names and contact details masked, so DOCKET's text was masked with the same code first.

| | Records |
|---|---|
| Both have a letter | 1,471 |
| Only we have one | 82 (44 have no DOCKET row, 38 have a row with no text) |
| Only DOCKET has one | 36 (the campaign records) |

| How we got the text | Records | Median overlap | At 0.9 or higher | Under 0.5 |
|---|---|---|---|---|
| Web form | 1,196 | 1.000 | 99.0% | 3 |
| PDF with text | 227 | 1.000 | 95.2% | 4 |
| Word file | 30 | 0.909 | 50.0% | 7 |
| OCR | 18 | 0.028 | 11.1% | 15 |
| **All** | **1,471** | **1.000** | **96.3%** | **29** |

The OCR row covers only the 18 scans where DOCKET has any text. The other 38 are among the 82 above.

Only LCRI could be compared, because DOCKET has no rows for the other dockets we hold letters from.

## Swap test

The non-LLM stages ran on both sets of letters in a throwaway folder. "Shared" means only the 1,471 records both sides have, which separates differences in text from differences in coverage.

| | Ours | DOCKET | Ours, shared | DOCKET, shared |
|---|---|---|---|---|
| Letters | 1,553 | 1,507 | 1,471 | 1,471 |
| Campaigns, exact match | 17 | 12 | 15 | 14 |
| Letters in them | 39 | 24 | 31 | 28 |
| Campaigns, near match | 52 | 50 | 49 | 48 |
| Letters in them | 471 | 463 | 443 | 441 |
| Passages | 9,044 | 8,291 | 8,558 | 8,176 |
| Passages that cite a section | 884 | 755 | 816 | 755 |
| Citations resolved to a section | 1,111 | 934 | 1,015 | 934 |

- **Campaigns hold up.** On the shared letters, DOCKET's near-match campaigns agree with ours at B-cubed F1 0.99. This compares the two groupings with each other, not with EPA's own labels, which neither has here.
- **Citations drop.** DOCKET gives 15% fewer citing passages overall and 7% fewer on shared letters. These are the linker's training labels.
- **Reading every attachment does not fix it.** With all attachments included, DOCKET gives 44,908 passages instead of 8,291, mostly exhibits.

### Linker

The same 80 LCRI test passages, scored by the promoted linker on each side's text. 79 could be matched to a letter in both.

| | Top-1 | Top-5 |
|---|---|---|
| Our text | 59.5% | 84.8% |
| DOCKET text | 59.5% | 87.3% |
| Published run, same 79 | 51.9% | 93.7% |

The two texts give the same top-1, and the top-5 gap is two passages. With 79 items, neither shows a real difference.

Do not compare the first two rows with the published run. The frozen test text and the rule passages are in the bucket, which cannot be read at the moment (see [Skipped](#skipped)). Each test item was instead scored on that letter's passages citing the same section, and the rule passages were rebuilt from the rule text. The rebuilt setup gives the same first section as our committed links on 83.5% of 1,000 passages.

## DOCKET's findings next to ours

### Comment-to-provision links, LCRR

DOCKET has 5,125 links from 805 comment claims. It gives no comment IDs for them, and we hold no LCRR letters, so the two could not be compared letter by letter. Instead our linker ranked sections for DOCKET's own claim sentences.

| | Top-1 | Top-5 |
|---|---|---|
| Our linker, all 22 sections | 14.5% | 77.1% |
| Our linker, limited to DOCKET's 4 sections | 66.8% | |
| Always answering § 141.80 | 89.2% | |

This is not a fair score for our linker. DOCKET only considers 4 sections (§§ 141.80, 141.81, 141.2 and 141.31), and 89.2% of its claims link to § 141.80. In 78.0% of cases our first answer is a section DOCKET does not consider, most often § 141.84, lead service line replacement. For our purposes, these links are too narrow to train or test on.

### Changes from proposed to final rule

| | LCRI | LCRR |
|---|---|---|
| DOCKET's change rows | 8 | 16 |
| Sections DOCKET covers | §§ 141.80 and 141.81 | §§ 141.80 and 141.81 |
| Paragraphs our diff shows as changed | 723, in 21 sections | 864, in 24 sections |
| Of those, in DOCKET's sections | 94 | 129 |
| Asks our graph marks as changing the rule | 139 of 832 | 290 of 1,362 |
| Of those, tied to a section | 44 | 116 |
| Of those, in DOCKET's sections | 5 | 13 |

- **Both found:** all 24 DOCKET rows fall in sections we show as changed. An automatic match placed 15 on a changed paragraph. The other 9 were checked by hand, and each has a changed paragraph of ours next to it.
- **Only DOCKET found:** no change. It does add a type for each one, such as a new exception or a longer timeline, which we do not have.
- **Only we found:** everything outside §§ 141.80 and 141.81, including replacement (§ 141.84), monitoring (§ 141.86) and reporting (§ 141.90).

### Are the change labels right?

Twenty rows were drawn at random from the 16,262 and each label was read against DOCKET's own stated reason. Claude did the reading in this session, so a person should repeat it before anyone quotes it.

| Verdict | Rows |
|---|---|
| Reason supports the label | 13 |
| **Reason contradicts the label** | **6** |
| Unclear | 1 |

DOCKET changed the label after the fact on 21.6% of its rows (3,516), where `label` differs from `original_label`. The sample had 4 of these, and all 4 contradict their reason. Of the other 16, 2 do. The relabelling step looks like the main problem, but 20 rows is too few to give a rate.

Three of the 24 rows for our own rules also look wrong against the rule text:

- **LCRI § 141.80(a)(3), labelled as a shorter timeline.** The proposal set compliance at three years after publication, which is 30 October 2027. The final rule says 1 November 2027.
- **LCRI § 141.80(c)(3)(i)(D), labelled as a new exception.** The proposal already covered systems with fewer than five samples, in the next paragraph.
- **LCRR § 141.80(a)(3), labelled as a shorter timeline.** DOCKET appears to compare the proposal with the later delay notice, whose date of 16 October 2024 is later than the original 16 January 2024.

## Questions for the authors

1. What licence will the dataset have, and does it cover the text of attachments that commenters own?
2. Can we show short quotes from it on a public site?
3. Why does the bulk file have only documents posted since 2024? Can older dockets such as LCRR be added?
4. Will supporting documents, above all responses to comments, be added?
5. How was `label` derived from `original_label`, and which should users trust?
6. Can comment IDs be added to the claim-to-provision file?
7. Is OCR planned for scanned attachments?
8. How often will the snapshot be updated?

## Skipped

| What | Why |
|---|---|
| Everything that calls a model: extraction, `outcome-graph` builds, Copilot, coach | Ruled out. The committed LCRI and LCRR graphs were read as they are |
| Looking up response documents (`gaps.py --fetch`) | Needs Regulations.gov. Only the dry run was used |
| `dvc pull` of raw LCRI and the linking data | Not tried. Every read of the bucket returns 403 because its billing account is closed. Committed demo bundles and a rebuilt rule index were used instead |
| `dvc push` | Waiting for approval, and the bucket is closed |
| B-cubed against EPA's campaign labels | Neither set of LCRI letters has them |
| Text comparison on WOTUS, the Clean Power Plan docket and LCRR | DOCKET has no rows for them |

One download was made: DOCKET's claim file from Hugging Face (11.4 MB), with `fetch.py --fetch`.

## Reproduce

Put `bulk_downloads_all_text.csv.gz` and `modification_change_types_v4.jsonl` in `~/Downloads/`, and the promoted linker in `data/serving/linker/`. Then, from `docket-adapter/`:

```bash
uv sync
export PYTHONPATH=src

# snapshot (1 to 2 minutes), and the one download
uv run python src/snapshot.py --docket EPA-HQ-OW-2022-0801 --docket EPA-HQ-OW-2022-0114 --index
uv run python src/fetch.py --fetch

# build
uv run python src/eval/ours.py
uv run python src/letters.py --docket EPA-HQ-OW-2022-0801
uv run python src/letters.py --docket EPA-HQ-OW-2022-0801 --text full --out ../data/derived_docket/letters_full
uv run python src/gaps.py --docket EPA-HQ-OW-2022-0801 --docket EPA-HQ-OW-2017-0300 --docket EPA-HQ-OW-2022-0114
uv run python src/catalog.py

# evaluate
uv run python src/eval/text_agreement.py
uv run python src/eval/text_agreement.py --docket-letters ../data/derived_docket/letters_full --tag _full
uv run python src/eval/swap.py
uv run python src/eval/versus.py --sample
uv run python src/eval/versus.py

# checks
uv run pytest -q
uv run ruff check .
```

The results are JSON files in `data/derived_docket/eval/`, which is not in git.
