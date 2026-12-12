# Testing

How Undersigned is tested, including Oversight (the application in `outcome-graph/`), what each layer covers, and how to run it yourself. CI runs all of it on every push to `main` and `milestone4` and on every pull request (`.github/workflows/ci.yml`).

## Tools

| Tool | Where | What for |
|---|---|---|
| [pytest](https://docs.pytest.org/) | every Python container | unit and integration tests |
| [pytest-cov](https://pytest-cov.readthedocs.io/) | every Python container | line coverage; floors are enforced on `api-service` (50%) and `outcome-graph` (75%) |
| [Ruff](https://docs.astral.sh/ruff/) | every Python container | linting (`E`, `F`, `I`, `UP`, `B`, `SIM`), 100-column lines |
| [httpx](https://www.python-httpx.org/) | `api-service` | the integration tests call the running API over HTTP |
| FastAPI `TestClient` | `api-service`, `outcome-graph` | the tests call the app in-process, no server |
| [Vitest](https://vitest.dev/) + [React Testing Library](https://testing-library.com/docs/react-testing-library/intro/) + jsdom | `frontend` | render the page in a simulated browser with `fetch` faked |
| [Playwright](https://playwright.dev/) | `outcome-graph/e2e` | opens the running application in Chromium and clicks through it |
| [ESLint](https://eslint.org/) (flat config, `eslint-plugin-react`, `eslint-plugin-react-hooks`) | `frontend` | linting |
| Docker Compose | CI `integration` and `oversight-e2e` jobs | brings up the real services the integration and browser tests run against |
| GitHub Actions | `.github/workflows/ci.yml` | runs everything above; `dorny/test-reporter` puts the per-test results in the run summary |
| [pre-commit](https://pre-commit.com/) | repo root | runs the linters and file checks before each commit |

Every container pins its tools in `pyproject.toml` (`[dependency-groups] dev`) and `uv.lock`, so `uv sync --frozen` installs the same versions locally and in CI.

## The three layers

### Unit tests: one container, no network, no Docker

Each Python container has a `tests/` folder next to its `src/`. They run offline: the Regulations.gov and Federal Register clients are stubbed, ChromaDB is an in-memory `EphemeralClient`, and the embedder is a fake that builds vectors from keyword counts so search results are predictable (`api-service/tests/conftest.py`, same approach in `rule-passages`). No model is downloaded.

| Container | Tests | What they pin |
|---|---|---|
| `data-collector` | 18 | the Regulations.gov client with a stubbed API: paging, checkpoints, attachment downloads |
| `data-processor` | 72 | one record per letter, PDF text and OCR, tokenization, attachment selection, pointer regressions, EPA's campaign plan for a whole docket |
| `campaign-builder` | 78 | exact-match and MinHash grouping, containment for personalized letters, letters reworded by a model and the meaning pass that finds them, the B-cubed scorer on hand-worked examples, the saved pipeline contract |
| `passage-stage` | 53 | the citation reader (three families, lists, what it must not match), sentence splitting, glyph repair, the stage end to end |
| `rule-passages` | 100 | Federal Register collection, chunking that never crosses a section, the ChromaDB store, BM25 and dense retrieval, merged ranking, the eval scorer, config |
| `response-index` | 23 | parsing the response-to-comments layout, aligning proposed and final rule text, the stage end to end |
| `api-service` | 55 | every endpoint through FastAPI's `TestClient`: `/health`, `/retrieve`, `/link` (with and without a model), `/rules/{docket}/sections`, `/rules/{docket}/passages`, section counts from `links.parquet`, and the 422s for bad bodies |
| `linker-train` | 5 | the contrastive trainer's batch logic and the promotion gate |
| `argument-graph` | 46 | the extractor harness, quote check, candidate pairs and union-find, issue counts, the LLM call wrapper (cache, re-ask, budget guard), the preamble label parser, the stage end to end on a fake backend |
| `outcome-graph` | 172 | Oversight's API, in the next table |
| `frontend` | 21 | the rule page in jsdom: sections listed in reading order, loading and error states, the docket picked from the address or from `/health`, the section panel and its passages; `fetch` is faked per route |

Counts are from 3 Dec 2026. Three of `data-processor`'s tests are skipped there.

**Oversight's 172 tests** run on a small made-up rule (`tests/fakedata.py`), with no database, no model and no network:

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

The CI job also checks the documented local URLs: `http://localhost:3000/` serves the page and `http://localhost:3000/api/health` is forwarded by nginx to the API.

The stack for this comes up from a clean clone with no `.env` and no secrets: `docker-compose.ci.yml` overrides `docker-compose.yml` to drop the secrets mount and the dependency on the batch chain, and the Federal Register API needs no key.

### System tests: a real browser on the real application

Playwright, in `outcome-graph/e2e/`, runs 16 tests. It drives Chromium against the Oversight compose stack: Postgres, the Auth emulator, and the page on port 8080. The `oversight-e2e` job runs `npx playwright test` and uploads the HTML report as `playwright-report`. A failed test keeps a screenshot and a trace in that report. These tests do not start the Chroma stack on ports 3000 and 8000. The two `curl` checks above are still what CI does for that older page.

| Spec | What it covers |
|---|---|
| `map.spec.js` | On `/rule/LCRI`, a search for "wide-mouth" opens that topic and the Inspect panel lists its asks. |
| `coach.spec.js` | The coach tab is removed when the stack has no model key. |
| `team.spec.js` | One account creates a team and invites a second person, and both names show on the member list. |
| `storefront.spec.js` | The home page lists the ready rules. A search opens the best match. A ready rule's card opens its overview. A section lists the passages that cite it. Iris opens and closes. A search with no match offers a request by docket ID. Requesting a rule that is not built asks a signed-out visitor to sign in. The requests page asks a signed-out visitor to sign in. |
| `workspace.spec.js` | The response queue and its API refuse a signed-out visitor. With stubbed replies: issues are listed by backers, assigned and merged, a quote goes into a draft and the draft is saved, and a second writer never overwrites the first. |
| `tour.spec.js` | `?tour=1` starts the map tour, Next advances it, and Escape closes it. |

A real answer from Iris is not tested in CI, because it costs money and changes every time. The backend tests check everything around it with a fake model.

## Coverage

`--cov` is configured per container in `pyproject.toml` (`[tool.coverage.run] source = ["src"]`). CI writes `coverage.xml` for each container and uploads it as an artifact named `coverage-<container>`. `[tool.coverage.report] fail_under` fails the job below 50% for `api-service` and below 75% for `outcome-graph`; the other containers report without failing. As of 17 Nov 2026, `api-service` is at 94% (309 statements, 18 missed). On 3 Dec 2026, Oversight's backend (`outcome-graph`) is at 82% (4,646 statements, 815 missed), and the ten Python containers together are at 78% (10,165 statements, 2,238 missed). The lowest is `linker-train` at 13%, because most of it only runs inside a training job. The Oversight number leaves out `src/jobs/`, the scheduled jobs, which need the network and a database. The least covered files are the ones that build the data: `extract.py`, `assign.py` and `build.py`.

## Before you commit

`.pre-commit-config.yaml` runs on every `git commit`, in seconds, on the files you changed: file checks (YAML, JSON, TOML, merge markers, files over 2 MB, private keys), Ruff lint and format for Python, and ESLint for the frontend. A failure stops the commit until it is fixed. CI runs the same linters again after the push, so `--no-verify` only moves the failure to GitHub. Install once with `uv tool install pre-commit && pre-commit install`; `pre-commit run --all-files` checks everything by hand.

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

Open the run under Actions. The job list shows one `test (<container>)` job per container, `frontend`, `oversight-web` (builds the Oversight pages), `oversight-e2e` (the browser tests) and `integration`. Below the graph, the summary has a `tests` section per job with every test name, its outcome and duration (from `dorny/test-reporter`), and an Artifacts box with the ten `coverage-<container>` files and `playwright-report`. A container's coverage table is in its pytest step's log.

A `test` job turns red for a lint error, a failing test, or coverage under the floor (50% for `api-service`, 75% for `outcome-graph`). `integration` waits for all `test` jobs and is skipped if any fails.
