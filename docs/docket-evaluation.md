# Is DOCKET worth adding to Undersigned?

24 December 2026. Branch `docket-eval`, code in [`docket-adapter/`](../docket-adapter/).

DOCKET is a Stanford-led dataset of federal rulemaking comments (arXiv 2611.17914). This report tests the full release, [`docket-dataset-bench/docket`](https://huggingface.co/datasets/docket-dataset-bench/docket) at revision `dc976435239df57b06b8e12553d771afda2d3078`, on our five EPA dockets. Everything ran on a laptop. No LLM or embedding API was called, nothing was deployed, and nothing was written to the bucket.

This replaces an earlier version that tested an older file and recommended against using DOCKET's comments. See [The older file](#the-older-file).

## Recommendation

**Use DOCKET's comments and rule list for finished rules. Do not use its claim links, its rule-change data or its agency responses.**

- **It has every comment we collected.** All 1,589 LCRI and 11,444 WOTUS records are there, and none are missing. LCRR, PFAS and the Clean Power Plan docket are there too.
- **Its text is good.** At least 96% of the letters we could compare match ours almost word for word, on both LCRI and WOTUS.
- **It misses scans in LCRI.** 53 of our 56 scanned LCRI letters have little or no text in DOCKET. Those records still need our own collector and OCR.
- **Its analysis is not reliable for our rules.** Of the 77 LCRI provisions it marks as removed, 52 are still in the final rule almost word for word.
- **It saves time, not money.** It replaces hours of downloading for a full docket. Model cost per build does not change.

Two conditions:

1. Every record with little or no DOCKET text goes through our collector and processor. The code for this now exists and is tested offline: see [Integration steps](#integration-steps).
2. Keep the collector for open rules and for anything newer than the release (November 2026).

## What DOCKET replaces, and what it does not

| Our step | Replaced? | Evidence |
|---|---|---|
| Collecting comments | Yes, for finished rules | No missing records on LCRI or WOTUS |
| Reading attachments | Mostly | Digital PDFs match well. Many scans and Word files in LCRI do not |
| Rule text | Probably | Every proposed and final rule in the five dockets has full text, except one duplicate document. Our parser was not tested on it |
| Finding duplicates | Not tested | It has its own groups of near-identical comments. Our campaign stage gives the same result on its text |
| Who commented | Not directly | Name, organization, city and state are blank on every row in our dockets. The title names the sender |
| The response document | No | It has no supporting documents |
| Our extraction (asks, answers, outcomes) | No | Its closest equivalents failed the checks below |
| Rules open for comment | No | It is a fixed release |

### Our five dockets

| Docket | Comments | We collected | Missing from DOCKET | No usable text |
|---|---|---|---|---|
| LCRI, EPA-HQ-OW-2022-0801 | 1,589 | 1,589 | 0 | 38 |
| LCRR, EPA-HQ-OW-2017-0300 | 747 | none here | | 1 |
| PFAS, EPA-HQ-OW-2022-0114 | 1,629 | none here | | 1 |
| WOTUS, EPA-HQ-OW-2018-0149 | 11,444 | 11,444 listed, 5,160 downloaded | 0 | 10 |
| Clean Power Plan, EPA-HQ-OAR-2017-0355 | 26,206 | none here | | 14 |

It also has text for the mass-campaign records our processor skips without a reviewed plan: 36 in LCRI and 201 in our part of WOTUS.

### Who commented

The names must come from titles, which our existing rules (no model) can read. They were checked against the organizations EPA names in its response documents:

| | Records where EPA names an organization | Found from the title |
|---|---|---|
| LCRI | 291 | 218 (74.9%) |
| PFAS | 340 | 289 (85.0%) |

All 301 organization names we show for LCRI today are in DOCKET's titles.

### The catalog

[`catalog.py`](../docket-adapter/src/catalog.py) lists rules that have both a proposed and a final version:

| | Rules | With comments | With 100 or more |
|---|---|---|---|
| All agencies | 9,762 | 6,295 | 563 |
| EPA Office of Water | 71 | 65 | 27 |

This is useful for choosing which rule to build next. It cannot say whether a rule has a response document, so that column stays `unknown` until someone looks it up.

## Time and cost

| | Our collector | DOCKET |
|---|---|---|
| LCRI, 1,589 records | about 1.6 hours | |
| WOTUS, 11,444 records | about 11 hours | |
| All five dockets, 41,615 records | about 42 hours | under 2 minutes |

The collector times use the [README](../README.md#data-collector) rate of about 1 hour per 1,000 records per key. The DOCKET time was measured: 35 seconds to download every EPA file, 7 seconds to cut out the five dockets, and about 1 minute to turn them into letters.

This saving applies to full dockets. An Oversight build fetches only the comments the response document cites, and the README measures 26 of those in 16 seconds. There DOCKET saves minutes, not hours.

**Model cost per build is unchanged.** Extraction runs on the response document and on the same letters, wherever they come from.

## Integration steps

Added after the evaluation: scripts that turn DOCKET's text into letters our pipeline can read, in `data/derived_docket/merged/`. No existing container was changed and none reads this output yet. The sections after this one keep the original numbers, which read each record's first attachment. "Before" below means those numbers.

### 1. Choosing the main attachment

`letters.py` now reads the main attachment (`--text main`) instead of the first. DOCKET has no attachment titles, so the choice uses how each attachment opens. It skips blank pages, pointers, cover emails, exhibits and lists of signers, and prefers one addressed to the agency.

| Overlap with our letters | Letters | At 0.9 or higher, before | After | Under 0.5, before | After |
|---|---|---|---|---|---|
| WOTUS | 4,940 | 98.5% | **99.6%** | 66 | **13** |
| LCRI | 1,515 | 96.4% | **96.7%** | 30 | **26** |

- The rules were written while looking at WOTUS, so LCRI is the fairer test. EPA's quotes, which do not use our letters, agree: the share found rises from 70.9% to 71.0% on LCRI and from 72.2% to 72.6% on PFAS.
- Four WOTUS letters got worse. In two, the attachment our processor used is an email that forwards a letter. The other two are Word files, so Word files on WOTUS fall from 92.5% to 87.5% at 0.9 or higher (40 letters).
- Of LCRI's 26 low matches, 23 are scans and Word files that DOCKET did not read. Step 2 handles those.

### 2. Sending weak records to our collector

`route.py` sorts every record and writes the ids our collector should fetch. An attachment with under 100 characters counts as blank: LCRI attachments have either 100 or fewer, or more than 500.

| | ok | weak | unparsed_type | missing |
|---|---|---|---|---|
| LCRI | 1,525 | 57 | 7 | 0 |
| WOTUS | 11,420 | 24 | 0 | 0 |
| PFAS | 1,623 | 6 | 0 | not checked |
| LCRR | 743 | 4 | 0 | not checked |
| Clean Power Plan | 26,157 | 49 | 0 | not checked |

- **LCRI:** 54 of the 56 scans are routed. The other two match our text at 0.95 and 1.0. All 8 Word files under 0.5 are routed.
- **What slips through:** 3 LCRI and 12 WOTUS records are `ok` but under 0.5 overlap. `route.json` lists them. We can only find these where we have our own letter.
- **Not routed:** an image or spreadsheet beside usable text, because our processor reads only PDF and Word files.
- **Missing** is checked against our own index of a docket, which we have only for LCRI and WOTUS.

### 3. Merging the two sources

`merge.py` takes each record whole from one side: ours when it was routed and we have it, otherwise DOCKET's, otherwise ours, otherwise it is dropped and listed.

| | Letters | Records from DOCKET | Records from our collector | Dropped |
|---|---|---|---|---|
| LCRI | 1,589 | 1,525 | 64 | 0 |
| WOTUS | 11,418 | 11,415 | 3 | 26 |
| PFAS | 1,623 | 1,623 | 0 | 6 |
| LCRR | 743 | 743 | 0 | 4 |
| Clean Power Plan | 26,152 | 26,152 | 0 | 54 |

The dropped records are weak ones we have not collected. `route.py --fetch` would collect them. It was not run.

The swap test on LCRI:

| | Ours | DOCKET, before | DOCKET, main attachment | Merged |
|---|---|---|---|---|
| Letters | 1,553 | 1,551 | 1,551 | 1,589 |
| Campaigns, near match | 52 | 51 | 51 | 56 |
| Letters in them | 471 | 472 | 476 | 501 |
| Passages | 9,044 | 8,525 | 8,511 | 9,109 |
| Passages that cite a section | **884** | 757 | 757 | **882** |
| Citations resolved to a section | **1,111** | 936 | 936 | **1,108** |

**This misses the target, which was at least 884 and 1,111, by 2 passages and 3 citations.** The scans are back. The gap comes from a few letters taken from DOCKET. In the three we checked, both versions mention sections equally often, but the text splits into passages at different points. A section named twice in one passage counts once. We did not tune anything to close the gap.

The linker scores the same on merged letters as on ours: 63.8% top-1 and 87.5% top-5 on all 80 test passages. On WOTUS, the main attachment raises resolved citations on shared letters from 39 to 75, against 66 in ours.

Where each letter came from is in `sources.parquet`, not in a new column. `schema.md` fixes the columns of `letters.parquet`, and the passage links already have a `source` with another meaning.

### 4. Who commented

`merge.py` writes `commenters.parquet` with our existing title rules and a `method` column. What the rules cannot settle stays empty and is marked `unresolved`.

| | Title rules (default) | With `--filed-as` |
|---|---|---|
| LCRI, organizations EPA names (291) | 218 (74.9%) | 285 (97.9%) |
| PFAS, organizations EPA names (340) | 289 (85.0%) | 335 (98.5%) |
| Organizations we show for LCRI today (301) | **229** | 297 |

**The title rules alone do not keep all 301.** All 301 names are in DOCKET's titles, but the rules do not recognize names such as "Freshwater Future" as organizations. `--filed-as` also accepts the title's name when EPA filed the comment as an organization's or a government's. It is off by default because it goes beyond the rules. These counts are for having some name; the spelling can differ from ours, for example by a missing acronym.

### 5. Masking names

Before anything is written, `merge.py` masks names, emails, phone numbers, street addresses and sign-offs with the function that masked our published letters. Known names come from the titles. If a known name or an email survives, the run stops and writes nothing. `--must-not-survive` adds names to that check. All five dockets pass.

| LCRI, 1,489 letters, against our masked letters | Median | Mean | At 0.9 or higher | Under 0.5 |
|---|---|---|---|---|
| Masked as in the evaluation | 1.000 | 0.991 | 98.3% | 3 |
| Masked by `merge.py` | 1.000 | 0.994 | 98.7% | 3 |

- **Some attachments are lists of signers**, with thousands of names, cities and ZIP codes. Reading the first attachment turned a few of these into letters, on this machine only. They are now never read.
- **Still not masked:** a person named only inside a letter, and a sender in an organization's comment whose title gives no job ("Jane Doe, Toy Farms"). An organization named after a person keeps its name. Someone should review this before any DOCKET text is published.

## Text agreement

These numbers read each record's first attachment (`--text primary`). [Step 1](#1-choosing-the-main-attachment) has the current ones.

Overlap is the Jaccard index on distinct words, for letters that both sides have. Our committed LCRI letters have names and contact details masked, so DOCKET's LCRI text was masked with the same code first. The WOTUS letters were made on this laptop from the raw records we have.

| How we got the text | Letters | Median overlap | At 0.9 or higher | Under 0.5 |
|---|---|---|---|---|
| **LCRI, all** | **1,515** | **1.000** | **96.4%** | **30** |
| Web form | 1,223 | 1.000 | 99.0% | 3 |
| PDF with text | 242 | 1.000 | 95.5% | 4 |
| Word file | 32 | 0.909 | 50.0% | 8 |
| OCR | 18 | 0.028 | 11.1% | 15 |
| **WOTUS, all** | **4,940** | **1.000** | **98.5%** | **66** |
| Web form | 3,476 | 1.000 | 99.5% | 16 |
| PDF with text | 1,424 | 1.000 | 96.3% | 49 |
| Word file | 40 | 1.000 | 92.5% | 1 |

- **Scans in LCRI.** The authors describe an OCR step, but on LCRI it did not run or did not work. 38 of our 56 scanned letters are blank pages in DOCKET, and 15 more have only a few words. Across all EPA comments, 8.4% of attachments in the 2024 to 2025 files have almost no text, against under 1% in 6 of the other 10 yearly files.
- **WOTUS mismatches are mostly attachment order.** We compare one attachment per record. In 64 of the 66 low matches, our text is in one of DOCKET's other attachments.
- **WOTUS has no scan comparison.** None of our WOTUS letters came from OCR.

### Checked against EPA's own quotes

EPA's response documents quote comments and give the record number. This tests DOCKET's text without relying on ours, and it is the only text check we have for PFAS. A quote counts as found when at least 90% of its pieces are in the letter word for word.

| | Quotes | Found in DOCKET | Found in our letters |
|---|---|---|---|
| LCRI | 7,805 | 71.5% | 74.2% |
| PFAS | 5,428 | 74.1% | |

EPA edits and shortens its quotes, so 100% is not expected. DOCKET has every record that EPA cites for these two rules. There is no text check for LCRR or the Clean Power Plan docket, because we hold no letters or quotes for them here.

## Swap test

The non-LLM stages ran on both sets of letters in a throwaway folder. DOCKET's letters here use the first attachment; [step 3](#3-merging-the-two-sources) has the merged result. "Shared" means only the records both sides have.

| | LCRI, ours | LCRI, DOCKET | LCRI shared, ours | LCRI shared, DOCKET | WOTUS shared, ours | WOTUS shared, DOCKET |
|---|---|---|---|---|---|---|
| Letters | 1,553 | 1,551 | 1,515 | 1,515 | 4,940 | 4,940 |
| Campaigns, exact match | 17 | 13 | 17 | 16 | 7 | 4 |
| Letters in them | 39 | 27 | 39 | 36 | 28 | 19 |
| Campaigns, near match | 52 | 51 | 50 | 49 | 146 | 136 |
| Letters in them | 471 | 472 | 451 | 449 | 1,264 | 1,233 |
| Passages | 9,044 | 8,525 | 8,797 | 8,406 | 9,627 | 9,991 |
| Passages that cite a section | 884 | 757 | 820 | 757 | 78 | 56 |
| Citations resolved to a section | 1,111 | 936 | 1,019 | 936 | 66 | 39 |

- **Campaigns hold up.** On shared letters, DOCKET's near-match campaigns agree with ours at B-cubed F1 0.99 on both dockets. This compares the two groupings with each other, not with EPA's own labels, which neither has here.
- **Fewer citations, for known reasons.** On shared LCRI letters, all of the drop comes from scans. Outside them, DOCKET gives slightly more citations than we have (950 against 947). On WOTUS, the largest drops checked were letters where the first attachment is a short one and the main letter comes later.
- **Reading every attachment is not the answer.** It finds the missing text but adds long exhibits: on LCRI, 42,115 passages instead of 8,525. Choosing the main attachment works better, and is now the default.

### Linker

The same 80 LCRI test passages, scored by the promoted linker on each side's text. 79 could be matched to a letter in both.

| | Top-1 | Top-5 |
|---|---|---|
| Our text | 59.5% | 84.8% |
| DOCKET text | 59.5% | 87.3% |
| Published run, same 79 | 51.9% | 93.7% |

The top-5 gap is two passages, so the two texts are too close to separate.

Do not compare the first two rows with the published run. The frozen test text and the rule passages are in the bucket, which cannot be read at the moment. Each test item was instead scored on that letter's passages citing the same section, and the rule passages were rebuilt from the rule text. The rebuilt setup gives the same first section as our committed links on 83.5% of 1,000 passages.

## DOCKET's findings next to ours

### Comment-to-provision links

DOCKET links claims in comments to provisions of the proposed rule. It covers only a few sections, because it pulled provisions from only part of each rule.

| | LCRI | LCRR | PFAS |
|---|---|---|---|
| Claims with a confirmed link | 371 | 805 | 274 |
| Sections DOCKET links to | 2 | 4 | 10 |
| Sections we rank | 18 | 22 | 15 |
| Our first section is one of DOCKET's answers | 12.4% | 14.5% | 33.6% |
| One of our first five is | 81.4% | 77.1% | 76.6% |
| Our first section is one DOCKET never uses | 86.3% | 78.0% | 40.9% |

These are not scores for our linker. For LCRI and LCRR our most common first answer is § 141.84, lead service line replacement, and DOCKET never links to it.

A firmer test uses the sections that LCRI letters cite by number, which need no model to read. Letters cite 308 letter-and-section pairs. DOCKET links 167 pairs, and only 10 are in both. Even within the two sections DOCKET covers, it finds 10 of the 40 cited pairs.

For LCRR the comparison is on claim sentences, not letters. DOCKET does tie each claim to a letter, but our LCRR results do not, because EPA's LCRR response document does not give record numbers.

### Changes from proposed to final rule

| | LCRI | LCRR | PFAS |
|---|---|---|---|
| Changes DOCKET lists | 87 | 122 | 127 |
| Paragraphs our diff shows as changed | 723 | 864 | 376 |
| Of those, in sections where DOCKET lists a change | 96 | 470 | 248 |
| Changed sections only we have | 18 | 17 | 5 |
| Asks our graph marks as changing the rule | 139 of 832 | 290 of 1,362 | 107 of 526 |
| Of those, tied to a section | 44 | 116 | 42 |
| Of those, in sections where DOCKET lists a change | 5 | 53 | 27 |

- **Only DOCKET found:** no section of these rules. Its one extra section, § 52.1870 under LCRR, is not part of our rule comparison.
- **Only we found:** for LCRI, everything outside three sections, including lead service line replacement, monitoring and reporting.

**Many of its "removed" provisions were not removed.** For each one, we looked for its words in the final rule's paragraphs of the same section.

| | LCRI | LCRR | PFAS |
|---|---|---|---|
| Marked as removed | 77 | 56 | 85 |
| Still in one final paragraph (at least 90% of the words) | **52** | **24** | **18** |
| Partly there (60% to 90%) | 13 | 26 | 11 |
| Not found | 12 | 6 | 56 |

The likely cause is that DOCKET pulled 95 provisions from the proposed LCRI rule but only 20 from the final one. Anything it did not pull from the final rule looks removed.

### Are the change labels right?

DOCKET gives a type, such as "timeline extended", to 2,886 modified EPA provisions. Twenty were drawn at random and each label was read against DOCKET's own stated reason. Claude did the reading in this session, so a person should repeat it before anyone quotes it.

| Verdict | Rows |
|---|---|
| Reason supports the label | 15 |
| **Reason contradicts the label** | **2** |
| Unclear | 3 |

Both contradictions are rows where DOCKET replaced its first label, `topic_mismatch`, with a real change type. That first label says the two provisions are about different things. DOCKET changed the label on 455 of the 2,886 rows, and 183 of those started as `topic_mismatch`. Twenty rows are too few to give an error rate.

### Agency responses

DOCKET also has agency responses to comments, taken from rule preambles.

| | Rows | Distinct | Distinct ones found in the document they are filed under |
|---|---|---|---|
| LCRI | 8 | 1 | 1 |
| LCRR | 545 | 108 | 87 |
| PFAS | 0 | 0 | |
| WOTUS | 120 | 56 | 39 |
| Clean Power Plan | 240 | 40 | 20 |

- **LCRI has nothing useful.** Its one distinct response is about AMS, an agriculture agency, and has nothing to do with lead pipes.
- **Repeats are common.** LCRR's 545 rows are 108 distinct responses.
- **Some links cross dockets.** DOCKET marks 966 of LCRR's 2,584 response-to-comment links as matched across dockets.

EPA's separate response documents, which our maps are built from, are far more detailed: our LCRI graph has 832 asks.

## Licence

The release is CC BY 4.0, so it can be used publicly with credit. The authors apply that licence to their annotations and describe the comments as U.S. public records. That may not settle the copyright of long attachments, such as a trade group's report.

Titles and letters name private individuals. `merge.py` masks them, with the gaps listed in [step 5](#5-masking-names). The unmerged files in `data/derived_docket/letters/` are not masked.

This branch still keeps all DOCKET data out of git and out of public output. Changing that is a team decision.

## Questions for the authors

1. Why are so many LCRI scans blank, and can OCR be rerun on the 2024 to 2025 files?
2. Why do long rules such as LCRI have so few final provisions, and is "removed" meant to be read as removed?
3. Why does an AMS response appear under an EPA docket?
4. How was `topic_mismatch` turned into a change type?
5. Will supporting documents, above all responses to comments, be added?
6. Does CC BY cover the text of attachments that commenters own?
7. How often will the release be updated?

## The older file

The first version of this report tested `bulk_downloads_all_text.csv.gz` from `docket-dataset-bench/docket-bench`, the authors' benchmark repository. That file has only documents posted since 2024. It had 1,545 LCRI comments, 3 PFAS comments and nothing for the other three dockets, and it had no licence. The full release was published in October 2026 in a separate repository. The older version of this report is in commit `79fb88d`.

## Skipped

| What | Why |
|---|---|
| Everything that calls a model: extraction, `outcome-graph` builds, Copilot, coach | Ruled out. The committed graphs were read as they are |
| Looking up response documents (`gaps.py --fetch`) | Needs Regulations.gov. Only the dry run was used |
| Collecting the weak records (`route.py --fetch`) | Not requested. LCRI's 64 came from our committed letters |
| `dvc pull` of the linking data and the rest of our raw data | Not tried. Every read of the bucket returned 403 because its billing account is closed |
| `dvc push` | Waiting for approval, and the bucket is closed |
| Our stages on LCRR, PFAS and Clean Power Plan letters | We have no letters of our own here to compare with |
| B-cubed against EPA's campaign labels | Neither side has them |

The only download was the release's EPA files from Hugging Face: 102 files, 1.68 GB, each checked against its published sha256.

## Reproduce

Put the promoted linker in `data/serving/linker/`. Then, from `docket-adapter/`:

```bash
uv sync
export PYTHONPATH=src
LCRI=EPA-HQ-OW-2022-0801 LCRR=EPA-HQ-OW-2017-0300 PFAS=EPA-HQ-OW-2022-0114
WOTUS=EPA-HQ-OW-2018-0149 CPP=EPA-HQ-OAR-2017-0355

# download the EPA files (1.7 GB), then cut out the five dockets
uv run python src/release.py --fetch
uv run python src/release.py --docket $LCRI --docket $LCRR --docket $PFAS --docket $WOTUS --docket $CPP

# our side: the committed LCRI results, and WOTUS letters from the raw records on disk
uv run python src/eval/ours.py
mkdir -p ../data/derived_docket/ours_local/raw
ln -s "$(cd .. && pwd)/data/raw/$WOTUS" ../data/derived_docket/ours_local/raw/$WOTUS
SIGNER_HASH_KEY=$(openssl rand -hex 32) RECORD_IDS_FILE= MAX_RECORDS= PYTHONPATH=../data-processor/src \
  uv run python ../data-processor/src/main.py --docket $WOTUS \
  --data-root ../data/derived_docket/ours_local --tokenizer ../data/serving/linker/tokenizer.json

# build
uv run python src/letters.py --docket $LCRI --docket $LCRR --docket $PFAS --docket $WOTUS --docket $CPP
uv run python src/letters.py --docket $LCRI --docket $PFAS --text full --out ../data/derived_docket/letters_full
uv run python src/letters.py --docket $LCRI --docket $PFAS --docket $WOTUS --text primary \
  --out ../data/derived_docket/letters_primary      # the "before" numbers
uv run python src/gaps.py --docket $LCRI --docket $LCRR --docket $PFAS --docket $WOTUS --docket $CPP
uv run python src/catalog.py

# compare with our letters, which route.py uses to list what slips through
for d in $LCRI $WOTUS; do
  uv run python src/eval/text_agreement.py --docket $d
  uv run python src/eval/text_agreement.py --docket $d --tag _primary \
    --docket-letters ../data/derived_docket/letters_primary
done

# route the weak records (prints the collector commands; runs them only with --fetch), then merge
for d in $LCRI $LCRR $PFAS $WOTUS $CPP; do
  uv run python src/route.py --docket $d
  uv run python src/merge.py --docket $d
done

# evaluate
uv run python src/eval/merged.py
uv run python src/eval/merged.py --docket $PFAS
uv run python src/eval/quotes.py
uv run python src/eval/swap.py
uv run python src/eval/swap.py --docket $WOTUS --no-full
uv run python src/eval/versus.py --sample
uv run python src/eval/versus.py

# checks
uv run pytest -q
uv run ruff check .
```

The results are JSON files in `data/derived_docket/eval/`, which is not in git.
