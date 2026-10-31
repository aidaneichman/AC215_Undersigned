# Can EPA's Response to Comments be joined to our records? (30 Oct 2026)

Source: EPA, "Response to Public Comments on the Lead and Copper Rule Improvements", EPA 815-R-24-029,
October 2024, regulations.gov EPA-HQ-OW-2022-0801-2645. 3,529 pages, 22.4 MB. Saved (gitignored) at
`data/raw/EPA-HQ-OW-2022-0801/rtc/rtc.pdf`, text via `pdftotext -layout`.

Format: entries are filed under EPA's topic codes (1.1 General Comments ... 5.9.2 Action Level ...). Each
entry is `Organization (Doc. #NNNN, SBC-NNNNNN)`, the commenter's excerpt, then `EPA Response:`.

| Check | Result |
|---|---|
| Commenter entries parsed | 7,510 |
| "EPA Response:" blocks | 7,886 |
| Distinct Doc # cited | 1,537 |
| Doc # that are one of our 1,589 records (Doc #1118 = EPA-HQ-OW-2022-0801-1118) | **1,537 of 1,537** |
| Excerpt verbatim in our letter text (random 300 entries, 286 with text, >= half of 8-word chunks found) | 190 of 286 |
| Excerpt with no chunk found | 95 of 286 |

All 95 misses read so far are our bug, not EPA's: the processor kept a short cover note ("Please see the
attached comments filed on behalf of NRDC ...") as the letter and skipped the attachment, because
`is_attachment_pointer` only matches a bare "see attached" sentence.

| Processor gap | Count |
|---|---|
| Records with a downloaded attachment | 355 |
| Attachment used as the letter | 205 |
| Cover-note body used instead | **134** |
| EPA response entries that cite those 134 records | **2,633 of 7,510** |
| Of EPA's 8 most-answered letters, skipped | 6 (NRDC et al. #1119 with 298 entries, #2024 with 241, ...) |

Gate result: the join is clean at the ID level. Fix the attachment selection, then the excerpt-to-span
match should cover nearly all entries.
