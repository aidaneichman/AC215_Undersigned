# Undersigned after MS3: three plans

Draft, 26 Nov 2026. Three additions that build on what Undersigned already has (the section linker
behind `POST /link`, Oversight's outcome ledger, argument-graph, response-index, campaign grouping,
the monitoring). None of them replaces a part of the current system. Each part becomes a tool the
new pieces call.

| # | Plan | One line | Owner |
|---|---|---|---|
| 1 | Reader cascade | Close calls from `/link` get a second, stronger reader instead of a flag nobody acts on | Team, open |
| 2 | Rule intake and watch | Search any federal rule; ready rules open at once, others are requested, processed over a few days, and the requester is emailed | Team, open |
| 3 | Copilot | An agency analyst gets, for each group of comments, the sections to cite, the precedent, the options and a recommendation, then a cited draft | Team, open |

Plan 1 is a tool plan 3 calls. Plan 2 decides which rules the other two can work on: today that
is one rule live and six offline.

Dates: MS4 is due 1 Dec and MS5 on 15 Dec (README, Milestones). The README puts GKE in MS5, so each
plan below has a first version that runs on what we already use (Cloud Run, Vertex AI, Cloud SQL)
and a GKE version for MS5.

---

## Shared pieces

These are built once and used by every plan.

**Tool layer (MCP).** One MCP server per data source, each a thin wrapper over code we already have:

| Tool | Wraps | Returns |
|---|---|---|
| `link_sections(text, docket_id, k)` | `POST /link` | Ranked sections, margin, evidence text |
| `rule_text(docket_id, section_ref)` | rule-passages index | The section's text, heading, citation, page |
| `similar_asks(text, rules?)` | Oversight ledger (`find_similar_asks`) | Past asks with the agency's verdict, verified quote, rule change |
| `ask_detail(id)` | Oversight ledger (`get_node`) | One ask or topic in full |
| `claims(docket_id, section_ref)` | argument-graph | Claims on a section, with quotes, letters and campaigns |
| `campaigns(docket_id)` | campaign-builder | Campaigns with sizes and templates |
| `rule_diff(docket_id, section_ref)` | response-index | Proposed vs final text for a section |
| `verify_quote(quote, source_id)` | `quote_ok` (outcome-graph) | True only if the quote is in the source word for word |

Every agent in plans 1 and 3 gets its tools from this list, so a fix in one tool reaches all
of them, and every call is logged the same way.

**Models.** Claude through Vertex AI, called with the workload's service account, so there is no
API key. Haiku for cheap steps, Sonnet for reading and judgment, Opus only where a plan says so.
**This needs Vertex quota for Claude, which was 0 on 6 Nov. Check it before anything else.**

**Agent framework.** LangGraph for the loops that keep state (the copilot). Plain
Python functions where there is no loop (the reader). DSPy with the GEPA optimizer for prompts that
have a labelled metric.

**Verification.** Nothing an agent writes reaches a user without a code check: quotes word for word
(`quote_ok`), section refs that exist in the rule's index, and record IDs that exist in our data.
An agent output that fails is retried once with the failures named, then dropped and counted.

**Observability.** Each agent run logs one JSON line per step (agent, tool, model, tokens, cost,
latency, verifier result), the same pattern as the API's request log, so the existing Cloud
Monitoring setup can chart and alert on it. Traces in Langfuse (on the cluster in MS5) or W&B Weave.

**Platform (MS5).** One GKE Autopilot cluster: a batch pool that scales to zero, a small always-on
pool for the gateway and stores, and a GPU pool only if plan 2 retrains the linker. Argo Workflows
for multi-step jobs, KEDA on Pub/Sub for queue workers, an HPA on the gateway, Workload Identity
with one service account per role (this also retires the Editor role the API and pipeline run with
today).

---

## 1. Reader cascade

### Why

`/link` already flags the least sure 20% of its answers (`needs_reader: true`), but nothing acts on
the flag: no queue, no second opinion, no person. The cascade was the design from the start, and
replayed offline on saved Sonnet answers it scores **70.7% top-1 at $1.33 per 1,000 passages**,
against 65.5% for the linker alone and 75.4% for Sonnet on everything ($19.58). This plan builds it.

### Who uses it, and how

- **Batch callers** (the copilot, plan 2's pipeline): send passages, get final links back
  with a `decided_by` field (`linker`, `reader_small`, `reader_large`, `human`).
- **The API:** `/link` keeps answering in about 0.2 s. A new `POST /link/read` returns the reader's
  answer for one flagged passage (seconds, not milliseconds). Clients choose which they need.
- **A reviewer** (a teammate for now) sees the passages the readers could not settle, in a small
  review page, and picks the section.

### Features

1. **Small reader.** Haiku gets the passage and the linker's top 3 sections, each with its heading
   and best-matching rule text, and answers with one section and a confidence, or "unsure".
2. **Large reader.** Passages the small reader is unsure about go to Sonnet with the top 5.
3. **Checks.** The chosen section must be one of the candidates; any rule text the reader quotes
   must pass `verify_quote`.
4. **Human queue.** If both readers are unsure, or the large reader disagrees with the linker by more
   than one rank, the passage goes to the review queue. The reviewer's choice is stored with the time
   it was made. These are labels for monitoring and retraining.
5. **Prompt optimization.** GEPA tunes both reader prompts on the training passages, scored by top-1
   on a validation slice and penalized by cost. The frozen 490 test passages are never shown to it.
6. **Monitoring.** Escalation rates, reader agreement with the linker, cost per 1,000, and human
   queue length, on the existing dashboard, with an alert if the human queue grows for two days.

### Implementation

| Part | MS4 | MS5 |
|---|---|---|
| Reader | `reader/` service: `read(passage, candidates) -> decision` | Same code |
| How flagged passages arrive | Cloud Run job reads a batch file of flagged passages from GCS | `/link` publishes flagged passages to Pub/Sub; KEDA scales reader workers on GKE from queue depth, down to zero |
| Storage | Decisions as parquet in GCS | `link_decisions` table in Cloud SQL |
| Review page | A small FastAPI page behind IAM | Inside Oversight's front end |
| API | `POST /link/read` | Same |

The reader is a stateless function, so it moves from a Cloud Run job to a KEDA worker without
changes. The prompt lives in `reader/prompts/` with its GEPA run recorded in W&B, and the gate from
the linker pipeline promotes a new prompt only if it beats the old one on validation top-1 at no more
than 10% higher cost.

### How we know it works

- On the frozen 490: top-1 and top-5 for linker alone, linker + small, linker + small + large, against
  the offline replay (70.7% at $1.33) and Sonnet alone (75.4% at $19.58).
- Cost per 1,000 passages, split by step.
- Share escalated at each step, and to humans.
- With GEPA vs without, same test set.

### Risks and open questions

- **Vertex quota.** Without it, the only routes are an API key in Secret Manager or nothing.
- The offline 70.7% came from Sonnet answers saved for a different prompt. The live number may differ.
- The human queue needs a person. For the course, the team; later, the user who requested the rule.
- Is 20% the right flag share? The two halves of the test set chose 15% and 0%. Tune it on validation.

### Course fit

L17 (cascades, defense in depth, monitoring a model in production), L15 (promotion gate, now for
prompts), L19 (KEDA scaling on a queue, down to zero).

---

## 2. Rule intake and watch

### Why

Today the backend works for the rules we prepared by hand, and its outcome side depends on EPA
publishing a separate response-to-comments document in one of three layouts we parse. To be a
product, it must take any federal rule a user asks for. This plan merges the docket watch with that
generalization: search any rule, open it at once if we have it, otherwise queue it, process it over a
few days, and email the requester when it is ready.

### Who uses it, and how

1. **Search.** A user types "lead service line" or "PFAS" or a docket ID. Results come from two places
   at once: our catalog (ready or in progress) and live search of the Federal Register and
   Regulations.gov. Sort by relevance or by date. Each result shows a status:
   - **Ready:** opens in Oversight with the map and linking.
   - **Processing:** shows the stage and an estimate, and lets the user join the email list.
   - **Not indexed:** a "Request this rule" button (signed-in users), which shows an estimate first.
2. **Request.** The request is queued. The estimate comes from the comment count Regulations.gov
   reports: comment collection runs at about 1,000 records an hour per API key, so a 1,600-record
   docket takes a couple of hours and a 26,000-record one most of a day, before processing.
3. **Email.** When the rule is ready, every requester gets an email with the link and a short summary
   (comments, campaigns, sections most argued). Failures email the team, not the user.

### What "processed" means for an arbitrary rule

| Stage | Existing code | What changes |
|---|---|---|
| Resolve | none | Map a search hit to a docket, its proposed rule, final rule (if any) and response document (if any) |
| Rule text | rule-passages (Federal Register API) | Run for the requested docket; pick the commented-on document automatically instead of the hand-set `COMMENTED_ON` |
| Comments | data-collector | Same; scheduled across API keys with the estimate shown to users |
| Letters | data-processor | Same; OCR for scanned attachments |
| Campaigns | campaign-builder | Same |
| Passages and citations | passage-stage | Same |
| Uncited links | linker | Preamble pairs built for the new rule (the unseen-rule result: 67.0% on ED with preamble pairs, against 50.0% without), then batch linking and plan 1's readers |
| Agency responses | response-index, Oversight `extract.py` | Three sources instead of one: a separate response document; the final rule's preamble (most rules answer comments there, not in a separate document); or none yet (rule still open) |
| Outcome ledger | Oversight | Asks and verdicts from whichever response source exists, every quote checked; rules with no response yet are marked "awaiting response" |

The response stage is the generalization that matters. **Parser agent:** for a response source in a
layout we have not seen, an agent proposes how to split it into topics and responses, runs the split
on the document, and keeps it only if every topic's text is found in the document and the topics
cover it with no large gaps. Known layouts skip the agent.

### Catalog, cache and watch

- **Catalog table** in Cloud SQL: docket, title, agency, dates, comment count, status, stage, version,
  requesters, last update.
- **Preloaded rules:** the most-commented and economically significant rules of the last few years,
  chosen by comment count and by how often users search for them. They are processed ahead of demand
  so search hits them as Ready.
- **Watch:** a daily job (Oversight's existing rule watcher, extended) checks the Federal Register for
  new final rules and response documents on catalog dockets, and for new proposed rules above a
  comment-count threshold. A final rule on an "awaiting response" docket reprocesses its response
  stage and emails the requesters again.
- **Cache policy:** processed outputs live in GCS by docket and version; the API loads a rule's index
  on first use and keeps the busiest rules in memory.

### Implementation

| Part | MS4 | MS5 |
|---|---|---|
| Search | `GET /rules/search?q=&sort=relevance|date` in the API: catalog first, then Federal Register and Regulations.gov search, merged and deduplicated by docket | Same, with search counts feeding the preload list |
| Requests | `POST /rules/{docket}/request` writes to the catalog | Same |
| Processing | One Cloud Run job per stage, chained by a coordinator job | An Argo workflow per docket: stages as steps, fan-out per batch of letters, retries, a budget per step |
| Queue | Catalog rows polled by the coordinator | Pub/Sub, KEDA-scaled workers |
| Rule index | Built per docket into GCS | Moves out of the API image into a shared store (Cloud SQL with pgvector, or Chroma as a service), since baking every rule into the image does not scale |
| Email | SendGrid (or another SMTP provider), key in Secret Manager | Same |
| Watch | Cloud Run job on Cloud Scheduler (exists for Oversight) | CronJob on GKE |

**Note on the index move.** Baking the index into the image gave us one immutable artifact per
deploy. With arbitrary rules, each rule's index needs its own version ID in the catalog, and the API
records which version answered each request, to keep the same traceability.

### How we know it works

- Time from request to ready, by docket size, against the estimate shown.
- Share of requested rules that finish without hand work; which stage fails most.
- For rules with a final rule: share of the agency's responses captured, and quote-check pass rate.
- Linker quality on a new rule, from its own cited passages scored with the citation hidden.

### Risks and open questions

- **Regulations.gov rate limits** decide the "few days". More keys help; the estimate must be honest.
- Some response sections are long and unstructured; the parser agent may need a human check for the
  first rule of each agency.
- Very large dockets (FCC 17-108's 24 million filings) need a cap or sampling. Say so on the request
  page.
- Storage and model cost per rule. The ledger extraction cost $25 or less per rule so far; set a
  budget per request.

### Course fit

L15 (multi-step workflows on Vertex and Argo), L14 (jobs vs services, scheduled jobs), L16 (storage
choices: Cloud SQL, GCS, a vector store), L17 (monitoring a pipeline), L19 (KEDA, workflows on GKE).

---

## 3. Copilot

### Why

An agency must respond to every significant comment, or the final rule can be vacated. Today an
analyst reads thousands of letters and drafts by hand. A research agent can do the reading and
the finding for the analyst's side: what to cite, what the agency said before, and what the options
are. The decision stays the analyst's, and the copilot shows its evidence for every option.

### Who uses it, and how

An analyst opens a rule whose comment period has closed and works section by section:

1. **Comment groups.** For each section: the distinct arguments raised, how many letters and campaigns
   made each, and representative quotes with record IDs.
2. **What to cite.** For each argument: the rule sections a response would point to (from the linker),
   the agency's own reasoning for them in the proposed rule's preamble, and, once a final rule exists,
   what changed in the text.
3. **Precedent.** How the agency answered similar arguments on earlier rules, with its verdicts in its
   own words, so the response stays consistent.
4. **Options and a recommendation.** Adopt, partly adopt, decline or clarify, each with its cited basis
   and precedent. The copilot recommends one when the evidence points that way, and says "insufficient
   basis" when it does not.
5. **The analyst decides,** picking an option or writing their own, with short reasons.
6. **Draft.** A response paragraph from the decision: the comment summary, the response, the sections
   cited and any change to the rule text. Every quote and section is checked before it is shown.

### Features

- Consistency checks the analyst can act on: "you chose adopted, but the final text of this section
  did not change"; "a similar ask on LCRR was declined on authority grounds".
- Coverage check: argument groups with no response yet, before the analyst finishes.
- Every analyst decision is stored with its time. These become labels for evaluation and for the
  outcome ledger.
- Export: the drafted responses as a document in the agency's usual layout.

### Agents

A LangGraph graph with a supervisor and five workers:

| Agent | Tools | Output |
|---|---|---|
| Argument grouper | `claims`, `campaigns` | Argument groups per section with counts and quotes |
| Citation finder | `link_sections`, `rule_text`, `rule_diff` | Sections to cite, preamble reasoning, rule changes |
| Precedent researcher | `similar_asks`, `ask_detail` | Similar past asks and the agency's answers |
| Options writer | Outputs of the three above | Options with evidence, a recommendation or "insufficient basis" |
| Drafter | Analyst's decision plus all of the above | Cited response paragraph |

### Implementation

| Part | MS4 | MS5 |
|---|---|---|
| Graph | `copilot/` package | Same |
| Argument groups | argument-graph's claims and issues, as built | Extended to uncited passages via plan 1's readers, so coverage is no longer limited to letters that cite a section (74 of 1,553 on lead and copper today) |
| Serving | Cloud Run, `POST /copilot/{docket}/{section}` | Agent gateway on GKE, each section's run as an Argo step |
| Front end | Oversight page: sections, groups, options, decision box, draft | Saved workspaces in Cloud SQL |

### How we know it works

Replay EPA's real lead and copper response on held-out topics:

- **Citation quality (main metric):** does the copilot cite the sections EPA cited for that ask?
  Oversight already extracted the sections for each ask.
- **Comment summary recall:** share of EPA's comment points the copilot's groups cover.
- **Recommendation agreement** with EPA's verdict, against "always declined" and Sonnet alone (the
  backtest's baselines), reported even if it is only level.
- **Drafts:** fed EPA's actual verdicts as the analyst's decisions, two readers compare the drafts
  with EPA's text for accuracy and citation.

### Risks and open questions

- Recommendations may be weak across rules (the backtest). Within one rule, the agency's answers on
  other topics help (+11.5 points), so the copilot should use them once some responses are drafted.
  Present recommendations as options with evidence, not as answers.
- Comment coverage is the limit until plan 1 reaches uncited passages.
- The tool must not nudge policy quietly: show every option's evidence, never only the recommended one.

### Course fit

L06 and L07 (agents, tools, multi-agent), L05 (retrieval over rule text and the ledger), L18 (MCP as
the tool standard), L17 (verification of generated text, and human-in-the-loop design: the model proposes, a person decides, and
every decision is logged).

---

## Order of work and dependencies

| When | 1. Reader | 2. Rule intake | 3. Copilot |
|---|---|---|---|
| MS4 (1 Dec) | Reader on Cloud Run, scored on the 490; `POST /link/read` | Search endpoint; catalog; one requested rule processed end to end by chained jobs | Tool layer; argument groups and citations on lead and copper |
| MS5 (15 Dec) | Pub/Sub + KEDA on GKE; GEPA; review page | Argo workflow; index store; preloaded rules; email; watch | Options, drafts, front end and evaluation |

Dependencies: plan 3 uses plan 1 as a tool once it exists, and plan 2's catalog for its rule list.
Plan 1 needs nothing new. The GKE platform is shared and should be
set up once, by whoever starts first.

## Before starting

1. Vertex AI quota for Claude (Haiku, Sonnet). Without it, plans 1 and 3 stall.
2. More Regulations.gov API keys for plan 2, or an honest "days, not hours" estimate.
3. An email provider and its key in Secret Manager.
4. A token budget per plan per week, and who pays: course credits or the project.
5. The MS4 and MS5 scope agreed with the team, given 1 Dec.
