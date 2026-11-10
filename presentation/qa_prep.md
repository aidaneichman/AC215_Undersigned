# Undersigned MS3: Q&A prep

Thursday 12 Nov 2026. TF: Alyssa. Study all of it, not only your part.

Facts come from `briefs/facts_stack.md` and `briefs/facts_oversight.md`. If this file and those two disagree, they win.

Repo paths were checked on 9 Nov. "MS3" means the file is on `origin/milestone3` (579166d), the branch we submit. "OA" means it is only on `oversight-app`. Your local `milestone3` may be 5 commits behind, so pull before you practice opening files.

Slide names below are the slide ids in the deck (`n92`, `gate`, `b_why` and so on).

---

## 1. How the Q&A runs

1. We present for about 11 minutes. The script times at 11:06 before pauses and clicks, so plan on 11:45 on the call. The slot is 15, and what is left is group Q&A.
2. Alyssa asks the team first, about the slides and the repo. Whoever presented that part answers first.
3. Then 1-on-1 breakouts. At MS2 these were about 5 minutes and 3 or 4 questions each. Individual Q&A is 3 of your 10 points.
4. Every member answers on every part. "I didn't do that part" fails. So does "Claude did that".
5. You may open the repo. A good answer for someone else's part: "My teammate built most of this. It takes X, does Y, and passes Z on."

Answer shape: first sentence is the answer. Second is the reason. Third, only if asked, is the file. Then stop. One owner, one backup, nobody adds a third layer.

---

## 2. Before the hash, and before Thursday

These make our answers true. None of them is done as of 9 Nov. Each one needs Aidan's decision. Aidan does items 8, 3 and 1 first. Those three are what the graders open. Do not do them yourself. Item numbers are fixed, so "item 6" means the same thing everywhere in this file.

Alyssa and Pavlos grade the repo at the hash, not the slides. Alyssa opens it during Q&A.

Aidan fills the "Wed night" column on Wednesday 11 Nov with "done" or "not done". Every speaker reads it Thursday morning and uses the matching answer. No slide and no speaker says a screenshot is in the repo until its row says done.

### These three cost spec points if not done before the hash

| # | Item | Why it matters | If not done, say | Wed night |
|---|---|---|---|---|
| 8 | Put the W&B run screenshot and a `/link` curl response screenshot in `docs/evidence/` | Deliverable 3 asks for both in the README or under `docs/`. Alyssa asked for the W&B one by name on 6 Nov. Today `docs/evidence/` on `origin/milestone3` has neither. They exist only as deck images | "The run is in W&B project `undersigned-linker`. I can open it now. The screenshot is not in the repo yet." Never point at `docs/evidence/` for it. Livia may add on the training slide "The screenshot goes into the repo before tonight's hash." only if Aidan has told her that is true | not done |
| 3 | Re-save `docs/evidence/cloud-run/link-curl.txt` from the live API | The file and README line 149 still show the old model: margin 0.0001, scores 0.5264 and 0.5263. The slides show 0.0221, 0.567 and 0.5449 | "That file was saved on 28 Oct from the model before this one. The live scores are 0.567 and 0.545. I can run the call now." | not done |
| 1 | Give Alyssa and Pavlos the `run.invoker` role on `undersigned-api` | The spec says teaching staff must be able to reach the service. Access is not granted today, and the slide marks Objective 2 as proven | The slide says "We can add yours." If she offers an account, Rishi says: "Tell us the account now and Aidan runs the command while I finish this slide." Aidan has a terminal open and runs it during the call. Access must be open before the talk ends, because the slide says PROVEN. If done before Thursday, Rishi says the alternate line in the script: "Alyssa, your Harvard account already has it." | not done |

### Also before the hash

| # | Item | Why it matters | If not done, say | Wed night |
|---|---|---|---|---|
| 9 | Make README numbers match the talk | README says 47 API tests (line 545), 5 hours, 0.5264. Talk says 55, about 5 hours, 0.567 | "CI prints 55. The README line is older." | not done |
| 6 | Merge `oversight-app` into `milestone3`, or not | `outcome-graph/` is not on `milestone3`. The submitted commit would hold no Oversight code | The answer slide's script already says "The map is live. Its code is on its own branch, not in today's commit." Aidan drops the second sentence only if the merge is done. In Q&A: "Its code is on the `oversight-app` branch. The MS3 commit is the linker stack." | not done |
| 5 | Pipeline recipe flag: add `--set preamble_queries=true` to `linker-train/vertex/pipeline.py`, or leave it | Today the pipeline trains the older recipe. A rerun would be refused by the gate | Section 7, hard question 2 | not done |
| 12 | README log filter has no severity clause (line 142) | "Show me the errors" needs it | Say the filter from memory, section 5, objective 4 | not done |

### Before Thursday, not in the repo

| # | Item | Why it matters | If not done, say | Wed night |
|---|---|---|---|---|
| 2 | Type one question to Iris on the live site | On 6 Nov the Vertex quota for Claude was 0 and calls returned 429. Nobody has confirmed since | "The Vertex path is wired and deployed. We are waiting on Google to raise the quota. The demo runs locally." The journey slide says "is built to call" until this row says done. Only then may slide and speaker say "calls" | not done |
| 4 | Confirm `passage.json` holds the "not feasible for small utilities" sentence | The terminal image does not show the text behind 0.567 | Do not quote the sentence as the one behind 0.567 | not done |
| 7 | Andrew's and Aadil's MS3 roles. Aidan gets both answers by Wednesday and writes them into section 7, question 8 | Git shows no commits from either since mid October. These are Alyssa's breakout questions. The team slide can only show what is true | "I present this part and I can defend it." Never "I led" unless Aidan and you agreed on it | not done |
| 10 | Check where the Oversight database password comes from on the live service | `deploy.sh` reads Secret Manager but can fall back to a plain env var | Do not claim "in Secret Manager" | not done |
| 11 | Have the Autolab project `undersigned-linker-climb` open in a tab | The 7 runs are not in the repo. Only the task setup is | "The task is in `linker-train/hill/`. The runs are in the Autolab project. I can open it." | not done |
| 13 | Raw terminal captures, or a live terminal on the day | The curl terminal (slide 13) is the real 9 Nov commands with the JSON condensed. The `/docs`, CI and log panels (14, 15) are re-typeset | Section 7, hard question 6 | not done |
| 14 | Two answers from Aidan by Wednesday: has a real user tried Oversight, and who read the misses behind "about 1 in 6". They go into section 7, questions 7 and 15, and into Livia's stage note | Alyssa will ask both. Neither is in the verified facts. Livia puts "about 1 in 6" on screen | Livia hands off: "It was a judgment read in October and it is not saved in the repo. Aidan, that one is yours." Aidan takes it. Never "I will check" | not done |

---

## 3. The 12 questions most likely for the whole team

| # | Question | First | Spoken answer | File to open | Honest weak spot |
|---|---|---|---|---|---|
| 1 | Where does an LLM get called in what you deployed? Is there an API key? | Aidan, then Rishi | "The graded stack calls no LLM at all. Training, the pipeline, the API and the logs run our own small model, so there is no LLM key in it. The one live LLM feature is Iris in Oversight. She is built to call Claude through Vertex AI with the Cloud Run service account, so Iris needs no API key." | `outcome-graph/src/agent.py` lines 92 to 97 (OA) | The one-time rule builds ran offline on a laptop login. `argument-graph/src/backends.py` line 108 (MS3) reads `ANTHROPIC_API_KEY`, and `.env.example` has a line for it. Whether Iris answers live is unconfirmed. Never say "every LLM call goes through Vertex" or "no API key anywhere". The no-key claim is about Iris only |
| 2 | Is the model you trained used in Oversight? | Aidan, then Livia | "No. Oversight's verdicts come from reading EPA's own response document. Our trained model has three jobs: it is live in the API, it flags passages it is unsure about, and it is the bar any new model must beat at the gate." | `api-service/src/linker.py` (MS3) | The two halves of the project do not connect yet. Say it before she does |
| 3 | Walk me through one request to `/link`. | Rishi, then Aadil | "Cloud Run checks the Google token. FastAPI checks the shape of the request. The model reads the first 300 words, scores every section of that rule, and returns the top ones. If the top two are closer than the cutoff, it sets `needs_reader`. Then one log line is written, without the text." | `api-service/src/main.py` line 384, `api-service/src/linker.py` line 98 (MS3) | First pick is right about two times in three. On lead and copper it is 57.5% on 80 live passages |
| 4 | If I ran the pipeline right now, would the new model go live? | Andrew, then Livia | "No, for two reasons. The pipeline still trains the older recipe, about 64.9, and the live model is 65.5, so the gate would refuse it. And going live is a separate script we run by hand." | `linker-train/vertex/pipeline.py` line 35, `api-service/cloudrun/deploy.sh` (MS3) | The pipeline's one full run was the rejected tie. The live model was trained by a standalone Vertex job, then passed the same gate code |
| 5 | Tell me the Autolab story. What did you give it and why did it stop? | Livia, then Aidan | "Autolab is an outside tool you pointed us to. We set up the task: our training code, a rented GPU, 30 minutes a try, no hosted models, and one score on 561 hidden passages. It ran 7 experiments, 5 were new ideas, 1 helped, by 4 answers out of 561. It stopped at our $30 cap." | `linker-train/hill/README.md`, `hill.yaml`, `scoring.py` (MS3) | The runs are not in the repo. Because of the cap, it never scored on our own 490 test |
| 6 | Show me the W&B run. What do you log? | Livia, then Andrew | "Run `linker-1028-2343` in project `undersigned-linker`. We log loss, learning rate, practice score each round, and a table of test predictions. The practice score went from 49% to 74% in 4 rounds, and the laptop run matches it point for point." | README line 86, `docs/evidence/linker-train/vertex/history.json` (MS3) | That curve is the pipeline's run of the older recipe, not the live model. The live model's run is `ls2ekysw`. The screenshot is in the repo only if item 8 is done. If not, open W&B itself |
| 7 | The API is private. How would I call it? Am I on the list? | Rishi, then Aidan | "You log in with `gcloud auth login`, then send a curl with the token from `gcloud auth print-identity-token`. Without a token you get a 403. There is no API key. Access is the Cloud Run invoker role on your Google account. Tell us which account and you are in before the call ends." | `docs/setup.md` line 203, README line 136 (MS3) | Access is not granted today. Only say yes if item 1 is done. The saved curl file shows old scores until item 3 is done |
| 8 | I land on Oversight. Do I log in? What is saved? Where is the map stored? | Aidan, then Aadil | "You can look without an account. Sign in with Google and your chats and drafts are saved in Postgres on Cloud SQL. Signed out, nothing is kept. The map is not in a database. Each rule ships as versioned files inside the app." | `outcome-graph/src/auth.py`, `src/schema.sql`, `src/store.py` (OA) | Code is on `oversight-app` only |
| 9 | Something breaks at 2 AM. What do you check first? What does monitoring miss? | Aadil, then Rishi | "First `/health`, which tells us if the model loaded. Then Cloud Logging, filtered to our service with severity ERROR or above. Then memory, because our first deploy died at 2 gigabytes. What it misses: logs see speed and errors, not wrong answers, and nothing alerts us on its own." | README lines 139 to 142, `api-service/src/main.py` line 349 (MS3) | No alerts. `/stats` resets when the service scales to zero. The 161 requests are mostly our own test runs |
| 10 | What exactly does the gate check? Tell me about the tie. | Andrew, then Aidan | "Two rules. Beat search, and be no worse than the live model. The new model scored 0.64898 and the stored live score was 0.649. Same model, and it was rejected on rounding. We now compare both at the same precision, and 3 tests keep it fixed." | `linker-train/src/linker/promote.py` line 20, `linker-train/tests/test_promote.py` (MS3) | Only the gate decision was rerun on the saved run. The pipeline was not rerun |
| 11 | 68.5, 69.8, 65.5, 65.1. Which number is the model? | Livia, then anyone | "Same model, different exams. On the 232 passages Claude also answered, the live model gets 68.5. On all 490 test passages it gets 65.5. 65.1 is Autolab's own hidden test of 561." | `docs/evidence/linker-train/report-pre/report.md` (MS3) | 69.8 is an offline recipe that is not in the API. Give or take 6 points on the 232 |
| 12 | Your labels come from citations. Why should I trust the test? | Livia, then Aidan | "The section number is hidden before anything is scored, so the model has to read the argument. We split by letter, never by passage, and the test set is frozen. We also hid whole rules: 57.8% with a rule's letters hidden against 65.5% with them." | `linker-train/src/linker/data.py` line 115, `docs/hand-check/README.md` (MS3) | About 1 label in 6 cannot be worked out from the text. That is our own reading of the misses, and the reading is not saved in the repo |

Three answers nobody improvises:

- **"Is 7 points behind Claude a real gap?"** "Claude is ahead by about 7 points on our test, give or take 6. It costs $19.58 per 1,000 passages. Ours has no per-passage cost."
- **"Can I call it right now?"** Only say yes if the invoker role was granted and someone sent a warm-up request.
- **"Is the model at its ceiling?"** "Five new ideas bought 4 answers out of 561, inside the noise. So we stopped tuning this model. A bigger reader buys a few points and costs $19.58 per 1,000."

---

## 4. Why X over Y

Three beats every time: what we picked, what it beat, the one fact that decided it. Rows marked D are in `docs/decisions.md` (MS3). Open that file if you blank.

| We picked | Over | The one fact | What we lose |
|---|---|---|---|
| uv, with a `uv.lock` per container (D) | conda, or pip with requirements.txt | The lockfile pins every version, so every build installs the same thing. It is fast, needs no base environment, and it is what the course template uses | Newer tool, fewer people know it |
| One Docker container per stage (D) | One big container | Each stage has its own dependencies. A failure points at one stage, and one stage can be rerun alone | More Dockerfiles and more build time. One container would be simpler to start, but one bad dependency would break everything |
| DVC with a GCS bucket (D) | git-lfs, or a shared drive | Git keeps a small pointer, the bucket keeps every version, and `dvc pull` restores the exact one a commit names. Laptop and Vertex trained on the same data that way | One more tool, and one person pushes data |
| Fine-tuning bge-small | An LLM on every passage | Claude Sonnet scores 75% at $19.58 per 1,000. That is about $14,000 for all 721,000 passages. Ours scores 68.5% with no per-passage cost | About 7 points of accuracy, give or take 6 |
| bge-small (D) | A bigger encoder | It is the model we already served at MS2 and it runs on a CPU. The tuned copy replaced the untuned one, so no new service | A bigger model might score higher. We did not test one |
| Vertex custom job | A VM, or Colab | The job is an image built from a commit, reading data from the bucket. Anyone can rerun it with `linker-train/vertex/submit.sh`. Nothing bills when it ends. A Colab run lives in one person's notebook | Slower to start than a notebook. GPU quota was 0 |
| W&B | MLflow, TensorBoard | It is hosted, so we run no tracking server, and the course teaches it. Runs from the laptop and from Vertex land in one project | The key has to reach the job. Today it rides as a plain parameter |
| Vertex Pipelines | A cron script | Each step runs in its own container and shows green or red on its own. The gate is a real step, and each step's output is kept | About 5 hours on CPU, and more setup than a script |
| A gate before going live | Always shipping the new model | A worse model cannot reach users. It kept out a model that really was worse, 64.3 against 64.9 | One false rejection, the tie. And a hand step |
| Cloud Run | Cloud Functions | We ship a container with the model and the rule index inside. A function is built for a small piece of code, not a container with a model inside that needs 4 GiB of memory | |
| Cloud Run | A VM | It scales to zero, so idle costs about nothing. A VM bills all day | A slow first request after idle. `/stats` resets |
| Cloud Run | GKE | One small service does not need a cluster. Kubernetes comes at MS5 | Less control over scaling |
| Private | Public | A public endpoint is an open tab on our bill. Callers need a Google token and the invoker role. `PUBLIC=1` in `deploy.sh` flips it | Staff must be added first, and they are not yet |
| ONNX in the API | PyTorch in the API | The API image carries no PyTorch. The exported model gives the same answers to 7 decimal places | An export step. We have no image size number, so do not quote one |
| FastAPI (D) | Flask | It checks requests from the type hints, so a bad request gets a 422 that names the field. It also writes `/docs` for us | |
| Cloud Logging | Prometheus | Cloud Run sends our output there with no extra service. One JSON line per request, so we can filter by route, status and speed | No dashboards and no alerts yet |
| CPU | GPU | Not a choice. T4 quota was 0. On e2-standard-16 a round took about an hour. Laptop and cloud agree on 490 of 490 test answers, so we lost time, not accuracy | Time. No multi-GPU to show |
| Postgres on Cloud SQL | Firestore | Users, conversations, messages and drafts are tables that point at each other. That is relational data | A database instance to run and pay for |
| The map as files | A graph database | The map changes only when we rebuild a rule, and every request is a read. It ships as versioned files inside the app and sits in memory | No ad hoc graph queries. Adding a rule means a redeploy |
| Iris built to call Claude through a Vertex endpoint | An Anthropic API key for Iris | The Cloud Run service account is the login. Iris has no key to store, leak or rotate. This was your ask on 6 Nov | We depend on Google's quota for Claude, which was 0 on 6 Nov. This is Iris only. The one-time rule builds ran on a laptop login, and `argument-graph` on `milestone3` still reads an Anthropic key |

If she asks "what do we gain or lose with one container" again: gain is one build and one thing to start. Loss is that Tesseract, ONNX and React all share one image, one failure hides which stage broke, and no stage can be rerun alone.

---

## 5. Per-objective drill

Any member can say the five sentences. Learn all five objectives, not only yours.

### Objective 1: Advanced training

1. "We fine-tune a small text model so it can match a comment passage to the section of the rule it argues about."
2. "Every run is tracked in Weights and Biases: loss, learning rate, practice score each round, and the test predictions."
3. "We trained it on Vertex AI, which is Google's service for running a training job in the cloud without keeping a machine on."
4. "The laptop run and the Vertex run, with the same seed and the same data, gave identical answers on 490 of 490 test passages."
5. "Our GPU quota was 0, so it trained on CPU, about an hour a round."

| Follow-up | Answer |
|---|---|
| How do I rerun it? | `linker-train/vertex/submit.sh in`. With no GPU quota: `GPU=none vertex/submit.sh in`. It builds the image for the current commit and starts one job |
| Is the W&B chart your live model? | No. It is `linker-1028-2343`, the pipeline's run of the older recipe. The live model `in-pre` was a separate Vertex job, W&B run `ls2ekysw` |
| Multi-GPU? | None. Quota was 0. The model is small enough that 16 CPUs finish in about 5 hours |

Files (MS3): `linker-train/src/linker/train.py` (seed 13 on line 41), `linker-train/vertex/submit.sh`, `linker-train/vertex/job.yaml`, `docs/evidence/linker-train/vertex/`.

### Objective 2: Serverless deployment

1. "The API runs on Cloud Run, which runs our container only when a request comes in."
2. "The service is called `undersigned-api`. It has 2 CPUs and 4 GiB of memory, and it scales to zero."
3. "It is private. With no token you get a 403. With a Google token you get an answer."
4. "The first deploy crashed at 2 GiB while loading the model. It runs on 4."
5. "One script redeploys it: `api-service/cloudrun/deploy.sh`."

| Follow-up | Answer |
|---|---|
| What is inside the image? | The rule index, the promoted model in ONNX form, and the passage files. Cloud Run needs no separate vector database |
| How do staff get in? | A project owner grants `run.invoker` to their Google account. Not done yet |
| What do you lose with scale to zero? | A slow first request after idle, and `/stats` starts from zero. We have no cold start number, so do not quote one |

Files (MS3): `api-service/cloudrun/deploy.sh` line 51, `api-service/cloudrun/Dockerfile`, `docs/setup.md` line 203.

### Objective 3: ML workflow on Vertex AI

1. "A pipeline is a set of steps that run in order on their own."
2. "Ours has 3 steps on Vertex AI Pipelines: train, evaluate, then gate and promote."
3. "The gate has two rules: beat search, and be no worse than the live model."
4. "It ran end to end starting 28 Oct, 3 of 3 steps green, in about 5 hours."
5. "That run was a tie with the live model and the gate rejected it on rounding, so we fixed the comparison and added tests."

| Follow-up | Answer |
|---|---|
| Where is preprocessing? | It was done once, on 11 Oct, when the frozen training set was built. The set is versioned and sits in the bucket. The pipeline reads it and has no preprocessing step of its own |
| Would a rerun today be promoted? | No. The pipeline trains the older recipe, about 64.9. The live model is 65.5. The gate would refuse it, which is the gate working |
| How does a promoted model reach users? | Promotion writes it to the serving folder in the bucket. Then `deploy.sh` rebuilds and redeploys. That last step is by hand |

Files (MS3): `linker-train/vertex/pipeline.py` (steps on lines 30, 44, 55), `linker-train/src/linker/promote.py`, `linker-train/tests/test_promote.py`, `docs/evidence/linker-train/vertex/promotion.json`.

### Objective 4: Production monitoring

1. "Every request to the API writes one line to Cloud Logging."
2. "The line has the route, the status, the time it took and the severity. It never has the letter's text, and a test guards that."
3. "We can filter by route. There are 161 `/link` requests logged and 0 errors."
4. "Most of those are our own test runs."
5. "`/stats` shows typical and slowest times for each route."

| Follow-up | Answer |
|---|---|
| Write me the filter for errors on `/link` | `resource.type="cloud_run_revision" AND resource.labels.service_name="undersigned-api" AND jsonPayload.route="/link" AND severity>=ERROR`. The README version has no severity clause |
| What does it not catch? | Wrong answers. It sees speed and errors. No alert fires on its own. `/stats` lives in memory and resets at scale to zero |
| Why not log the text? | Letters are people's words. We need speed and status to run the service, not the content |

Files (MS3): `api-service/src/main.py` line 349 (log line) and 379 (`/stats`), `api-service/tests/test_link.py` line 96, README lines 139 to 142.

### Objective 5: Working API

1. "The API is built with FastAPI. `POST /link` takes a passage of text, a rule id, and how many answers you want."
2. "It returns the top sections with a score each, the gap between the top two, and a `needs_reader` flag."
3. "FastAPI makes the `/docs` page for us from the code."
4. "55 API tests run on every pull request, 400 across the repo, in 10 CI jobs."
5. "Our live example scores 0.567 against 0.545. That is too close, so it asks for a person."

| Follow-up | Answer |
|---|---|
| Name one test | `test_a_clear_answer_is_not_sent_to_the_reader_and_a_tie_is`, line 62 of `test_link.py`. A clear winner is not flagged and a tie is |
| How do tests run with no model? | A fake embedder and an in-memory index, offline. That is why 55 tests pass in under 2 seconds |
| Who picked the cutoff? | It is stored with the model, 0.0265 for the live one. It is set so the least sure 20% of the test set is flagged |

Files (MS3): `api-service/src/main.py` lines 369 to 423 (routes), `api-service/src/linker.py` line 125, `api-service/tests/test_link.py`, `.github/workflows/ci.yml`.

Other endpoints if asked: `GET /health`, `GET /stats`, `POST /retrieve`, `GET /rules/{docket_id}/sections`, `GET /rules/{docket_id}/passages`. The `/docs` screenshot shows `/sections` and a 127.0.0.1 address. The repo's evidence notes say it is the Cloud Run service reached through a local proxy. If asked, say that, and offer to open `/docs` live.

---

## 6. The numbers card

Never say a score without its test.

### The seven scores people mix up

| Number | What it is | Test it belongs to | In the API? |
|---|---|---|---|
| 68.5% | The live model. Say "about 69" | 232 passages Claude also answered | Yes |
| 69.8% | The live model plus two extra scores at ranking time. Our best offline recipe | Same 232 | No |
| 65.5% | The live model, 321 right | All 490 test passages | Yes |
| 65.1% | The agent rerunning our recipe for the full 30 minutes, 365 right | Autolab's hidden 561 | No |
| 65.8% | The agent's best try, 369 right | Autolab's hidden 561 | No |
| 64.9% | The pipeline's run of the older recipe, 318 right. The W&B chart on slide 7 and the tie on slide 12 | All 490 test passages | No |
| 57.8% | Models trained with one whole rule hidden, pooled, 283 right | The same 490 | No |

One line to hold on to: 68.5 and 65.5 are the same live model on two exams. 65.1 and 65.8 only ever compare with each other. 64.9 is the older recipe, not the live model. 57.8 only compares with 65.5.

### Scoreboard (232 passages)

| Number | What it is |
|---|---|
| 45% | Off the shelf, untrained (44.8) |
| 53% | Search without training (53.4). This is keyword search plus the untrained model. Keyword alone is 52.2 |
| 68.5% | Our model, live |
| 75% | Claude Sonnet (75.4), at $19.58 per 1,000 passages |
| About 6 points | Give or take, on the 232. About 5 on the 490 |
| $14,000 | 721,203 passages times $19.58 per 1,000 is $14,121. Say "the rules we tested", no count of rules |
| About 4 in 100 | Passages that name their section (3.7%). That is the free answer key |

### Training and pipeline

| Number | What it is |
|---|---|
| 49% to 74% | Practice score of the pipeline's run, 4 rounds, on 299 practice passages. Not the test, not the live model |
| 490 of 490 | Test passages ranked the same by the laptop run and the Vertex run |
| 0 | GPU quota |
| About an hour | One training round on CPU |
| 3 of 3 | Pipeline steps green |
| About 5 hours | The pipeline run, started 28 Oct. Never "4 h 36 min" |
| 0.64898 vs 0.649 | 318 of 490, against the same model's stored, rounded score. The tie |
| 64.3 vs 64.9 | A model that really was worse, on the 490. It stays out |
| 64.9% | The older recipe and the pipeline's run, on the 490. Gate story only |

### Cloud Run, API, logs

| Number | What it is |
|---|---|
| 2 CPU, 4 GiB | The service. It crashed at 2 GiB |
| 403 | What you get with no token |
| 0.17 s | Typical answer. Median of 80 passages sent from a laptop on 29 Oct. Not "always" |
| 0.567 vs 0.545 | Top two section scores in the live example. Gap 0.0221, under the cutoff 0.0265, so `needs_reader` is true |
| 55 | API tests in CI. Not 44, not 47 |
| 400 | Tests passing across the 9 Python CI jobs |
| 10 | CI jobs, all green |
| 161 | `/link` requests in Cloud Logging. Not 163 |
| 0 | Errors among them |

### Autolab

| Number | What it is |
|---|---|
| 561 | Hidden test passages. Autolab's own test |
| 30 minutes | Time limit per experiment, on a rented GPU |
| 7, 5, 1 | Experiments, new ideas, ideas that helped |
| 4 | More right answers out of 561 (369 minus 365) |
| $30 | Our cap on spend. It stopped there |
| About 1 in 6 | Labels that cannot be worked out from the text. Our own reading of the misses |

### Story and Oversight

| Number | What it is |
|---|---|
| 9.2 million | EPA's count of lead pipes when it proposed the rule, 2023. Past tense only |
| October 2024 | The rule became law |
| About 10 years | Nearly every lead pipe has to come out |
| 277 | Commenters who asked EPA to make the water system pay. 15 argued against. 292 took a side |
| 1,786 of 3,529 | The PDF page with EPA's sentence, and the page count |
| EPA's words | "...the final rule does not prohibit cost sharing or mandate how water systems must pay for customer-side service line replacements." Start mid-sentence. No capital "The", no added commas. The full sentence opens with a word we drop |
| 3 | Drinking-water rules in Oversight |
| 2,720 | Asks across the 3 rules. Code found all 2,720 quotes word for word |
| 536 | Asks that led to a change in the final rule, by EPA's own account |
| 832 and 442 | Asks on the lead rule, and how many EPA declined |
| 31 of 32 | Our own hand check of a random sample |
| $13 to $27 | Model calls to build one new rule |

Q&A only, never on a slide: sending the least sure 20% to Claude would give 73% for $3.50 per 1,000 on a replay of saved answers. It is not running. Top 5 is right about 9 times in 10. On 80 live lead and copper passages the first pick is right 57.5% of the time and the top 5 holds the answer 88.8% of the time.

---

## 7. Hard questions with honest answers

Say these plainly. Each ends with what we do next.

**1. "So Oversight doesn't use the model you trained?"**
"Correct. Oversight's verdicts come from reading EPA's response document. Every quote is checked word for word by code. Our trained model is the graded MS3 stack: it is live in the API, it flags passages it is unsure about, and it is the benchmark at the gate. We did not want to claim the model made a dot it did not make."

**2. "If I reran the pipeline today, what happens?"**
"The gate refuses it. The pipeline trains the older recipe, which scores about 64.9. The live model scores 65.5. That is the gate doing its job. Putting the newer recipe in the pipeline is one flag, and we would sooner tell you than hide it."

**3. "How does a new model go live?"**
"By hand. Promotion writes the model to the serving folder in the bucket. Then one of us runs `deploy.sh`. Automating it is Milestone 4. It is risk 3 on our slide." Passing the gate clears a model to go live. It does not put it live.

**4. "Your W&B key is a pipeline parameter."**
"Yes. It is passed as a plain parameter and as a plain env var in the job. That is a known shortcut. It belongs in Secret Manager. It is not an LLM key, and it is not in the repo." File: `linker-train/vertex/pipeline.py` lines 30 and 103 (MS3). Never say "no secrets in plain text".

**5. "Is 9.2 million right?"**
"It is EPA's count from 2023, when it proposed the rule. The final rule said 9.0 million. EPA's newer count is about 4 million. It is still millions of homes. That is why the slide says 2023."

**6. "Is that terminal a real screenshot?"**
Curl terminal (slide 13): "Real commands and output from 9 November. We condensed the JSON so it reads on a shared screen. I can run it live." CI, docs and logs panels (slides 14, 15): "Real output, re-typeset. The CI one matches run 42563627389 line for line." The W&B chart (slide 7) is the real screenshot.

**7. "Where does 17% come from?"**
"From our own reading of the model's misses in October. About 1 in 6 labels could not be worked out from the passage alone. It is our judgment, not a measured benchmark, and the reading itself is not saved in the repo." Never "17% of labels are wrong". Do not offer "21 of 30" as the proof. That was a different labeling task at MS2. NEEDS DATA: who did the reading (item 14). Until Aidan says, do not name a reader. If she asks who, Livia hands off: "It was a judgment read in October and it is not saved in the repo. Aidan, that one is yours." Aidan answers with what he knows first hand and nothing more.

**8. "Andrew, Aadil: what did you build for MS3?"**
Do not invent a role. The true shape: "My commits are in the MS2 stages. For MS3 I present this part and I can walk you through it." Then walk through it well. Andrew's verified work: the data processor and MinHash grouping, open ticket U-12. Aadil's verified work: exact-match grouping, the B-cubed scorer, PR reviews, open ticket U-17. Anything else you did off git (runs, reviews, evidence, outreach) is NEEDS DATA until you tell Aidan and he agrees it goes in. Tell him by Wednesday (item 7).

**9. "Is the cascade running?"**
"No. It is a replay of saved Claude answers on 232 passages. Nothing sends passages to Claude today. The docstring on `/link` still mentions a batch job. That job is planned, not built. The API only sets the flag." File: `api-service/src/main.py` line 389 (MS3).

**10. "Does Iris work on the live site?"**
Only "yes" if someone typed a question on the live site this week and got an answer. Else: "The Vertex path is wired and deployed. On 6 Nov the quota for Claude was 0. The demo runs locally."

**11. "Is Oversight in your submission?"**
Depends on item 6. If not merged: "It is live and its code is on the `oversight-app` branch. The MS3 commit is the linker stack." Aidan says the short version on the answer slide first, so this is not a surprise.

**12. "Did you build Autolab?"**
"No. It is an outside tool you suggested. We built the task and the scoring for it."

**13. "Your model is weakest on the rule you built the talk around."**
"Yes. On lead and copper the first pick is right a bit over half the time, and the right section is in the top 5 almost 9 times in 10. That is why close calls are flagged for a person and never forced."

**14. "Does a brand-new rule work on day one?"**
"It is usable, about 8 points lower: 57.8 against 65.5. It is ahead of plain search overall, not on every rule. One rule drops to 33%."

**15. "Has a real user tried it?"**
NEEDS DATA until Aidan answers item 14. Aidan takes this one. If no user has: "No. It is item 3 on our next slide." Do not name a user or a test session unless Aidan gives you one.

**16. "Did W&B ever catch anything?"**
There is a story about a learning-rate bug going around in older notes. It is not in the verified facts. Do not tell it unless Aidan confirms it against W&B. The safe true answer: "It showed the laptop and cloud runs matching point for point."

**17. "Why are the objectives out of order: 1, 3, 2, 5, 4?"**
"We followed the life of a model: train, pipeline, deploy, API, monitor. The kicker on each slide carries the spec's own number."

**18. "How exactly is the Google sign-in checked on the server?"**
"Firebase Auth, which is Google's Identity Platform, gives the browser an ID token. The API checks it with `firebase-admin` on every call and creates the `users` row." File: `outcome-graph/src/auth.py` (OA).

**19. "How does 'next' line up with what MS4 grades?"**
"MS4 asks for a frontend, CI and tests. Oversight is the frontend, CI already runs 10 jobs, and automating deploy and the pipeline recipe is risk 3."

**20. "Where is the W&B screenshot in the repo? Where is the curl response?"**
If item 8 is done: open the file under `docs/evidence/`. If not: "Not in the repo yet. Here is the run itself." Then open W&B, or run the curl. Do not say "it is in docs/evidence".

**21. "Your saved curl file shows 0.5264. Your slide shows 0.567."**
If item 3 is not done: "That file is from 28 Oct and the model before this one. The live model returns 0.567 and 0.545, gap 0.0221, under the cutoff of 0.0265." Then run the call.

**22. "Show me the MS3 part of the README."**
"In the README, 'Milestone 3: the linker' covers results, reproducing training, the pipeline, the API, and deployment and monitoring." Do not give a count of sections.

**23. "Who picked the verdicts, and how do you know they are right?"**
Aidan first, then Livia. "Claude Opus, in a one-time build run offline on a laptop login, $13 to $27 per rule. Code proves every quote is in EPA's document word for word. That proves the quote, not the verdict. For the verdict we hand-checked 32 at random and 31 were right. The miss was EPA agreeing with a point that needed no rule change, labeled adopted. It is a small sample and our own check." File: `outcome-graph/README.md` line 146 and the Cost table (OA). Never add "on Vertex" to the build. Never say outsiders did the check.

**24. "How does the daily job run?"**
Aidan first, then Aadil. "Cloud Scheduler triggers a Cloud Run job called `oversight-watcher` every day. It reads the Federal Register and adds new EPA drinking water rules to a watch list. Last run 9 Nov, 220 documents read, 0 new. 3 rules are mapped and 12 are on the list. It lists them. It does not build their maps." File: `outcome-graph/src/jobs/watch_rules.py` (OA). If it has run again by Thursday, say "it ran this morning" only after checking the live list.

---

## 8. One page per person

Six things you must explain that you did not build. "Say" is the short version. Then open the file.

### Aidan

You built most of the MS3 stack, so your risk is teammates' work.

| # | Not yours | Say | File |
|---|---|---|---|
| 1 | Never-seen-rule tests (Livia) | "Livia trained one model per rule with that rule's letters hidden, on Vertex. Pooled, 57.8% against 65.5%. Clean Power Plan is the worst at 33%." | `docs/evidence/linker-train/` folders starting `lodo-pre-` (MS3) |
| 2 | Section counts in the API (Rishi) | "`GET /rules/{docket_id}/sections` returns each section with how many passages and letters cite it. Rishi added the counts and the citing passages." | `api-service/src/main.py` lines 411 and 423 (MS3) |
| 3 | The Cloud Run image fix (Rishi) | "The image was built without the passage files, so counts came back empty. Rishi fixed the build so `deploy.sh` puts them inside." PRs #91 and #92 | `api-service/cloudrun/deploy.sh`, `docs/evidence/cloud-run/sections-counts.png` (MS3) |
| 4 | Setup docs and training code in CI (Livia) | "Livia wrote the MS3 setup guide and added `linker-train` to the CI list, so its tests run on every pull request." | `docs/setup.md`, `.github/workflows/ci.yml` (MS3) |
| 5 | The data processor (Andrew, MS2) | "It turns raw records into one clean letter each. It reads the PDF text first and uses OCR only when a page has no text. Signer names are hashed with a secret key." | `data-processor/` (MS3) |
| 6 | Grouping scorer and exact-match baseline (Aadil, MS2) | "B-cubed scores each letter by how well its group matches its true campaign, so big campaigns cannot swamp the score. Exact match is the baseline it is compared to." | `campaign-builder/src/bcubed.py` (MS3) |

### Livia

You present training and Autolab. Aidan wrote the trainer and the Autolab task, so those are on your list too.

| # | Not yours | Say | File |
|---|---|---|---|
| 1 | The training code and the Vertex job | "It fine-tunes bge-small on passages that cite a section, with the citation hidden. `submit.sh` builds the image for the commit and starts one Vertex job that reads the bucket." | `linker-train/src/linker/train.py`, `linker-train/vertex/submit.sh` (MS3) |
| 2 | The Autolab task | "The agent hands in a `train.py`. The test and the scorer are fixed. It can only change how the model is trained, and it gets 30 minutes." | `linker-train/hill/README.md`, `hill.yaml`, `scoring.py` (MS3) |
| 3 | The gate and the tie | "Beat search, and be no worse than live. 0.64898 lost to 0.649 on rounding. Now both are rounded to 3 places first." | `linker-train/src/linker/promote.py` line 20 (MS3) |
| 4 | One `/link` request | "Token, shape check, first 300 words, score every section, flag if the top two are close, one log line." | `api-service/src/linker.py` line 98 (MS3) |
| 5 | Cloud Run deploy | "Private, 2 CPU, 4 GiB, scales to zero. Crashed at 2 GiB. One script redeploys." | `api-service/cloudrun/deploy.sh` line 51 (MS3) |
| 6 | Oversight's login and storage | "Google sign-in is optional. Signed in, chats go to Postgres on Cloud SQL. The map is files, not a database. Iris is built to call Claude through Vertex with no key." | `outcome-graph/src/auth.py`, `src/schema.sql`, `src/agent.py` (OA) |

### Andrew

You present the model's three jobs, the pipeline and the gate. You did not write them, so rows 1 to 3 are your own slides.

| # | Not yours | Say | File |
|---|---|---|---|
| 1 | The pipeline | "Three steps, each its own container: train, evaluate, gate and promote. It ran from 28 Oct, 3 of 3 green, about 5 hours on CPU." | `linker-train/vertex/pipeline.py` (MS3) |
| 2 | The gate and the tie | "Two rules. The tie was 318 of 490, 0.64898, against a stored 0.649. Same model, rejected. `no_worse` now rounds both. Three tests: a tie passes, one fewer right fails, nothing live yet passes." | `linker-train/src/linker/promote.py`, `linker-train/tests/test_promote.py` (MS3) |
| 3 | Why a rerun is refused, and how a model goes live | "The pipeline trains the older recipe. The live one was a standalone Vertex job that passed the same gate. Going live is `deploy.sh`, by hand." | `linker-train/vertex/pipeline.py` line 35, `docs/evidence/linker-train/in-pre/promotion.json` (MS3) |
| 4 | W&B and reproducible training | "Loss, learning rate, practice score, test predictions. Same seed and data on a laptop and on Vertex: 490 of 490 the same." | README line 86 and the table near line 100 (MS3) |
| 5 | Cloud Run and calling the API | "Private. 403 with no token. `gcloud auth print-identity-token` gives the token. Staff need the invoker role, not granted yet." | `docs/setup.md` line 203 (MS3) |
| 6 | Logging | "One JSON line per request: route, status, time, severity. Never the text. 161 `/link` requests, 0 errors, mostly our tests." | `api-service/src/main.py` line 349 (MS3) |

Also be ready for your own MS2 part, the data processor, and "why uv".

### Rishi

You present Cloud Run and the API. You built the section counts and fixed the image. The rest of what you present is on this list.

| # | Not yours | Say | File |
|---|---|---|---|
| 1 | `/link` ranking and `needs_reader` | "Each section is scored by its best-matching window. If the gap between the top two is under the cutoff stored with the model, 0.0265, the flag is set. The cutoff flags the least sure 20% of the test set." | `api-service/src/linker.py` line 125 (MS3). Line 77 is only where the cutoff is loaded |
| 2 | The log line and `/stats` | "A small piece of code wraps every request and writes one JSON line. `/stats` keeps counts and timings in memory, so it resets at scale to zero. Cloud Logging is the record." | `api-service/src/main.py` lines 349 and 379 (MS3) |
| 3 | Training and W&B | "A small model fine-tuned on citing passages with the citation hidden. Tracked in W&B. Trained on Vertex on CPU because GPU quota was 0." | `linker-train/vertex/submit.sh` (MS3) |
| 4 | Pipeline and gate | "Train, evaluate, gate. Beat search and be no worse than live. A rerun today would be refused because the pipeline trains the older recipe." | `linker-train/vertex/pipeline.py`, `promote.py` (MS3) |
| 5 | Autolab | "An outside tool. We set the task: 561 hidden passages, 30 minutes a try, no hosted models. 7 experiments, 1 helped, by 4 answers. Stopped at $30." | `linker-train/hill/README.md` (MS3) |
| 6 | Oversight | "3 rules, 2,720 asks, each colored by EPA's answer. Verdicts come from EPA's document, not our model. Sign-in is optional, chats in Postgres, map as files." | `outcome-graph/README.md` (OA) |

### Aadil

You present monitoring and the three risks. You did not write the logging code, so rows 1 and 2 are your own slides. Alyssa asked you "walk me through a component someone else did", "why uv" and "one container" last time. Expect the same shape.

| # | Not yours | Say | File |
|---|---|---|---|
| 1 | The log line and the filter | "One JSON line per request with route, status, time and severity. Never the text, and a test checks that. To see errors: filter to service `undersigned-api`, route `/link`, severity ERROR or above." | `api-service/src/main.py` line 349, `api-service/tests/test_link.py` line 96 (MS3) |
| 2 | The three risks | "The answer key is noisy, so unsure links are flagged, never forced. Logs see speed and errors, not wrong answers. The model flags its own close calls and nothing alerts us on wrong answers yet. Going live is manual and the pipeline trains the older recipe. Both are Milestone 4." | `api-service/src/linker.py` line 125, `linker-train/vertex/pipeline.py` line 35 (MS3) |
| 3 | One `/link` request | "Token, shape check, first 300 words, score every section, flag if close, log line." | `api-service/src/linker.py` line 98 (MS3) |
| 4 | Cloud Run | "Private, 2 CPU, 4 GiB, scales to zero. Crashed at 2 GiB. `deploy.sh` redeploys. It beat a VM because idle costs about nothing." | `api-service/cloudrun/deploy.sh` (MS3) |
| 5 | The gate tie | "0.64898 against 0.649, same model, rejected on rounding. Fixed by comparing at the same precision, with tests." | `linker-train/src/linker/promote.py` line 20 (MS3) |
| 6 | Where LLMs are called | "The graded stack calls no LLM. Iris is built to call Claude through Vertex with the service account. The offline builds did not go through Vertex. The W&B key is a plain parameter, a known shortcut." | `outcome-graph/src/agent.py` (OA), `argument-graph/src/backends.py` line 108 (MS3) |

Also be ready for your own MS2 part: exact-match grouping and the B-cubed scorer.

---

## Drill plan

Pairs swap parts: Livia with Rishi, Andrew with Aadil, Aidan rotates. Each person answers these four aloud, with the repo open, because they are the course's own sample questions:

1. Walk me through one request to `/link`.
2. Something broke. What do you check first?
3. Where does an LLM get called, and is there a key?
4. Walk me through the user journey on Oversight.

If you blank: "That is a row in `docs/decisions.md`." Then open it and read the row.
