# docket-adapter

Reads the DOCKET dataset ([arXiv 2611.17914](https://arxiv.org/abs/2611.17914), `docket-dataset-bench/docket-bench`
on Hugging Face, revision `96904485`) into our `letters` layer, and measures how it compares with our own data.
Results and recommendation: [`docs/docket-evaluation.md`](../docs/docket-evaluation.md).

It is an offline evaluation. No other container reads its output, and it is not in `docker-compose.yml` or CI.

DOCKET has no licence yet. Its rows and anything built from them stay on this machine: git holds DVC pointers,
code and counts, never DOCKET text.

| Script | Does | Writes |
|---|---|---|
| `src/snapshot.py` | keeps the rows of the dockets asked for; `--index` lists every document in the file | `data/external/docket/` |
| `src/fetch.py` | DOCKET's claim-to-provision file (11.4 MB), only with `--fetch` | `data/external/docket/_benchmark/` |
| `src/letters.py` | rows to `letters`, `records` and `signers` parquet, in the format of [`schema.md`](../schema.md) | `data/derived_docket/letters/` |
| `src/gaps.py` | what DOCKET lacks for a docket; asks Regulations.gov only with `--fetch` | `data/derived_docket/gaps/` |
| `src/catalog.py` | ranks the rules in DOCKET, EPA water rules first | `data/derived_docket/catalog.parquet` |
| `src/eval/` | text agreement, the swap test, and DOCKET's links and change labels next to ours | `data/derived_docket/eval/` |

**Input:** `bulk_downloads_all_text.csv.gz` and `modification_change_types_v4.jsonl` in `~/Downloads/`
(`--csv` and `--changes` point elsewhere), and the promoted linker in `data/serving/linker/`.

**Run:** the commands are in [the report](../docs/docket-evaluation.md#reproduce), in order. Nothing calls a model
service. The linker is a local ONNX file.

**Tests:** `uv run pytest -q && uv run ruff check .` (offline; a test that opens a connection fails)
