# Undersigned: Application Design

Milestone 4 · AC215, Fall 2026 · Aidan Eichman, Aadil Jamari, Livia Jonnatan, Andrew Yuan, Rishi Jain

Undersigned reads a federal rule's whole comment record and shows, for each section of the rule, who argued about it and what they asked for. This document describes the application as built: its screens, the components behind them, how data moves from the public APIs to the browser, the API the frontend calls, and how the code is laid out. Why each part is built the way it is lives in [`decisions.md`](decisions.md). Every file and field the pipeline reads and writes is in [`../schema.md`](../schema.md). How to test it is in [`testing.md`](testing.md).

## 1. User interface

### Wireframe

![Wireframe: pick a section, see who cites it, read the letter on regulations.gov](wireframe.png)

*The three screens of the rule page (MS2 wireframe, the design the app follows). The page starts from the rule's sections because one letter argues about many sections. Numbers are from the running app on the lead and copper rule.*

### The primary user flow

One flow, three screens, on the rule page served at `http://localhost:3000`:

1. **Pick a section.** The page opens on a rule (`?docket=EPA-HQ-OW-2022-0801` in the address, or the first docket the API has indexed). It lists every section of the rule in reading order, indented by depth, with its Federal Register page, the number of rule passages in it, and the number of comment passages and distinct letters that cite it. Counts show "—" while the passage stage has not run on that docket.
2. **See who cites it.** Clicking a row opens a panel: the section's full heading path, its citation linked to federalregister.gov, its counts, and then the comment passages that cite it or a subsection under it, 50 at a time, each with the letter it came from and the reference it cites.
3. **Read the letter.** Each passage links to the comment on regulations.gov, which opens in a new tab. The app does not copy or annotate the letter.

Everything on screen is a count or a quotation of public text. The app never shows a signer's name.

The screenshot of the running page is [`evidence/rule-page-section-open.png`](evidence/rule-page-section-open.png). The frontend calling the API is [`evidence/ui-calling-backend.png`](evidence/ui-calling-backend.png).

## 2. Solution architecture

![Solution architecture: people, execution, and state](architecture/solution.png)

*Three bands: who uses the system and how (process), the containers and where they run (execution), and what persists and where (state).*

Four groups of components:

| Group | Components | Runs |
|---|---|---|
| **Batch pipeline** | `data-collector` → `data-processor` → `campaign-builder` → `passage-stage`, with `rule-passages` beside them and `response-index` and `argument-graph` after | `docker compose up`, once per docket, each stage a container that exits 0 |
| **Serving** | `chromadb`, `api-service`, `frontend` | long-running containers on one Docker network; the API also on Cloud Run |
| **Training** | `linker-train`: train, evaluate, gate and promote the section linker | Vertex AI (custom job and a three-step pipeline), tracked in W&B |
| **Delivery** | GitHub Actions CI, the status page | GitHub |

The pipeline turns a docket's public record into files on disk (`./data`) and vectors in ChromaDB. Serving reads those once at startup and answers HTTP requests. Training reads the frozen linking set from GCS and writes a model that the API serves when `LINKER_MODEL_DIR` points at it. The three only meet through storage: no serving component calls a batch stage, and no batch stage calls the API.

## 3. Technical architecture

| Layer | Technology | Notes |
|---|---|---|
| Frontend | React 19, Vite 8, plain JavaScript and CSS | built to static files, served by nginx 1.27. Three components (`App`, `SectionTable`, `SectionDetail`) and one API module |
| API | Python 3.12, FastAPI, uvicorn | Pydantic models validate every body. Plain `def` handlers so embedding runs in a worker thread |
| Retrieval | `rule_passages` package: BM25 (`rank_bm25`), dense (`fastembed` ONNX, `BAAI/bge-small-en-v1.5`), reciprocal-rank fusion | one copy of the code, in `rule-passages/src/`, imported by the API via a second Docker build context |
| Vector store | ChromaDB 1.5 | collection `rule_passages`. The API reads it with `HttpClient` on the VM or laptop and `PersistentClient` from a folder on Cloud Run |
| Section linker | contrastive fine-tune of bge-small, exported to ONNX | PyTorch only in `linker-train`. The API image has none |
| Batch data | Parquet (`pyarrow`, `pandas`), PDF text via `pypdf`, DOCX via `python-docx`, OCR for scans, signer names hashed with HMAC | every path in `schema.md`; raw and derived folders versioned with DVC in a GCS bucket |
| LLM stages | Anthropic API, `claude-fable-5-1` by default (`GRAPH_MODEL_ID`) | `argument-graph` only. A budget guard and a cache in front of every call |
| Containers | one Dockerfile per service, `uv` lockfiles, `docker-compose.yml` | batch stages chained with `depends_on: service_completed_successfully` |
| Cloud | Cloud Run (API), Vertex AI (training, pipeline), GCS + DVC (data), Artifact Registry (images), Cloud Monitoring (dashboard and two alerts) | `api-service/cloudrun/`, `linker-train/vertex/`, `monitoring/` |
| CI | pre-commit (Ruff, ESLint, file checks) locally; GitHub Actions: Ruff, pytest with coverage, ESLint, Vitest, a compose-based integration job | `.github/workflows/ci.yml` |

Design patterns the code follows:

- **One stage, one container, one `main.py`.** Every batch stage reads from `./data` and writes back to it at the paths `schema.md` fixes, and exits non-zero if an upstream file is missing. Stages are replaceable because they share only files.
- **Read once, serve many.** The API loads the whole passage index and the section counts at startup, so a request only has to search in memory and in ChromaDB. A docket without `links.parquet` serves `null` counts rather than zero.
- **Same-origin frontend.** The browser calls only `/api/...` on its own origin. nginx (or Vite's dev server) forwards that to the API, so there is no CORS and the frontend build never knows the API's address.
- **Shared code by build context, not by copy.** The API imports `rule_passages` from the other container's folder through a second Docker build context, so chunking and retrieval exist once.
- **Fakes at the edges in tests.** Unit tests stub the public APIs, use an in-memory ChromaDB and a keyword-count embedder; the integration job then uses the real ones. See `testing.md`.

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

Every arrow into `./data` is also an arrow to the GCS bucket through `dvc push`, and `dvc pull` is how a teammate or a CI job gets the same files back.

## 5. Sequence: an analyst opens a section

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

The second flow is a letter in, sections out: `POST /link` embeds the passage with the tuned encoder, scores it against every regulatory section of that docket's rule, adds the best preamble paragraph's score and whether the letter cites the section elsewhere, and returns the top `k` with `needs_reader` set when the top two are closer than the model's margin cutoff. It is wired and tested but not on the rule page yet.

## 6. API contract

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
├── docs/                  this file, testing.md, setup.md, decisions.md, architecture/, evidence/, wireframe.png
├── docker-compose.yml     every service; docker-compose.ci.yml overrides it for the integration job
├── schema.md              every file and field the pipeline reads and writes
└── .github/workflows/ci.yml
```

Frontend, backend and data science are separate top-level folders with separate toolchains: `frontend/` is Node (`package-lock.json`, ESLint, Vitest); `api-service/` is the backend (FastAPI, `uv.lock`, pytest); the batch stages, `rule-passages` and `linker-train` are the data science, each its own `uv` project. Nothing imports across folders except the API's deliberate import of `rule_passages`, declared as a Docker build context in `docker-compose.yml` and a `pythonpath` entry in `api-service/pyproject.toml`. Each Python folder has the same shape (`Dockerfile`, `pyproject.toml`, `uv.lock`, `src/main.py`, `tests/`, `README.md`), copied from the root `pyproject.toml` template, so a new stage is a new folder and a new compose service.
