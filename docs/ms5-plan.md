# MS5 plan

MS5 is due at 10:00 PM ET on 15 Dec 2026, with no late submissions. The showcase is on 14 Dec. This
document lists every action item for MS5, grouped by area. Sections A to D are required by the
MS5 spec; sections E to H are product and research work planned for MS5; section I lists what is
deferred past MS5.

Each action item has an ID, an owner where one is recorded, what to do, and how to tell it is done.
To work on an item with a coding agent, give it the item together with "Rules for agents" and
"Background".

## Decisions (11 Dec 2026)

These decisions resolve the differences between this plan and the MS5 columns of
`docs/ms4-agent-plans.md` (the "platform plan"). They follow the MS5 spec and the lectures (L14,
L15, L17, L19, L20, L21, L22), none of which covers Argo.

| Question | Decision | Replaces (platform plan) |
|---|---|---|
| Where Oversight runs | GKE Autopilot, deployed by GitHub Actions on merge to `main`. The Cloud Run service stays up, from the same image, as the fallback until sign-in works on GKE | - |
| Processing requested rules | A Cloud Run Job, started hourly by Cloud Scheduler | An Argo workflow per docket; Pub/Sub with KEDA workers |
| The watcher | Stays a Cloud Run job on Cloud Scheduler | A GKE CronJob |
| Email | Resend, which the code already uses | SendGrid or SMTP |
| The Copilot | Runs inside Oversight's server and streams, as Iris does; heavy precomputation runs as a batch Cloud Run Job | An agent gateway on GKE, one Argo step per section |
| `api-service`'s rule index | Stays in the image | Cloud SQL with pgvector, or Chroma as a service |
| Oversight's rule data | Stays baked into the image | A GCS mount (deferred, I1) |

The same images run as Cloud Run Jobs or as Kubernetes Jobs, so a job can move onto the cluster
later without rework. The spec's scaling demonstration uses Oversight's replicas and HPA on GKE.

## Rules for agents

- Write a plan and wait for approval before changing anything. Do not run anything in the
  background.
- Do not stage, commit or push unless the person running the session asks.
- Never print or commit `API_DATA_GOV_KEY`, database URLs, API keys or other secrets.
- GCP changes that need an Owner (IAM grants, service accounts, Scheduler jobs, quotas) are written
  as exact `gcloud` commands for a person to run, not run by the agent.
- Python is plain and readable, tests use small hand-worked fixtures, and `uv run ruff check`,
  `ruff format` and `pytest` pass.
- Report numbers as measured, and state what was not run.

## Background

- **Repository and branches.** `aidaneichman/AC215_Undersigned`. MS3 and MS4 work is on
  `milestone4`; `main` is still at `d18c19b`, the MS2 merge, until A1 is done.
- **GCP.** Project `ac215-undersigned`, region `us-central1`. The bucket
  `gs://ac215-undersigned-data` holds the DVC data and `serving/{linker,index,passages}` for
  `api-service`; new data goes under a new prefix such as `oversight/`. All services run as the
  default compute service account, which has the Editor role.
- **Live services.**
  - `outcome-graph` (Oversight) on Cloud Run, at
    `https://outcome-graph-658318685216.us-central1.run.app`, the URL authorized for sign-in.
  - `undersigned-api` (`api-service`) on Cloud Run, private behind IAM.
  - Cloud SQL Postgres `oversight-db`, with its URL in Secret Manager as `oversight-database-url`.
  - The `oversight-watcher` Cloud Run job, run daily at 07:00 UTC by Cloud Scheduler.
- **Oversight's rule data.** `outcome-graph/deploy.sh` bakes each rule's built files (`graph.json`,
  `details.json`, vectors, `rtc.pdf` and others) into the image. These files are not in the
  repository or in DVC; the full set exists only in the live image and on Aidan's machine. The
  code-only deploys of 2 Dec built `FROM` the live image's digest and replaced `src/` and
  `web/dist`, so the data carried over.
- **Rule intake today.** A user requests a docket and an admin approves it. Someone then runs
  `outcome-graph/src/jobs/process_request.py` by hand. It checks that the rule is final and finds
  the agency's response-to-comments document on Regulations.gov (about 88% found and 96% correct on
  significant EPA rules). With `--build` it runs `response-index`, `extract.py` and `assign.py`
  (both through `claude -p`, which needs a personal Claude Code login) and `build.py`. It then marks
  the rule ready and notifies followers, by email only if `RESEND_API_KEY` is set.
- **Model access.** The project's Vertex AI quota for Claude was 0 on 6 Nov, so Iris uses an
  Anthropic API key. Check the quota before relying on Claude through Vertex.
- **Keys.** `API_DATA_GOV_KEY` (Regulations.gov) exists only in local `.env` files.

---

## A. Deployment to Kubernetes (spec)

**A1. Merge `milestone4` into `main`.** The spec grades `main`, and B3 deploys from it.
Done when `main` contains `milestone4` and CI passes on it.

**A2. Create the GKE cluster and Oversight's resources with Pulumi** (L20). Create an Autopilot
cluster in `us-central1`, and deploy Oversight as a Deployment and a Service with images from
Artifact Registry. Done when Oversight's pods run on the cluster and `pulumi up` reproduces the
setup.

**A3. Serve Oversight over HTTPS with working sign-in.** Do this first within A, because it is the
main risk. Google sign-in requires the URL to be on Identity Platform's authorized domains, over
HTTPS; a bare load-balancer IP may not qualify, so plan for a domain and a Google-managed
certificate on an Ingress. Done when a user can sign in on the GKE URL.

**A4. Connect Oversight on GKE to Cloud SQL.** Run the Cloud SQL Auth Proxy as a sidecar and use
Workload Identity, with one Google service account per role instead of the default Editor account.
Read secrets from Secret Manager. Done when teams, requests and notifications work on the GKE URL.

**A5. Decide how the deployed image gets Oversight's rule data.** The data is not in the
repository, so an image built from the repository has no rules. Either the build starts `FROM`
the current live image (as on 2 Dec), or the rule files are first copied to the bucket and the
build reads them from there. Done when an image built by B3 serves every current rule.

**A6. Run `api-service` and ChromaDB on the same cluster.** Oversight can then call `api-service`
at an internal cluster address, without an ID token or IAM grant, which issue #123 (the Sections
tab calls `api-service`) needs. Done when `api-service` answers inside the cluster.

**A7. Record the scaling demonstration.** Scale Oversight's Deployment up and down with
`kubectl scale --replicas`, then add an HPA (L19) and show it scaling under load. Done when the
commands and screenshots or logs of the replica counts are in the README.

**A8. Choose the showcase URL.** Keep the Cloud Run service `outcome-graph` running from the same
image until the GKE URL passes sign-in, Iris and a rule page. Done when the URL for the QR code
(D5) is fixed and tested.

## B. CI/CD (spec)

**B1. Run unit tests for every container.** CI already runs ruff and pytest with coverage for each
container that has a `uv.lock` and a `tests/` folder, plus the React frontend and Oversight's
Playwright tests. Check that no container is missed, and add linting and unit tests for
Oversight's web code (issue #126). Done when every container's tests run in CI.

**B2. Run integration tests on every pull request.** The `integration` job runs
`api-service/tests/integration` against the compose stack. Make sure it runs on `pull_request`,
and add tests for Oversight's API. Done when a pull request reports integration results for both
APIs.

**B3. Deploy to the cluster on merge to `main`.** A GitHub Actions job builds and pushes the images
and deploys them (with Pulumi, as in L21 and L22, or `kubectl apply`). The runner authenticates
with Workload Identity Federation, not a key file. Depends on A2 and A5. Done when a merge to
`main` updates the running pods.

**B4. Raise API and backend coverage to 70% of lines and enforce it.** MS4 required 50%, and issue
#96 (Aidan) is still open. Add `--cov-fail-under=70` for each backend container. Done when CI fails
below 70% and every backend container passes.

**B5. List what lacks tests.** The spec asks for the functions and modules without tests to be
documented. Done when the list is in `docs/testing.md` or the README.

## C. Gated retraining (spec)

**C1. Train the served recipe in the pipeline.** `linker-train/vertex/pipeline.py` still trains the
plain `in` recipe, not `in-pre` with `preamble_queries`, so a pipeline run does not reproduce the
served model. Switch it. Done when a pipeline run reproduces the served model's test accuracy.

**C2. Start retraining on new data or a code change.** New citing letters from a new docket are the
new data. Trigger the pipeline from GitHub Actions when the linking set's DVC pointers or
`linker-train/` change. Done when such a change starts a pipeline run.

**C3. Document the gate.** The gate compares a new model with hybrid search and with the served
model. Write its metrics and thresholds into the README. Done when the README states them.

**C4. Deploy a promoted model.** A promoted model is written to
`gs://ac215-undersigned-data/serving/linker/`. Make `api-service` load it on its next deploy, or
document how it does. Done when a promoted model is served without manual steps.

## D. Deliverables (spec)

**D1. README on `main`** with prerequisites and setup, deployment instructions, usage with
examples, and known issues and limitations.

**D2. Video**: 6 minutes, MP4, at least 720p, covering the problem and solution, the architecture,
a live demonstration, and the challenges and how they were solved. It is 50% of the grade.

**D3. Blog post**: 600 to 800 words for a general audience, with visuals, covering the problem,
solution, technical approach and impact. It is 30% of the grade.

**D4. Self and peer review forms**, one per team member.

**D5. Showcase on 14 Dec.** The team has a one-hour booth slot. The application must work on GCP at
a public URL, with a QR code that links to it (A8). Monitors are provided for most teams; other
equipment is the team's responsibility.

**D6. Submission** of the repository link, video file, blog link and forms through the course
portal by 10:00 PM ET on 15 Dec.

## E. Rule intake without a laptop

These items make an approved request turn into a built map with no one running a command. Until
I1 is done, a built rule reaches the live site only through a new image (A5).

**E1. Add a Vertex AI backend to `extract.py` and `assign.py`.** Select it with
`--backend {cli,vertex}` and `--model`. Default to Gemini through the `google-genai` SDK with a
JSON response schema matching what each step parses today; Claude through Vertex is an option only
if its quota is raised. Keep the per-batch cache files, the word-for-word quote check, and the
`--budget` caps, with cost computed from token counts and a dated price table. Done when both
steps run with `--backend vertex`.

**E2. Evaluate the Vertex backend before making it the default** (L17). Run it on lead and copper
(`EPA-HQ-OW-2022-0801`) and compare with the existing Opus outputs (`raw/*.json` and
`assign/*.json`, which Aidan has). Report verdict agreement per matched ask, the share of quotes
verified, and ask and side agreement for `assign`. Done when the table is written and the default
is chosen from it.

**E3. Build a job image.** It contains `response-index`, `outcome-graph`, `poppler-utils` for
`pdftotext`, and the `BAAI/bge-small-en-v1.5` embedding model, and runs `process_request.py`.
Done when the image runs `process_request.py --help`.

**E4. Give the job its data.** Mount the bucket at `/app/data` as a Cloud Storage volume, or sync
the docket's folders down and up around the run. Done when a run reads its inputs from and writes
its outputs to the bucket.

**E5. Create the `oversight-build` service account and Cloud Run Job** (Owner). The account needs
Vertex AI use, Cloud SQL client, access to the two secrets it uses, and object access to the
bucket. The job runs one task with a one-hour timeout. Done when
`gcloud run jobs execute oversight-build --args=--docket,EPA-HQ-OAR-2020-0430,--build` writes that
rule's `graph.json` to the bucket and logs the run's cost.

**E6. Let a build run without a database.** `watch_rules._build` calls `db.q` unconditionally;
guard those calls with `db.enabled()`. Done when a build succeeds with no `DATABASE_URL`.

**E7. Store `API_DATA_GOV_KEY` in Secret Manager** as `api-data-gov-key` (Owner), readable only by
`oversight-build`. Done when the job reads the key from the secret.

**E8. Check the job's database access.** `--approved` reads requests from Postgres and writes to
`requests`, `rule_follows` and notifications. Done when the job's database role can do all three.

**E9. Run the job hourly** with a Cloud Scheduler job (Owner), whose service account can invoke the
job. Done when approving a request leads, within the hour, to "found" or "couldn't build", a note
on the request and a notification, with no command run.

**E10. Prevent repeated and runaway builds.** Skip requests whose history already has a pipeline
note for their current state, and cap builds per hour (for example 3). Keep `--build` off by
default until a budget is agreed, or add a per-request "build approved" flag for the admin. Done
when a second scheduled run does not reprocess a request.

**E11. Turn on email.** Set `RESEND_API_KEY` as a secret, and check whether Resend sends to other
addresses without a verified sending domain. If it does not, rely on in-app notifications. Done
when a follower receives the notification by the chosen channel.

**E12. Show the schedule on the admin page**: "Processing runs hourly; last run <time>", instead of
implying that the admin advances requests by hand.

**E13. Collect only the comments a response document cites.** `entries.parquet` lists each
response's comment IDs (`record_ids`). Add a mode to `data-collector` that fetches a list of IDs
(`GET /v4/comments/{id}?include=attachments`, at most 1,000 requests per hour per key), process
them into `letters.parquet` with `data-processor`, and run this as a step between download and
`response-index`, with its own request cap. Done when a build reports how many excerpts were found
in the letters.

**E14. Name the commenters.** From each fetched comment's metadata, write `commenters.parquet`
(record ID to organization), and have `response-index` fill `entries.organization` from it when the
document gives no name. Follow `CONTRIBUTING.md` on hashing individual signers' names. Done when
copper smelting's map names its roughly 20 cited commenters instead of "Unknown".

## F. Analysis view and response workspace for agency staff

Agency staff receive thousands of letters, mostly campaign copies, and must consider every
significant comment before a deadline. These items support that work, including for rules that
have no response-to-comments document yet or are still open for comment. The knowledge graph
mockup (`kg-mockup.html`, from Aadil) is the reference for the graph's look and side panel, but not
for its layout.

**F1. Landing page with five views.** A toggle between rule sections (a searchable list), topics (a
grid), organizations (searchable), commenter type (small entities, states and local governments,
tribes, industry, advocacy, individuals) and issues. An issue is a specific claim that a response
answers; topics group issues. Commenter type is a view of its own because small entities, states
and tribes each require their own analysis from the agency.

**F2. Item page with a capped graph.** Selecting any item opens a compact graph with that item at
the centre and the items connected to it around it. Spokes are issues or groups, never single
comments. Show only the spokes with the most independent backers (campaign copies counted once),
as many as fit at a readable label size, and fold the rest into one "+N more" node that opens the
list.

**F3. Working queue.** Under the graph, list the item's issues ranked by independent backers,
sortable, each with its status (unassigned, drafting, in review, final) and assignee.

**F4. Editable topics and issues.** Staff can rename, merge and split topics and issues, and every
view updates. For rules without a response document, topics and issues come from clustering, which
recovered only 23% to 34% of the agency's points in the argument-graph pilot.

**F5. Topic icons.** Match each topic label to the names and tags of an open line-icon set (Lucide,
ISC licence, or Tabler, MIT licence) by embedding similarity; use one generic icon when no match
passes a threshold. Cache icons by normalized label and look in the cache first. Icons appear on
the topic grid only.

**F6. Coverage of every comment.** Each letter is assigned to at least one issue, campaign copies
are recognized and assigned as one, and a coverage meter shows the letters not yet assigned.

**F7. Response workspace per issue**, in a separate page opened from the queue. It shows
representative quotes checked word for word against the letters, every comment ID that raises the
issue, any data or alternatives commenters offered, and how the agency answered similar issues on
past rules (from Oversight's data). Staff write the response there.

**F8. Copilot beside the workspace** (plan 3 of `docs/ms4-agent-plans.md`). It proposes options and
drafts, running inside Oversight as in the Decisions. No Copilot code exists yet: plan 3's MS4 work
(the `copilot/` package, its tool layer, and argument groups with citations) was not built, so F8
starts from the argument-graph's claims and issues, the linker, Oversight's asks and verdicts, and
Iris's agent (`outcome-graph/src/agent.py`). Before staff finish, it checks that every
issue has a response, every cited comment ID exists, every quote matches its letter, and every
response that says the agency revised a section matches a change in the rule text.

**F9. Google Docs and Word.** First test whether the workspace can write to a Google Doc through
the Docs API with the user's Google sign-in, and to Word through an Office add-in; a `.docx`
download is the minimum. Report what works before building on it.

**F10. Evaluate the Copilot** by replaying EPA's lead and copper responses, as plan 3 describes
under "How we know it works".

**F11. Assignment and tracking** (Aidan). Assign issues to staff by section, with status and a
countdown to the deadline, on the existing Teams feature. F3 shows the status and assignee it
stores.

Done when, on lead and copper, all five views open, each item page shows a capped graph and a
ranked queue, topics show icons, and an issue opens in the workspace with its quotes, comment IDs,
precedent, the coverage meter and the Copilot's checks.

## G. Other MS5 work from the plans

**G1. Reader** (Andrew, issue #99). The small model answers first and the large one when it is
unsure, with the quote check; GEPA tunes its prompt; its review page is inside Oversight. Under the
Decisions it remains a batch Cloud Run job rather than Pub/Sub and KEDA workers; Andrew to confirm.

**G2. Preloaded rules.** Build popular rules in advance, with search counts choosing which.

**G3. Transfer docket.** The README's MS5 scope lists the transfer docket, `EPA-HQ-OAR-2017-0355`
(Clean Power Plan repeal), without saying what it should deliver. Agree its scope with the team.

**G4. Multi-label linker, check the labels first.** Each example in the frozen linking set has one
`section` label. Find out how passages that cite several sections were entered (once per section,
or once with one section) in `linker-train/src/linker/data.py` and `linker-train/hill/build.py`,
since this affects how the current 65.5% top-1 and any multi-label result are read.

**G5. Multi-label read-out.** Keep the model and its top-1 result unchanged. From the same scores,
return a primary section and any other sections within a margin of the top score. No new model is
needed.

**G6. Multi-label evaluation.** The gold set is the passages that cite two or more sections (185 of
856 citing passages on lead and copper), with their citations masked. Choose the margin on a
validation split. Report precision, recall and F1 per passage, exact-set match and the mean number
of sections predicted, against hybrid search allowed the same number of guesses. Do not report
"any predicted section matches" as accuracy, because predicting more sections always raises it.

**G7. Agreement ceiling.** Two people label the same sample of passages with all the sections each
concerns. Their agreement bounds what a model can reach, and shows how often a passage concerns a
section it does not cite.

**G8. Use the multi-label links** as "also about" on the Sections tab and as model-linked edges in
F2's graph, each shown with its score. Retrain with a multi-label loss only if G6 shows the
read-out is not good enough.

## H. Low priority

**H1. Daily digest while a rule is open for comment**: new letters, new campaigns and issues not
seen before.

**H2. Candidates for significant comments.** Flag comments that bring new data, legal arguments,
cost or feasibility evidence, or alternatives, for a person to confirm. The flag only ranks, since
the argument-graph pilot found its `evidence_type` flag unreliable as a measure of significance.

**H3. Read-only public version** of F: what was raised, and how each issue was answered.

## I. Deferred past MS5

**I1. Serve built rules from the bucket.** Mount the bucket into Oversight on GKE (the GCS FUSE CSI
driver, not yet checked on Autopilot) so a built rule appears without a new image. This requires
copying every current rule's files out of the live image into the bucket, making every loader
handle a rule that appears while Oversight is running (`coach.py` must skip rules without
`rule_diff.parquet`), measuring load times through the mount, letting `deploy.sh` accept a rule
without `rule_diff.parquet`, and using one data root for the build job and the service.

**I2. Move `api-service`'s rule index to a shared store**, with a version per rule.

**I3. Argo workflows, Pub/Sub with KEDA, a GKE CronJob for the watcher, and an agent gateway**,
replaced in MS5 by the Decisions.

**I4. Generating the agency's full response-to-comments document**, judged too ambitious.

**I5. Collecting every letter in a docket for campaign sizes.** E13 collects only the cited
comments.
