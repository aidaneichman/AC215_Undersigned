# Reproducing the MS1 MinHash numbers

Ticket U-12 (#12). 11 Nov 2026, laptop. Development docket EPA-HQ-OW-2018-0149 at the DVC version on
`main` (pointer a08f8f0). No letter text or signer detail is reproduced here.

MS1 says: in the six largest of the 13 full-letter campaigns, 1,678 letters are *personalized* (their
length differs from the template by over 10%), and MinHash matches 7% of them to their template at 0.8
and 78% at 0.5.

## Result

MS1's method, from `scripts/ms1_personalized_overlap.py` (branch `ms1-personalized-script`), rerun on
the same PDFs:

| | Text from | Letters | Personalized | ≥ 0.8 | ≥ 0.5 |
|---|---|---:|---:|---:|---:|
| MS1 (28 Sep 2026) | `pdftotext`, PDFs fetched from the API | 113,768 | 1,678 | 111 (7%) | 1,308 (78%) |
| Rerun, 11 Nov | `pdftotext` 26.08, DVC copy | 113,768 | 1,678 | 64 (4%) | 1,306 (78%) |
| This script | pypdf, DVC copy | 113,768 | 1,679 | 64 (3.8%) | 1,307 (77.8%) |
| This script, pipeline MinHash | pypdf, DVC copy | | 1,679 | 40 (2.4%) | 1,273 (75.8%) |

All rows except the last score exact Jaccard of 5-word shingles; the last is campaign-builder's
MinHash (LSH proposes, exact Jaccard confirms).

- **Reproduced:** the letter count, the personalized count (within one letter), and 78% at 0.5.
- **Not reproduced:** 7% at 0.8. Two different PDF extractors on the same files both give 64 letters
  (4%), not 111. The original ran on PDFs fetched straight from the API with an older `pdftotext`.
  Every personalized letter is scored against one template letter, so the share at 0.8 moves with small
  changes in extracted text. The conclusion MS1 drew holds either way: personalized letters mostly fail
  MinHash at 0.8 (4–7%) and mostly pass at 0.5 (78%).

## Choices made

MS1 defines the 1,678 personalized letters and the 10% length rule, but not the shingles or what a
threshold means. These are the choices used on this page.

| Choice | Value |
|---|---|
| Shingle | 5 consecutive words; a word is a run of characters between spaces |
| Text before shingling, MS1's method | Lowercased, whitespace collapsed, punctuation kept |
| Text before shingling, pipeline MinHash | campaign-builder's `normalize`: lowercased, punctuation removed, whitespace collapsed |
| Similarity | Jaccard of the two letters' sets of distinct shingles |
| "Matches at 0.8" | The letter's Jaccard with its template is **at least** 0.8 (same for 0.5) |
| MinHash | datasketch, 128 permutations, seed 1, as in campaign-builder |
| MinHash match | An LSH index at the threshold proposes the template **and** exact Jaccard confirms it is at least the threshold, as campaign-builder groups. LSH can miss a pair that is above the threshold, so MinHash rates are at most the exact rates |
| Personalized | Length in characters differs from the record's median letter by more than 10% (MS1's method); in words against an unedited letter of the same form (one template per form letter) |
| Template | The letter closest to the median length: one per record (MS1's method), or one per form letter |

Shingle sizes 6 to 9 are shown only as a sensitivity check; the headline numbers use 5.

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

The six records are 11821 Friends of the Earth, 5220 NWF, 5508 Clean Water Action, 4424 NWF Action
Fund, 5509 Clean Water Action and 3207 Earthworks: 115,322 copies. Earthworks' `attachment_5` is not in
the API, about 1,000 letters.

## MS1's method

As specified by its author and in the script:

| Step | MS1's choice |
|---|---|
| Text | Each record's PDFs in sorted file-name order, joined |
| Letters | Split on the record's most common line longer than 40 characters (the template's first line); drop each letter's last 3 lines (signature block); collapse whitespace; lowercase |
| Template | One per record: the letter whose length in characters is closest to the record's median |
| Personalized | Length in characters differs from the median by more than 10% |
| Score | Exact Jaccard of 5-word shingles against the record's template (what MinHash estimates) |

| Record | Letters | Personalized |
|---|---:|---:|
| 11821 | 27,543 | 389 |
| 5220 | 26,126 | 792 |
| 5508 | 23,368 | 8 |
| 4424 | 17,770 | 269 |
| 5509 | 15,862 | 175 |
| 3207 | 3,099 | 46 |
| all | 113,768 | 1,679 |

**One caveat in MS1's number.** A record holding two form letters is not handled. NWF 5220 holds a
second one, a hunters-and-anglers letter (396 letters), about 15% longer than the main NWF letter, so
under MS1's rule nearly all of them count as personalized although nobody edited them. They make up
about 380 of 5220's 792. Without them MS1's count would be about 1,300.

## One template per form letter

The script also compares each letter with its own form letter, and scores with the pipeline's MinHash.
It splits on each record's opening line (`OPENERS`), keeps a letter's second page with it, and drops
cover letters. A record's form letters are the common sets of lines held by at least 0.5% of its
letters. NWF 5220 and Clean Water Action 5509 have three each, and 4424 has two. Length is in words,
against an unedited letter of that form.

| Record | Copies | Letters split | Form letters (letters each) | Personalized |
|---|---:|---:|---|---:|
| 11821 | 27,588 | 27,571 | 26,370 | 350 |
| 5220 | 26,128 | 26,126 | 18,869, 6,274, 378 | 408 |
| 5508 | 23,368 | 23,368 | 23,368 | 8 |
| 4424 | 17,771 | 17,770 | 17,051, 335 | 267 |
| 5509 | 15,866 | 15,862 | 7,546, 4,852, 3,201 | 184 |
| 3207 | 4,101 | 3,101 | 3,056 | 45 |

In 5220, the 18,869 and 6,274 are one text wrapped differently by the PDF. The 378 are the
hunters-and-anglers letter.

| Template | Personalized | Shingle | MinHash at 0.8 | MinHash at 0.5 | Exact Jaccard ≥ 0.8 | ≥ 0.5 |
|---|---:|---:|---:|---:|---:|---:|
| letter's own | 1,262 | 5 words | 10.8% | 81.2% | 17.9% | 83.4% |
| letter's own | 1,262 | 6 words | 6.4% | 80.3% | 14.3% | 82.6% |
| letter's own | 1,262 | 7 words | 5.7% | 77.9% | 10.6% | 81.1% |
| letter's own | 1,262 | 8 words | 6.2% | 78.0% | 8.6% | 80.2% |
| letter's own | 1,262 | 9 words | 3.1% | 75.1% | 8.1% | 79.2% |
| record's main | 1,641 | 5 words | 7.7% | 60.4% | 12.9% | 61.9% |
| record's main | 1,641 | 9 words | 2.2% | 55.1% | 6.0% | 58.7% |

The script also prints 6–8-word shingles for "record's main".

With each letter compared with its own form letter, there are 1,262 genuinely personalized letters, and
more of them reach 0.8 (11–18% at 5-word shingles). Most add a sentence or two, so their Jaccard with
the template sits near 0.8. That is where LSH at threshold 0.8 is least reliable: it drops about 40%
of the pairs just above it (17.9% exact, 10.8% after LSH).

## From the pipeline's own letters

The sections above split the PDFs inside the script. Here the data-processor splits them, and the MS1
numbers are computed from its `letters.parquet`.

1. `data-processor/src/campaign_plan.py` drafts the plan: the page range of every letter, with the
   hash of its text. A page holding the record's header lines starts a letter; one without continues
   the letter before. In these PDFs a letter takes one page (a long personalized one runs onto a
   second), not several letters to a page.
2. The processor splits along the plan (`--plan`, `--workers 16`). Five of the six records spread their
   letters over several PDFs, so their letter ids are `<record_id>#<attachment>.<page>`.
3. `campaign-builder/scripts/ms1_from_letters.py` applies MS1's rules to those letters.

```bash
cd data-processor
uv run python src/campaign_plan.py --data-root ../data --records <the six ids> --out <plan.json>
uv run python src/main.py --data-root ../data --plan <plan.json> --record-ids-file <six ids> --workers 16
cd ../campaign-builder
uv run python scripts/ms1_from_letters.py \
    --letters ../data/derived/letters/EPA-HQ-OW-2018-0149/letters.parquet
```

The processor took 9 minutes on 16 cores. It made 113,814 letters (MS1: 113,768), no record failed,
and every letter's text matched its hash in the plan.

| Letters scored | Personalized | Exact ≥ 0.8 | Exact ≥ 0.5 | MinHash ≥ 0.8 | MinHash ≥ 0.5 |
|---|---:|---:|---:|---:|---:|
| MS1 | 1,678 | | | 111 (7%) | 1,308 (78%) |
| As the processor stores them | 1,510 | 2.0% | 39.9% | 0.7% | 39.1% |
| Cut to the template body | 1,299 | 21.2% | 83.4% | 14.1% | 53.3% |
| Cut, without the 372 hunters-and-anglers copies | 927 | 29.7% | 76.7% | 19.7% | 74.8% |

**As stored, the letters do not reproduce MS1.** MS1 cut each letter's own lines before comparing:
those above the template's opening line and the last three, which hold the signer's name and address.
The processor keeps the whole page. On a letter of about 250 words those lines lower the Jaccard with
the template a lot: in NWF Action Fund 4424, an unedited letter scores a median 0.49 against the
template as stored and 1.00 with MS1's cuts.

**Cut to the template body, the 0.5 rate reproduces.** The processor's text is one line, so the script
cuts by words, not lines: each letter is kept from the first to the last 5-word run that at least 10%
of its record's letters share (`trim_to_template`). That removes the signer's text before and after the
template and keeps edits inside it. 10% is low enough for each of Clean Water Action 5509's three form
letters (20–48% of its letters each).

- Exact Jaccard: 83.4% at 0.5, against MS1's 78%.
- Pipeline MinHash: 53.3%. The gap is one pair. 372 of the personalized letters are identical
  copies of NWF 5220's hunters-and-anglers letter (see the caveat above), which score about 0.55
  against the main template. LSH at 0.5 misses that pair, so it misses all 372 together. Without them,
  MinHash gives 74.8% and exact Jaccard 76.7%.
- At 0.8 the pipeline's letters score higher than MS1 (14–30% against 4–7%). Whether a letter clears 0.8
  depends on the few words cut from each end, so this rate moves with the cut more than anything else on
  this page.

**For the team:** the processor's campaign letters carry each signer's name and address in `text`,
which also leaves personal details in `letters.parquet`. Cutting them in the processor (marked per
letter in the plan) would make the pipeline's letters match MS1's without a script-side cut.

## Not done here

- The 13 / 8 / 180 split by attachment type. A page-count rule finds 18 full-letter records and 116,363
  copies, not 13 and 117,719; the six largest are the same either way.
