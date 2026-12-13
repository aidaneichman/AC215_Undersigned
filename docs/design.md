# Undersigned: Application Design

Milestone 4 · AC215, Fall 2026 · Aidan Eichman, Aadil Jamari, Livia Jonnatan, Andrew Yuan, Rishi Jain

Undersigned reads a federal rule's whole comment record and shows what the public asked for, which section each ask is about, and what the agency did with it. This document describes the application as built: its screens, the components behind them, how data moves from the public APIs to the browser, the API the frontend calls, and how the code is laid out. Why each part is built the way it is lives in [`decisions.md`](decisions.md). Every file and field the pipeline reads and writes is in [`../schema.md`](../schema.md). How to test it is in [`testing.md`](testing.md).

Oversight is the application. The React page in `frontend/` is the old Milestone 2 rule page. Compose still starts it, and CI checks port 3000, because that is how nginx's proxy to `api-service` is tested. Both start with `docker compose up`:

| Page | Address | What it is |
|---|---|---|
| **Oversight** (`outcome-graph/`) | `http://localhost:8080` | The application, and the rule page. Search rules, read a rule's record, ask Iris, request a rule, work as a team |
| **Old rule page** (`frontend/` + `api-service/`) | `http://localhost:3000`, API on `http://localhost:8000` | The MS2 and MS3 page over the retrieval and linker API. It shows one docket's sections and the passages that cite them |

Oversight reads the pipeline's output files, including the section linker's results. It does not call `api-service`.

## 1. User interface

### Wireframes

![MS2 wireframe: pick a section, see who cites it, read the letter on regulations.gov](wireframe.png)

*The MS2 wireframe: one rule, its sections, and the comments that cite each one. The old rule page at `localhost:3000` follows it, and it became the Sections tab in Oversight.*

![MS4 storefront wireframe: twelve screens from home to team](wireframes/png/flow-storefront.png)

*The MS4 wireframe for Oversight. We drew five candidates over the same twelve steps ([`wireframes/`](wireframes/index.html): storefront, listing, compare, catalogue, dashboard) and built the storefront. The numbers in the wireframes are from before the last data rebuild. The app has the current ones.*

### The primary user flow

Someone who works on drinking water rules wants to know who asked EPA for a change to the lead pipe rule, and what EPA did.

| Step | Screen | What they do and see | Screenshot |
|---|---|---|---|
| 1 | Home, `/` | Search for "lead", or open one of the rules that are ready | [home](evidence/oversight/home.png) |
| 2 | Results, `/rules?q=lead` | The best match first, then other rules in the catalog, then Federal Register rules nobody has requested yet | [search](evidence/oversight/search.png) |
| 3 | Rule overview, `/rule/LCRI/overview` | 832 asks, how EPA answered them, the sections argued about most and the form-letter campaigns | [overview](evidence/oversight/rule-overview.png) |
| 4 | Sections, `/rule/LCRI/sections` | Pick § 141.84 and read the comment passages that cite it. Each one links to its letter on regulations.gov | [sections](evidence/oversight/sections.png) |
| 5 | Oversight map, `/rule/LCRI` | Every ask as a dot, colored by EPA's answer. Click one to read it | [map](evidence/oversight/map.png) |
| 6 | Ask page, `/ask/LCRI-2.1-4` | The commenter's words, the section our linker picked and how sure it was, EPA's answer with its page number, and the final rule text | [ask](evidence/oversight/ask.png) |
| 7 | Iris | Ask a question in plain English. Iris shows each lookup as it runs, then answers and links the asks it used | [Iris](evidence/oversight/iris.png) |

Two shorter flows:

- **Request a rule.** A signed-in user requests a rule that is not built, from the search results or by docket ID. An admin approves or rejects it on `/admin`. The requester follows it on `/requests` and is notified when it is ready or cannot be built.
- **Work as a team.** A user makes a team, sends an invite link, and the team splits the rule's sections between them on the rule's Team tab.

### Loading, empty and error states

| Situation | What the page shows |
|---|---|
| Waiting for data | Grey placeholder blocks in the shape of what is coming. Iris lists each lookup while it runs |
| No rule matches | "No rule matches", with a box to request one by docket ID |
| A rule without sections or campaigns yet | The tab says it is not built for this rule and links to one that has it |
| The Federal Register does not answer | The catalog results still show. The API returns 502 for that part only |
| The model fails or its quota is out | A message and a Retry button. The question is not counted against the daily limit |
| No API key (a fresh clone) | Iris and the comment coach are off, and everything else works |
| Not signed in | Reading works. Requesting, following and teams ask for Google sign-in |

## 2. Solution architecture

![Solution architecture: people, execution, and state](architecture/solution.png)

*Three bands: who uses the system and how (process), the containers and where they run (execution), and what persists and where (state).*

Five groups of components. The diagram predates Oversight, which is the second row of the table:

| Group | Components | Runs |
|---|---|---|
| **Batch pipeline** | `data-collector` → `data-processor` → `campaign-builder` → `passage-stage`, with `rule-passages` beside them and `response-index` and `argument-graph` after | `docker compose up`, once per docket, each stage a container that exits 0 |
| **Application** | `oversight` (FastAPI and the built page), `oversight-db` (Postgres), `oversight-auth` (sign-in), `oversight-watcher` (daily Federal Register check) | long-running containers locally; Cloud Run, Cloud SQL and Identity Platform in production |
| **Retrieval and linker API** | `chromadb`, `api-service`, `frontend` | long-running containers on one Docker network; the API also on Cloud Run |
| **Training** | `linker-train`: train, evaluate, gate and promote the section linker | Vertex AI (custom job and a three-step pipeline), tracked in W&B |
| **Delivery** | GitHub Actions CI, the status page | GitHub |

The pipeline turns a docket's public record into files on disk (`./data`) and vectors in ChromaDB. Serving reads those once at startup and answers HTTP requests. Training reads the frozen linking set from GCS and writes a model that the API serves when `LINKER_MODEL_DIR` points at it. The three only meet through storage: no serving component calls a batch stage, and no batch stage calls the API.

### Oversight: what stands in for what

| Locally, in compose | Port | In production |
|---|---|---|
| `oversight`: FastAPI, the built page, and the three rules' data packed in the image | 8080 | Cloud Run service `outcome-graph` |
| `oversight-db`: Postgres 16 | 5433 | Cloud SQL for PostgreSQL |
| `oversight-auth`: Firebase Auth emulator, where any email and password works | 9099, 4000 | Identity Platform with Google sign-in |
| `oversight-watcher`: one pass a day | none | Cloud Run job |
| Claude through the Anthropic API, if `ANTHROPIC_API_KEY` is set | none | Claude on Vertex AI, or the Anthropic API, set by `LLM_BACKEND` |

The same code runs in both places. Only the environment variables in `outcome-graph/src/config.py` change.

### Oversight: solution architecture

The application, in the same three bands as the figure above: who uses it, what runs, and what persists.

```mermaid
flowchart TB
  subgraph people [People]
    V[Visitor<br/>reads the record, asks Iris]
    S[Signed-in user<br/>requests rules, follows, teams]
    AD[Admin<br/>approves requests]
    T[Team member<br/>runs process_request]
  end
  subgraph exec [Execution: Cloud Run; docker compose locally]
    OS[oversight<br/>FastAPI + the built page :8080<br/>Iris, the coach, /mcp]
    W[rule watcher<br/>Cloud Run job, daily]
    PR[process_request<br/>by hand, spend-capped]
    EX[extract → assign → build<br/>asks, verdicts, graph]
  end
  subgraph state [State]
    PG[(Postgres / Cloud SQL<br/>accounts, requests, teams,<br/>conversations, limits)]
    OUT[(outcomes/docket/<br/>graph.json, details.json,<br/>linker.json)]
    FA[Firebase Auth /<br/>Identity Platform]
    CL[Claude<br/>Vertex AI or Anthropic API]
    FR[Federal Register API]
    RG[Regulations.gov API]
  end
  V --> OS
  S --> OS
  AD --> OS
  T --> PR
  OS <--> PG
  OS <--> FA
  OS <--> CL
  OS --> OUT
  W --> FR
  W --> PG
  PR --> RG
  PR --> EX
  EX --> OUT
  EX <--> CL
```

Arrows are who calls what. The page talks only to `oversight`. `oversight` reads each rule's bundle once at startup and Postgres on every signed-in call. The watcher and `process_request` never touch the page: they write the `rules` table and the bundles, which the next request or restart picks up.

## 3. Technical architecture

| Layer | Technology | Notes |
|---|---|---|
| Application page (Oversight) | Plain JavaScript modules, Vite 8, Sigma.js and graphology for the map, three.js for the team room | one HTML file per page, built to static files and served by the same FastAPI app |
| Application API (Oversight) | Python 3.12, FastAPI, uvicorn | one router per area: `server.py`, `platform_api.py`, `asks_api.py`, `draft_api.py`, `report_api.py`, `hub.py`, `teams.py` |
| Application data (Oversight) | Postgres 16 through `psycopg` | accounts, requests, teams, conversations, daily limits. Rule data is read from files, not the database |
| Iris and the comment coach | Claude (`claude-sonnet-5-5` by default) calling the MCP tools in `mcp_server.py` | lookups and the answer reach the page as server-sent events |
| Sign-in | Firebase Auth | the browser sends an ID token and `auth.py` checks it on every call |
| Rule page frontend | React 19, Vite 8, plain JavaScript and CSS | built to static files, served by nginx 1.27. Three components (`App`, `SectionTable`, `SectionDetail`) and one API module |
| Retrieval and linker API | Python 3.12, FastAPI, uvicorn | Pydantic models validate every body. Plain `def` handlers so embedding runs in a worker thread |
| Retrieval | `rule_passages` package: BM25 (`rank_bm25`), dense (`fastembed` ONNX, `BAAI/bge-small-en-v1.5`), reciprocal-rank fusion | one copy of the code, in `rule-passages/src/`, imported by the API via a second Docker build context |
| Vector store | ChromaDB 1.5 | collection `rule_passages`. The API reads it with `HttpClient` on the VM or laptop and `PersistentClient` from a folder on Cloud Run |
| Section linker | contrastive fine-tune of bge-small, exported to ONNX | PyTorch only in `linker-train`. The API image has none |
| Batch data | Parquet (`pyarrow`, `pandas`), PDF text via `pypdf`, DOCX via `python-docx`, OCR for scans, signer names hashed with HMAC | every path in `schema.md`; raw and derived folders versioned with DVC in a GCS bucket |
| LLM batch stages | `argument-graph` (Anthropic API, `claude-fable-5-1` by default, `GRAPH_MODEL_ID`), and `extract.py` and `assign.py` in `outcome-graph` | each has a spend cap and caches every call, so a rerun only pays for what is missing |
| Containers | one Dockerfile per service, `uv` lockfiles, `docker-compose.yml` | batch stages chained with `depends_on: service_completed_successfully` |
| Cloud | Cloud Run (API), Vertex AI (training, pipeline), GCS + DVC (data), Artifact Registry (images), Cloud Monitoring (dashboard and two alerts) | `api-service/cloudrun/`, `linker-train/vertex/`, `monitoring/` |
| CI | pre-commit (Ruff, ESLint, file checks) locally; GitHub Actions: Ruff, pytest with coverage, ESLint, Vitest, a compose-based integration job, and Playwright against the Oversight stack | `.github/workflows/ci.yml` |

Design patterns the code follows:

- **One stage, one container, one `main.py`.** Every batch stage reads from `./data` and writes back to it at the paths `schema.md` fixes, and exits non-zero if an upstream file is missing. Stages are replaceable because they share only files.
- **Read once, serve many.** The API loads the whole passage index and the section counts at startup, so a request only has to search in memory and in ChromaDB. A docket without `links.parquet` serves `null` counts rather than zero.
- **Same-origin frontend.** The browser calls only `/api/...` on its own origin. nginx (or Vite's dev server) forwards that to the API, so there is no CORS and the frontend build never knows the API's address.
- **Shared code by build context, not by copy.** The API imports `rule_passages` from the other container's folder through a second Docker build context, so chunking and retrieval exist once.
- **Fakes at the edges in tests.** Unit tests stub the public APIs, use an in-memory ChromaDB and a keyword-count embedder; the integration job then uses the real ones. See `testing.md`.
- **The model finds, code checks.** A model reads EPA's response document and lists each ask with a quote. Code then checks that the quote is in the document word for word. The comment coach works the same way: advice that cites an ask it never looked up is dropped.
- **The app runs with parts missing.** Without a database the page is read-only. Without a model key Iris is off. A fresh clone needs no secrets.
- **Limits before model calls.** Each visitor has a daily number of questions, counted in Postgres. A failed call gives the question back.

## 4. Data flow

```mermaid
flowchart LR
  subgraph sources [Public sources]
    REG[Regulations.gov API<br/>comments, attachments]
    FR[Federal Register API<br/>rule text]
  end
  subgraph batch [Batch pipeline, docker compose, once per docket]
    DC[data-collector] --> DP[data-processor]
    DP --> CB[campaign-builder] --> PS[passage-stage]
    RP[rule-passages]
    PS --> AG[argument-graph]
    RI[response-index]
  end
  subgraph store [State]
    DATA[(./data<br/>raw, letters, groups,<br/>passages, links)]
    CH[(ChromaDB<br/>rule_passages)]
    GCS[(GCS bucket, DVC)]
    MODEL[(linker model<br/>ONNX)]
  end
  subgraph train [Training, Vertex AI]
    LT[linker-train<br/>train, evaluate, gate]
  end
  subgraph serve [Serving]
    API[api-service<br/>FastAPI :8000]
    FE[frontend<br/>nginx + React :3000]
  end
  subgraph app [Oversight, the application]
    EX[extract, assign, build<br/>asks, verdicts, graph]
    OS[oversight<br/>FastAPI + page :8080]
    PG[(Postgres<br/>accounts, requests, teams)]
    W[rule watcher, daily]
    LLM[Claude]
  end
  REG --> DC
  FR --> RP
  DC --> DATA
  DP --> DATA
  CB --> DATA
  PS --> DATA
  RP --> CH
  RP -. rule sections .-> PS
  DATA <--> GCS
  GCS --> LT
  LT --> MODEL
  CH --> API
  DATA -- links.parquet,<br/>passages.parquet --> API
  MODEL -. LINKER_MODEL_DIR .-> API
  API --> FE
  FE --> Browser[Analyst's browser]
  RI -- responses, rule diff --> EX
  EX -- graph.json, details.json --> OS
  DATA -- campaigns, passages --> OS
  MODEL -- linker.json --> OS
  FR --> W
  W --> PG
  PG <--> OS
  OS <--> LLM
  OS --> Browser
```

Stage by stage:

| Step | Component | Reads | Writes |
|---|---|---|---|
| Ingest | `data-collector` | Regulations.gov API, keyed, with checkpoints | `data/raw/<docket>/`: records, attachments |
| Preprocess | `data-processor` | raw records and attachments | one canonical record per letter: body text, PDF and DOCX text, OCR for scans, signer names hashed |
| Group | `campaign-builder` | letters | groups of copies of the same form letter (exact match, then shared phrases), so the passage stage reads each letter once |
| Passages | `passage-stage` | letters, groups, and the rule's section references from `rule-passages` | `data/derived/passages/<docket>/passages.parquet` and `links.parquet`: sentences cut into passages, each linked to the section it cites |
| Rule index | `rule-passages` | Federal Register API, no key | `data/raw/federal_register/` and the ChromaDB collection: ~200-word chunks that never cross a section, embedded with bge-small |
| Train | `linker-train` | the frozen linking set in GCS | a tuned encoder, promoted to `gs://.../serving/linker/` only if it beats hybrid search and the served model |
| Serve | `api-service` | ChromaDB (once), `links.parquet` and `passages.parquet` (once), the linker model (optional) | JSON over HTTP |
| Show | `frontend` | `/api/...` | the rule page |
| Agency answers | `response-index` | EPA's response-to-comments PDF, proposed and final rule text | `data/derived/responses/<docket>/`: topics, comment excerpts, paragraph changes from proposal to final |
| Asks | `outcome-graph/src/extract.py`, `assign.py`, `build.py` | the response topics and excerpts | `data/derived/outcomes/<docket>/`: each ask with EPA's verdict and quote, who backed it, and the graph |
| Linked asks | `outcome-graph/src/jobs/link_excerpts.py` | comment excerpts and the linker model | `linker.json`: the section the linker picks for each excerpt, and how sure it is |
| Watch | `outcome-graph/src/jobs/watch_rules.py` | Federal Register API, once a day | the `rules` table in Postgres, and notifications to followers |
| Application | `oversight` | all of the above, plus Postgres | the pages and `/api/*` |

Every arrow into `./data` is also an arrow to the GCS bucket through `dvc push`, and `dvc pull` is how a teammate or a CI job gets the same files back.

## 5. Sequence: a user asks Iris

```mermaid
sequenceDiagram
  actor U as User
  participant B as Browser
  participant O as oversight :8080
  participant P as Postgres
  participant C as Claude
  participant T as Rule tools (MCP, same process)

  U->>B: "Did anyone ask EPA to lower the lead action level?"
  B->>O: POST /api/ask {question, docket}, ID token if signed in
  O->>O: check the token, find the user or treat as a visitor
  O->>P: take one question from today's limit
  alt limit reached
    O-->>B: 429 with how long until it resets
  else
    O-->>B: 200, event stream opens
    loop until Claude stops asking for tools
      O->>C: question, history, tool list
      C-->>O: call search("action level")
      O-->>B: event: tool (the page shows the lookup)
      O->>T: search("action level")
      T-->>O: matching topics and asks, with ids
      O-->>B: event: visit (ids it read)
    end
    C-->>O: answer text, citing ask ids
    O-->>B: event: text
    B-->>U: the answer, with links to the asks
    O-->>B: event: done, with time and cost
    O->>P: save the conversation (signed in only)
  end
  Note over O,P: If Claude fails, the question goes back on the limit and the page gets an error event
```

The tools are the functions in `outcome-graph/src/mcp_server.py`: search the asks, read one, search comments, look up an organization, compare groups, and search the final rule text. The same tools can be attached to anyone's own Claude.

### A user requests a rule

```mermaid
sequenceDiagram
  actor U as User
  actor A as Admin
  participant O as oversight :8080
  participant F as Federal Register API
  participant P as Postgres
  participant J as process_request.py

  U->>O: POST /api/requests {docket, why}
  opt not in the catalog
    O->>F: look up the docket
    F-->>O: title, agency, dates
    O->>P: add it to the rules table
  end
  O->>P: save the request, follow the rule
  O-->>U: request, "Waiting for approval"
  A->>O: POST /api/admin/requests/{docket} {action: "approve"}
  O->>P: state: collect
  Note over J: run by hand for now, with a spend cap
  J->>J: find and download the response document, then build the rule
  J->>P: state: ready or failed, notify followers
  U->>O: GET /api/requests
  O-->>U: each stage and when it happened
```

A build costs real money (about $13 to $27 for each of the three rules so far), so approval only queues it. Someone on the team runs `process_request.py`. Each account can have three open requests.

### The rule page: an analyst opens a section

```mermaid
sequenceDiagram
  actor A as Analyst
  participant B as Browser (React)
  participant N as nginx :3000
  participant API as api-service :8000
  participant M as In-memory index
  participant C as ChromaDB

  Note over API,C: At startup, once
  API->>C: get collection rule_passages, read every chunk
  C-->>API: chunks with section_ref, heading, page
  API->>M: build sections per docket, read links.parquet and passages.parquet

  A->>B: open /?docket=EPA-HQ-OW-2022-0801
  B->>N: GET /api/rules/EPA-HQ-OW-2022-0801/sections
  N->>API: GET /rules/EPA-HQ-OW-2022-0801/sections
  API->>M: sections[docket]
  M-->>API: list in reading order, with counts
  API-->>N: 200 {docket_id, sections: [...]}
  N-->>B: 200
  B-->>A: table of sections

  A->>B: click "§ 141.84 Service line inventory and replacement"
  B->>N: GET /api/rules/EPA-HQ-OW-2022-0801/passages?section_ref=141/84&limit=50
  N->>API: GET /rules/.../passages?section_ref=141/84&limit=50
  API->>M: citing_passages(docket, "141/84")
  M-->>API: passages citing 141/84 or any subsection
  API-->>N: 200 {total, passages: [...]}
  N-->>B: 200
  B-->>A: panel: heading path, counts, passages with letter links

  A->>B: click a letter id
  B-->>A: regulations.gov opens in a new tab
```

Without `?docket=`, the browser first calls `GET /api/health` and takes the first docket listed. If the API is down, nginx returns 502 and the page shows "The API cannot be reached." instead of nginx refusing to start, because nginx resolves `api-service` per request rather than at startup.

The second flow is a letter in, sections out: `POST /link` embeds the passage with the tuned encoder, scores it against every regulatory section of that docket's rule, adds the best preamble paragraph's score and whether the letter cites the section elsewhere, and returns the top `k` with `needs_reader` set when the top two are closer than the model's margin cutoff. The rule page does not call it. Oversight's ask page shows the same model's picks, worked out ahead of time by `link_excerpts.py`.

## 6. API contract

### Oversight

Base URL `http://localhost:8080` locally. Interactive docs for every route at `/docs` (OpenAPI). Bodies and responses are JSON, except the event streams and CSV files. Errors carry a `detail`. `{key}` is a rule's short name or its docket ID, for example `LCRI` or `EPA-HQ-OW-2022-0801`. "Signed in" means `Authorization: Bearer <Firebase ID token>`; without it the call is 401.

| Method | Path | Request | Response | Other statuses |
|---|---|---|---|---|
| GET | `/api/health` | | `{ok, agent, accounts, rules}` | |
| GET | `/api/catalog` | `q`, `sort` = `relevance` or `date` | `{rules: [...], q, sort, counts: {ready, summary, requested}, source, scope}` | 400 |
| GET | `/api/catalog/federal-register` | `q` (required), `sort` | `{rules: [...], q, sort}`: rules not in the catalog yet | 400, 502 |
| GET | `/api/rule/{key}` | | `{rule, stats, documents, sections, campaigns, me}` | 404 |
| GET | `/api/rule/{key}/sections` | | `{docket, title, fr_cite, summary, sections: [...]}` | 404 |
| GET | `/api/rule/{key}/passages` | `ref` (required), `offset`, `limit` up to 50 | `{ref, total, offset, items: [{passage_id, letter_id, cites, source, text, url}]}` | 404, 422 |
| GET | `/api/rule/{key}/campaigns` | | `{docket, title, summary, campaigns: [{id, n_letters, rep, excerpt, first, last, similarity, sections}]}` | 404 |
| GET | `/api/grid/{key}` | | `{rule, changed, rows: [...], linked, sections, has_backers, has_campaigns}`: every ask as a table row | 404 |
| GET | `/api/asks/{pid}` | | one ask: the comment passage, the linker's picks, EPA's answer and page, the final text | 404 |
| GET | `/api/graph` | `docket` | the nodes the map draws | 404 |
| GET | `/api/export/{key}/asks.csv` | | CSV; also `sections.csv` and `campaigns.csv` | 404 |
| POST | `/api/ask` | `{question, docket?, conversation_id?, history?}` | event stream: `tool`, `visit`, `show`, `text`, `done`, `error` | 400, 429, 503 |
| POST | `/api/coach` | `{draft, docket?, draft_id?}` | event stream: `phase`, `tool`, `visit`, `result`, `error` | 400, 429, 503 |
| GET | `/api/requests` | signed in | `{requests: [{docket, title, state, label, history, requesters}], pipeline, labels}` | 401 |
| POST | `/api/requests` | signed in, `{docket, why?, org?}` | `{rule}` | 400 already built, 401, 404 no such rule, 409 three already open, 502 |
| GET | `/api/admin/requests` | admin | the queue, with counts | 401, 403 |
| POST | `/api/admin/requests/{docket}` | admin, `{action}` = `approve`, `reject`, `advance` or `reopen` | the updated queue | 400, 401, 403, 404 |
| GET, POST | `/api/team` | signed in, POST `{name, org?}` | the caller's team | 401 |
| POST | `/api/team/invite`, `/api/team/join` | signed in, `{email?}`, `{token}` | an invite link, or the joined team | 401 |

The pages also use routes for watchlists, saved views, drafts, notifications and organization reports. All of them are in `/docs`.

### Retrieval and linker API (`api-service`)

Base URL `http://localhost:8000` locally (`/api` from the frontend), the Cloud Run URL in production. Interactive docs at `/docs` (OpenAPI). All bodies and responses are JSON. Validation errors are 422 with FastAPI's standard detail; an unknown docket or section is 404 with a `detail` string that names what is indexed.

| Method | Path | Request | Response | Status |
|---|---|---|---|---|
| GET | `/health` | — | `{status: "ok", passages: int, dockets: [str], linker: null \| {run, commit, base_model, test_acc@1, reader_share, margin_cutoff}}` | 200 |
| GET | `/stats` | — | per-endpoint request counts, server errors and latency percentiles since the process started | 200 |
| GET | `/rules/{docket_id}/sections` | — | `{docket_id, unresolved_citations: int, sections: [{document_number, citation, section_ref, parent_ref, heading, title, depth, page, rule_passages, citing_passages, citing_letters}]}`; the last two are `null` until passage-stage has run on the docket | 200, 404 |
| GET | `/rules/{docket_id}/passages` | query `section_ref` (required; contains `/`, so not a path segment), `limit` 1–200 default 50, `offset` ≥ 0 | `{docket_id, section_ref, total, passages: [{passage_id, letter_id, index, text, n_words, section_ref}]}`; `total` and `passages` are `null` when the docket has no passage file | 200, 404, 422 |
| POST | `/retrieve` | `{text: str (1–50,000 chars), k: int 1–50 default 3, method: "bm25" \| "dense" \| "both" \| "merged" default "both", docket_id?: str}` | `{hits: [{retriever, rank, score, id, docket_id, document_number, citation, page, section_ref, heading, text}]}`; `both` returns `k` per retriever, `merged` one fused list of `k` | 200, 422 |
| POST | `/link` | `{text: str, docket_id: str, k: int 1–50 default 5}` | `{docket_id, margin, needs_reader: bool, sections: [{rank, section_ref, heading, citation, page, score, evidence: {id, text}}], model: {run, commit, base_model, test_acc@1, reader_share, margin_cutoff}}`; `evidence` is the best-matching rule chunk so a reader can check the link | 200, 404, 422, 503 when no `LINKER_MODEL_DIR` |

The README section [The API: `POST /link`](../README.md#the-api-post-link) has worked examples, and `api-service/tests/` pins every field above: `HIT_FIELDS` in `test_retrieve.py` is the contract the frontend reads.

## 7. Code organization

```
.
├── outcome-graph/         Oversight, the application
│   ├── src/               FastAPI backend, the agent, the ask extraction, jobs/ (watcher, request processing, linking)
│   ├── web/               the pages: one .html each, web/src/ for JavaScript and CSS
│   ├── tests/             backend tests (pytest)
│   ├── e2e/               browser tests (Playwright)
│   ├── demo/              the three built rules, packed for a fresh clone
│   └── Dockerfile.local   what compose builds; Dockerfile and deploy.sh are for Cloud Run
├── frontend/              React page: src/{App,SectionTable,SectionDetail}.jsx, api.js, App.test.jsx; nginx.conf; Dockerfile
├── api-service/           FastAPI: src/main.py (app, index, endpoints), src/linker.py; tests/ (+ tests/integration/); cloudrun/
├── rule-passages/         src/rule_passages/ (collect, chunking, embedding, store, bm25, retrieve, evaluate); shared with the API
├── data-collector/        ┐
├── data-processor/        │ batch stages: src/main.py each, tests/ each, one Dockerfile each
├── campaign-builder/      │
├── passage-stage/         │
├── response-index/        │
├── argument-graph/        ┘ (+ prompts/, schemas/, eval/)
├── linker-train/          src/linker/ (data, encoder, train, metrics, promote, export); vertex/ (job, pipeline, submit); configs/
├── monitoring/            Cloud Monitoring dashboard, custom metrics, two alerts
├── scripts/               one-off checks and evidence scripts
├── data/                  DVC pointers; raw/ and derived/ are gitignored and live in the bucket
├── docs/                  this file, testing.md, setup.md, decisions.md, architecture/, evidence/, wireframe.png, wireframes/
├── docker-compose.yml     every service; docker-compose.ci.yml overrides it for the integration job
├── schema.md              every file and field the pipeline reads and writes
└── .github/workflows/ci.yml
```

Frontend, backend and data science are kept apart. In Oversight, `outcome-graph/web/` is the frontend (Node, Vite) and `outcome-graph/src/` is the backend (Python). They only meet over `/api/*`. In the rest of the repository they are separate top-level folders with separate toolchains: `frontend/` is Node (`package-lock.json`, ESLint, Vitest); `api-service/` is the backend (FastAPI, `uv.lock`, pytest); the batch stages, `rule-passages` and `linker-train` are the data science, each its own `uv` project. Nothing imports across folders except the API's deliberate import of `rule_passages`, declared as a Docker build context in `docker-compose.yml` and a `pythonpath` entry in `api-service/pyproject.toml`. Each Python folder has the same shape (`Dockerfile`, `pyproject.toml`, `uv.lock`, `src/main.py`, `tests/`, `README.md`), copied from the root `pyproject.toml` template, so a new stage is a new folder and a new compose service.
