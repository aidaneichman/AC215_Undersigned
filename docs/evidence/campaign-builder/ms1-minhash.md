# Reproducing the MS1 MinHash numbers

Ticket U-12 (#12). 10 Nov 2026, laptop. Development docket EPA-HQ-OW-2018-0149 at the DVC version on
`main` (pointer a08f8f0). No letter text or signer detail is reproduced here.

MS1 says: in the six largest of the 13 full-letter campaigns, 1,678 letters are *personalized* (their
length differs from the template by over 10%), and MinHash matches 7% of them to their template at 0.8
and 78% at 0.5. MS1 did not record the shingle size, how templates were chosen, or what "matches" means,
and the code that produced the numbers is not in the repository. The choices made here are listed below.

## Result

| | Personalized | Match at 0.8 | Match at 0.5 |
|---|---:|---:|---:|
| MS1 | 1,678 | 7% | 78% |
| Pipeline MinHash, 5-word shingles (campaign-builder default) | 1,262 | 10.8% | 81.2% |
| Pipeline MinHash, 6–8-word shingles | 1,262 | 5.7–6.4% | 77.9–80.3% |

**The rates reproduce; the count is 25% lower.** Both differences are explained below.

## Reproduce

```bash
export GOOGLE_APPLICATION_CREDENTIALS=<path to the service-account key>
uv run dvc pull data/raw/EPA-HQ-OW-2018-0149.dvc
cd campaign-builder
uv run --with pypdf python scripts/reproduce_ms1_minhash.py \
    --raw ../data/raw/EPA-HQ-OW-2018-0149 --cache /tmp/ms1-pages.parquet --workers 16
```

About 15 minutes the first time (pypdf reads about 110,000 pages); later runs reuse `--cache`. The script
prints every table on this page.

## The data

The DVC version on `main` is complete: 201 records titled "Mass Comment Campaign", standing for 507,230
comments, 92 without a sponsor, and the 66,777-comment CREDO record, all as in the re-pull. 172 of the
201 have attachments; the other 29 list no files in the API.

## Choices

| Step | Choice | Why |
|---|---|---|
| Full-letter records | Attachments with at least one page per two copies | Coarse, but the six with the most copies are the same under any reasonable rule. It finds 18 records and 116,363 copies, not MS1's 13 and 117,719; the 13 / 8 / 180 split is still open |
| The six | 11821 Friends of the Earth, 5220 NWF, 5508 Clean Water Action, 4424 NWF Action Fund, 5509 Clean Water Action, 3207 Earthworks | Largest by copies (115,322) |
| Splitting | On each record's opening line (`OPENERS` in the script); a page without it continues the letter before; cover letters ("Attached are …") dropped | In these six, nearly every letter is one page. A long personalized letter runs onto a second page, and that page has to stay with it |
| Templates | Lines of five or more words held by at least 0.5% of a record's letters are template lines; each common set of them is a template, shown by an unedited letter of median length | Records hold several templates: NWF 5220 has three (one is a hunters and anglers letter), Clean Water Action 5509 has three (the December and April letters). The representative keeps one signer's name and address, as each letter does |
| A letter's template | The one whose 5-word shingles it contains most of | |
| Personalized | Word count differs from the template's by more than 10% | MS1's rule. Counting characters or tokens instead gives 1,190–1,224 |
| "Matches at t" | As campaign-builder groups: `MinHashLSH(threshold=t, num_perm=128)`, seed 1, proposes; exact shingle Jaccard ≥ t confirms; text through `exact_match.normalize` | This is the pipeline's MinHash, so the numbers describe what our grouping would do |

## Letters per record

| Record | Copies | Letters split | Templates (letters each) | Personalized |
|---|---:|---:|---|---:|
| 11821 | 27,588 | 27,571 | 26,370 | 350 |
| 5220 | 26,128 | 26,126 | 18,869, 6,274, 378 | 408 |
| 5508 | 23,368 | 23,368 | 23,368 | 8 |
| 4424 | 17,771 | 17,770 | 17,051, 335 | 267 |
| 5509 | 15,866 | 15,862 | 7,546, 4,852, 3,201 | 184 |
| 3207 | 4,101 | 3,101 | 3,056 | 45 |

Letters split come within 17 of the copy count, except Earthworks: its `attachment_5` is not in the API,
about 1,000 letters. The 18,869 and 6,274 letters in 5220 are one text, wrapped differently by the PDF.

## All variants

| Template | Personalized | Shingle | MinHash at 0.8 | MinHash at 0.5 | Exact Jaccard ≥ 0.8 | ≥ 0.5 |
|---|---:|---:|---:|---:|---:|---:|
| letter's own | 1,262 | 5 words | 10.8% | 81.2% | 17.9% | 83.4% |
| letter's own | 1,262 | 6 words | 6.4% | 80.3% | 14.3% | 82.6% |
| letter's own | 1,262 | 7 words | 5.7% | 77.9% | 10.6% | 81.1% |
| letter's own | 1,262 | 8 words | 6.2% | 78.0% | 8.6% | 80.2% |
| letter's own | 1,262 | 9 words | 3.1% | 75.1% | 8.1% | 79.2% |
| record's main | 1,641 | 5 words | 7.7% | 60.4% | 12.9% | 61.9% |
| record's main | 1,641 | 6 words | 4.5% | 59.0% | 10.2% | 61.1% |
| record's main | 1,641 | 7 words | 4.1% | 57.5% | 7.6% | 60.1% |
| record's main | 1,641 | 8 words | 4.6% | 57.5% | 6.3% | 59.4% |
| record's main | 1,641 | 9 words | 2.2% | 55.1% | 6.0% | 58.7% |
| MS1 | 1,678 | not recorded | 7% | 78% | | |

"Record's main" compares every letter with the record's largest template, as if each record had one.

## The differences, explained

**Match at 0.8 (10.8% against 7%).** The rate at 0.8 depends on the shingle size and on LSH, because the
personalized letters sit right at that threshold. Most add a sentence or two to the template, so their
exact Jaccard with it is around 0.7–0.85. LSH at threshold 0.8 is a steep S-curve centred near 0.8, and it
misses about 40% of the pairs just above it (17.9% exact, 10.8% after LSH at 5-word shingles). Longer
shingles lower Jaccard further. At 6–8 words our MinHash gives 5.7–6.4% and 77.9–80.3%, which brackets
MS1, so MS1 most likely used shingles a little longer than our default of 5. The rate at 0.5 is stable:
78–83% for every shingle size and either measure.

**Personalized count (1,262 against 1,678).** Not fully explained, because MS1's splitter and template
choice are not recorded. What the data rules in and out:

- *One template per record* gives 1,641, within 2% of MS1. In that reading, letters written from a
  record's second or third template (the 378 hunters and anglers letters in 5220, for example) count as
  personalized. But their match rate at 0.5 then falls to 55–62%, well below MS1's 78%. MS1 cannot have
  had both this count and that rate, unless its "template" for each letter was its own (as here) while
  the length rule used the record's main one.
- *Missing Earthworks letters*: about 1,000, at Earthworks' 1.5% personalized rate, so about 15 letters.
- *Measuring length in characters or tokens* lowers the count (1,190–1,224), so that is not it.
- *Counting campaigns by sponsor* (Clean Water Action's two records as one, so Natural Resources Council
  of Maine becomes the sixth) adds 46 personalized letters: 1,308.

The rates are what MS1 used the count for: personalized letters defeat MinHash at 0.8 and mostly survive
at 0.5. That conclusion holds on 1,262 letters as on 1,678.

## Not done here

- The data-processor still makes one letter per record. Splitting these PDFs inside the processor, so
  that `letters.parquet` carries about 115,000 letters for these six records, is the next step for U-12.
  The splitter here keys on hand-written opening lines for six records; the processor will need a rule
  that finds them.
- The 13 / 8 / 180 split by attachment type.
