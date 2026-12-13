# Model links: passages the linker tied to a section

Oversight's Sections tab counts a passage under a section in two ways. Either the passage names the section, or the linker tied it there. This page says where the links come from and how other pages read them.

## Build them

From `outcome-graph/`, with a copy of `gs://ac215-undersigned-data/serving/linker/` in `../data/models/linker`:

```bash
uv run python src/jobs/model_links.py --docket EPA-HQ-OW-2022-0801 --data ../data --model ../data/models/linker
```

It writes `data/derived/model_links/<docket>/links.parquet` and `summary.json`. `deploy.sh` packs that folder with the rule's other data. A rule without it keeps the old tab, with citations only. `demo/model_links.tgz` is the copy for the local stack and its browser tests.

One row per passage and section:

| Column | Meaning |
|---|---|
| `passage_id`, `letter_id`, `section_ref` | As in `passage-stage`'s links |
| `rank`, `primary` | 1 and true for the linker's first section |
| `score` | Cosine similarity to the section's closest text. Not a probability |
| `gap` | How far below the first section's score |
| `close_call` | The first two sections are closer than the model's cutoff (0.0265) |

A section is added when its score is within 0.03 of the first. A passage whose first section scores under 0.5 gets no link. Both numbers come from the [evaluation](evidence/linker-train/multi-label/README.md).

On lead and copper (9,059 passages):

| Passages | Count |
|---|---|
| Name a section | 855 |
| Linked by the model only | 4,722 |
| Scored under 0.5, no model link | 3,578 |
| Linked by the model to two or more sections | 1,272 |

## Read them

`outcome-graph/src/section_links.py`. The same data is on three routes.

| Function | Route | Returns |
|---|---|---|
| `section_counts(docket)` | `/api/rule/{key}/section-links` | Per section: passages that name it, passages the model linked, letters |
| `section_passages(docket, ref, kind)` | `/api/rule/{key}/section-links/passages?ref=&kind=` | Passages with `how` (named or model), `score`, and `also`, the other sections each is linked to |
| `section_edges(docket, ref)` | `/api/rule/{key}/section-links/edges?ref=` | Other sections the model linked to the same passages |
| `issue_edges(docket, passage_ids, home)` | none | Sections the model linked to an issue's passages, other than `home` |

A passage that names a section counts as named there, even when the model linked it too, so the two counts add up.

An edge looks like this:

```json
{"section_ref": "PART 141/§ 141.154", "label": "§ 141.154", "how": "model", "score": 0.54, "passages": 147, "letters": 117}
```

`score` is the mean over those passages. `letters` counts letters, and a campaign's copies are not folded into one. The graph's `independent` does fold them, so do not add the two.

## Model-linked edges in the item graph (F2)

The graph is in pull request #184 (`f-analysis`). An issue there is filed under one section. Its claims carry `passage_id`, so `issue_edges` can give the other sections its passages concern. `model-links-f2.patch` adds at most three of them to an issue's graph, as dashed lines marked "Linked by the model" with the score.

After both pull requests are merged, from the repository root:

```bash
git apply docs/model-links-f2.patch
cd outcome-graph && uv run pytest -q tests/test_analysis.py tests/test_analysis_api.py
```

The patch was tried on a copy of `f-analysis` at `d6e7c04`. Its 47 tests pass, and 53 of the 200 issues with the most backers get a model edge. We also checked the drawing in a browser, on issue `I012156`.

Keep these edges marked as the model's. An added section was one the author cited 42% of the time on held-out passages.
