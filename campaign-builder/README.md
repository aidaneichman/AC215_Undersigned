# campaign-builder

Groups copies of the same form letter into campaigns, so later stages read a campaign's shared text once.
The default grouper is containment of five-word phrases (`GROUPING_METHOD=containment`); exact match and
MinHash are the alternatives, and B-cubed F1 scores a grouping against EPA's.

- **Input:** `data/derived/letters/<docket>/letters.parquet` from data-processor.
- **Output:** `data/derived/campaigns/<docket>/`: `assignments.parquet`, `campaigns.parquet`,
  `representatives.parquet` and `summary.json`.
- **Run alone:** `docker compose run --rm --no-deps campaign-builder` (after data-processor has run)
- **Tests:** `uv run pytest && uv run ruff check .` (offline)

On the 40-record demo sample, containment groups 18 of the 20 campaign letters, one group per campaign
(B-cubed F1 0.91). Full description: [README, campaign-builder](../README.md#campaign-builder) and
[`docs/evidence/campaign-builder/containment.md`](../docs/evidence/campaign-builder/containment.md).

Grouping does not survive LLM rewording. On the same sample, containment put 2 of 18 lightly paraphrased
campaign letters and none of the more heavily reworded ones with their campaign. MinHash at 0.5 and 0.8
found none. Rerun: `DATA_DIR=<data folder> uv run python scripts/reworded_minhash.py`; details in
[`docs/evidence/campaign-builder/reworded.md`](../docs/evidence/campaign-builder/reworded.md).

`MEANING_PASS=on` adds a pass after containment (`src/meaning_pass.py`): ungrouped letters that say what a
group's letters say, in other words, join that group. Off by default. On the whole lead and copper docket
it adds 45 letters, 25 of them among the 29 reworded letters found by hand, none to a wrong campaign.
