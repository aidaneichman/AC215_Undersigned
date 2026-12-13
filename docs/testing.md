# Testing

How Undersigned is tested, including Oversight (the application in `outcome-graph/`), what each layer covers, and how to run it yourself. CI runs all of it on every push to `main` and `milestone4` and on every pull request (`.github/workflows/ci.yml`).

## Tools

| Tool | Where | What for |
|---|---|---|
| [pytest](https://docs.pytest.org/) | every Python container | unit and integration tests |
| [pytest-cov](https://pytest-cov.readthedocs.io/) | every Python container | line coverage. A 70% floor is enforced on every API and backend container (see [Coverage](#coverage)), `outcome-graph` is held to 75% |
| [Ruff](https://docs.astral.sh/ruff/) | every Python container | linting (`E`, `F`, `I`, `UP`, `B`, `SIM`), 100-column lines |
| [httpx](https://www.python-httpx.org/) | `api-service` | the integration tests call the running API over HTTP |
| FastAPI `TestClient` | `api-service`, `outcome-graph` | the tests call the app in-process, no server |
| [Vitest](https://vitest.dev/) + [React Testing Library](https://testing-library.com/docs/react-testing-library/intro/) + jsdom | `frontend` | render the page in a simulated browser with `fetch` faked |
| [Vitest](https://vitest.dev/) + jsdom | `outcome-graph/web` | `esc()`, catalog tiles, request-button and slots helpers (issue #126) |
| [Playwright](https://playwright.dev/) | `outcome-graph/e2e` | opens the running application in Chromium and clicks through it |
| [ESLint](https://eslint.org/) (flat config, `eslint-plugin-react`, `eslint-plugin-react-hooks`) | `frontend` | linting |
| [ESLint](https://eslint.org/) (flat config, [`eslint-plugin-no-unsanitized`](https://github.com/mozilla/eslint-plugin-no-unsanitized)) | `outcome-graph/web` | linting; a value put into `innerHTML` must go through `esc()` |
| Docker Compose | CI `integration` and `oversight-e2e` jobs | brings up the real services the integration and browser tests run against |
| GitHub Actions | `.github/workflows/ci.yml` | runs everything above; `dorny/test-reporter` puts the per-test results in the run summary |
| [pre-commit](https://pre-commit.com/) | repo root | runs the linters and file checks before each commit |

Every container pins its tools in `pyproject.toml` (`[dependency-groups] dev`) and `uv.lock`, so `uv sync --frozen` installs the same versions locally and in CI.

## The three layers

### Unit tests: one container, no network, no Docker

Each Python container has a `tests/` folder next to its `src/`. They run offline: the Regulations.gov and Federal Register clients are stubbed, ChromaDB is an in-memory `EphemeralClient`, and the embedder is a fake that builds vectors from keyword counts so search results are predictable (`api-service/tests/conftest.py`, same approach in `rule-passages`). No model is downloaded.

| Container | Tests | What they pin |
|---|---|---|
| `data-collector` | 29 | the Regulations.gov client with a stubbed API: paging, checkpoints, key rotation on 429, retries on server and network errors, attachment downloads and what is recorded when one fails |
| `data-processor` | 106 | one record per letter, PDF text and OCR, tokenization, attachment selection, pointer regressions, EPA's campaign plan for a whole docket |
| `campaign-builder` | 78 | exact-match and MinHash grouping, containment for personalized letters, letters reworded by a model and the meaning pass that finds them, the B-cubed scorer on hand-worked examples, the saved pipeline contract |
| `passage-stage` | 53 | the citation reader (three families, lists, what it must not match), sentence splitting, glyph repair, the stage end to end |
| `rule-passages` | 100 | Federal Register collection, chunking that never crosses a section, the ChromaDB store, BM25 and dense retrieval, merged ranking, the eval scorer, config |
| `response-index` | 26 | parsing the response-to-comments layout, aligning proposed and final rule text, the stage end to end |
| `api-service` | 57 | every endpoint through FastAPI's `TestClient`: `/health`, `/retrieve`, `/link` (with and without a model), `/rules/{docket}/sections`, `/rules/{docket}/passages`, section counts from `links.parquet`, and the 422s for bad bodies |
| `linker-train` | 35 | the contrastive trainer's batch logic and same-section masking, the promotion gate's three outcomes, accuracy and paired-difference scoring with comment-level resampling, reading the saved baselines, the linking set's masking, windows and by-comment split, and the zero-shot baseline's prompt, parsing and ledger |
| `argument-graph` | 49 | the extractor harness, quote check, candidate pairs and union-find, issue counts, the LLM call wrapper (cache, re-ask, budget guard), the preamble label parser, the stage end to end on a fake backend |
| `outcome-graph` | 285 | Oversight's API, in the next table |
| `infra` | 26 | the Pulumi programs against fake cloud calls: the cluster, Oversight's Deployment and its autoscaler, api-service on the cluster, the Cloud Run dev copy, and the load test's guard |
| `frontend` | 21 | the rule page in jsdom: sections listed in reading order, loading and error states, the docket picked from the address or from `/health`, the section panel and its passages; `fetch` is faked per route |
| `outcome-graph/web` | 15 | `esc()`, the rule cards on the home page and on `/rules`, `requestButtonLabel()` and `slotsNote()` in jsdom |

Counts are from Dec 12, 2026. One of `data-processor`'s tests is skipped there (`test_downstream`, which needs `campaign-builder` installed). 42 of `outcome-graph`'s are skipped: 32 are the response workspace's Postgres cases, which run only when `TEST_DATABASE_URL` points at a database (the in-memory store covers the same routes), and 10 are the intake job's, which need `pgserver` and run on Python 3.12 only.

**Oversight's 285 tests** run on a small made-up rule (`tests/fakedata.py`), with no database, no model and no network:

| Area | Files | What they check |
|---|---|---|
| Rules, search and requests | `test_platform.py`, `test_federal_register.py`, `test_intake.py`, `test_regulations_gov.py` | the catalog and its sorting, Federal Register search, requesting and approving a rule, the three-request limit, finding the response document |
| Reading the record | `test_api.py`, `test_store.py`, `test_hub.py`, `test_provenance.py` | asks, topics and organizations, scorecards, and tracing a quote to its page |
| Iris and the coach | `test_iris_coach.py`, `test_coach.py`, `test_mcp.py` | the event stream, daily limits, giving a question back after a failure, dropping advice that cites something it never looked up. The model is a fake |
| Asks, reports, drafts and teamwork | `test_workspace.py` | the ask page and rule grid, sections and form-letter campaigns, CSV exports, an organization's report and inbox, co-signing a joint draft, the watchlist, comments, assignments and the home feed |
| Accounts and teams | `test_accounts.py`, `test_teams.py`, `test_draft.py`, `test_db.py` | sign-in, saved conversations, invite links, shared drafts |

Two of these cross a container boundary and are closer to integration tests: `data-processor/tests/test_downstream.py` runs the real `campaign-builder` CLI on the processor's output when both are installed, and `passage-stage/tests/test_main.py` runs that stage end to end on letters and groups at the schema's paths.

### Integration tests: the real API, a real ChromaDB, the real model

`api-service/tests/integration/test_live_api.py` calls a running API over HTTP. Behind it is a ChromaDB server that `rule-passages` filled from the Federal Register (the lead and copper rule, `EPA-HQ-OW-2022-0801`) using the real `bge-small-en-v1.5` embedder. The tests check:

- `/health` reports the indexed docket and a non-empty collection
- `/rules/{docket}/sections` returns the rule's sections in reading order with ascending pages
- `/retrieve` with `method=merged` returns `k` distinct ranked hits from that docket, and a query about lead service lines finds the text that says so
- `/retrieve` with the default method returns one ranked list per retriever (BM25, then dense), so the real embedder is exercised
- an unknown docket is a 404 that names the real one
- `/link` answers 503 when no model is mounted, with the setting that would turn it on

These tests are skipped unless `API_URL` is set, and `uv run pytest` in `api-service` ignores the `tests/integration` folder (`addopts` in `pyproject.toml`), so the unit run stays offline.

The CI job also checks the old rule page: `http://localhost:3000/` serves it and `http://localhost:3000/api/health` is forwarded by nginx to the API. Oversight is http://localhost:8080.

The stack for this comes up from a clean clone with no `.env` and no secrets: `docker-compose.ci.yml` overrides `docker-compose.yml` to drop the secrets mount and the dependency on the batch chain, and the Federal Register API needs no key.

### System tests: a real browser on the real application

Playwright, in `outcome-graph/e2e/`, runs 26 tests in 10 specs. It drives Chromium against the Oversight compose stack: Postgres, the Auth emulator, and the page on port 8080. The `oversight-e2e` job runs `npx playwright test` and uploads the HTML report as `playwright-report`. A failed test keeps a screenshot and a trace in that report. These tests do not start the Chroma stack on ports 3000 and 8000. The two `curl` checks above are still what CI does for that older page.

| Spec | What it covers |
|---|---|
| `map.spec.js` | On `/rule/LCRI`, a search for "wide-mouth" opens that topic and the Inspect panel lists its asks. |
| `coach.spec.js` | The coach tab is removed when the stack has no model key. |
| `team.spec.js` | One account creates a team and invites a second person, and both names show on the member list. |
| `storefront.spec.js` | The home page lists the ready rules. A search opens the best match. A ready rule's card opens its overview. A section lists the passages that cite it. Iris opens and closes. A search with no match offers a request by docket ID. Requesting a rule that is not built asks a signed-out visitor to sign in. The requests page asks a signed-out visitor to sign in. |
| `workspace.spec.js` | The response queue and its API refuse a signed-out visitor. With stubbed replies: issues are listed by backers, assigned and merged, a quote goes into a draft and the draft is saved, and a second writer never overwrites the first. |
| `tour.spec.js` | `?tour=1` starts the map tour, Next advances it, and Escape closes it. |
| `analysis.spec.js` | Signed out, the analysis asks for a sign-in and the public *Raised* page opens. A team member opens all five views, an item and the rest of its issues. Placing a letter by hand moves the coverage meter and can be taken back. On a phone the graph becomes a list. |
| `mycomment.spec.js` | A comment ID lists EPA's answers to it; an ID EPA never quotes gets a plain answer. |
| `section-links.spec.js` | The Sections tab shows the passages the model linked next to the ones that cite a section. |
| `admin.spec.js` | The request queue: processing runs hourly, approving a request, and the second approval before a build. |

A real answer from Iris is not tested in CI, because it costs money and changes every time. The backend tests check everything around it with a fake model.

## Coverage

`--cov` is configured per container in `pyproject.toml` (`[tool.coverage.run] source = ["src"]`). CI writes `coverage.xml` for each container and uploads it as an artifact named `coverage-<container>`.

### Containers held to 70%

MS5 requires at least 70% line coverage for API and backend code. We count as backend every container that serves or transforms data in the running system: `api-service`, `outcome-graph`, and the seven pipeline stages `data-collector`, `data-processor`, `campaign-builder`, `passage-stage`, `rule-passages`, `response-index` and `argument-graph`. Each one's `pyproject.toml` sets `[tool.coverage.report] fail_under = 70` (`outcome-graph` keeps 75), so its CI job fails below the floor. `linker-train` and `infra` are reported without a floor: one is a training job whose code runs only inside a Vertex AI job, the other a Pulumi program that runs against GCP.

Coverage on 13 Dec 2026, from `uv run pytest -q --cov` in each container:

| Container | Statements | Missed | Covered | Floor |
|---|---|---|---|---|
| `campaign-builder` | 552 | 17 | 97% | 70 |
| `response-index` | 581 | 23 | 96% | 70 |
| `passage-stage` | 291 | 12 | 96% | 70 |
| `api-service` | 315 | 18 | 94% | 70 |
| `rule-passages` | 841 | 75 | 91% | 70 |
| `data-collector` | 314 | 42 | 87% | 70 |
| `outcome-graph` | 7,021 | 887 | 87% | 75 |
| `argument-graph` | 1,152 | 211 | 82% | 70 |
| `data-processor` | 652 | 126 | 81% | 70 |
| `linker-train` | 978 | 745 | 24% | none |
| `infra` | reported in CI | | | none |

The Oversight number leaves out `src/jobs/`, the scheduled jobs, which need the network and a database.

### What lacks tests

Functions less than half covered, and modules with no tests, by container. Most need a model, a database or a live API. Oversight's HTML routes are exercised by the Playwright suite in `outcome-graph/e2e/`, which pytest's coverage does not see.

| Container | Module | Untested | Why |
|---|---|---|---|
| `outcome-graph` | `extract.py`, `assign.py` (0%) | whole modules | call Claude through `claude -p` when a rule is built |
| `outcome-graph` | `build.py` (12%) | `layout`, `code_key`, `mean_angle`, `edge`, `section_node`, `outcome`, `embed`, `main` | builds `graph.json` from a rule's full data |
| `outcome-graph` | `server.py` (74%) | the HTML routes (`landing`, `map_page`, `rule_page`, `admin_page` and about twenty more), `warm`, `_startup` | covered by the Playwright specs, not by pytest |
| `outcome-graph` | `agent.py` (57%) | `_run_cli` | shells out to Claude Code |
| `outcome-graph` | `db.py`, `platform_api.py`, `teams.py` | `migrate` | needs Postgres |
| `outcome-graph` | `mcp_server.py` | `_coach` | needs a model |
| `outcome-graph` | `src/jobs/*` | all | left out of `source`; need the network and Postgres |
| `data-processor` | `campaign_plan.py` (39%) | `read_pages`, `pdf_documents`, `page_count`, `plan_record`, `candidates`, `main` | reads EPA's campaign-plan PDFs |
| `data-processor` | `main.py` | `try_extract` | the OCR fallback |
| `argument-graph` | `crosscheck.py` (29%) | `__init__`, `link` | calls the linker API |
| `argument-graph` | `backends.py` (58%) | the Anthropic and Vertex clients | live model calls |
| `argument-graph` | `issues.py`, `pairs.py`, `export.py`, `llm.py` | `label_with_model`, `embed`, `log_wandb`, `choose_backend` | model, embedder, W&B |
| `rule-passages` | `main.py` (37%) | the CLI: `show`, `cmd_eval`, `cmd_sweep`, `cmd_baseline`, `build_parser`, `main` | the library under `rule_passages/` is 91 to 100%; the CLI wrapper is not |
| `rule-passages` | `embedding.py` (67%) | loading the real embedder | the tests use a fake |
| `data-collector` | `main.py` | `KeyPool.next` when every key is resting, `fetch_attachments`, `main` | live Regulations.gov calls |
| `api-service` | `linker.py`, `main.py` | `Linker.__init__`, `embed_query`, `open_index` | need the ONNX model on disk |
| `linker-train` | `train.py` (33%), `encoder.py` (30%) | the training loop, the model wrapper | need a GPU and the base model |
| `linker-train` | `export.py`, `combine.py`, `extras.py`, `report.py`, `main.py` (0%) | whole modules | ONNX export, W&B, building training examples, the report, the CLI and Vertex `submit`; run only inside a training job. `metrics`, `compare`, `promote` and `data` are at 100% |

## Before you commit

`.pre-commit-config.yaml` runs on every `git commit`, in seconds, on the files you changed: file checks (YAML, JSON, TOML, merge markers, files over 2 MB, private keys), Ruff lint and format for Python, and ESLint for `frontend` and `outcome-graph/web`. A failure stops the commit until it is fixed. CI runs the same linters again after the push, so `--no-verify` only moves the failure to GitHub. Install once with `uv tool install pre-commit && pre-commit install`; `pre-commit run --all-files` checks everything by hand.

Ruff reads each container’s `pyproject.toml`; `scripts/` and `status/` use the root one, which selects the same rules with line length relaxed because their long lines are HTML and CSS templates. The whitespace fixers skip `docs/evidence/`, `linker-train/logs/` and test fixtures, which are captured output.

## Run them yourself

All commands from the repository root. Each container needs [uv](https://docs.astral.sh/uv/); the frontend needs Node 22.

**One Python container, with coverage** (what CI's `test` job runs):

```bash
cd api-service          # or any other container
uv sync --frozen
uv run ruff check .
uv run pytest -q --cov
```

Leave off `--cov` for a faster run. `uv run pytest tests/test_retrieve.py -v` runs one file; `-k name` runs tests matching a name.

**Every Python container at once:**

```bash
for c in rule-passages data-collector data-processor campaign-builder passage-stage response-index api-service linker-train argument-graph outcome-graph; do
  (cd $c && uv sync --frozen && uv run ruff check . && uv run pytest -q --cov) || echo "FAILED: $c"
done
```

**Frontend:**

```bash
cd frontend
npm ci
npm run lint
npm test             # vitest run
npm run build
```

`npx vitest` (without `run`) watches files and reruns on save.

**Oversight pages** (`outcome-graph/web`):

```bash
cd outcome-graph/web
npm ci
npm run lint
npm test             # vitest run
npm run build
```

The pages build HTML as strings, so ESLint fails on an `innerHTML` whose values don't go through `esc()`, or `fmt()` for numbers. It only recognizes a direct call to one of them, so it also flags safe code such as `rows.map(tile).join("")`.

The HTML assignments from before ESLint that it can't tell are safe (222, mostly HTML built by another function or a list) are counted per file in `eslint-suppressions.json`. Going over a file's count fails. Because it is a count, replacing an old problem with a new one in the same file is not caught. After fixing some, run `npm run lint:prune` and commit the lower counts; `npm run lint` fails until you do. Don't raise the counts to get a new problem through.

**Browser tests** (needs Docker and Node 22):

```bash
touch .env                                   # compose needs the file to exist, it can be empty
docker compose up -d --build oversight-db oversight-auth oversight
curl http://localhost:8080/api/health        # wait until this answers with "rules":3
cd outcome-graph/e2e
npm ci
npx playwright install chromium
npx playwright test                          # add --headed to watch it
cd ../..
docker compose down
```

Leave `ANTHROPIC_API_KEY` empty in `.env` for this, as in CI. `coach.spec.js` expects the model to be off.

**Integration tests** (needs Docker; about 4 minutes the first time while images build and the model downloads):

```bash
touch .env                                   # compose validates env_file even for services it does not start
mkdir -p data/derived/passages
docker compose -f docker-compose.yml -f docker-compose.ci.yml up -d --build chromadb rule-passages api-service frontend
curl http://localhost:8000/health            # wait until this answers {"status":"ok",...}
cd api-service
API_URL=http://localhost:8000 uv run pytest tests/integration -v
cd ..
docker compose -f docker-compose.yml -f docker-compose.ci.yml down -v
```

If you already have the full stack up from `docker compose up`, skip the compose lines: the tests only need an API on port 8000 whose collection is not empty.

## Reading CI

Open the run under Actions. The job list shows one `test (<container>)` job per container, `frontend`, `oversight-web` (ESLint, Vitest and build for the Oversight pages), `oversight-e2e` (the browser tests) and `integration`. Below the graph, the summary has a `tests` section per job with every test name, its outcome and duration (from `dorny/test-reporter`), and an Artifacts box with the ten `coverage-<container>` files and `playwright-report`. A container's coverage table is in its pytest step's log.

A `test` job turns red for a lint error, a failing test, or coverage under the floor (70%; 75% for `outcome-graph`). `integration` waits for all `test` jobs and is skipped if any fails.
