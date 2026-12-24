# Undersigned: Who Argued About Which Part of a Federal Rule

AC215 · Aidan Eichman, Aadil Jamari, Livia Jonnatan, Andrew Yuan, Rishi Jain

When a federal agency proposes a rule, anyone can send a comment, and some rules get hundreds of thousands. The agency has to answer every significant argument, but no one outside it can see who argued about which part of the rule. Undersigned reads a rule's whole comment record, sets aside copies of the same form letter, cuts the letters into passages and links each passage to the section of the rule it argues about. An analyst opens a section and sees who commented on it and what they asked for. It never labels a comment or a person as fake.

The project started as campaign detection in MS1. Testing that plan on full dockets moved the hard part from grouping to linking: see [Changes since Milestone 1](#changes-since-milestone-1).

MS2 docket: EPA-HQ-OW-2022-0801 (Lead and Copper Rule Improvements, 88 FR 84878). Development docket from MS1: EPA-HQ-OW-2018-0149 (2019 "waters of the United States" rule, 518,473 comments). Transfer docket: EPA-HQ-OAR-2017-0355 (Clean Power Plan repeal).

**Oversight**, the application, is live at <https://k8s.undersigned.me>, on the GKE cluster.

**Video** (5:56, the problem, the app, the architecture and a live demo): <https://www.youtube.com/watch?v=wlJiD5MKYRo>

| Section | For |
|---|---|
| [Quick start](#quick-start) | Run Oversight locally in one command, no keys |
| [Prerequisites](#prerequisites) and [Setup](#setup) | Tools, keys, and the full data path |
| [Usage](#usage) | The application, the API, the pipeline, with examples |
| [Deployment](#deployment) | GKE with Pulumi, the scaling demonstration, CI/CD on merge to `main`, the rule intake job, the API on Cloud Run, monitoring |
| [Machine learning workflow](#machine-learning-workflow) | Training on Vertex AI, the pipeline and its gate, the zero-shot baseline |
| [Testing](#testing) | Unit, integration and browser tests; coverage; what lacks tests |
| [Known issues and limitations](#known-issues-and-limitations) | What does not work yet |
| [Architecture](#architecture), [Repository layout](#repository-layout), [Containers](#containers) | Diagrams, where things live, each container in detail |
| [History by milestone](#history-by-milestone) | MS1 to MS4 as submitted, with evidence |

## Quick start

**Oversight** is the app people use. Search federal rules, open one, and see what commenters asked for, how the agency answered each ask in its own words, and what changed in the final rule. Iris answers questions about the record and cites the asks it used.

![Oversight: one rule's overview page](docs/evidence/oversight/rule-overview.png)

Run it with Docker, no keys needed:

```bash
git clone https://github.com/aidaneichman/AC215_Undersigned.git
cd AC215_Undersigned
touch .env
docker compose up -d --build oversight-db oversight-auth oversight
```

Open http://localhost:8080. The three finished rules come with the repository. Sign in with the Google button. It opens the local Auth emulator, a stand-in for Google: add an account with any name and email, then sign in. Sign in as admin@example.com to open the request queue at /admin. Iris and the comment coach need `ANTHROPIC_API_KEY` in `.env`, and everything else works without it. Stop it with `docker compose down`.

| Read this | For |
|---|---|
| [`docs/design.md`](docs/design.md) | Wireframes, user flows, architecture, data flow, sequence diagrams, the API and the code layout |
| [`docs/testing.md`](docs/testing.md) | What is tested, coverage, and how to run every test |
| [`outcome-graph/README.md`](outcome-graph/README.md) | Oversight in detail: pages, the coach, adding a rule, costs and accuracy |
| [`docs/evidence/oversight/`](docs/evidence/oversight/README.md) | Screenshots of the app and the API calls behind them |

The whole pipeline plus both web pages also starts with one command, `docker compose up --build`, after the [setup](#setup) below.

## Prerequisites

- Docker and Docker Compose
- [uv](https://docs.astral.sh/uv/) (for local development outside containers)
- A `data.gov` API key, free at https://api.data.gov/signup/ (covers both Regulations.gov and FCC ECFS, 1,000 requests/hour per key)
- For the team data path only (`dvc pull`): access to the `ac215-undersigned` GCP project and its service-account key. The demo needs no GCP account or key

## Setup

The demo needs Docker and one free API key, nothing else:

1. Clone the repo:

   ```bash
   git clone https://github.com/aidaneichman/AC215_Undersigned.git
   cd AC215_Undersigned
   ```

2. Create your environment file and fill in the keys:

   ```bash
   cp .env.example .env
   ```

   Paste your data.gov key on `API_DATA_GOV_KEY`.

`.env.example` defaults to the 40-record demo sample, so the whole chain takes about a minute on a laptop once the images are built, and about 16 minutes on a small VM including the build. Full instructions, the team path with the versioned data (`dvc pull`), every `.env` setting and a troubleshooting list are in [`docs/setup.md`](docs/setup.md).

## Usage

### Oversight, the application

Open the site, search for a rule by name or docket ID, and open it. The overview page lists what commenters asked for, grouped by topic, with the agency's answer to each ask in its own words and what changed between the proposed and the final rule. Inspect opens the passages behind an ask. The Sections tab lists the rule's sections with the passages that cite each one and, beside them, the passages the linker linked to it, each with its score. Iris, the assistant, answers questions about the record and cites the asks it used. Everything above is public and needs no sign-in.

A commenter can find their own comment at `/my-comment`: search by comment ID, name or organization and see every place the agency's response document addresses it, and whether the ask was adopted. A rule's *Raised* page (`/rule/<id>/raised`) shows what was raised and how EPA answered, for anyone.

Signed-in users can request a rule that is not built yet, follow rules, and work in teams. A team gets the comment analysis (`/rule/<id>/analysis`: sections, themes, organizations, commenter types and issues, with a coverage meter), and the response workspace: issues assigned by section with status and deadline, a queue ranked by independent backers, and for each issue the checked quotes, every comment ID, precedent from other rules and an autosaving draft, downloadable as a Word file. Beside the editor, the Copilot: the evidence for the issue, four response options (adopt, partly adopt, decline, clarify) with the evidence for each, a streamed draft that goes into the editor only on a click, and checks on comment IDs, quotes and CFR sections before a response is marked final. Every page, the comment coach, and how a rule is added are in [`outcome-graph/README.md`](outcome-graph/README.md); the workspace API in [`docs/response-workspace.md`](docs/response-workspace.md), the analysis bundle in [`docs/analysis-bundle.md`](docs/analysis-bundle.md), and the model's links in [`docs/model-links.md`](docs/model-links.md).

### The API: `POST /link`

```bash
curl -s -X POST localhost:8000/link -H 'Content-Type: application/json' -d '{
  "text": "Requiring systems to replace every lead service line within ten years is not feasible for small utilities with limited staff.",
  "docket_id": "EPA-HQ-OW-2022-0801", "k": 3}'
```

| Field | Meaning |
|---|---|
| `text` (required) | One comment passage. HTML is cleaned as in `/retrieve`; the first 300 words are read, as in training |
| `docket_id` (required) | The rule to link against. A docket with no regulatory sections indexed is a 404 naming the ones that have them |
| `k` | Sections to return, default 5 |

The response ranks the rule's regulatory sections (`section_ref` such as `PART 141/§ 141.84`, with `heading`, `citation`, `page`, `score`) and gives each one's best-matching rule text as `evidence`, so a reader can check the link. `margin` is the gap between the first two scores; `needs_reader` is true when it is under the cutoff stored with the model, the least sure 20% of the test set, Flagging is built; sending the flagged passages to a reader model is planned for a later milestone, not built. `primary` is the first section, and `also_about` lists the others scored within `model.also_margin` (0.03) of it ([how it was chosen and how well it does](docs/evidence/linker-train/multi-label/README.md)). `model` names the run, commit and test accuracy being served. Without a model (`LINKER_MODEL_DIR` unset) `/link` answers 503, and `/health` reports `"linker": null`.

The example above against Cloud Run on `in-pre`, trimmed: evidence text is cut short and the third section left out ([screenshot](docs/evidence/cloud-run/link-curl.png)).

```json
{
  "docket_id": "EPA-HQ-OW-2022-0801",
  "margin": 0.0221,
  "needs_reader": true,
  "sections": [
    {
      "rank": 1,
      "section_ref": "PART 141/§ 141.84",
      "heading": "PART 141--NATIONAL PRIMARY DRINKING WATER REGULATIONS > Sec. 141.84 Service line inventory and replacement requirements.",
      "citation": "88 FR 84878",
      "page": 85065,
      "score": 0.567,
      "evidence": {"id": "2023-26148:0921", "text": "Subject to the State determination in paragraph (d)(5)(iv) of this section, a water system may defer service line replacement ..."}
    },
    {
      "rank": 2,
      "section_ref": "PART 141/§ 141.81",
      "heading": "PART 141--NATIONAL PRIMARY DRINKING WATER REGULATIONS > Sec. 141.81 Applicability of corrosion control treatment steps to small, medium, and large water systems.",
      "citation": "88 FR 84878",
      "page": 85058,
      "score": 0.5449,
      "evidence": {"id": "2023-26148:0865", "text": "(B) A large water system without corrosion control treatment completes the service line replacement requirements ..."}
    }
  ],
  "model": {"run": "in-pre", "commit": "ec9e6dc", "base_model": "BAAI/bge-small-en-v1.5",
            "test_acc@1": [0.6551, 0.6075, 0.7022], "reader_share": 0.2, "margin_cutoff": 0.0265}
}
```

Checked end to end: the 80 lead and copper test passages sent to the running API score 57.5% top-1 and 87.5% top-5 (55.0% and 88.8% in evaluation, which used slightly different rule windows), flag 21% for the reader, at 20 ms median and 35 ms at the 90th percentile on a laptop (`scripts/link_check.py`, [evidence](docs/evidence/linker-train/link-check-local.json)). Tests: `api-service/tests/test_link.py` (8 tests, fake embedder, offline).

### Running the pipeline

One command builds every container, runs the batch stages in order and starts the serving stack:

```bash
docker compose up --build
```

Stage order is enforced in `docker-compose.yml` with `depends_on` conditions: `data-collector` → `data-processor` → `campaign-builder` → `passage-stage`, with `rule-passages` (which needs ChromaDB) in parallel and finished before `passage-stage` starts; `api-service` starts once both chains have completed, then `frontend`. A batch stage that exits non-zero stops everything behind it.

**A first run uses the fixed 40-record sample.** `.env.example` sets `DOCKET_IDS=EPA-HQ-OW-2022-0801` (Lead and Copper Rule Improvements) and `RECORD_IDS_FILE=/app/samples/ms2_ids.txt`, so the collector fetches exactly those 40 records and their attachments in about 40 API calls, and `rule-passages` indexes the proposal that docket's comments answered (88 FR 84878). The whole chain takes about a minute on a laptop once the images are built, and about 16 minutes on a small VM including the build. The sample is described in [`data-collector/samples/`](data-collector/samples/README.md).

To pull more, empty `RECORD_IDS_FILE`. Then `MAX_RECORDS=50` takes the first 50 records of the docket, and an empty `MAX_RECORDS` takes all of it. A whole docket can take hours: the development docket (EPA-HQ-OW-2018-0149) needs about 11 on one key. Use `SHARD` (for example `2/5`) to split a full pull across containers with their own keys. Anything already on disk is skipped, so reruns are quick, and a capped run does not stop a later uncapped one from finishing the index. A key that another job is using is rested for an hour by the collector, so give the pipeline its own key.

Once up:

- Oversight, the application and the rule page: http://localhost:8080
- Old rule page (MS2, kept for the API check): http://localhost:3000
- API: http://localhost:8000 (`GET /health` returns `"status": "ok"` and how many rule passages it loaded; interactive docs at `/docs`)
- ChromaDB: http://localhost:9000

Stop everything with `docker compose down`.

To run a single stage, e.g. while developing it:

```bash
docker compose run --rm data-processor
```

The stages above do not read the DOCKET dataset. Only an Oversight build does, and only when `DOCKET_DIR` is set: see [the rule intake job](#the-rule-intake-job).

Each container mounts its own `src/` and the shared `data/` directory, so code edits take effect without a rebuild.

### Data versions

Raw data lives in `data/raw/`, tracked with DVC and stored in `gs://ac215-undersigned-data/dvc`. `dvc pull` restores exactly the version that the `.dvc` pointers in a commit name. Derived files are rebuilt by the pipeline, not stored. Each stage writes a summary that records the version of what it read, so any output traces back to a raw snapshot.

| Container        | Reads                              | Writes                               | Data version |
| ---------------- | ---------------------------------- | ------------------------------------ | ------------ |
| data-collector   | Regulations.gov / ECFS APIs        | `data/raw/<docket>/`                 | `data/raw/EPA-HQ-OW-2018-0149.dvc`; 11,444 details, 4,009 attachment files, 1 failed (403 on a .jpg) |
| | | | `data/raw/EPA-HQ-OAR-2017-0355.dvc` (26,206 details, 9,699 attachment files, 0 failed) |
| | | | `data/raw/EPA-HQ-OW-2022-0801.dvc` (1,589 details, 482 attachment files, 0 failed, plus EPA's response-to-comments PDF in `rtc/`) |
| data-processor   | `data/raw/<docket>/`               | `data/derived/letters/<docket>/`     | `processing_report.json` records the sha256 of the raw `.dvc` pointer it read, of the tokenizer, and of the plan |
| campaign-builder | `data/derived/letters/<docket>/`   | `data/derived/campaigns/<docket>/`   | `summary.json` records the sha256 of the letters file it grouped |
| response-index   | `data/raw/<docket>/rtc/rtc.pdf`, `data/derived/letters/<docket>/` | `data/derived/responses/<docket>/` | `summary.json` records the sha256 of the PDF and of the letters file |
| passage-stage    | `data/derived/letters/`, `data/derived/campaigns/`, rule text | `data/derived/passages/<docket>/` | `summary.json` records the sha256 of the letters file and the rule documents it linked against |
| rule-passages    | `data/raw/federal_register/<docket>/` | ChromaDB collection `rule_passages` | `data/raw/federal_register.dvc`. Chunk ids are `<document_number>:<index>` and each chunk carries a hash of its text, so a rerun re-embeds only what changed |

The hand-check labels (30 passages, two readers) are in `docs/hand-check/` (#71). Both readers have confirmed 29; P132 has no agreed label (#85).

## Deployment

Oversight runs on a GKE Autopilot cluster, deployed by GitHub Actions on every merge to `main`, and is served at <https://k8s.undersigned.me>. The API that serves the linker runs on Cloud Run, private behind IAM, and inside the cluster. A Cloud Run job turns approved rule requests into built maps, and a second one sends the daily digest.

### Kubernetes (GKE)

Pulumi creates the cluster and everything on it: the program is `infra/gke.py`, the resources it makes are listed in [`docs/k8s.md`](docs/k8s.md). In short: an Autopilot cluster `undersigned-dev` in `us-central1`, a namespace `oversight` with Oversight's Deployment, a Service, and an Ingress on a reserved IP with a Google-managed certificate for `k8s.undersigned.me` (http:// redirects to https://). Each pod runs the app next to the Cloud SQL Auth Proxy as a sidecar; the database URL and the model key are mounted from Secret Manager and never stored in Kubernetes or in Pulumi's state. The pods act as the Google service account `oversight-gke` through Workload Identity, which can reach Cloud SQL and read those two secrets and nothing else. The cluster also runs `api-service` from its Cloud Run image, with ChromaDB and the rule index inside it. Both images are pinned by digest in the stack's config (`oversightImage`, `apiImage`). Pulumi's state is in `gs://ac215-undersigned-pulumi`.

To create or change it by hand (needs the Pulumi CLI, `uv`, and `gcloud` with the `gke-gcloud-auth-plugin`):

    cd infra && uv sync
    pulumi login gs://ac215-undersigned-pulumi
    pulumi stack select dev
    pulumi preview
    pulumi up

To look at it:

    gcloud container clusters get-credentials undersigned-dev --region us-central1 --project ac215-undersigned
    kubectl -n oversight get deploy,pods,svc,ingress
    kubectl -n oversight logs deploy/oversight -c oversight

### Scaling

Oversight's pods are stateless (state is in Cloud SQL), so copies can be added and removed freely. An autoscaler on the app container's CPU (target 60%) keeps between 2 and 6 pods. By hand, with `kubectl -n oversight get hpa oversight --watch` in a second terminal:

    kubectl -n oversight scale deploy/oversight --replicas 3
    kubectl -n oversight rollout status deploy/oversight
    kubectl -n oversight get pods
    kubectl -n oversight scale deploy/oversight --replicas 2      # or wait: the autoscaler does it

On December 12 the third pod was ready in under 20 seconds, and the autoscaler went back to 2 about two and a half minutes later.

Under load, `infra/loadtest/run.sh` sends read-only requests from 80 simulated users for five minutes and stops if the live site slows down or fails. The run of 12 December 2026 (`infra/loadtest/results/20261212-1114/`): 21,175 requests, 0 failures, 70.6 per second; median 63 ms, 95th percentile 190 ms; 2 pods at rest, 4 wanted 35 seconds after the load began and ready after 70, back to 2 about two and a half minutes after it ended; undersigned.me answered all 58 of its checks, slowest 378 ms. The plot of pods, CPU and latency is [`scaling.png`](infra/loadtest/results/20261212-1114/scaling.png); the full table and the scaling events are in [`docs/k8s.md`](docs/k8s.md#scaling-demonstration).

### CI/CD: deploy on merge to `main`

`.github/workflows/ci.yml` runs on every push and pull request: lint and unit tests with coverage for every container, the React frontend's tests, Oversight's browser tests, and the integration tests against the compose stack ([`docs/testing.md`](docs/testing.md)).

`.github/workflows/deploy.yml` runs after `ci` succeeds on `main`. It builds Oversight's page, builds a new image from the one now serving (`outcome-graph/Dockerfile.update`: the serving image plus this commit's `src/` and `web/dist`), pushes it to Artifact Registry tagged with the commit, and runs `pulumi up` with that image as the stack's `oversightImage`, so Pulumi stays the owner of the Deployment. It then waits for the rollout and moves the `live` tag to the new image. The runner authenticates with Workload Identity Federation as `github-deploy`, which can push images, read the project and write Pulumi's state; there is no key file in the repository or its secrets.

`.github/workflows/retrain.yml` retrains the linker when the linking set's DVC pointers or linker-train's training code change, on GitHub's `ubuntu-24.04` with Workload Identity Federation, like deploy.yml ([The pipeline](#the-pipeline)).

New rule data needs a full image build, because the built rules are not in the repository: `infra/scripts/build-oversight.sh` copies them from the bucket and builds with Cloud Build, then `pulumi config set undersigned:oversightImage <digest>`, `pulumi up`, and the `live` tag is moved to it. The next merge builds from that image. The API's image on the cluster is updated the same way (`apiImage`), by hand.

### The rule intake job

An approved rule request becomes a built map in the cloud, with no laptop and no personal model login. `intake-job/` is one image with every step. The Cloud Run Job `oversight-build` runs hourly, reads the rule's folders from the bucket and writes back after every step, and builds with no database connection. An admin approves a request, the job finds and downloads the response document at the next run, and building (which costs money) waits for a second approval. A finished map is marked built, and the site announces it once it serves the page. In the cloud the job uses Gemini on Vertex AI. On a laptop, Opus. It fetches only the comments the response document cites, and names the organizations that sent them. People are never named. A second job on the same image, `oversight-digest`, tells the followers of a rule that is open for comment about yesterday's new letters, campaigns and issues, daily at 08:00 ET. Setup, in blocks for a project Owner, is in [`docs/intake-setup.md`](docs/intake-setup.md). The first cloud build and the schedule's first run are in [`docs/evidence/intake-job/`](docs/evidence/intake-job/).

**Cited comments from DOCKET (optional, off).** With `DOCKET_DIR` set, a build takes the cited comments from the [DOCKET dataset](docs/docket-evaluation.md#in-the-product) first and asks Regulations.gov only for those it lacks or has poor text for. Without it, the job collects every one, as before. It is not set in the cloud: that waits for the bucket ([`docs/intake-setup.md`](docs/intake-setup.md#10-cited-comments-from-docket-optional-not-set-up)).

### Cloud Run

- `undersigned-api` (`api-service`, the linker), deployed by `api-service/cloudrun/deploy.sh` with the promoted model, the rule index and passage data inside the image. Private: callers need an identity token from an account with `roles/run.invoker`. The teaching staff account has it. See [The API on Cloud Run: deployment and monitoring](#the-api-on-cloud-run-deployment-and-monitoring) for the calls.
- `oversight-watcher`, a Cloud Run job on Cloud Scheduler, daily at 07:00 UTC, which pulls new Federal Register rules for the landing page.
- `outcome-graph`, the Cloud Run service that hosted Oversight through Milestone 4 (deployed by `outcome-graph/deploy.sh`), kept as the fallback.

### The API on Cloud Run: deployment and monitoring

`api-service/cloudrun/deploy.sh` builds the API image in Cloud Build with the rule index, the promoted linker, and passage-stage's parquet inside it (from `gs://ac215-undersigned-data/serving/`), so Cloud Run needs no ChromaDB server, and deploys it as `undersigned-api` (2 CPU, 4 GiB, scales to zero, at most 2 instances). The service is private: callers need an identity token from an account with the `run.invoker` role.

Deploy, or redeploy after a new model is promoted (from the repo root, `gcloud` logged in):

```bash
api-service/cloudrun/deploy.sh                                              # what the bucket holds
(cd linker-train && uv run python src/main.py export --run out/in-pre --out out/in-pre/onnx)
MODEL=linker-train/out/in-pre/onnx INDEX=data/derived/chroma-lcr \
  PASSAGES=data/derived/passages api-service/cloudrun/deploy.sh              # push local copies first
```

Call it:

```bash
URL=$(gcloud run services describe undersigned-api --project ac215-undersigned --region us-central1 --format 'value(status.url)')
TOKEN=$(gcloud auth print-identity-token)
curl -s -H "Authorization: Bearer $TOKEN" "$URL/health"
curl -s -X POST "$URL/link" -H "Authorization: Bearer $TOKEN" -H 'Content-Type: application/json' -d '{
  "text": "Requiring systems to replace every lead service line within ten years is not feasible for small utilities with limited staff.",
  "docket_id": "EPA-HQ-OW-2022-0801", "k": 3}'
```

#### Staff access

The teaching staff account `ac215harvard@gmail.com` has `roles/run.invoker` on `undersigned-api`. Log in with that account and the call above works as written:

```bash
gcloud auth login ac215harvard@gmail.com
curl -s -H "Authorization: Bearer $(gcloud auth print-identity-token)" https://undersigned-api-658318685216.us-central1.run.app/health
```

The service scales to zero, so the first call after a quiet spell can take up to 90 seconds while it loads the models. Later calls answer in under 100 ms.

Every request is logged as one JSON line (`route`, `status`, `latency_ms`, `severity`), never its body, so Cloud Logging can filter and chart by field:

```bash
gcloud logging read --project ac215-undersigned 'resource.type="cloud_run_revision" AND resource.labels.service_name="undersigned-api" AND jsonPayload.route="/link"' --limit 20
# errors only
gcloud logging read --project ac215-undersigned 'resource.type="cloud_run_revision" AND resource.labels.service_name="undersigned-api" AND severity>=ERROR' --limit 20
```

`GET /stats` gives each route's request count, server errors and p50, p90 and p99 latency for the instance. It is per instance and resets when the service scales to zero, so Cloud Logging is the durable record.

Cloud Logging for the service, filtered on `jsonPayload.route`, with one `/link` request opened to show the fields:

![Cloud Logging: undersigned-api requests as JSON lines with route, status, method and latency_ms](docs/evidence/cloud-run/cloud-logging.png)

**Deployed** at `https://undersigned-api-658318685216.us-central1.run.app` (private; 403 without a token). The first deploy ran out of memory at 2 GiB while loading the second model (2,323 MiB used), so it has 4 GiB. Evidence in [`docs/evidence/cloud-run/`](docs/evidence/cloud-run/):

![Terminal: GET /health without and with a token, then POST /link against the Cloud Run service](docs/evidence/cloud-run/link-curl.png)

*11 Nov, against Cloud Run serving `in-pre` (commit `ec9e6dc`), evidence text cut to 60 characters. Without a token the service answers 403. § 141.84 comes first at 0.567 and § 141.81 second at 0.5449. The margin, 0.0221, is under the stored cutoff of 0.0265, so `needs_reader` is true.*

- [`link-curl.txt`](docs/evidence/cloud-run/link-curl.txt): the same call on 28 Oct, against the previous model `in` (commit `ffa2ae3`). It ranks § 141.84 (service line inventory and replacement) first and § 141.81 (treatment steps by system size) a hair behind, 0.5264 against 0.5263, and sets `needs_reader`: the passage argues about both. The screenshot above is the current model.
- [`link-check.json`](docs/evidence/cloud-run/link-check.json): the 80 lead and copper test passages against Cloud Run, 57.5% top-1 and 87.5% top-5, the same as the local run, 166 ms median and 294 ms at the 90th percentile from a laptop on home wifi.
- [`link-check-in-pre.json`](docs/evidence/cloud-run/link-check-in-pre.json): the same 80 passages after `in-pre` was promoted and redeployed on 29 Oct (revision `undersigned-api-00003-jc5`): 57.5% top-1, 88.8% top-5, 26% flagged for the reader, 172 ms median.
- [`sections-counts.png`](docs/evidence/cloud-run/sections-counts.png): `GET /rules/EPA-HQ-OW-2022-0801/sections` after #91 (revision `undersigned-api-00004-lm7`). `PART 141` has 156 citing passages from 5 letters, not null.

#### Alerts and dashboard

[`monitoring/`](monitoring/) builds alerts and a dashboard as code, from the same JSON log lines and from Cloud Run's own request count:

| What | File | Rule |
|---|---|---|
| Log-based metrics | `monitoring/metrics/` | Requests the app served, counted per route; `latency_ms` of answered requests (4xx rejections left out) as a distribution per route |
| Alert: server errors | `monitoring/alerts/server-errors.yaml` | Any 5xx in 5 minutes. It reads Cloud Run's request count, not the app's log, so it also catches crashes, timeouts and 503s that never reach the app. At our traffic one error is already a large share, so it counts errors instead of taking a rate |
| Alert: `/link` latency | `monitoring/alerts/link-latency.yaml` | p95 over 1 s across 10 minutes. A typical answer takes under 0.2 s. At our traffic the p95 of 10 minutes is close to the slowest request, so in practice one answer over 1 s fires it |
| Dashboard `undersigned-api` | `monitoring/dashboard.json` | Requests per minute by route; 5xx as a share of all responses, from Cloud Run; p95 latency by route; average instances. Rates and averages are taken over each point, so the charts stay true when zoomed out |

Latency is timed inside the app, so a cold start is not in the latency chart and does not trigger the alert. [`scripts/latency_check.sh`](scripts/latency_check.sh) measures what a caller waits instead. From a laptop on 12 Nov, network included ([output](docs/evidence/cloud-run/latency-check.txt)):

| Warm | p50 | p95 | Requests |
|---|---|---|---|
| `GET /health` | 120 ms | 147 ms | 50, all 200 |
| `POST /link` | 156 ms | 205 ms | 50, all 200 |

Cold: the first request after the service had scaled to zero took 112 s. Cloud Run's request log has 5 cold starts in the last 30 days, 90 to 112 s each, mostly spent loading the models. Requests after that are warm.

Alerts email the team. Set it all up, or apply an edited file, with gcloud logged in and its alpha and beta components installed:

```bash
ALERT_EMAILS="you@example.com,teammate@example.com" monitoring/setup.sh
```

The addresses stay out of the repo. `setup.sh` prints the links to the dashboard and the alert policies in the Cloud Console. What this does not catch is a wrong answer: a wrong section comes back as a 200 like a right one, and the only signal for those is the model's own `needs_reader` flag.

![Cloud Monitoring: the undersigned-api dashboard with requests, error rate, p95 latency and instances](docs/evidence/cloud-run/monitoring-dashboard.png)

The dashboard during a 21-minute load test from a laptop on 12 Nov: about 2,800 requests, 1 to 8 at a time, all returning 200.

To check that the emails arrive, a one-off test alert was fired on purpose the same day, by a request to `/health?alert_test=1`, and then deleted. The email the team received:

![Google Cloud alert email for the test alert on undersigned-api](docs/evidence/cloud-run/monitoring-alert-email.png)

## Machine learning workflow

The linker is trained on Vertex AI, tracked in W&B, and promoted only through a gate: a run is served only if it beats hybrid search on the frozen test set and is no worse than the model already served. How to reproduce training, the pipeline, and the gate follow.

Is a fine-tuned linker needed at all? A zero-shot run of Claude Opus on the same test set (490 passages, 145 comments), and Opus as a reranker over the linker's top 10 (`linker-train/src/linker/zeroshot.py`, results in [`docs/evidence/linker-train/zero-shot/`](docs/evidence/linker-train/zero-shot/)):

| | Top-1 | Top-5 | Cost per 1,000 passages |
|---|---|---|---|
| Fine-tuned linker | 65.5% | 90.2% | $0 |
| Opus zero-shot | 75.9% (71.4 to 80.0) | 95.9% | $5.36 |
| Opus rerank of the linker's top 10 | 76.1% | | $5.61 |

Opus is 10.4 points better at top-1 (interval +6.1 to +14.8). The linker's case is cost and no external call: it runs inside the API with no model fee, which is what a comment record of several hundred thousand passages needs.

### Reproduce training

The frozen linking set is in DVC. Pulling it needs access to the bucket ([setup, section 2](docs/setup.md#2-the-full-data-team-members)). From the repo root:

```bash
uv run dvc pull data/linking.dvc data/linking-extra.dvc
cd linker-train
uv sync
uv run wandb login --host https://api.forge.coreweave.com           # once
uv run python src/main.py baseline                                  # untuned encoder, 44.7% top-1
uv run python src/main.py train --mode in --out out/in              # `in`, about 45 min on an M2 Pro
uv run python src/main.py train --mode in --set preamble_queries=true --combine --out out/in-pre
                                                                    # `in-pre`, the served recipe, plus out/in-pre+ctx
uv run python src/main.py train --mode lodo --out out/lodo          # one model per held-out docket
uv run python src/main.py report --runs out/in out/in-pre out/in-pre+ctx --out out/report   # the tables above
```

The baseline's 44.7% is a fresh run with this repo's scorer. The table's 43.5% is the untuned model's saved 11 Oct answers, scored with the other saved methods.

Settings are in `configs/bge-small.yaml`; any can be overridden with `--set key=value`. Runs are tracked in the W&B project `undersigned-linker` (loss, learning rate, validation accuracy per epoch, and a table of test predictions), and each run folder has its config, history, metrics and every prediction. The W&B project lives on the team's CoreWeave Forge host, so seeing it needs an invite; the screenshot below is the evidence.

**On Vertex AI:** `vertex/submit.sh in` builds the image in Cloud Build (`vertex/build.sh`, tagged with the commit) and starts a custom job from `vertex/job.yaml` (one n1-standard-8 with one T4, stopped after 10 hours by default, `TIMEOUT_HOURS`). The job reads `gs://ac215-undersigned-data/linking` and writes `gs://ac215-undersigned-data/linker-runs/<run>/`. The project's T4 quota is 0 until Google grants the request, so `GPU=none vertex/submit.sh in` runs on a CPU machine (`MACHINE`, default e2-standard-16; n1-highcpu-16 had no capacity in us-central1 on 28 Oct). `vertex/submit.sh in --set preamble_queries=true --combine` trains `in-pre`. Multi-GPU training is not used: the model is small and the GPU quota is 0.

![W&B run in-pre-us-east1-1029-1444: step, epoch, learning rate, loss, validation accuracy and the test predictions table](docs/evidence/linker-train/wandb-run.png)

*The W&B run `in-pre-us-east1-1029-1444`: the Vertex AI training job (us-east1, n2-standard-16, job `6979369066280517632`) that produced `in-pre`, the model now served. Learning rate and loss per step, validation top-1, top-5 and MRR per epoch, and the table of all 490 test predictions.*

`linker-train/hill/` sets the trainer up as an Autolab task: an agent tunes the training code against the same scoring the API serves, and its workspace never holds the held-out letters (`hill/build.py`). Its run records live in the Autolab project, not in this repo.

### The pipeline

`vertex/run_pipeline.sh` starts a Vertex AI pipeline (`vertex/pipeline.py`) with three steps, each the linker-train image:

1. **train** on every docket's training comments, tracked in W&B.
2. **evaluate**: the report above, against every saved method.
3. **gate and promote**: export to `gs://ac215-undersigned-data/serving/linker/` only if the run beats hybrid search (lower end of the paired difference above zero) and is no worse than the served model. A rejected run writes `promotion.json` saying why. Checked on `in-v1`: it beats hybrid search by 11.6 (6.8 to 16.2) but scores 64.3% against 64.9% served, so it is not promoted.

**First run, 28 to 29 Oct** (`undersigned-linker-20261028234305`, W&B run `zyqws7hu`, named `linker-1028-2343`, [evidence](docs/evidence/linker-train/vertex/)). All three steps succeeded in 4 hours 36 minutes (train 4 h 27 min, evaluate 4 min, gate 5 min) on 16 CPUs and 60 GB with no GPU, the limits in `vertex/pipeline.py`, 52 to 71 minutes an epoch against about 10 on the M2 Pro. The served model, `in-pre`, was not trained by the pipeline: it was its own Vertex AI custom job in us-east1, and it is the run in the screenshot above.

![Vertex AI Pipelines: run undersigned-linker-20261028234305, train, evaluate, and gate and promote all succeeded](docs/evidence/linker-train/vertex/pipeline-graph.png)

*The run in the Vertex AI console: 3 of 3 steps completed, with the gate step selected.*

| | Laptop (MPS) | Vertex AI (CPU) |
|---|---|---|
| Validation top-1, epochs 0 to 4 | 48.8, 71.6, 72.9, 74.3, 74.3 | 48.8, 71.6, 72.9, 74.3, 74.3 |
| Test top-1 | 64.9% (59.5 to 70.2) | 64.9% (59.5 to 70.2) |
| Test passages given the same rank | | 490 of 490 |

The two runs agree on every test passage, so the seed and the data version reproduce the model on different hardware.

The gate rejected it, wrongly. The run gets 318 of 490 right, 0.64898, and the served model's `linker.json` stores the same score rounded to 0.649, so "at least as good" failed on rounding. The check now compares at the stored precision (`no_worse` in `src/linker/promote.py`, with tests), and the same decision rerun on this run promotes it. The run ranks every test passage the same as `in`, which was then served, so the API did not change. `in-pre` (65.5%, stored as 0.6551) replaced `in` on 29 Oct after passing the same gate (`docs/evidence/linker-train/in-pre/promotion.json`).

The pipeline's train step now trains the served recipe, `in-pre` with `preamble_queries` (#142). Its run `linker-1213-1117` reproduced the served model's 65.5% top-1 on the 490 test passages. It beat hybrid search by 12.9 points (8.0 to 17.2) and was promoted (`gs://ac215-undersigned-data/linker-runs/linker-1213-1117/promotion.json`).

**From promotion to serving.** A promoted model is served on the API's next deploy with no other step. Each `api-service/cloudrun/deploy.sh` build copies `gs://ac215-undersigned-data/serving/linker/` into the image ([The API on Cloud Run](#the-api-on-cloud-run-deployment-and-monitoring)).

**Retraining on new data or a code change** (#143). `.github/workflows/retrain.yml` starts the pipeline on every push to `main` that changes the linking set's DVC pointers (`data/linking.dvc`, `data/linking-extra.dvc`) or linker-train's training code. Docs and tests don't start it. It syncs the linking set at that commit to the bucket paths the pipeline reads, builds the image for the commit, and submits a run named `linker-gh-<commit>-<run number>`. The gate step records its decision in that run's `promotion.json`, with the commit, the DVC hashes and the GitHub Actions run's URL. A manual run with `wait` also writes the decision into the job summary. The API changes only if the new model passes the gate.

**How new citing letters reach the linking set.** The pipeline stages already find each new letter's citations. data-collector, data-processor, campaign-builder and rule-passages run first. Then passage-stage writes `passages.parquet` (with `text_masked`, the citations hidden) and `links.parquet` (each passage's cited sections) for the docket. Turning those into linking-set rows is not automated. The frozen set was built by the 11 Oct linking test, whose code is not in this repository. The rows are `qid`, `docket`, `comment`, `org`, `section` (one per passage), `raw`, `masked`, `para`, `para_status`, `words` and `n_cites`, plus the rule's documents, sections and chunks in `rules/<docket>.json`. For a new docket today, by hand:

1. Write its passages as rows in `data/linking/train.json`, splitting by letter, never by passage. For a passage that cites several sections, use its first cited one. The old set used the first or the last, with no fixed rule ([multi-label evidence](docs/evidence/linker-train/multi-label/)). Add the rule as `data/linking/rules/<docket>.json`.
2. Leave `test.json` and `baselines/` unchanged. The gate compares every run on the same 490 test passages and the saved hybrid-search ranks, so new letters go to training only.
3. `uv run dvc add data/linking && uv run dvc push`, then commit `data/linking.dvc` to `main`. The workflow retrains, and the gate decides.

A script for steps 1 and 2 is not in MS5. It would first need the team to agree on how to label passages that cite several sections.

## Testing

Every container has unit tests that run offline (Oversight's include the Copilot's, on an in-memory store and on Postgres). The API has integration tests against a real ChromaDB and the real embedder. Oversight has Playwright tests that click through the running application. CI runs all of it on every push and pull request. Nine containers are held to a 70% line-coverage floor. `linker-train` and `infra` are reported without one. Tools, layers, how to run each, the coverage table and the list of what lacks tests: [`docs/testing.md`](docs/testing.md).

## Known issues and limitations

**Scope.** Oversight carries four finished EPA drinking-water rules (lead and copper, PFAS, air toxics for copper smelting, and the 2017 lead and copper revisions). The pipeline is rule-agnostic, and a new rule is built on request: an admin approves it, the hourly job finds the agency's response document, and a second approval starts the build, which calls a model and costs money. No rule from another agency has been tried (#171).

**Linking accuracy.** The linker reaches 65.5% top-1 on the frozen test set; a quarter of passages are linked to the wrong section. Opus zero-shot reaches 75.9% at $5.36 per 1,000 passages. The linker is served because it is free and local. The least sure 20% of passages are flagged (`needs_reader`), but the reader that would re-read them is not built (#99), so flagged passages are shown with their flag and no second opinion. See [Where it fails](#where-it-fails).

**Several sections per passage.** The linker returns a first section and any others within 0.03 of its score. On passages that cite two or more sections, its lead over hybrid search is not statistically clear (+0.02 F1, interval -0.02 to +0.07). On all citing passages it is (+0.07). The two-person agreement sample that would set a ceiling for this (`linker-train/agreement/`, 60 passages) has one labeller so far (#174).

**New letters reach the linking set by hand.** Retraining starts by itself when the linking set or the training code changes, but turning a new docket's citing passages into linking-set rows is a manual step ([The pipeline](#the-pipeline)).

**Issues are provisional.** The comment analysis groups claims into issues from pairs a model judged the same or different (Leiden). On the full lead and copper run that gives 6,153 issues, 1,787 with more than one claim; merges are right about 91% of the time, and about a third of pairs judged the same end up in separate issues. Staff can merge those by hand in the workspace. Counts on the analysis pages change when the bundle is rebuilt from the judged graph (#158).

**Cloud-built maps depend on the response document.** In the cloud the intake job runs Gemini, which matched 43.6% of Opus's asks on lead and copper against a 75% target, so a map built in the cloud has about a third fewer asks than one built on a laptop with Opus, and says so under "About this data". `response-index` does not follow "See preamble section ..." pointers, which on copper smelting is 50 of 137 replies.

**Finding a comment.** `/my-comment` works where the response document names comment IDs. LCRR's document has none, PFAS has no page numbers, and 35% of LCRI responses only point to another response.

**The daily digest has not reached a follower yet.** It is scheduled (08:00 ET) and runs clean, but no EPA drinking-water rule was open for comment in December 2026, so there was nothing to send. A dry run on the perchlorate docket for a day its comment period was open is in [`docs/evidence/intake-job/`](docs/evidence/intake-job/). Letters sent as attachments are counted but not read.

**People are not named.** Every individual commenter is shown as "Individual commenter N". Organizations keep their names. Matching is by pattern and by the names in the response documents, so a first name or an unusual sign-off inside a letter can remain.

**Rule data is not in the repository.** Oversight's built rules (`graph.json`, vectors, EPA's response document, the analysis bundle, the model's links) live in `gs://ac215-undersigned-data/oversight/data/` and are baked into the image. An image built from the repository alone has no rules. CI deploys therefore start from the serving image and replace only the code. New data needs a full build by hand (#136).

**Iris uses the Anthropic API, not Vertex AI.** The project's Vertex AI quota for Claude was 0 when checked, so Iris and the comment coach run on an API key from Secret Manager. Iris's spoken answers use Cloud Text-to-Speech as the pods' service account.

**Sign-in is on `k8s.undersigned.me` only.** The cluster's bare IP has no certificate and is not an authorized domain. Admins are the addresses in the repository's `ADMIN_EMAILS` secret, set by each deploy; a `pulumi up` from a laptop clears them until the next deploy.

**Oversight does not call `api-service` yet.** The API runs inside the cluster, but the Sections tab reads its own data (#123). The API's image is pinned by digest in the stack's config and updated by hand, so it can be behind the code.

**Two copies share one database.** The cluster and the Cloud Run copy both use Cloud SQL `oversight-db`, and both create missing tables at startup, so the Cloud Run copy must not run code whose schema the cluster does not expect.

**Notifications are in-app only.** Resend refuses to send to anyone but the account owner without a verified sending domain, so email is off and the inbox is the channel.

**The Copilot is not evaluated.** Its evaluation, replaying EPA's lead and copper responses, is designed in [`docs/copilot-evaluation.md`](docs/copilot-evaluation.md) and not run (#168). It is limited to 40 calls a person and 200 in all per day; with no model, the evidence and checks tabs still work. The model has no tools and letters are treated as data; six injection attacks are tried against it in `outcome-graph/eval/copilot_injection.py`.

**Tests.** Nine containers are held to 70% line coverage in CI; `linker-train` (24%) and `infra` are reported without a floor because most of their code runs only in a training job or against GCP. The functions and modules without tests are listed in [`docs/testing.md`](docs/testing.md#what-lacks-tests).

**Regulations.gov limits.** 1,000 requests per hour per key. A full docket of several hundred thousand comments takes days even with five keys in parallel. The WOTUS development docket was sampled, not collected in full.

## Architecture

![The design, and where each part stands](docs/architecture/design-and-status.png)

The status figure is from Milestone 3 (11 Nov); the sections above describe what shipped since. Green is built and runs; amber is partly there, and the box says what exists; faded is not started. The second page, the
technical architecture ([`solution.png`](docs/architecture/solution.png)), shows who uses the system, where each container runs,
its ports and mounts, and what persists, with a table of what each container is given at build and at
start. Both pages: [PDF](docs/architecture/undersigned-architecture.pdf) and
[HTML](docs/architecture/undersigned-architecture.html).

## Repository layout

```
data-collector/    Pull comments and attachments from Regulations.gov and FCC ECFS
data-processor/    One canonical record per letter; PDF text, OCR, signer hashing
campaign-builder/  Group copies of the same form letter; B-cubed scorer
passage-stage/     Cut letters into passages and link the rule sections they cite
rule-passages/     Chunk Federal Register rule text into ChromaDB
api-service/       FastAPI retrieval API. The old rule page calls it; cloudrun/ deploys it to Cloud Run
linker-train/      Train, evaluate, gate and export the section linker; vertex/ runs it on Vertex AI
response-index/    Turn the agency's response-to-comments document into data
argument-graph/    Claims, issues and a review queue from cited passages
outcome-graph/     Oversight, the application: FastAPI backend, web pages, agent, rule watcher, browser tests
docket-adapter/    Read the DOCKET dataset of comments and rules into our formats; optional, off by default
frontend/          Old MS2 rule page (React, nginx). Oversight in outcome-graph/ is the rule page now
docs/              Setup, data and evidence; architecture diagrams; MS1 mock-up, MS2 wireframe and figures
scripts/           Checks and evidence: link_check.py, retrieve_latency.py, miss_analysis.py, attachment audits
status/            The team's live status page, built from this repository
docker-compose.yml One service per container plus ChromaDB
.dvc/              DVC config; remote is the GCS bucket
schema.md          Every file and field the pipeline reads and writes, raw through labels, and why
docs/setup.md      Running it from a fresh clone: the demo, the full data, every .env setting, troubleshooting
docs/decisions.md  Why each part is built the way it is, and what it was picked over
docs/design.md     The application design: screens, architecture, data flow, API, code layout
docs/testing.md    Test tools, the three layers, coverage, what lacks tests, and how to run every test locally
docs/k8s.md        Oversight on GKE: what Pulumi makes, secrets, HTTPS, the scaling demonstration, api-service on the cluster
docs/intake-setup.md  Setting up the rule intake job: image, key, service account, job, schedule
```

Each Python container (data-collector, data-processor, campaign-builder, passage-stage, rule-passages, response-index, api-service, argument-graph, linker-train, outcome-graph) has its own `Dockerfile`, `pyproject.toml` and `uv.lock` (managed with `uv`). Each starts from `src/main.py`, except outcome-graph, which starts from `src/server.py`. The frontend is a Node build pinned by `package-lock.json`: its `Dockerfile` runs `npm ci` and `npm run build`, and nginx serves the result. The root `pyproject.toml` is the template new containers copy from.

### Where the template's folders are

| Course template | Here |
|---|---|
| `ml-workflow` | `linker-train/vertex/` (`pipeline.py`, `run_pipeline.sh`) |
| `model-training` | `linker-train/src/`, with `vertex/job.yaml` and `vertex/submit.sh` for Vertex AI |
| `model-deploy` | `api-service/cloudrun/`: the model is served inside the API on Cloud Run instead of a Vertex endpoint |
| `deployment` | `infra/` (Pulumi, GKE) and `.github/workflows/deploy.yml` (CI/CD on merge to `main`) |

## Containers

<!-- Each owner fills in their section: what it does, inputs and outputs, how to run it alone, and a link to run logs. -->

### data-collector

Pulls one or more Regulations.gov dockets into `data/raw/<docket>/`. It is the only container that talks to the API; everything downstream reads the files it writes.

**Input** (`.env`): `API_DATA_GOV_KEY` (one or more keys, comma-separated; each allows 1,000 requests an hour), `DOCKET_IDS`, and one of four modes:

| mode | settings | what happens | time |
| --- | --- | --- | --- |
| demo (the `.env.example` default) | `RECORD_IDS_FILE=/app/samples/ms2_ids.txt` | fetches exactly the 40 listed records, no index | ~1 min |
| cited comments | `RECORD_IDS_FILE=<list>`, `MAX_REQUESTS=900` | at most 900 API requests, never waiting out the hourly limit; a listed number that is not a comment is skipped | 26 records took 16 s |
| smoke test | `RECORD_IDS_FILE=` empty, `MAX_RECORDS=50` | the first 50 records of the docket | a few min |
| full pull | both empty | the whole docket | ~1 h per 1,000 records per key |

`SHARD=k/n` splits a full pull across n containers; `SKIP_ATTACHMENTS=1` skips file downloads.

**Output** (`data/raw/<docket>/`, schema in [`schema.md`](schema.md)): `comments_index.jsonl` (every comment's id and dates; absent in demo mode), `details/<id>.json` (each record exactly as the API returned it: text, submitter location, receive date, attachment list), `details_index.jsonl` (the few fields later stages need, one line per record), `attachments/<id>/<file>` and `attachments_manifest.jsonl` (the downloaded files and one line per file), `manifest.json` (counts and failures for the run).

**How it runs.** Three stages: list the docket 250 at a time (walking date windows past the API's 5,000-record cap), fetch each record, download each attachment. Files on disk are the state: a record or file that already exists is skipped, so a run can be stopped and restarted at any point, and a docket that was `dvc pull`ed goes straight to the processor. Keys rotate per request and are rested for an hour when their quota is nearly spent; if all keys are resting it sleeps and logs when it will resume. The index is marked complete only if its count equals the API's `totalElements`; otherwise the run fails rather than letting a short index through. A refused attachment (403/404) is logged and skipped.

**What it has produced**, all versioned in DVC (audits in [`docs/evidence/data-collector/`](docs/evidence/data-collector/)):

| docket | records | comments represented | attachment files |
| --- | --- | --- | --- |
| EPA-HQ-OW-2018-0149 (development) | 11,444 | 518,528 | 4,009 |
| EPA-HQ-OAR-2017-0355 (transfer) | 26,206 | 1,713,467 | 9,699 |
| EPA-HQ-OW-2022-0801 (demo) | 1,589 | 101,510 | 482 |

**Why the demo is a fixed list.** The first rows of any docket's index are early individual comments, so a 50-record smoke sample had nothing to group or link. The 40 ids in `data-collector/samples/ms2_ids.txt` are two personalized campaigns, ten organization letters that cite rule sections, and ten individuals; only ids are in git, text comes from the API at run time. See [`data-collector/samples/README.md`](data-collector/samples/README.md).

**Known limits.** The date filter the API uses for paging is read in Eastern time, which cost 538 records before it was found (#27); the count check now catches that class of error. Running the demo on a machine that holds the full lead-and-copper docket rewrites that folder's `manifest.json`; restore with `dvc checkout`, don't `dvc add`.

**Tests:** `cd data-collector && uv run pytest && uv run ruff check .` (18 tests, offline). `scripts/audit_attachments.py` checks a pull's completeness and finds scanned PDFs. `scripts/make_evidence_sample.py` builds the redacted evidence sample.

### data-processor

Converts raw comments and attachments into canonical letters using inline text, DOCX/PDF extraction, and OCR fallback. Preserves source identifiers, hashes signer metadata, and counts tokens with the bge-small tokenizer.

**Inputs:** `data/raw/<docket>/details/`, `attachments_manifest.jsonl`, and downloaded attachments.

**Outputs:** `data/derived/letters/<docket>/`, containing `letters.parquet`, `records.parquet`, `signers.parquet`, and `processing_report.json`.

**Run independently:** Restore the raw sample through DVC and configure `SIGNER_HASH_KEY` in `.env`, then run:

```bash
cd data-processor
uv sync --frozen
uv run ruff check .
uv run pytest -q
cd ..

docker compose build data-processor
docker compose run --rm --no-deps data-processor python src/main.py \
  --docket EPA-HQ-OW-2018-0149 \
  --data-root /app/data \
  --record-ids-file "" \
  --max-records 50 --strict
```

`--record-ids-file ""` turns off the demo list from `.env`, which would otherwise override `--max-records`.

The image carries the pinned tokenizer at `/app/models/bge/tokenizer.json` (downloaded and checksum-verified at build), so `docker compose up` runs this stage with no extra step. The tests do not need it: the one real-tokenizer check skips unless `BGE_TOKENIZER_TEST_PATH` points at a copy. To run the processor outside Docker, fetch a copy with `uv run python fetch_tokenizer.py --out ../data/models/bge/tokenizer.json` and pass that path as `--tokenizer`.

**Validation:** The real 50-record sample completed inside Docker with zero failures. Inspected letter text matched the source attachments. Real campaign-attachment extraction has not yet been validated.

**Run evidence:** [Data-processor validation](docs/evidence/data-processor/README.md)

### campaign-builder

Groups letters into campaigns. Three groupers, chosen with `GROUPING_METHOD`; `containment` is the default.

Under `docker compose up` the container runs `src/main.py`: for each docket in `DOCKET_IDS` it reads
`data/derived/letters/<docket>/letters.parquet`, groups the letters, and writes
`data/derived/campaigns/<docket>/assignments.parquet`, `campaigns.parquet`, `representatives.parquet` and
`summary.json` (counts, settings, B-cubed when EPA grouped any letters, and the sha256 of the letters file
read). It exits non-zero if the processor wrote no letters.

- **Containment** (`src/containment.py`, the default). The campaigns in our dockets are personalized: a
  template plus each sender's own words. Two letters from one campaign share most of the template, but the
  added words keep their Jaccard similarity low, so a letter is grouped by **containment**, the share of the
  smaller letter's five-word phrases found in the other. A group's template is the phrases more than half
  its members have (for two letters, the phrases both have). A first pass assigns each letter to the group
  whose template it contains most (at least 0.5, and neither over four times as long as the other, which
  keeps a long letter that reprints a campaign out of it). A second pass merges groups whose templates fit
  each other, one pair at a time, drops any member that does not fit the template of the other members,
  and regroups the letters left over. Every grouped letter contains at least half of what the rest of its
  campaign shares. A group is named after the member holding the most of its template.

  On the full lead and copper docket (1,553 letters, about 8 seconds on a laptop):

  | Grouper | Letters grouped | Groups | Largest groups |
  |---|---|---|---|
  | Exact match | 26 | 13 | 2, 2, 2 |
  | MinHash, Jaccard 0.8 | 53 | 22 | 6, 4, 3 |
  | Containment 0.5 | 459 | 48 | 160, 64, 48, 15, 14, 14 |

  On the 40-record sample, whose two campaigns are known, containment groups 18 of the 20 campaign letters,
  one group per campaign, with no other letter grouped (B-cubed F1 0.91; 1.00 at 0.4). The two it misses
  are short versions holding under half of what the other nine share. Exact match and MinHash at 0.8 find
  2. The full docket has no answer key, so it was checked other ways: the eight largest groups were read
  and each is one template; moving the threshold to 0.4 or 0.6 changes membership little (B-cubed F1 0.92
  and 0.90 against 0.5); and a run without the candidate shortcut gives identical groups.
  `scripts/evaluate_containment.py` prints all of these. Details in [`docs/evidence/campaign-builder/containment.md`](docs/evidence/campaign-builder/containment.md).
- **MinHash** (`src/minhash_grouping.py`). Jaccard similarity of five-word phrases with MinHash LSH. Right
  for near-identical copies; misses personalized ones (above).
- **Reworded letters (U-17).** Phrase-based grouping does not survive LLM rewording. On the sample, after
  Claude reworded the 18 grouped campaign letters, containment put 2 of 18 light paraphrases and none of
  the medium or heavy rewrites with their campaign's original letters. MinHash at 0.5 and 0.8 found none.
  Light rewrites mostly grouped with each other, so a reworded campaign shows as extra groups or as
  individual comments. No run grouped letters wrongly. `scripts/reworded_minhash.py` reruns it; details in
  [`docs/evidence/campaign-builder/reworded.md`](docs/evidence/campaign-builder/reworded.md).
- **Meaning pass** (`src/meaning_pass.py`, off unless `MEANING_PASS=on`). About 30 letters on the whole lead
  and copper docket reword a campaign's template and are left ungrouped (`scripts/find_reworded.py`). After
  containment, this pass compares each short ungrouped letter with every group by bge-small embedding and
  adds it to a group whose letters say the same thing: cosine to the group's centroid at least 0.93, ahead of
  the next group by 0.01, at most 500 words. It never starts a group or moves a grouped letter. On the
  docket it adds 45 letters to 14 groups, including 25 of the 29 reworded letters found by hand, none to a
  wrong campaign; it finds 15, 13 and 9 of 18 light, medium and heavy U-17 rewrites. The model is in the
  image. `scripts/evaluate_meaning_pass.py` reruns the numbers; details in
  [`reworded.md`](docs/evidence/campaign-builder/reworded.md).
- **Exact match** (`src/exact_match.py`). Two letters are one group when their text is identical after
  normalizing: HTML tags from the API removed, case and punctuation ignored, whitespace collapsed. A group
  is named after its earliest `letter_id`. A letter that matches nothing is an individual comment and gets
  no group (`campaign_id` null), and so does any letter under 20 words (`--min-words`): empty bodies and
  "See attached" stubs are identical to each other but are not a campaign (#40). Reads the schema's
  `letters.parquet`, writes `assignments.parquet`
  (`letter_id`, `campaign_id`, `method="exact"`, `similarity=1.0`).
- **B-cubed** (`src/bcubed.py`). Precision, recall and F1 of a grouping against EPA's, letter by letter:
  a letter's precision is the share of its predicted group that shares its EPA campaign, its recall the
  share of its EPA campaign that landed in its group, both averaged over letters. Letters EPA did not group
  (`epa_campaign_id` null) are left out of the score; a letter with no predicted group counts as a group
  of one. `score_frames` takes the two parquet tables directly.

```bash
cd campaign-builder && uv run pytest && uv run ruff check .        # 78 tests, offline
uv run python src/exact_match.py --letters ../data/derived/letters/EPA-HQ-OW-2022-0801/letters.parquet --out assignments.parquet --score
```

`--score` prints B-cubed against `epa_campaign_id`. First run on the inline comment bodies of the
development docket: 3,967 letters, 62 in 17 exact-match groups, 3,905 individual. No F1 yet: EPA's
grouping only exists for letters inside campaign attachments, which the processor extracts. Logs and
the groups by size: [`docs/evidence/campaign-builder/`](docs/evidence/campaign-builder/README.md).

### passage-stage

Splits each distinct letter into passages and reads the rule sections it cites (U-26, #43). A campaign's
shared text is read once: the letter a group is named after is read whole, and every other member only
for the sentences not already read in its group, so each sender's own words are read and exact copies
are skipped.

- **Passages** (`src/passages.py`). The processor stores a letter as one line, so a passage is a run of
  whole sentences of about 120 words and never more than 250. A short last run joins the one before it.
  Sentences come from rule-passages' splitter, which does not split after "Sec." or "C.F.R.", so a
  citation is never cut away from its number.
- **Citations** (`src/citations.py`). The patterns measured in the linking test: a section sign
  (`§ 141.84(b)(2)`), the word section in any case (`SECTION 141.84`), a CFR reference (`40 CFR 141.85`),
  and a bare number with a paragraph (`141.84(a)`) only when that number is a section of the rule. On 80
  sampled citations, 6 (7.5%) were not about a section of the proposal. In a list, a later number counts
  only if it is in the same CFR part or is a section of the rule, so "40 CFR 141.80(c) to 0.010 mg/L" is
  one citation. A range (`§ 141.80–141.93`, `141.84 through 141.86`) links every section of the rule
  between its ends.
- **Resolution.** Each cited number is mapped to rule-passages' `section_ref` (for example
  `PART 141/§ 141.84`), read with rule-passages' own chunking from the rule text it collected. A number
  that is not a section of the rule keeps its `citation_raw` with `section_ref` null. A "section 2.4"
  style reference with a first number below 100 is read as the letter's own outline and left out. A
  section sign or "CFR" is always kept, so `§ 60.5740(a)` stays as an unresolved link.

Writes `data/derived/passages/<docket>/`: `passages.parquet` (one row per passage, with `text_masked`,
the text with every citation replaced, for scoring retrieval without handing it the answer),
`links.parquet` (one row per passage and cited section: `passage_id`, `letter_id`, `docket_id`,
`section_ref`, `citation_raw`, `source`) and `summary.json` (counts and the sha256 of the letters file
read). It exits non-zero if the letters, the groups or the rule text are missing. A rule with no
numbered sections, such as the Clean Power Plan repeal, still gets passages, with every link
unresolved, so the API still starts.

Only cited passages get links here. Most passages cite nothing; ranking sections for those is the job of the trained linker behind `POST /link` (MS3).

```bash
cd passage-stage && uv run pytest && uv run ruff check .        # 53 tests, offline
docker compose run --rm passage-stage                            # after campaign-builder and rule-passages
```

### response-index

Reads the agency's own response-to-comments document and turns it into data. For LCRI that is EPA 815-R-24-029 (regulations.gov EPA-HQ-OW-2022-0801-2645, 3,529 pages), saved at `data/raw/EPA-HQ-OW-2022-0801/rtc/rtc.pdf`. EPA files every comment under one of 138 topic codes, opens each code with a summary response, and then quotes each commenter as `Organization (Doc. #1118, SBC-051937)`, an excerpt, and `EPA Response:`. Doc #1118 is our record EPA-HQ-OW-2022-0801-1118.

```bash
docker compose run --rm --no-deps response-index      # DOCKET_IDS from .env; skips dockets with no rtc.pdf
```

| Output in `data/derived/responses/<docket>/` | One row per |
|---|---|
| `codes.parquet` | topic code: title, first page, summary response |
| `entries.parquet` | commenter entry: code, organization, record_id, excerpt, EPA's response, the codes it points to, and the excerpt's character span in our letter |
| `rule_diff.parquet` | paragraph of regulatory text, proposed against final: `unchanged`, `modified`, `added` or `removed`, with a word diff (`[-old-] {+new+}`) for modified ones |
| `summary.json` | counts, coverage, sha256 of the PDF and of the letters file |

LCRI, 31 Oct: 7,889 entries on 1,543 records (97.1% of our letters). 7,358 of the 7,749 entries whose record has a letter are located word for word (at least half of the excerpt's 8-word chunks found). 5,916 responses (75.0%) only point to a code ("Please see the EPA response to comment code 9.6"), so the answer to those comments is somewhere in that code's summary; 1,841 carry more than 30 words of their own. These entries are the labels the comment-to-response matcher is scored on. Notes: `docs/evidence/rtc-gate.md`.

`response-index/eval/match.py` ranks the 138 codes for a comment with BM25, bge-small, their fusion and a 5-feature logistic regression, scored on EPA's own filing with a campaign-grouped split. The ranker puts an answer code first for 52.7% of held-out excerpts and in the top 5 for 84.3%. On whole letters, without the three docket-wide codes, it gets 84.8% top 5. The frequency prior beats both retrievers alone there. Opus 5.5 reranking the top 20 (`eval/llm_rerank.py`, 175 held-out excerpts, $9.92) gets 78.3% top 1 against the ranker's 52.6% on the same excerpts, and 93.7% top 5. Notes: `docs/evidence/response-match.md`.

The rule diff takes the final rule and the last proposal before it that printed regulatory text, both from `data/raw/federal_register/<docket>/`, and aligns them paragraph by paragraph within each section. For LCRI (proposed 2023-26148, final 2024-23549) it covers 21 sections: 479 paragraphs modified, 174 added, 70 removed, 309 unchanged. A paragraph the proposal left as `* * *` counts as added. The households to service connections change in § 141.84(d)(5)(vi)(A) reads `replacements [-per household served-] by the water system that exceeds [-0.039,-] {+39 per 1,000 service connections,+}`.

### rule-passages

Finds the rule sections a comment argues about. A comment goes in; ranked passages of the proposed rule come out, each with its Federal Register citation, page and section.

**Stages** (`docker compose run --rm rule-passages`, exits 0 when done):

1. **Collect.** Downloads every document filed under each docket in `RULE_DOCKETS` (default: the chain's `DOCKET_IDS`) from the Federal Register API (no key). Saved to `data/raw/federal_register/<docket>/`. Files already on disk are skipped.
2. **Chunk.** Strips the GPO markup, drops the table of contents, tracks headings and the printed page, and packs paragraphs into chunks of about 200 words (`CHUNK_MAX_WORDS`) that never cross a section. A chunk after the first opens with the last sentence or two of the one before (`CHUNK_OVERLAP_WORDS`). Only the document the comments answered is indexed (`COMMENTED_ON` in `config.py`, or `RULE_DOCUMENTS`), since comments cannot argue about text that did not exist yet. Summary, dates, addresses and general-information sections are flagged `procedural` and left out of retrieval by default: letters quote them without arguing about them.
3. **Embed and load.** `BAAI/bge-small-en-v1.5` through ONNX (no PyTorch), vectors stored in the ChromaDB collection `rule_passages` (cosine). Ids are `<document_number>:<index>` and each chunk carries a hash, so a rerun embeds only what changed and removes chunks that no longer belong.

**Look at the result:**

```bash
docker compose run --rm rule-passages python src/main.py outline                      # section references
docker compose run --rm rule-passages python src/main.py query --text "Requiring all lead service lines to be replaced within ten years is not achievable for small water systems"     # or --file; add --docket to limit it to one docket
# eval and sweep need a hand-mapped labels file, which is not in the repo
docker compose run --rm rule-passages python src/main.py eval --labels /app/data/labels/campaign_sections.jsonl
docker compose run --rm rule-passages python src/main.py sweep --labels /app/data/labels/campaign_sections.jsonl --sizes 120,250
docker compose run --rm rule-passages python src/main.py baseline                     # U-28 table, in data/derived/baseline/<docket>/
```

`eval` reports top-1 and top-3 accuracy for BM25 and for the embedding search on hand-mapped campaigns (format in `rule_passages/evaluate.py`; a campaign labeled "nothing specific" is left out of the score). Add `--include-procedural` to `eval` or `sweep` to also search the summary, addresses and similar sections, which measures what excluding them does. `sweep` re-indexes at each chunk size into its own collection and scores both. These are the numbers for the BM25-first, embeddings-second comparison in the MS1 proposal.

**For api-service** (the retrieval contract):

- Collection `rule_passages` at `CHROMA_HOST:CHROMA_PORT`. Document is the passage text. Metadata: `docket_id`, `document_number`, `doc_title`, `citation`, `url`, `publication_date`, `index`, `heading`, `section_ref`, `page`, `procedural`, `sha1`. Query with `where={"procedural": False}` (the retrievers do this by default).
- A query is cleaned of HTML, then embedded with the same model and the prefix in `rule_passages/embedding.py`. `DenseRetriever` and `BM25Retriever` in `rule_passages/retrieve.py` do both and return `Hit` objects. BM25 is built from `PassageStore.chunks()`, so it searches exactly what was indexed. `FusedRetriever` in the same file combines any retrievers into one list by reciprocal rank fusion (it uses ranks only, since BM25 and cosine scores are on different scales). The API's `"merged"` method and the evaluation both use it, so they fuse the same way.
- `Hit.to_dict()` is the JSON shape of a result (`retriever`, `rank`, `score`, `id`, `docket_id`, `document_number`, `citation`, `page`, `section_ref`, `heading`, `text`). The command line prints it and the API should return it as is, so a field added there reaches both.
- Both retrievers take an optional `docket_id`, so a request can be "this letter, from this docket". All configured dockets share the collection, and indexing one never deletes another's chunks. A docket that yields no chunks stops the stage with an error instead of emptying the index.
- `section_ref` is a path such as `III/D/1` (Roman numeral, letter, number) or `PART 328/§ 328.3`.

**Tests:** `cd rule-passages && uv run pytest` (100 tests, offline, no model download). `uv run ruff check .` is clean. Example run and logs: [`docs/evidence/rule-passages/`](docs/evidence/rule-passages/README.md).

### api-service

The HTTP retrieval API. The old rule page calls it. Oversight does not. It reads the ChromaDB collection `rule_passages` that rule-passages fills, and passage-stage's `links.parquet` and `passages.parquet` when they exist, and writes nothing. At startup it loads the embedding model and reads every passage and every link once, so a request only searches. It refuses to start if the collection is empty: run rule-passages first. A docket with no passage-stage files keeps its citation counts and citing-passage lists `null` (unknown, not zero). The retrieval code is not copied: the image gets `rule_passages` from `rule-passages/src` through a second build context (`additional_contexts` in `docker-compose.yml`), and the bge-small model is baked into the image. Compose mounts `./data/derived/passages` into the API read-only.

**Endpoints** (also browsable at http://localhost:8000/docs):

- `GET /health`: `{"status": "ok", "passages": 1108, "dockets": ["EPA-HQ-OW-2022-0801"]}` on the demo.
- `POST /link`: one comment passage in, the rule's regulatory sections ranked, each with the rule text that matched, plus `margin`, `needs_reader` and the model served. Fields and an example response: [The API: `POST /link`](#the-api-post-link). 503 when no model is loaded.
- `GET /stats`: each route's request count, server errors and p50, p90 and p99 latency, for this instance since it started.
- `POST /retrieve`: a letter in, the rule passages it argues about out.

  | Field | Default | Meaning |
  |---|---|---|
  | `text` | required | The letter. HTML is cleaned the same way as in rule-passages. Blank text is rejected |
  | `k` | `3` | 1 to 50. Passages per retriever for `bm25`, `dense` and `both`; passages in total for `merged` |
  | `method` | `"both"` | `"bm25"`, `"dense"` (embeddings), `"both"` (two separate lists) or `"merged"` (one list, combined by rank) |
  | `docket_id` | none | Only search this docket's rule text. A docket the index does not hold returns no hits |

  The response is `{"hits": [...]}`, each hit in the shape `Hit.to_dict()` defines in rule-passages (`retriever`, `rank`, `score`, `id`, `docket_id`, `document_number`, `citation`, `page`, `section_ref`, `heading`, `text`). With `"both"`, BM25 hits come first, then embedding hits, as two lists that are not sorted together because their scores are on different scales. `"merged"` returns one list combined by reciprocal rank fusion: each retriever is searched 50 deep and a passage scores the sum of `1 / (60 + rank)` over the lists it appears in, so passages both retrievers rank well come first. Its hits have `retriever: "merged"`, and their `score` is that fused score, which cannot be compared with BM25 or cosine scores. Procedural sections are never returned. Invalid input gets a 422 naming the field.
- `GET /rules/{docket_id}/sections`: the sections of the rule that docket's comments answered, for the old rule page. The response is `{"docket_id": ..., "unresolved_citations": ..., "sections": [...]}`, one entry per section in reading order. `unresolved_citations` is how many links have a null `section_ref` (a citation that is not a section of this rule), or `null` when there is no links file.

  Examples below are from the development docket (EPA-HQ-OW-2018-0149).

  | Field | Example | Meaning |
  |---|---|---|
  | `section_ref` | `"III/D/1"`, `"PART 328/§ 328.3"` | The same key `/retrieve` hits carry, so a hit can be placed on the page |
  | `parent_ref` | `"III/D"` | The section it sits under; `null` at the top level |
  | `heading`, `title` | `"III. Proposed Definition … > D. Tributaries"`, `"D. Tributaries"` | The full heading path, and its last part |
  | `depth` | `2` | 1 for a top-level section |
  | `document_number`, `citation` | `"2019-00791"`, `"84 FR 4154"` | Which Federal Register document |
  | `page` | `4173` | Where the section's first passage starts |
  | `rule_passages` | `46` | Passages of rule text in the section, including the sections under it |
  | `citing_passages`, `citing_letters` | `39`, `5` | Distinct comment passages, and distinct letters, that cite the section or one under it. `0` once the links file exists and nobody cites it; `null` without that file (unknown, not zero) |

  Every heading above a section gets an entry, just before its first child, even with no text of its own (`III/D` when all its text is under `III/D/1`), because commenters cite "Section III.D". A section's counts include the sections under it. One passage that cites two sections counts in both, and once in the parent. Procedural sections are left out, as in `/retrieve`. A docket the index does not hold is a 404 naming the dockets it does.

  The passage stage only resolves regulatory citations (`§ 141.84`, `PART 141`). Preamble headings such as `V/B` therefore show `0` even when letters argue about them: that is the link reader's limit, not a claim that nobody discussed the preamble.
- `GET /rules/{docket_id}/passages?section_ref=...`: the comment passages that cite a section or one under it, for the old rule page's details panel. `section_ref` is a query parameter because refs contain `/`. `limit` (1 to 200, default 50) and `offset` (default 0) page the list; `total` is the count across all pages.

  The response is `{"docket_id", "section_ref", "total", "passages"}`. Each passage has `passage_id`, `letter_id`, `index` (its place in the letter), `text`, `n_words`, and `citations` (the `section_ref` and `citation_raw` it makes inside this section). Order is by letter, then by position in the letter. `text` is the letter as written, not `text_masked`, so the citations stay visible. A parent includes its children's passages, so the list agrees with the rolled-up counts. A docket or section the index does not hold is a 404. Without a passage-stage file, `total` and `passages` are `null`.

**Run it alone** (ChromaDB must be up and filled: `docker compose up -d chromadb && docker compose run --rm rule-passages`). Citation counts and citing passages also need passage-stage's files under `data/derived/passages/`.

```bash
docker compose up -d --build --no-deps api-service
curl -s -X POST localhost:8000/retrieve -H 'Content-Type: application/json' \
  -d '{"text": "Requiring all lead service lines to be replaced within ten years is not achievable for small water systems", "k": 2}'
# One merged list instead of two
curl -s -X POST localhost:8000/retrieve -H 'Content-Type: application/json' \
  -d '{"text": "Requiring all lead service lines to be replaced within ten years is not achievable for small water systems", "k": 3, "method": "merged"}'
# The rule's sections, for the rule page
curl -s localhost:8000/rules/EPA-HQ-OW-2022-0801/sections
# Comment passages citing a section of the lead and copper rule (children included)
curl -sG localhost:8000/rules/EPA-HQ-OW-2022-0801/passages \
  --data-urlencode 'section_ref=PART 141/§ 141.84'
```

**Develop without Docker**, with reload on save, against the same ChromaDB (published on port 9000):

```bash
cd api-service
PYTHONPATH=../rule-passages/src CHROMA_HOST=localhost CHROMA_PORT=9000 \
  uv run uvicorn main:app --app-dir src --reload --port 8000
```

**Tests:** `cd api-service && uv run pytest && uv run ruff check .` (55 tests, offline: an in-memory ChromaDB and a fake embedder). Example run and logs: [`docs/evidence/api-service/`](docs/evidence/api-service/README.md).

### frontend

The old rule page from Milestone 2. Open Oversight at http://localhost:8080 for the current one. This page stays up so CI can check that nginx still forwards `/api` to api-service. It lists the sections of the rule a docket's comments answered, with a count beside each, from `GET /rules/{docket_id}/sections`. React 19 built with Vite, plain JavaScript and CSS, served by nginx on port 3000.

- **Which rule:** `?docket=EPA-HQ-OW-2022-0801` in the address picks one. Without it the page shows the first docket `GET /health` lists.
- **The table:** every section in reading order, indented by depth, with its Federal Register page, its rule passages, and the citing passages and letters. Citing counts show "—" while the API sends `null` (not counted yet, not zero).
- **Details:** clicking a section opens a panel with its full heading path (titles repeat, for example "1. What are the agencies proposing?" under every part of III of the 2019 rule), its citation linked to federalregister.gov, its page and its counts, then the comment passages that cite it, from `GET /rules/{docket_id}/passages`.

The page only calls relative `/api/...` URLs. In the container, nginx forwards them to `api-service:8000` (`frontend/nginx.conf`), so the browser talks to one origin and the API needs no CORS. nginx looks the API up when a request arrives, not at startup, so the page loads while the API is still starting and shows the error instead of nginx refusing to start.

**Run it** (the API must be up; the full `docker compose up --build` starts it):

```bash
docker compose up -d --build --no-deps frontend
# then open http://localhost:3000/?docket=EPA-HQ-OW-2022-0801
```

**Develop without Docker**, with reload on save. Vite's server forwards `/api` to the API on `localhost:8000`, as nginx does:

```bash
cd frontend
npm install
npm run dev   # http://localhost:5173
```

**Tests:** `cd frontend && npm test` (21 tests with Vitest and React Testing Library in a simulated browser; `fetch` is faked, so no API is needed). CI runs them and `npm run build` in the `frontend` job. Screenshot and request log: [`docs/evidence/frontend/`](docs/evidence/frontend/README.md).

### argument-graph

Reads the comment passages that cite a section (passage-stage's `links.parquet`, one copy per
campaign) and writes what a response-to-comments writer needs: every claim with a verbatim quote,
a stance, the ask and the kind of evidence offered; the claims of a section grouped into issues;
each issue counted by distinct letters and by letters including campaign copies; and the issues
flagged that carry new data, a legal argument or a concrete alternative. Two model steps, Fable
through `claude -p` on a laptop or the Anthropic SDK in the container, with every call cached by
tag and priced in a ledger. Everything else is script.

- **Extractor** (`src/extract.py`). Twelve passages of one section per call with the section's
  heading and first 150 words as context. Every claim's quote is checked by string match against
  the passage after normalising quotes, dashes, spaces and ligatures; the failing quotes of a batch
  get one re-ask, and a quote still failing drops the claim into the review queue. Quotes are never
  shortened by script. A model that names a section the letter did not cite is overruled by the
  citation, and the disagreement is logged.
- **Pair judge** (`src/pairs.py`). bge-small embeds each claim's ask; pairs within a section above
  cosine 0.60 (at most 10 per claim) go to the model 40 at a time: same ask, same issue from the
  opposite side, different, or unsure. Union-find over the first two gives the issues. A component
  that also holds a pair judged different is marked contested.
- **Issues and significance** (`src/issues.py`). The label is a member's own ask (the one nearest
  the centroid), counts are by distinct letters and campaigns, and `significant` is a rule on
  `evidence_type`, listed claim by claim so it can be audited. No third model.
- **Review queue** (`review.parquet`). Ten reasons, from a failed quote to a judge that said unsure.
  The eval reports the review load; above 20% of claims is a failure.
- **Eval** (`eval/`). The final rule's 35 "Summary of Public Comments and the EPA's Response"
  blocks are cut deterministically into the points the EPA summarised (575 points in 2024-23549).
  Each point is matched to its top-3 candidate issues by one model yes/no, checked by two readers
  on 60 decisions. Baselines: passages as issues (B0), cosine clustering at the same issue count
  (B1), the 12 Oct positions (B2); for significance, flag-all and top-k by letters or by passage
  length. A reader pack (seed 215) covers 50 claims, 30 issues, 30 flags and 40 point boundaries.

First run, three cited passages on § 141.90 through `claude -p --model fable`: 8 claims, 8 of 8
quotes verified first try, 7 issues (one merged pair), 3 flagged, 2 calls, $0.20, 35 s. Evidence
in [`docs/evidence/argument-graph/`](docs/evidence/argument-graph/README.md). The full LCRI run and
the eval tables are the next step; the `GRAPH_MAX_USD` guard stops a run at $40.

Where it fails, by design: issues are per section, so the same ask about two sections appears
twice; the preamble omits comments the EPA judged insignificant, so point recall is a recall label
only; the significance flag rests on an extractor field (in the first run one claim about burden
"without a corresponding benefit" was tagged `legal`); uncited passages are out unless the linker's
65.5% top-1 is turned on; no organisation field exists in the EPA dockets.

```bash
cd argument-graph && uv run pytest && uv run ruff check .      # 46 tests, offline
GRAPH_BACKEND=cli DATA_DIR=../data PYTHONPATH=../rule-passages/src uv run python src/main.py all
docker compose run --rm argument-graph                          # after passage-stage; needs ANTHROPIC_API_KEY
```
## History by milestone

The milestones as they were submitted; each one's branch is unchanged.

### Milestone 4: the application

Milestone 1 proposal: `main.tex` / `milestone1.tex`. MS1 application mock: `docs/mock.png`. MS2 wireframe: `docs/wireframe.png`.

Design document: [`docs/design.md`](docs/design.md). Evidence: [`docs/evidence/oversight/`](docs/evidence/oversight/README.md).

### Milestone 3: the linker

New since MS2, all on the `milestone3` branch: a trained model that links a comment passage to the section of the rule it argues about, its training on Vertex AI tracked in W&B, a Vertex AI pipeline that only promotes a model that beats hybrid search and is no worse than the one served, the model behind a new `POST /link` endpoint, and the API on Cloud Run with request logging. The MS2 submission (`milestone2` branch) is unchanged. Also new: `argument-graph/`, the stage that
turns cited passages into claims, issues and a review queue for the response-to-comments writer,
with the final rule's preamble as its eval label (see [argument-graph](#argument-graph)).

#### The problem it solves

The MS2 rule page counts only passages that cite a section number, and 3.7% of substantive comments do. Linking the rest is the core of the project. The commenters who do cite give free training labels: hide the citation, and the model has to recover the section from what the passage argues. The frozen test set and eight methods' answers on it come from the 11 Oct linking test and were not changed for this milestone (`data/linking/`, in DVC).

The model is a contrastive fine-tune of `BAAI/bge-small-en-v1.5`, the encoder rule-passages already serves. No new service and no new model size: the tuned copy replaces the untuned one.

| Choice | Why |
|---|---|
| Fine-tune the served encoder, not add a reranker | The 11 Oct feature reranker needs BM25, embeddings and a nearest-neighbour lookup stitched together. One encoder is simpler to serve, and it ties the reranker |
| Hard negatives from the current model, mined again each epoch | The wrong sections the model ranks highest are the ones worth learning from |
| Same-section passages masked out of the loss | Two passages citing one section are not negatives of each other. Leaving them out of batches instead broke the learning-rate schedule (below) |
| Cached gradients | A batch of 32 passages with 3 negatives each is 128 texts; caching gradients keeps memory at one chunk, so the same batch trains on a 16 GB laptop and on Vertex |
| Served through ONNX | The API image has no PyTorch. The exported model matches the trained one to a cosine gap of 6e-8 on 64 texts (`in-pre/linker.json`) |

#### Results on the frozen test set

All numbers from `python src/main.py report` in `linker-train/`, on passages no training comment shares text with. Intervals resample comments. Full tables: [`docs/evidence/linker-train/report.md`](docs/evidence/linker-train/report.md). Plain-language summary: [`docs/linker-results.md`](docs/linker-results.md).

| Method | Top-1, 490 cited passages | Top-1, 232 passages the LLMs answered | $ per 1,000 passages |
|---|---|---|---|
| bge-small, untuned (served in MS2) | 43.5% | 44.8% | 0 |
| Hybrid search (BM25 + bge-small) | 52.6% (47.6 to 57.8) | 53.4% | 0 |
| Feature reranker C (11 Oct) | 65.9% (60.9 to 70.5) | 68.1% | 0 |
| Tuned bge-small (`in`, served until 29 Oct) | 64.9% (59.5 to 70.2) | 67.2% (60.4 to 73.5) | 0 |
| Tuned with preamble pairs (`in-pre`, served) | 65.5% (60.8 to 70.2) | 68.5% (62.2 to 74.7) | 0 |
| **`in-pre` + preamble and letter scores** | **66.7% (62.0 to 71.2)** | **69.8% (63.1 to 75.8)** | **0** |
| Haiku | | 69.0% | 1.29 |
| Sonnet | | 75.4% | 19.58 |

| Paired difference in top-1, same passages | Points (95% interval) |
|---|---|
| `in` minus untuned | +21.4 (+16.3 to +26.5) |
| `in` minus hybrid search | +12.2 (+7.1 to +17.1) |
| `in` minus feature reranker C | −1.0 (−5.3 to +3.2) |
| `in` minus Haiku | −1.7 (−9.1 to +5.6) |
| `in` minus Sonnet | −8.2 (−15.6 to −0.9) |
| `in-pre` minus Sonnet | −6.9 (−13.5 to −0.4) |
| `in-pre` + scores minus Haiku | +0.9 (−5.9 to +7.6) |
| `in-pre` + scores minus Sonnet | −5.6 (−11.9 to +0.5) |

**Preamble pairs (29 Oct).** A proposed rule opens with the agency's discussion of each section, in the language commenters argue in. Each preamble paragraph under a heading that names a section becomes a training pair for that section, with section numbers masked: 1,258 for ED, 564 HHS, 407 PHMSA, 200 MSHA, 97 lead and copper, 17 Clean Power Plan, and no human labels (`src/linker/extras.py`). At ranking time two more scores are added to the encoder's: the best preamble paragraph for each section, and whether the letter cites the section elsewhere. Their weights are chosen on half the test comments and scored on the other half, both ways (`src/linker/combine.py`). On rules the model has letters for, this closes about a third of the gap to Sonnet; the difference is no longer clear at 95%, but Sonnet's estimate is still 5.6 points higher. The larger gain is on rules with no letters, below.

On the 40 uncited passages one of us labelled by hand on 11 Oct, the tuned model gets 35 right (87.5%, 75.0 to 97.5) and `in-pre` with the added scores 36 (90.0%, 80.0 to 97.5), against 47.5% untuned, 57.5% for hybrid search, 75.0% for reranker C and 87.5% for Sonnet. It was trained only on cited passages, so this is the property the plan rests on. One labeller and n=40, so it is a first reading.

**Cascade.** The tuned model answers every passage and Sonnet answers the ones where the first two sections are closest. The share sent to Sonnet is chosen on half the comments and scored on the other half, both ways. With `in` first: 71.1% top-1 at $2.09 per 1,000 passages. With `in-pre` and the added scores first: **70.7% top-1 at $1.33 per 1,000 passages**, 94% of Sonnet's accuracy at 7% of its cost. The two halves chose different shares (15% and 0%), so the cutoff is not settled; the API flags the least sure 20%. For the seven test dockets' 721,203 passages that is about $960 instead of $14,121.

#### Where it fails

| Case | Result |
|---|---|
| Small dockets | `in-pre` top-1 by docket: PHMSA 76%, ED 73%, HHS 72%, MSHA 60%, lead and copper 52.5%, Clean Power Plan 47%. The last three have the fewest training passages and the shortest preambles |
| A rule it has never seen | Trained without any ED passages, `in` got 50.0% (39.6 to 59.4) on ED, below hybrid search (57%). Trained the same way but with ED's preamble pairs, and still no ED letters, it gets **67.0% (55.2 to 77.5)**: +17 points (+6.9 to +26.4) and above hybrid search by 10 (0 to +20). Evidence in `docs/evidence/linker-train/lodo-pre-ED/`. A new rule's preamble ships with the rule, so this needs no labels at all. All six held-out dockets have now run (`docs/evidence/linker-train/lodo-pre-*/`): each scored by a model that saw none of its letters, 283 of the 490 test passages are right (57.8%), against 52.6% for hybrid search and 65.5% for `in-pre`. The weakest is the Clean Power Plan, 20 of 60 (33%) |
| Label noise | Some citation labels cannot be recovered from the passage alone. Reading the misses in October, our judgment (not a measurement) is that this puts the ceiling for any method scored this way in the low 80s. Picking the better of `in` and Sonnet on each of the 232 passages would score 84.5%, so the guess is rough |

**A bug the training curves caught.** The first run kept two passages citing the same section out of one batch. ED has 387 training passages on § 106.44, so an epoch became 387 mostly tiny batches instead of 131. The learning-rate schedule assumed 131, reached zero halfway through epoch 2, and epochs 3 and 4 changed nothing: validation read 73.9% three times. The fix masks same-section passages in the loss and keeps full batches. The buggy run is kept as `in-v1` (64.3%) for comparison.

### Evidence (MS3)

| MS3 item | Where |
|---|---|
| Training tracked in W&B | [`wandb-run.png`](docs/evidence/linker-train/wandb-run.png), the run for the served model `in-pre` |
| Training on Vertex AI | [`docs/evidence/linker-train/in-pre/`](docs/evidence/linker-train/in-pre/) (Vertex job id in `config.json`), [`vertex/`](docs/evidence/linker-train/vertex/), [`lodo-pre-*`](docs/evidence/README.md#linker-train-milestone-3) |
| Pipeline run and the promotion gate | [`pipeline-graph.png`](docs/evidence/linker-train/vertex/pipeline-graph.png), [`vertex/promotion.json`](docs/evidence/linker-train/vertex/promotion.json) (pipeline run, refused), [`in-pre/promotion.json`](docs/evidence/linker-train/in-pre/promotion.json) (promoted), [The pipeline](#the-pipeline) |
| Model results | [`report-pre/report.md`](docs/evidence/linker-train/report-pre/report.md), [`docs/linker-results.md`](docs/linker-results.md) |
| API on Cloud Run | [`link-curl.png`](docs/evidence/cloud-run/link-curl.png), [`link-check-in-pre.json`](docs/evidence/cloud-run/link-check-in-pre.json), [Staff access](#staff-access) |
| Request logging | [`cloud-logging.png`](docs/evidence/cloud-run/cloud-logging.png), the `gcloud logging read` commands in [The API on Cloud Run: deployment and monitoring](#the-api-on-cloud-run-deployment-and-monitoring) |
| Alerts and dashboard | [`monitoring-dashboard.png`](docs/evidence/cloud-run/monitoring-dashboard.png), [`monitoring-alert-email.png`](docs/evidence/cloud-run/monitoring-alert-email.png), [`monitoring/`](monitoring/), [Alerts and dashboard](#alerts-and-dashboard) |
| API docs | [The API: `POST /link`](#the-api-post-link), [api-service endpoints](#api-service) |
| Tests | `api-service/tests/test_link.py` (8), `linker-train/tests/` (5); counts per container in each section above |

### Evidence (MS2)

Everything is indexed in [`docs/evidence/README.md`](docs/evidence/README.md).

| MS2 deliverable | Where |
|---|---|
| Screenshot of running instances | [`running-instances-gcp-console.png`](docs/evidence/running-instances-gcp-console.png), [`running-instances-gcp-ps.png`](docs/evidence/running-instances-gcp-ps.png) |
| Setup documentation | [`docs/setup.md`](docs/setup.md) |
| End-to-end logs, sample in and artifact out | Current run, GCP VM, commit `f0a5f10`, with containment grouping and passage-stage: [`pipeline-run-vm.log`](docs/evidence/pipeline-run-vm.log), [`pipeline-ps-vm.txt`](docs/evidence/pipeline-ps-vm.txt), [`running-instances-gcp-ps.png`](docs/evidence/running-instances-gcp-ps.png). Earlier run, laptop, 13 Oct: [`pipeline-run.log`](docs/evidence/pipeline-run.log), [`pipeline-ps.txt`](docs/evidence/pipeline-ps.txt), [`pipeline-curl.txt`](docs/evidence/pipeline-curl.txt) |
| One retrieval, query to context | [`retrieval-trace-lcr.md`](docs/evidence/retrieval-trace-lcr.md): one organization's letter from raw record to ranked rule passages, with the request, the response and the log line |
| RAG pipeline runs (chunking, embedding, loading) | [`docs/evidence/rule-passages/`](docs/evidence/rule-passages/README.md) |
| App skeleton: UI calling the backend | [`ui-calling-backend.png`](docs/evidence/ui-calling-backend.png), [`docs/evidence/frontend/`](docs/evidence/frontend/README.md) |
| Mock-up / wireframe | MS2 wireframe [`docs/wireframe.png`](docs/wireframe.png) (source [`wireframe.html`](docs/wireframe.html)), screenshot of the running page [`rule-page-section-open.png`](docs/evidence/rule-page-section-open.png), MS1 mock [`docs/mock.png`](docs/mock.png). What changed: [From the MS1 mock to the MS2 wireframe](#from-the-ms1-mock-to-the-ms2-wireframe) |
| Data versions | [Data versions](#data-versions) above |

### Changes since Milestone 1

After MS1 we ran the plan on full dockets: eight tests on seven dockets from five agencies.

| | MS1 | Now | Why |
|---|---|---|---|
| Core question | Who is behind a comment campaign? | Who argued about which part of the rule, and what did they ask for? | Same topic, data and user |
| Grouping form letters | The main modelling problem (MinHash, tuned embeddings) | A simple step before linking: exact match, then shared phrases (#74) | A plain copy detector caught 96 to 99% of campaign mail on two full dockets in prototype runs, and grouping finds 18 of 20 campaign letters on the MS2 sample |
| Linking a letter to the rule | A secondary feature | The core. Passages linked to rule sections | Search finds the right section 53% of the time and a large model 75%, so methods differ here |
| Unit of analysis | A campaign | A passage of about 120 words | One letter argues about many sections |
| App | Campaign view | Rule page: the rule's sections with citing counts; click one to read the passages | The analyst starts from the rule |
| New containers | | `passage-stage`, `api-service`, `frontend` | |

Dropped after testing: five role-playing agents forecasting which sections draw comment did no better than one model call and cost 4.7 times as much. The FCC case study is not in MS2.

#### From the MS1 mock to the MS2 wireframe

![MS2 wireframe](docs/wireframe.png)

The wireframe is the page the app skeleton serves now, with numbers from the running app on the lead and copper rule.

| MS1 mock | MS2 wireframe | Why |
|---|---|---|
| 1. Docket overview: comment totals, weekly chart | 1. The rule's sections, each with how many comment passages and letters cite it | The analyst starts from the rule |
| 2. Campaigns table, by sponsor | Not on the page. Grouping still runs in `campaign-builder` | Grouping became a step before linking |
| 3. Campaign evidence: sponsor, signer checks | 2. One section: the passages that cite it, quoted word for word | One letter argues about many sections, so the passage is the unit |
| | 3. The letter on regulations.gov, unhighlighted | We only open that page in a new tab |

### Targets, uncertainty, scope and risks (MS2)

From the MS1 feedback: absolute targets next to the baselines, how uncertainty is reported, which goals
are stretch, and the misuse and presentation risks. **The targets are proposals for the team to agree on
before the MS2 presentation.**

#### Targets

| Measure | Target | Where we are |
|---|---|---|
| Linking: right section first, on held-out passages that cite one | At least 69%, aim 75% | Large model 75.4% (69.5 to 81.5). Small model 69.0% (62.3 to 75.5). Our reranker 65.9% (59.3 to 72.2). Hybrid search 53.0% (45.8 to 60.2). 232 passages, seven dockets, prototype runs |
| Reading cost | At most $5 per 1,000 passages, keeping at least 94% of the large model's accuracy | Cascade 71.1% (64.8 to 77.4) at $4.82, against $19.58 for the large model alone. The cutoff was chosen on the same passages, so it is set again on held-out data |
| Quotes shown to users | 100% verbatim in the source letter, checked by code | 683 of 683 in the reading prototype, after one retry |
| Grouping: B-cubed F1 on letters EPA grouped | At least 0.90 | Met on the sample. Containment grouping (the default) finds 18 of 20 campaign letters, in one group per campaign, F1 0.91 ([evidence](docs/evidence/campaign-builder/containment.md)). Exact match found 2 of 20, because those campaigns are personalized |
| `/retrieve` latency | p90 at most 250 ms on a laptop. Cloud Run target set at MS3 | p90 119 ms, p50 67 ms, p99 192 ms over 200 real passages ([evidence](docs/evidence/api-service/retrieve-latency.json), `scripts/retrieve_latency.py`) |
| Serving cost per request | No model call at request time | Met. The API reads a stored index. Model cost is paid once per docket in batch: about $17 for the lead and copper docket's 896 passages with the large model, about $4 with the cascade |
| One-command run on the sample | Under 5 minutes from a fresh clone | Partly met. Fresh clone on a laptop on 20 Oct, images already built: about 70 seconds, embedding the 1,108 rule passages in under a minute. On the 19 Oct VM rerun: about 16 minutes, about 4 building images and about 12 running, most of that embedding on the VM's CPU ([evidence](docs/evidence/README.md)) |

For reference, two of us labeled the same 30 passages without seeing each other's answers and gave the same
label on 21 (95% interval 51% to 85%). A model scored against one reader cannot meaningfully beat the rate at
which two readers agree.

#### How uncertainty is reported

- Every accuracy has a 95% interval from 2,000 bootstrap resamples of **organizations** within each docket.
  Passages from one letter are not independent, so resampling passages would make intervals too narrow.
- Results are reported per docket across the seven dockets, and pooled. The dockets play the role the
  sponsor folds played in MS1: a method that only works on one docket shows up as a spread.
- Two methods are compared on the same passages, as a paired difference with its interval. In the linking
  test the large model beat hybrid search by 22.8 points (14.9 to 30.4) on the same 232 passages.
- Small hand-checked sets get exact binomial intervals, as above.
- A target counts as met when the lower end of the interval clears it, not the point estimate.

#### Core and stretch

| Core: in scope for MS2 to MS5 | Stretch: only if the core is on time |
|---|---|
| One-command pipeline, DVC, CI | MCP server |
| Grouping by shared phrases | Showing conflicts between positions to users |
| Passage stage and citation links | A distilled linker that beats the hosted small model |
| Reader with the small-then-large cascade and the quote check | Topic-level linking (preamble mapped to provisions) |
| API and rule page | Reworded-letter stress test of the grouper |
| A Vertex AI training run tracked in W&B, Cloud Run, Kubernetes | Running every open rule |
| | Analysts using it, with their corrections feeding training |

#### Risks and responsible use

- **The paste-a-comment endpoint** (`POST /retrieve`) takes any text up to 50,000 characters and returns rule
  passages. It makes no claim about who wrote the text. Request bodies are not logged or stored: the server
  logs the client address, method, path and status, never the text. A public deployment adds a rate limit.
- **People.** Signer names are hashed with a secret key and never stored or shown in clear. Nothing is
  reported per person. Organizations are named because they file in their own name. The system never says a
  comment or campaign is fake: a missing sponsor or a form letter is not evidence of fraud.
- **Presenting model output.** Every claim on the rule page carries a word-for-word quote and a link to the
  original letter. Model-made links are marked as such. A passage that is not about one provision is kept
  apart, never forced onto a paragraph. Conflicts are shown only after a second check. Numbers come with
  their intervals, and counts say whether they count letters or people.
- **Text in letters is data, not instructions.** Attachments can contain text aimed at a model. The reader
  treats them as evidence only, and a quote that is not in the source letter is dropped by code.

### Milestones

| Milestone | Due    | Scope                                                                 |
| --------- | ------ | --------------------------------------------------------------------- |
| MS2       | 20 Oct | Containers, one command, DVC, rule passages in ChromaDB, passage stage, baselines, hand check, API and rule page |
| MS3       | 12 Nov | Shipped: the trained linker, trained on Vertex AI and tracked in W&B; a Vertex AI pipeline with a promotion gate; the API with `POST /link` on Cloud Run; request logging |
| MS4       | 1 Dec  | Shipped: Oversight, the application, with rule search, Iris and rule requests; CI with unit, integration and browser tests; the design document; the reworded-letter test |
| MS5       | 15 Dec | Shipped: Oversight on GKE with Pulumi and an autoscaler; CI/CD that deploys on merge to `main`; the rule intake job; the comment analysis, response workspace and `/my-comment`; the zero-shot baseline; the video and the blog |
