# The analysis bundle

Oversight's analysis pages, the response workspace and the Copilot read one folder per rule:
`data/derived/analysis/<docket>/`. `outcome-graph/src/analysis_build.py` writes it from the argument
graph, and `outcome-graph/src/analysis.py` reads it. `deploy.sh` copies it into the image with the
other rule data.

## Build it

One command, from `outcome-graph/`. Run it again whenever the argument graph changes.

```bash
uv run python src/analysis_build.py --docket EPA-HQ-OW-2022-0801 \
  --data ~/Downloads/ac215_Undersigned/data \
  --graph ~/Downloads/f0-run/data/derived/graph/EPA-HQ-OW-2022-0801
```

| Input | Where |
|---|---|
| Claims, pairs, issues | `--graph`: the argument graph's output |
| Letters, campaigns, passages, outcomes | `<data>/derived/` |
| Letter titles ("Comment submitted by ...") | `<data>/raw/<docket>/comments_index.jsonl` |

The first build embeds every claim with bge-small on the CPU, about 8 minutes for 18,230 claims.
Later builds read the vectors, theme names, icons and answer checks from
`<data>/derived/analysis/.cache` and take about a minute. After a rebuild:

```bash
demo/pack_analysis.sh ~/Downloads/ac215_Undersigned/data/derived/analysis EPA-HQ-OW-2022-0801
```

packs the bundle for the local stack and its browser tests. Commit `demo/analysis.tgz`. The hosted copy
gets the bundle from `deploy.sh`.

## Model calls

They go through `claude -p`, stop at `--max-usd` (default $5), and are skipped with `--no-model`.

| Call | Model | What it decides |
|---|---|---|
| Theme names | Sonnet, one call | A short name for each theme, and one object for its icon |
| Answer check | Sonnet, 40 issues a call | Which of an issue's three nearest EPA asks is the same request, the opposite one, or neither |
| Confirmation | Opus, 40 pairs a call | Whether EPA's answer to that ask also answers the issue. A "no" drops the match |

The answer check starts with the most-backed issues of every section and stops at `--max-issues`
(default 1,500). An issue it did not reach keeps its nearest ask when the cosine is 0.85 or more,
marked `unchecked`. Staff see it with that warning. The public page leaves it out.

## Files

| File | One row per | Main columns |
|---|---|---|
| `manifest.json` | build | schema version, source files, counts, thresholds, spend |
| `letters.parquet` | letter | `letter_id`, `organization`, `org_key`, `commenter_type`, `campaign_id`, `campaign_size`, `is_campaign_copy`, `n_passages`, `n_claims` |
| `claims.parquet` | claim | `claim_id`, `letter_id`, `issue_id`, `side`, `quote`, `quote_verified`, `stance`, `ask`, `evidence_type`, `fit` (how typical of its issue) |
| `issues.parquet` | issue | `issue_id`, `section_ref`, `theme_id`, `label`, `backers`, `opponents`, `independent`, `n_letters`, `n_letters_incl_copies`, `significant`, `ask_id`, `ask_match` (same, opposite, unchecked), `ask_score` |
| `issue_vecs.npy` | issue, same order | unit vector, 384 wide |
| `themes.parquet` | theme | `theme_id`, `name`, `icon`, `n_issues`, `independent`, `sections`, `samples` |
| `sections.parquet` | rule section | `section_ref`, `label`, `title`, counts |
| `organizations.parquet` | organization | `org_key`, `name`, `commenter_type`, `letter_ids` |
| `asks.parquet` | agency ask on this rule | `ask_id`, `label`, `verdict`, `code`, `changed`, `quote` (EPA's sentence, when it was found word for word) |
| `icons.json`, `ICONS_LICENSE.txt` | icon used | the SVG; Lucide's licence (ISC) |

## Rules the numbers follow

- **Independent backers.** Distinct letters, with a campaign's copies counted as one. `independent`
  counts both sides of an issue, `backers` the larger side and `opponents` the other side.
- **Sides.** Claims the judge paired as the same ask form a camp. Pairs judged "same issue, opposite
  side" put two camps against each other. Before pairs are judged, every claim is a backer.
- **Issue ids.** An issue is named by its lowest claim: `I000123` is the issue that holds claim
  `C000123`. Claims keep their ids when pairs are rejudged, so an id saved earlier still resolves
  through `analysis.resolve_issue`. Save issue ids, and resolve them when reading.
- **Theme ids** are numbered by size and change on a rebuild. Do not save them.
- **People are not named.** The organization is kept only for organizations. The sender's name on an
  individual's letter is dropped when the bundle is built.
- **Commenter type** is Oversight's own classifier (`build.stakeholder`) on the letter's title, with a
  check for tribes and a check that keeps people's names out of the organizations.
- **Themes.** Weighted k-means over issue vectors, an issue's vector being the mean of its claims'.
  The number of themes is the square root of the number of issues over four, kept between 8 and 30.
- **Icons.** The theme's object is compared with the name and each tag of every Lucide icon by
  embedding similarity. Below 0.80 the theme gets one generic icon. Matches are cached by the theme's
  normalized name.
- **Coverage.** A campaign's copies all get the issues of every copy. A letter that was read but makes
  no specific claim is in "no specific issue". A letter with no passages was not read.

## Read it

`analysis.py` lists its functions at the top. They take the docket id and return plain dicts, and
raise `KeyError` for an unknown docket or item.

## Placements by hand

A team's placements are rows in Postgres, in `analysis_moves` (`outcome-graph/src/analysis_api.py`). Rows are
only added. The latest row for a letter counts, and a row with no issue takes the placement back.
Placing one copy of a campaign places the campaign.

## What it does not do

- A letter's commenter type comes from the name on Regulations.gov. An organization that looks like a
  person's name is counted as an individual.
- The transcript of EPA's public hearing is one letter in the docket, so its speakers count as one backer.
- Themes and issues are model output. Staff should check a theme before relying on its count.
