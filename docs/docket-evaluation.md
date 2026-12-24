# Is DOCKET worth adding to Undersigned?

24 December 2026. Branch `docket-eval`, code in [`docket-adapter/`](../docket-adapter/).

DOCKET is a Stanford-led dataset of federal rulemaking comments (arXiv 2611.17914). This report tests the full release, [`docket-dataset-bench/docket`](https://huggingface.co/datasets/docket-dataset-bench/docket) at revision `dc976435239df57b06b8e12553d771afda2d3078`, on our five EPA dockets. Everything ran on a laptop. No LLM or embedding API was called, nothing was deployed, and nothing was written to the bucket.

This replaces an earlier version that tested an older file and recommended against using DOCKET's comments. See [The older file](#the-older-file).

## Recommendation

**Use DOCKET's comments and rule list for finished rules. Do not use its claim links, its rule-change data or its agency responses.**

- **It has every comment we collected.** All 1,589 LCRI and 11,444 WOTUS records are there, and none are missing. LCRR, PFAS and the Clean Power Plan docket are complete too, up to the release date.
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
| Collecting comments | Yes, for finished rules | No missing records in any of the five, up to the release |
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
| LCRR, EPA-HQ-OW-2017-0300 | 747 | none here | 1, posted after the release | 1 |
| PFAS, EPA-HQ-OW-2022-0114 | 1,629 | none here | 0 | 1 |
| WOTUS, EPA-HQ-OW-2018-0149 | 11,444 | 11,444 listed, 5,160 downloaded | 0 | 10 |
| Clean Power Plan, EPA-HQ-OAR-2017-0355 | 26,206 | none here | 0 | 14 |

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

Added after the evaluation: scripts that turn DOCKET's text into letters our pipeline can read, in `data/derived_docket/merged/`. Only an Oversight build reads this output, and only when it is asked to: see [In the product](#in-the-product). The sections after this one keep the original numbers, which read each record's first attachment. "Before" below means those numbers.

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
| PFAS | 1,623 | 6 | 0 | 0 |
| LCRR | 743 | 4 | 0 | 1 |
| Clean Power Plan | 26,157 | 49 | 0 | 0 |

- **LCRI:** 54 of the 56 scans are routed. The other two match our text at 0.95 and 1.0. All 8 Word files under 0.5 are routed.
- **What looks like it slips through:** 3 LCRI and 12 WOTUS records are `ok` but under 0.5 overlap. See [below](#records-marked-ok-that-match-poorly): in most, DOCKET has the better text.
- **Not routed:** an image or spreadsheet beside usable text, because our processor reads only PDF and Word files.
- **Missing** is checked against our own index for LCRI and WOTUS, and against Regulations.gov's list of comment ids for the other three (`listing.py`):

| | Listed by Regulations.gov | In DOCKET | Missing from DOCKET | Only in DOCKET |
|---|---|---|---|---|
| PFAS | 1,629 | 1,629 | 0 | 0 |
| LCRR | 748 | 747 | 1 | 0 |
| Clean Power Plan | 26,206 | 26,206 | 0 | 0 |

The missing LCRR record, EPA-HQ-OW-2017-0300-1916, is a mass comment campaign posted on 22 December 2026, after the release. It was not collected.

#### Records marked ok that match poorly

Each was read by hand next to our text.

| Why they differ | Records | Which |
|---|---|---|
| Our letter is only the form text; DOCKET also has the attachment | 9 | LCRI -0790, -0961, -1835; WOTUS -3045, -3286, -11318, -11442, -11443, -11452 |
| Ours is an email that forwards the letter; DOCKET has the letter | 2 | WOTUS -0092, -0093 |
| Our Word file gave only a letterhead; DOCKET read the PDF copy | 1 | WOTUS -2826 |
| Two attachments: ours is the abstract, DOCKET's the full version | 1 | WOTUS -2869 |
| Garbled text | 2 | WOTUS -0465 (handwritten), -2971 (unreadable font, in our text too) |

None is a signer list, repeated pages or form boilerplate. **No rule was added to `route.py`.** We tried three that need no reference text: few common English words, repeated phrases, and many links or email headers. The best catches 2 of the 15 and flags 1.3% of WOTUS's `ok` records, and 78 of the 84 flagged letters we can compare match ours at 0.9 or higher. So the step 1 and 2 numbers stay as they were.

The four WOTUS letters that got worse in step 1 are left as they are. EPA filed two of them, -0092 and -0093, as organizations' comments, and there DOCKET now has the joint letter instead of the email. The other two, -2869 and -2897, are from individuals. In -2897 a 7,500-character attachment is left out because the form text is already a full comment. We have no EPA response document for WOTUS, so EPA's own list of names could not be checked.

### 3. Merging the two sources

`merge.py` takes each record whole from one side: ours when it was routed and we have it, otherwise DOCKET's, otherwise ours, otherwise it is dropped and listed.

| | Letters | Records from DOCKET | Records from our collector | Dropped before collecting | Dropped now |
|---|---|---|---|---|---|
| LCRI | 1,589 | 1,525 | 64 | 0 | 0 |
| WOTUS | 11,426 | 11,415 | 11 | 26 | 18 |
| PFAS | 1,629 | 1,623 | 6 | 6 | 0 |
| LCRR | 743 | 743 | 0 | 4 | 4, and the new one |
| Clean Power Plan | 26,175 | 26,152 | 23 | 54 | 31 |
| **Total** | | | | **90** | **53, and the new one** |

The 90 dropped records were collected from Regulations.gov with `route.py --dropped --fetch` and read by data-processor in its container, which has the OCR tools. 37 gave a letter. The other 53 did not:

- **34 are mass campaigns.** Our processor reads those only with a plan that a person has reviewed.
- **10 are withdrawn or restricted** on Regulations.gov.
- **7 have no attachment our processor can read**, after OCR.
- **2 have several attachments** and need a person to choose.

The swap test on LCRI:

| | Ours | DOCKET, before | DOCKET, main attachment | Merged |
|---|---|---|---|---|
| Letters | 1,553 | 1,551 | 1,551 | 1,589 |
| Campaigns, near match | 52 | 51 | 51 | 56 |
| Letters in them | 471 | 472 | 476 | 501 |
| Passages | 9,044 | 8,525 | 8,511 | 9,109 |
| Passages that cite a section | **884** | 757 | 757 | **882** |
| Citations resolved to a section | **1,111** | 936 | 936 | **1,108** |

**This misses the target, which was at least 884 and 1,111, by 2 passages and 3 citations.** Every difference was traced. There is no single cause, so nothing was changed.

| Letter | Citations | Passages | Why |
|---|---|---|---|
| -0818, § 141.92 | -1 | -1 | The PDF text has stray spaces inside words on our side ("EP A") and not in DOCKET, so passages break at other words. Two mentions of the section now share a passage and count once |
| -1860, § 141.85 | -1 | -1 | Same |
| -1131, § 141.92 | -1 | 0 | Same |
| -0972, § 141.90 | -1 | 0 | DOCKET kept a joined "ti" character in "section", so "section 141.90" is not recognized |
| -1325 | 0 | -1 | Our text holds this letter twice, and DOCKET's once. The citation is to another law |
| -0902, § 141.84 | +1 | +1 | DOCKET has the footnotes that our Word reader skips |

The linker scores the same on merged letters as on ours: 63.8% top-1 and 87.5% top-5 on all 80 test passages. On WOTUS, the main attachment raises resolved citations on shared letters from 39 to 75, against 66 in ours.

Where each letter came from is in `sources.parquet`, not in a new column. `schema.md` fixes the columns of `letters.parquet`, and the passage links already have a `source` with another meaning.

### 4. Who commented

`merge.py` writes `commenters.parquet` with a `method` column. `title_rules` are our existing rules. `filed_as` takes the title's name when those rules find nothing but EPA filed the comment as an organization's or a government's. Everything else stays empty and is `unresolved`. So is a name that could be a person's, whatever EPA filed it as: EPA files some people's comments as an organization's. We found this on 24 Dec 2026 when the other water rules were prepared, and the numbers below are from after the fix.

| | Title rules only | With `filed_as` (now the default) |
|---|---|---|
| LCRI, organizations EPA names (291) | 218 (74.9%) | **284 (97.6%)** |
| PFAS, organizations EPA names (340) | 289 (85.0%) | **335 (98.5%)** |
| Organizations we show for LCRI today (301) | 229 | **296** |

**Is `filed_as` right?** Every name that only it gives, against EPA's response documents:

| | LCRI | PFAS |
|---|---|---|
| Same organization as EPA | 66 | 45 |
| Different organization | 0 | 1 |
| Hidden in our copy, and an organization by its letter | 0 | 1 |
| Hidden in our copy, not confirmed | 2 | 0 |
| **Correct, counting the unconfirmed as wrong** | **66 of 68 (97.1%)** | **46 of 47 (97.9%)** |
| A person labelled as an organization | 0 | 0 |
| No EPA name to compare | 3 | 4 |

- The different one is a caucus of a state party, where EPA names the party.
- "Hidden" means our published copy of EPA's document says "Individual commenter". Our own name check took these for people. The PFAS one writes as a tribe. The two LCRI ones are one app's name.
- Outside LCRI and PFAS, one Clean Power Plan title runs a person's name into an organization's. A guard now leaves such titles unresolved.

**How today's 301 were made is different.** The published analysis (`analysis.commenter_type`) classifies the sender's name by its words and does not use EPA's filing type. On DOCKET's titles that method gives back all 301. It also names 15 more, which were not checked. Before the fix, `filed_as` agreed on 68 of its 75 LCRI records; the other 7 were organizations that the published method reads as people. It now names 71.

**The 4 still missing** were filed as "Public Comment" or "Late Comment": A Call to Actions (-1407), Doney Park Water (-1938), a letter from members of Congress (-2266) and Lumen Christi Catholic Church (-2276).

These counts are for having some name; the spelling can differ from ours, for example by a missing acronym.

### 5. Masking names

What our published letters go through, in order: data-processor replaces signers' names with a keyed hash and never writes the sender's name; then `scrub.py` calls `privacy.mask_text`, which blanks emails, phone numbers, street addresses, known people's names, and the sign-off at the end. `merge.py` now does the same in the same order, for letters from both sides, titles and organization names. Known names come from the titles. DOCKET letters have no signer rows. If a known name or an email survives, the run stops and writes nothing.

`eval/privacy_gap.py` then reads both sides with one detector, looser than the masker. Found per 1,000 letters on LCRI:

| | Emails | Phone numbers | Street addresses | Names |
|---|---|---|---|---|
| **Same 1,489 records:** ours, published | 2.0 | 2.7 | 80.6 | 509.7 |
| **Same 1,489 records:** DOCKET, merged | **0.0** | **0.7** | **79.2** | **503.0** |
| Same records, DOCKET before masking | 235.1 | 214.2 | 353.9 | 848.2 |
| All letters: ours, published (1,553) | 1.9 | 3.9 | 90.8 | 513.2 |
| All letters: merged (1,589) | 0.0 | 1.9 | 87.5 | 519.2 |

DOCKET is no worse than ours on the same records. Over all letters it has slightly more names per 1,000, while slightly fewer letters have any (118 against 120). The extra are in the 36 campaign letters that our published set does not have.

To get there, the DOCKET side also masks three things the shared code misses: phone numbers written with a slash, emails with a space in them, and a name after "My name is" or a "Sincerely" in mid-letter. **Our published LCRI letters still have some of these**, because `privacy.py` was not changed.

| Names left, by type (same records) | Ours | DOCKET |
|---|---|---|
| With a title or a job | 235 | 244 |
| Cited authors and court cases | 96 | 96 |
| Introduces or signs | 37 | 23 |
| The sender, as in the title | 7 | 2 |
| In an email header | 3 | 3 |
| Other | 381 | 381 |

The detector uses a word list, not a model, so "other" includes phrases that only look like names, and unusual names are missed.

Agreement with our masked letters stays level: 98.6% at 0.9 or higher, against 98.3% with the evaluation's masking.

- **Some attachments are lists of signers**, with thousands of names, cities and ZIP codes. They are never read, and a test covers it.
- **Still not masked:** a person named only inside a letter, and a sender in an organization's comment whose title gives no job ("Jane Doe, Toy Farms"). An organization named after a person keeps its name. Someone should review this before any DOCKET text is published.

### 6. Keeping DOCKET text out of git

`check_clean.py` fails if this branch adds DOCKET text (8 words in a row from any comment), a data file, an email, a phone number, a street address or a commenter's full name. It reads every commit, so text that was added and later removed is found too. It also confirms that git ignores every folder of `data/derived_docket/` and `data/external/docket/`. A real comment planted as a test was caught. Run it before every push. It reads what the branch adds, not files already on `main`, some of which publish our own masked letters.

## In the product

Oversight can use DOCKET for two things. Both are off until someone turns them on.

| | What changes | How to turn it on |
|---|---|---|
| Cited comments | A build takes the comments the response document cites from DOCKET first. Regulations.gov is asked only for those that are missing or have poor text | Set `DOCKET_DIR` to a folder laid out like `data/derived_docket/` |
| The list of rules | Finished rules from DOCKET appear in search, as rules nobody has built. A person still requests one, and an admin still approves it | Run [`docket_catalog.py`](../outcome-graph/src/jobs/docket_catalog.py) by hand. It adds at most 50 EPA water rules unless told otherwise |

What does not change:

- **The build itself.** Extraction, assignment, the map and their model cost are the same.
- **Rules open for comment.** They still come from the Federal Register and Regulations.gov.
- **DOCKET's own analysis.** Its claim links, rule changes and agency responses are not used.
- **Names.** Organizations are named, people are not.

If the folder cannot be read or lacks the rule, the build collects from Regulations.gov as before. The step's line in the log gives the count from each source, or the reason DOCKET was not used.

Pages that show a rule's letters carry the line "Comment text from DOCKET (Stanford et al., CC BY 4.0)" when some of that rule's text came from DOCKET. It depends on a file the build leaves beside the letters, `letter_sources.json`.

### Which rules are ready

Letters are prepared for 65 of the 71 water rules in the list, and for the Clean Power Plan docket. The other 6 have no comments. All of it is on one laptop, outside git: 121 MB.

| Comments with usable text in DOCKET | Rules | Comments | Letters |
|---|---|---|---|
| 90% or more | 49 | 44,839 | 44,629 |
| 82% | 1 | 33 | 27 |
| 2% or less | 2 | 11,534 | 80 |
| None | 13 | 515 | 0 |

- **DOCKET helps with rules from about 2010 on.** All 49 water rules with a docket number from 2010 or later have text for at least 82% of their comments.
- **It does not help with most older ones.** The 13 with none have docket numbers from 1982 to 2005. The other two are -2001-0001 (10,818 comments, 63 letters) and -1987-0001 (716 comments, 17 letters). DOCKET lists those comments without their text. A build sends them to our collector, as it does without DOCKET.
- **People filed as organizations.** Preparing these rules showed that `filed_as` named about 20 people, and that titles ending in a filing number ("[W-99-1]") hid some names from the masking. None had left the laptop. Both are fixed, all 66 dockets were made again, and no name or email from a title is left in the letters. The fix also leaves about 80 organizations without a name, such as firms called after two people.

### Test on a real response document

On 24 Dec 2026 we ran the free steps of a build on LCRI, in the build's order: download EPA's response document (3,529 pages), read it, get the cited comments with `DOCKET_DIR` set, read it again with the letters. No model was called, and the output is under `data/derived_docket/`.

| | With DOCKET | Our own letters |
|---|---|---|
| Records EPA cites | 1,543 | 1,543 |
| Records with a letter | 1,543: 1,482 from DOCKET, 61 of our own | 1,508, from the published LCRI letters |
| EPA's excerpts found in the letters | 7,483 of 7,889 | 7,355 of 7,889 |
| The same, where both have the letter | 7,346 of 7,749 | 7,355 of 7,749 |

- **It fits the build.** Every step read the files without a change, and the site's credit check accepts the result.
- **It avoids the request cap.** A build may make 900 requests to Regulations.gov, and this document cites 1,543 records. Without DOCKET, one build could not collect them all.
- **34 excerpts are found only in our letters.** They come from 6 records. In four (-0772, -0923, -0956, -1336) under half of our 8-word runs are in DOCKET's text, which is about as long as ours. `route.py` does not flag them.
- **Names agree.** DOCKET gives 308 records a sender. 277 match the name EPA prints. Of the other 31, 23 are mass campaigns, most of them "Unknown" in EPA's document. Our title rules cut two names short, at "for the Advancement". Those rules are shared with our collector's letters. No person was named.

LCRI's document prints the sender beside each excerpt, so this run did not need our names. A document that cites comments by number only would.

**Not tested:** the 61 records were not asked for again: the collector was given no key, so the copies we already had were used. A full build with DOCKET has not run, because builds call models. Nothing has run in the cloud, where the bucket is closed. The plan for it is step 10 of [the intake job's setup](intake-setup.md#10-cited-comments-from-docket-optional-not-set-up).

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
| Collecting weak records that already have our letter, and the new LCRR record | Only the 90 dropped records were allowed. LCRI's 64 came from our committed letters |
| `dvc pull` of the linking data and the rest of our raw data | Not tried. Every read of the bucket returned 403 because its billing account is closed |
| `dvc push` | Waiting for approval, and the bucket is closed |
| Our stages on LCRR, PFAS and Clean Power Plan letters | We have no letters of our own here to compare with |
| B-cubed against EPA's campaign labels | Neither side has them |

The release's EPA files came from Hugging Face: 102 files, 1.68 GB, each checked against its published sha256. Regulations.gov was asked 206 times: 116 for the lists of comment ids (PFAS 7, LCRR 3, Clean Power Plan 106) and 90 for the dropped records (WOTUS 26, PFAS 6, LCRR 4, Clean Power Plan 54). Those records' 98 attachment files were downloaded too, which needs no key.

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

# the other water rules in the list, one at a time
for d in $(uv run python -c "import pandas as pd; c = pd.read_parquet('../data/derived_docket/catalog.parquet'); print(*c[c.docket_id.str.startswith('EPA-HQ-OW') & (c.comments > 0)].docket_id)"); do
  uv run python src/release.py --docket $d && uv run python src/letters.py --docket $d
  uv run python src/route.py --docket $d && uv run python src/merge.py --docket $d
done

# route the weak records (prints the collector commands; runs them only with --fetch), then merge
for d in $LCRI $LCRR $PFAS $WOTUS $CPP; do
  uv run python src/route.py --docket $d
  uv run python src/merge.py --docket $d
done

# optional, Regulations.gov: list the comment ids, and collect what the merge dropped (needs API_DATA_GOV_KEY in .env)
uv run python src/listing.py --docket $PFAS --docket $LCRR --docket $CPP --fetch
uv run python src/route.py --docket $WOTUS --docket $PFAS --docket $LCRR --docket $CPP --dropped --fetch
# read them again in data-processor's container, which has the OCR tools, then repeat the loop above
docker build -t data-processor ../data-processor
for d in $WOTUS $PFAS $CPP; do
  docker run --rm --network none -e SIGNER_HASH_KEY=$(openssl rand -hex 32) \
    -e RECORD_IDS_FILE=/ids/$d/dropped_ids.txt -v "$(cd ../data/derived_docket && pwd)/fallback:/data" \
    -v "$(cd ../data/derived_docket && pwd)/route:/ids:ro" data-processor \
    python src/main.py --docket $d --data-root /data
done

# evaluate
uv run python src/eval/merged.py
uv run python src/eval/merged.py --docket $PFAS
uv run python src/eval/privacy_gap.py
uv run python src/eval/quotes.py
uv run python src/eval/swap.py
uv run python src/eval/swap.py --docket $WOTUS --no-full
uv run python src/eval/versus.py --sample
uv run python src/eval/versus.py

# checks
uv run python src/check_clean.py      # before every push
uv run pytest -q
uv run ruff check .
```

The results are JSON files in `data/derived_docket/eval/`, which is not in git.
