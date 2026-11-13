# Undersigned MS3: the script

On Google Meet. Aidan shares the deck and presses every key. Everyone else only talks.

Each slide has three parts. **Say** is your words, word for word. **Clicks** is for Aidan only: when to press. **Notes** are guidance, never read aloud.

About 10 min 56 s at a calm pace (1574 words). Aidan 231 s · Livia 182 s · Andrew 104 s · Rishi 75 s · Aadil 65 s

-----

## Intro · Aadil · Two of 9.2 million (unnumbered, after the cover)

**Say (Aadil)**

Half a kilometer from the SEC, on Hooker Street, Boston replaced its half of a lead pipe. The half under the lawn is still lead. Right by the Harvard T, Cambridge lists the Coop's water line as lead. So that's two. Aidan, how many more are there?

**Clicks (Aidan)**

- The SEC draws itself. Let it finish, about 3 seconds
- Click 1 as you start talking: the map and the 470 m line come in
- Next slide after "Aidan, how many more are there?"

**Notes**

- Sources: Boston Water and Sewer Commission service line inventory; Cambridge Water Department service inventory, May 2025. Do not say the Hooker St house number.

## 1 · Aidan · 9.2 million

**Say**

Aadil (end of the intro slide): So that's two. Aidan, how many more are there?

Aidan: A few.

9.2 million. That's EPA's 2023 count of lead pipes still carrying water in this country. One of them could be under your lawn, and most people living with one have no idea.

**Clicks (Aidan)**

- Click as Aadil finishes "how many more are there?": the counter starts at 2 and climbs to 9,200,000 in about 2 seconds
- Say "A few." while it climbs; wait for it to land before "9.2 million"
- Next slide after "...have no idea."

**Notes**

- Before the call: Aidan opens Undersigned_MS3_presentation.html in Chrome and presses F for full screen. The deck opens on a cover (slide 0); leave it up while screen sharing starts, then click once for the 9.2 million count. On the Mac, System Settings, Accessibility, Display, Reduce motion off. In Meet, share that Chrome tab, not the whole screen. Press R on slide 3 to check the dots move. Aidan presses every key for all five speakers. Press each click once and let the motion stop. Everyone else: camera on, mic muted until your slide.

## 2 · Aidan · It is law. Who pays?

**Say (Aidan)**

In October 2024, a rule to replace them became law. Nearly every one has to come out within about 10 years. The pipe runs from the street, under your lawn, into your house. So who pays to dig it up?

**Clicks (Aidan)**

- Click 1 on "The pipe runs from the street": the pipe draws in and "Who pays?" appears
- Next slide after "…who pays to dig it up?"

**Notes**

- The street, lawn and house draw by themselves. The pipe and the question wait for the click. Do not say "the water company's pipe". Who owns that stretch is the whole dispute.

## 3 · Aidan · 277 asked. One answer.

**Say (Aidan)**

277 commenters asked EPA for the same thing. Make the water system pay. EPA wrote back. It comes down to one sentence, buried on page 1,786. The PDF is 3,529 pages long.

By the end of this, you will read that sentence yourself.

**Clicks (Aidan)**

- No clicks on this slide
- Next slide after "…you will read EPA's answer yourself."

**Notes**

- Beat. Look into the camera.
- Wait. Up to 6 seconds, she has to unmute. She may type in the chat instead. Do not rescue her.
- Same line for yes or no. Do not confirm. If "it depends" or "I don't know": "Fair. Nobody outside EPA knew either. Before we finish, you will read it yourself." If silence past 6 seconds: "Keep a guess in your head. You will read the answer yourself before we finish." Remember which way she guessed. Slide 17 uses it.

## 4 · Aidan · Six steps

**Say (Aidan)**

First, the machine that goes and gets it. It is for one of the 277, writing again.

6 steps. You saw the first 3 last time. Today is the other 3. Link each passage to its section of the rule. Find EPA's answer. Show it on a map.

The linking step is a model we trained. It is what you grade today. Steps 5 and 6 do not use it yet. They read EPA's own response document.

The spec asks for 5 things. We take them in the order a model lives.

A model needs an answer key. Nobody labeled these letters. So where did the key come from?

**Clicks (Aidan)**

- Click 1 after "…The spec asks for 5 things."
- Next slide after "…where did the key come from?"

**Notes**

- Livia unmutes now.

## 5 · Livia · The answer key

**Say (Livia)**

It was already in the mail. About 4 passages in 100 name the section of the rule they argue about. Here is one, from Missouri. We black out the section number. The model has to find it from the words alone. There it is. Section 141.84, replacing lead pipes. We got over 4,000, and nobody labeled one by hand. We fine-tuned a small model on them. That means extra lessons on one job.

**Clicks (Aidan)**

- Click 1 after "…find it from the words alone."
- Next slide after "…means extra lessons on one job."

**Notes**

- The bar drops by itself as you say this.
- If asked: the passage is one row of data/linking/train.json, and the citation is the letter's own heading.

## 6 · Livia · The scoreboard

**Say (Livia)**

The exam is 232 passages the model never saw. The score is right section, first try. Search with no training gets 53%. Ours, live today, gets about 69. Claude Sonnet gets 75. Claude is ahead by about 7. Now the bill. Every passage we have, through Claude, costs about $14,000. Ours has no cost per passage. So how do we train a model like this?

**Clicks (Aidan)**

- No clicks on this slide
- Next slide after "…we train a model like this?"

**Notes**

- If asked which 232: the part of our 490 test passages that Claude also answered. If asked how close: "about 7 points behind Claude". Never "the same within noise".

## 7 · Livia · Objective 1: advanced training

**Say (Livia)**

Objective 1, advanced training. We train on Vertex AI, Google's rented computers. Weights and Biases keeps the report card. Alyssa, you asked for this run. Here it is. It is the pipeline's run, an earlier recipe than the live one. The practice score climbs from 49 to 74 in 4 rounds. Now the check. Same data, same starting point. One run on a laptop, one on Vertex. 490 test answers. 490 identical. One confession. Our quota for GPUs, the fast chips, was 0. So it trained on plain CPUs, overnight. That's one of five.

**Clicks (Aidan)**

- Click 1 after "…it trained on plain CPUs, overnight."
- Next slide after "…CPUs, overnight. That's one of five."

**Notes**

- 2 beats after "490 identical."
- Her name is a credit, not a question. Do not pause for a reply. If asked about the live model's run: it is W&B run ls2ekysw, its own Vertex job, trained the same way.

## 8 · Livia · We gave the job to an AI agent

**Say (Livia)**

69 is not 75. Could we close the gap? Alyssa, you told us to stop hand-tuning. You pointed us to Autolab, where an AI agent runs the experiments for you. We set up the task. The agent got our training code. It got a rented GPU, 30 minutes a try. It got one score to push up. Right section, first try, on 561 hidden passages. It could not call Claude or any other outside model. And it had a $30 budget.

**Clicks (Aidan)**

- No clicks on this slide
- Next slide after "…And it had a $30 budget."

**Notes**

- Her name here is a credit, not a quiz. Do not pause for a reply.

## 9 · Livia · 4 more right, out of 561

**Say (Livia)**

It ran 7 experiments. 2 ran our own recipe and set the mark: 65.1%. A different, hidden exam, so not the 69 you just saw. 5 were new ideas. 1 helped. It added each agency's own explanation text to each section. 4 more right. Out of 561. That is inside the noise. Then it hit our $30 cap. Why so little? We do not fully know. One thing we can name. About 1 label in 6 cannot be worked out from the text. That is our own reading in October, not a measurement. It caps every model, Claude too. 4 of the 5 ideas did nothing. So we stopped tuning this small model. Andrew, what is a model for, once you stop tuning it?

**Clicks (Aidan)**

- Click 1 after "…own explanation text to each section."
- Click 2 after "…know. One thing we can name."
- Next slide after "…for, once you stop tuning it?"

**Notes**

- 3 beats after "Out of 561."
- Do not say "the model is at its ceiling". Claude scores higher on the other exam. If asked about a bigger model: "We did not test one." If asked who read the misses: "It is a judgment call, not a measurement."

## 10 · Andrew · The model kept its job

**Say (Andrew)**

Three things. 1, it is live. 2, it flags the passages it is unsure about, for a second look. 3, it is the benchmark. A new model must do at least as well, at a gate. That gate is the last step of a pipeline.

**Clicks (Aidan)**

- No clicks on this slide
- Next slide after "…the last step of a pipeline."

## 11 · Andrew · Objective 3: ML workflow on Vertex AI

**Say (Andrew)**

Objective 3 in the spec, our second. ML workflow on Vertex AI. A pipeline is a checklist the cloud works through by itself. It trains. The training set is frozen and versioned. The pipeline reads it from the bucket. It evaluates on passages the model never saw. Then a gate decides. Two rules. Beat plain search. And be no worse than the live model. This is our real run, started 28 October. 3 of 3 steps green, in about 5 hours. Green means each step ran. It does not say what the gate decided. That's two of five.

**Clicks (Aidan)**

- Click 1 after "…not say what the gate decided."
- Next slide after "…gate decided. That's two of five."

## 12 · Andrew · The tie

**Say (Andrew)**

That run hit the gate. Alyssa, you are the gate. In late October our live model had a score on file. 64.9. A new model arrived a hair under that. The rule is no worse than live. Do you let it in? (Pause for her answer, then say the matching reply from Notes.) Rejected. And it was wrong. They were the same model. 318 right out of 490, both times. One score had been rounded when it was saved. A model lost to itself. Now both sides are compared at the same precision, and 3 tests keep it that way. A model that really was worse still stays out. A model that passes goes live. Live where?

**Clicks (Aidan)**

- Click 1 after "…live. Do you let it in?", then her answer and the reply
- Click 2 after "…in? Rejected. And it was wrong."
- Click 3 after "…saved. A model lost to itself."
- Next slide after "…that passes goes live. Live where?"

**Notes**

- Wait. Up to 6 seconds, she has to unmute. Do not rescue her. Then say exactly one of these. If she says no: "That is what our gate said too." If she says yes, or "it is a tie": "You are a better gate than ours. Ours said no." If she asks about decimals: "That is exactly the bug. Ours said no." If silence past 6 seconds: "Our gate did not hesitate."
- If a click seems to do nothing, the slide was still moving. Press once more. Know the three numbers from memory: 68.5 is the live model on 232 passages, 65.5 is the same model on all 490, 64.9 was the older recipe on the 490.

## 13 · Rishi · Cloud Run, locked

**Say (Rishi)**

Objective 2 in the spec, our third. Serverless deployment. The API runs on Cloud Run. It is a shop that opens when someone knocks and closes when they leave. That is serverless. The door is locked, but there is no API key. Google checks who you are, the same sign-in as Vertex AI. No token: 403. With access: an answer. Our first deploy crashed at 2 gigabytes of memory. It runs on 4. That's three of five.

**Clicks (Aidan)**

- Click 1 after "…of memory. It runs on 4."
- Next slide after "…on 4. That's three of five."

**Notes**

- If asked how staff get in: we grant your Google account the Cloud Run invoker role, one IAM command. No key to pass around. Only if access really was granted before Thursday, say: "Alyssa, your Harvard account already has it." If asked whether the terminal is real: real commands and output from 9 Nov, with the JSON condensed so it reads on a shared screen. Keep a real terminal open, logged in, with the same curl ready.

## 14 · Rishi · Working API

**Say (Rishi)**

Objective 5 in the spec, our fourth. A working API. We built it with FastAPI, which writes its own manual, at slash docs. 55 tests check it on every pull request. Now a real answer. We sent it one passage and asked which section it argues about. Its first pick is replacing lead pipes. Its second is water treatment. A hair apart. So it raises its hand and asks for a person. A typical answer comes back in under a fifth of a second. That's four of five. But once it is out there alone, how do we know what it did?

**Clicks (Aidan)**

- Click 1 after "…under a fifth of a second."
- Next slide after "…do we know what it did?"

**Notes**

- If asked: the route list is re-typeset from the live slash docs page. Offer to open it. The CI count matches run 42563627389. If asked how many tests in all: 400 across the 9 Python jobs. The frontend job adds 21.

## 15 · Aadil · Every request leaves a receipt

**Say (Aadil)**

It keeps receipts. Objective 4 in the spec, our fifth and last. Production monitoring. Every request writes one line to Cloud Logging, Google's log service. What was asked for. Whether it worked. How long it took. Never the letter's text, and a test guards that. 161 requests to slash link. 0 errors. Mostly our own test runs. That's five of five.

**Clicks (Aidan)**

- Click 1 after "…errors. Mostly our own test runs."
- Next slide after "…test runs. That's five of five."

**Notes**

- Only if asked about timings: slash stats shows the typical and the slowest times, and it resets when the service scales to zero. Cloud Logging is the record.

## 16 · Aadil · Three ways this breaks

**Say (Aadil)**

Five proofs. Now 3 ways this breaks. 1. The answer key is noisy. On the lead pipe rule itself, its first pick is right a little over half the time. So an unsure link is flagged, never forced. 2. Logs see speed and errors, not wrong answers. The model flags its own close calls. Nothing alerts us yet. 3. Going live is still a script someone runs by hand. And the pipeline trains last month's recipe, so today the gate would refuse it. Automating both is Milestone 4. Aidan, one question is still open.

**Clicks (Aidan)**

- No clicks on this slide
- Next slide after "…Aidan, one question is still open."

**Notes**

- 2 beats before "Aidan, one question is still open."

## 17 · Aidan · The answer

**Say (Aidan)**

Back to who pays.

This is Oversight, our map of the lead pipe rule. Each dot is something commenters asked EPA for. The color is EPA's answer.

Alyssa, here is your dot. Red means declined.

(Say the matching line from Notes.)

In plain words, no. EPA said it has no authority to decide who pays. Your town can still bill you.

It was the most-asked-for thing EPA declined on this rule.

One note on the color. It is not from our model. Claude read EPA's response document and picked each verdict. Code then found every quote, word for word. The map is live. Its code is on its own branch, not in today's commit.

**Clicks (Aidan)**

- Click 1 after "…answer. Alyssa, here is your dot."
- Next slide after "…own branch, not in today's commit."

**Notes**

- After the click, stop talking. Let her read it. 3 beats. Then "Red means declined."
- Then say: "Here it is."
- If the oversight-app branch is merged before the hash, drop "Its code is on its own branch, not in today's commit". Do not read EPA's sentence aloud. She has just read it. If you must quote it, start mid-sentence as on screen: "...the final rule does not prohibit cost sharing or mandate how water systems must pay for customer-side service line replacements." Drop the voice for "In plain words, no." Never say EPA wants families to pay. If a double press skips this slide, press the left arrow once. It comes back with the reveal showing.

## 18 · Aidan · On 6 November you asked

**Say (Aidan)**

On 6 November you gave us a list. First, the one you marked important.

Iris, the assistant, is built to call Claude through Vertex AI. No API key. The ring is hollow for one reason. On 6 November our Vertex quota for Claude was 0, and we have not confirmed a live answer since. The 5 graded pieces call no language model at all.

You can look without an account. Sign in with Google, and your chats and drafts are saved in a database. Signed out, nothing is kept.

The map ships as files inside the app. No graph database.

A daily job lists new rules. It does not map them yet.

**Clicks (Aidan)**

- No clicks on this slide
- Next slide after "…It does not map them yet."

**Notes**

- Aidan can move the mouse onto the line of code when he says "Vertex AI". The two hollow rings mean not finished yet. Say "is built to call", as the slide does, not "is live". Do not say all our LLM use goes through GCP. If asked about the builds: they ran on a laptop login, and moving them to Vertex is next. Only if one typed question to Iris works on the live site before Thursday: change the slide and the line to "calls", and take the class "ny" off that row so the ring becomes a tick. If the oversight-app branch is merged before the hash, drop "branch oversight-app" from the exhibit tab.

## 19 · Aidan · The answer isn't buried

**Say (Aidan)**

We opened with 9.2 million pipes and one question. Who pays?

277 asked. EPA answered in one sentence, on page 1,786. Now it is one red dot among 2,720, and anyone can click it.

Last time we showed you who wrote. Today, what they were told.

The pipes are still buried. The answer isn't. Thank you.

**Clicks (Aidan)**

- No clicks on this slide
- Next slide after "…buried. The answer isn't. Thank you."

**Notes**

- 2 beats before "The pipes are still buried."
- Next slide stays up for questions.

## 20 · Aidan · Thank you. Questions?

**Say (Aidan)**

Questions?

**Clicks (Aidan)**

- No clicks on this slide. Stay here for Q&A.

**Notes**

- The door opens, Iris waters the lawn, every grey bud blooms into EPA's answer, and she says hi. Then she idles for the whole Q&A. Have the live site open on the red dot in a second tab, ready to share.

-----

# Backup slides (notes, not lines)

**22 · What Milestone 3 asked for.** The number at the left is the objective in the spec. Paths are relative to the repo root on the milestone3 branch. Multi-GPU is not applicable: GPU quota was 0, so CPU. Redeploy is one script, api-service/cloudrun/deploy.sh. The gate decision is in docs/evidence/linker-train/vertex/promotion.json. In the README, "Milestone 3: the linker" covers results, reproducing training, the pipeline, the API, and deployment and monitoring. Staff access is not granted yet. Say "we add you with one command", never "you are on the list". Check before the hash: the W&B screenshot is not in the repo as of 9 Nov, and docs/evidence/cloud-run/link-curl.txt holds the old model's scores. If they are not fixed, say so.

**23 · Why this, over that.** Claude is about 7 points better, give or take 6, and costs $19.58 per 1,000 passages. That is about $14,000 for 721,000 passages. Cloud Run runs our one container, model and rule index inside, as it is. The Vertex AI job is an image built from a commit, reading data from the bucket. ONNX: the API image carries no PyTorch, same answers to 7 decimal places. CPU: about an hour a round, so we lost time and nothing else. The gate: a model that really was worse, 64.3 against 64.9, stays out.

**24 · A rule it has never seen.** Each run hid one rule's letters completely, on Vertex AI, on CPU. Ahead of plain search overall, 57.8 against 52.6, not on every rule. The lead pipe rule is higher unseen, inside the noise. Do not say "works on day one" without "8 points lower". Clean Power Plan scores 33%.

**25 · The agent's 7 experiments.** 369 right against 365, so 4 more out of 561. It stopped at our $30 cap, so the final scoring on our own 490 never ran. These scores are on Autolab's hidden test only. Do not compare them with any other slide. The run records are not in the repo. Have the Autolab project undersigned-linker-climb open in a tab. The task setup is in linker-train/hill/.

**26 · Which number is which.** 68.5 is the live model on the 232 passages Claude also answered. That is the scoreboard on slide 6. 69.8 is our best offline recipe, the live model plus 2 extra scores. It is not in the API. 65.5 is the live model on all 490, and the score a new model must match at the gate today. 65.1 and 65.8 are Autolab only, and only compare with each other. 64.9 is the pipeline's run of the older recipe, the tie at 0.64898 in late October. That is why slide 12 shows 0.649 as the live score on file. Scores on the 232 are give or take about 6 points. On the 490, about 5.

**27 · Who presents what.** No "led" roles. This slide lists who presents, not who built. A "built" column comes back only with items each person has confirmed. Git shows no commits from Andrew or Aadil since Milestone 2, so ask each of them what they did off git first. Do not promise that any of us can take any part. Each of us can walk through the part we showed.

## Backup · Rishi · On 6 November you asked (only if asked)

**Say (Rishi)**

Alyssa, last week you gave us a list of questions. The one you flagged most: do we call language models through GCP? Yes. Iris, the assistant in our app, is built to call Claude through Vertex AI, with no API key. To be clear, the five graded pieces you just saw call no language model at all.

And new rules? A daily job finds them, but doesn't map them yet. That's the trigger for the retraining pipeline in MS5.

**Clicks (Rishi)**

- Next slide after "...retraining pipeline in MS5."

**Notes**

- Say "is built to call", not "calls". The Vertex quota for Claude was 0 on 6 Nov. If asked: the path is wired and deployed, we are waiting on Google to raise the quota.
