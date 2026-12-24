# docket-adapter

Reads the DOCKET dataset ([arXiv 2611.17914](https://arxiv.org/abs/2611.17914)) into our `letters` layer, and
measures how it compares with our own data. Results and recommendation:
[`docs/docket-evaluation.md`](../docs/docket-evaluation.md).

It runs offline. No other container reads its output yet, and it is not in `docker-compose.yml` or CI.

The main input is the full release, `docket-dataset-bench/docket` on Hugging Face, revision `dc976435` (CC BY 4.0).
Its rows and anything built from them stay on this machine: git holds DVC pointers, code and counts, never DOCKET
text.

| Script | Does | Writes |
|---|---|---|
| `src/release.py` | downloads the release's EPA files with `--fetch` (1.7 GB); `--docket` cuts out one docket | `data/external/docket/` |
| `src/letters.py` | comments to `letters`, `records` and `signers` parquet, in the format of [`schema.md`](../schema.md) | `data/derived_docket/letters/` |
| `src/route.py` | lists the records whose DOCKET text is weak, for our collector; runs the collector only with `--fetch` | `data/derived_docket/route/` |
| `src/merge.py` | one letters layer from DOCKET and our own letters, with commenters, names masked | `data/derived_docket/merged/` |
| `src/gaps.py` | what DOCKET lacks for a docket; asks Regulations.gov only with `--fetch` | `data/derived_docket/gaps/` |
| `src/catalog.py` | ranks the rules in DOCKET, EPA water rules first | `data/derived_docket/catalog.parquet` |
| `src/eval/` | text agreement, agency quotes, the swap test, and DOCKET's findings next to ours | `data/derived_docket/eval/` |
| `src/snapshot.py` | reads the older `docket-bench` bulk file, which the release replaces (`letters.py --source bulk`) | `data/external/docket/` |

**Order for one docket:** `release.py`, `letters.py`, `route.py`, `merge.py`. Use only `merged/`: the letters before it are not
masked. `letters.py --text` picks what a letter is: `main` (default, the form text and the main attachment), `primary` (the
first attachment) or `full` (every attachment). `attachments.py`, `commenters_out.py` and `people.py` hold the rules for
the main attachment, the senders and the names to mask.

```bash
uv run python src/letters.py --docket EPA-HQ-OW-2022-0801
uv run python src/route.py --docket EPA-HQ-OW-2022-0801     # dry run: prints the collector and processor commands
uv run python src/merge.py --docket EPA-HQ-OW-2022-0801     # --filed-as also names senders EPA filed as organizations
```

**Input:** the promoted linker in `data/serving/linker/`. The older bulk file is read from `~/Downloads/`
(`--csv` points elsewhere).

**Run:** the commands are in [the report](../docs/docket-evaluation.md#reproduce), in order. Nothing calls a model
service. The linker is a local ONNX file.

**Tests:** `uv run pytest -q && uv run ruff check .` (offline; a test that opens a connection fails)
