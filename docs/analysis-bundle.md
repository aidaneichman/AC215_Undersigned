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

The first build embeds every claim with bge-small on the CPU. Later builds read the vectors, theme
names and icons from `<data>/derived/analysis/.cache` and take under a minute. Theme names come from
one `claude -p` call per build, capped by `--max-usd`. `--no-names` skips it and uses top words.

## Files

| File | One row per | Main columns |
|---|---|---|
| `manifest.json` | build | schema version, source files, counts, thresholds, spend |
| `letters.parquet` | letter | `letter_id`, `organization`, `org_key`, `commenter_type`, `campaign_id`, `campaign_size`, `is_campaign_copy`, `n_passages`, `n_claims` |
| `claims.parquet` | claim | `claim_id`, `letter_id`, `issue_id`, `side`, `quote`, `quote_verified`, `stance`, `ask`, `evidence_type` |
| `issues.parquet` | issue | `issue_id`, `section_ref`, `theme_id`, `label`, `backers`, `opponents`, `independent`, `n_letters`, `n_letters_incl_copies`, `significant`, `ask_id`, `ask_score` |
| `issue_vecs.npy` | issue, same order | unit vector, 384 wide |
| `themes.parquet` | theme | `theme_id`, `name`, `icon`, `n_issues`, `independent`, `sections`, `samples` |
| `sections.parquet` | rule section | `section_ref`, `label`, `title`, counts |
| `organizations.parquet` | organization | `org_key`, `name`, `commenter_type`, `letter_ids` |
| `asks.parquet` | agency ask on this rule | `ask_id`, `label`, `verdict`, `code`, `changed` |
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
- **Coverage.** A campaign's copies all get the issues of every copy. A letter that was read but makes
  no specific claim is in "no specific issue". A letter with no passages was not read.

## Read it

`analysis.py` lists its functions at the top. They take the docket id and return plain dicts, and
raise `KeyError` for an unknown docket or item.
