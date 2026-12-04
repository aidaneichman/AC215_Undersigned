# Q&A: likely questions and short answers

**Is this our app or a separate thing?** The 3D world is only for the talk. The app is live, and its own tools are what Iris uses to look up EPA's answers.

**What did you build in this milestone?** The front door (search, rule page, ask page), asking for new rules, the tests and the CI. Iris and the map existed in part before, and now they are in one app.

**Why one server?** Fewer things to start and break. The cost is that the page and the API scale together. That gets revisited with Kubernetes.

**Why are the rules in files and not in the database?** They only change when we build a rule. The database holds what people do: accounts, requests, chats.

**Why not React?** The app pages are mostly reading. The older rule page from Milestone 2 is React.

**How do you know Iris is not making it up?** We tell her never to answer from memory, and the ask she used is a link. Every EPA quote we store was matched word for word by code.

**What happens if Claude is down?** The rest of the app works. Iris shows a message and a Retry button, and the question is not counted.

**What is not tested?** 18% of the server's lines. Almost all of that is the scripts that build a rule, which we run by hand, and the code that serves the pages, which the browser tests cover instead. The count also leaves out the scheduled jobs, which need the network and the database.

**Show me a test.** `outcome-graph/tests/test_platform.py`, `test_at_most_three_open_requests_per_account`.

**Show me an end-to-end test.** `outcome-graph/e2e/storefront.spec.js`: search, open the best match.

**What runs in CI?** 14 jobs on every pull request, and on pushes to `main` and `milestone4`: Ruff and pytest for each Python container, lint, tests and build for the older page, a build of the app pages, browser tests against the running app, and an integration run of the containers together.

**You said in Milestone 3 you would automate adding rules.** Asking, finding EPA's document and the notification are automatic. Approving and starting the build are still done by us, because each one costs $13 to $27.

**Last time you said 536 asks changed the rules. Now it is 515.** We count more strictly. An ask now only counts if EPA said yes to it and the text changed.

**Where does the pipe data come from?** Boston Water and Sewer's public service line list. The map is OpenStreetMap. The street pipes are drawn along the roads.

**Is the 2026 PFAS change in the app?** No. That is the next step.

## The ending: the five new rules

**Are the new rules live on the site?** No. They run on our own machine. The live site has the three water rules.

**Are the numbers real?** Yes. 173 copper, 157 hearing aids, 524 drones, 30 bat, 69 infant sleep. That is 953, plus 2,720 for water, for 3,673. Every one of the 953 quotes was matched word for word against the agency's document.

**How did you get them?** The same steps as the water rules. Copper uses EPA's separate response document. The other four agencies print the comments and their responses inside the final rule in the Federal Register, so we wrote a second reader for that format.

**What is missing for them?** Those four agencies mostly do not name who made each comment, so we cannot show who was for and against. The new rules also do not have the Sections, Campaigns and Changes tabs yet.

**What did it cost?** About $6 for the four, and $2.82 for the final copper run.

**Are the five characters new AI assistants?** No. Iris is the only assistant. The others stand for the rules.


## Added after the last script check

**Do the checks block a merge?** No. GitHub does not offer that on a free private repo. A bad change shows red and we do not merge it.

**Is your main app's JavaScript linted?** Not yet. CI lints all the Python and the older page. It builds the main app's pages and tests them in a browser. A linter is next.

**Where is the model you trained in Milestone 3?** It matches comments on the lead pipe rule to the section they are about. The ask page says "Linked by our section linker". The code is `outcome-graph/src/jobs/link_excerpts.py`.

**Can the app build any rule I ask for?** You can ask for any. Today it builds rules that have a separate response document. The reader for answers printed inside the final rule works on our machine and is not in the submitted code.

**Why do I have to make a .env file?** Docker needs the file to exist. It can be empty. It is where an Anthropic key goes if you want Iris on your own laptop.

## Pulumi

**Have you looked at Pulumi?** Yes. On the `pulumi-infra` branch, `infra/app.py` describes a separate dev copy of the app on Cloud Run, with its own service account. It is not part of the Milestone 4 commit.

**Did you deploy with it?** Yes, the dev copy, on 4 December. `pulumi up` made it in under a minute, and a second preview says nothing to change. The live site still uses `deploy.sh`.

**What went wrong?** The first run tried to make the copy public and Google refused, because Aidan's account cannot change who may open a service. Pulumi kept a record of what it had already made. We took that step out and kept the dev copy private.

**Why Pulumi over your deploy script?** The script runs commands. Pulumi keeps a record of what exists, shows the difference before it changes anything, and can remove all of it with one command.

**Why Pulumi over Terraform?** It is Python, which we already write and test. Our 6 tests run it against fake cloud calls.

**Why not a VM, like the lecture?** The lecture puts the containers on one VM with Nginx in front. We already run on Cloud Run, which handles HTTPS and goes to zero when nobody is using it.

**What is a stack?** One copy of the same setup. Ours is `dev`. The name is in every resource, so it cannot overwrite the live site.

**What is state?** Pulumi's record of what it made. Ours is on one laptop now. For a team it goes in a shared bucket.

**What did it teach you?** The live site runs as the project's default service account, which is broader than it needs. The Pulumi copy gets its own account with no project roles.

**What is next for Milestone 5?** The Kubernetes cluster in the same program, and CI that previews on a pull request and deploys after a merge.

## The opening and the close

**Where does the baby sleeper story come from?** The Consumer Product Safety Commission's final rule on infant sleep products, 23 June 2021, 86 Federal Register 33022. The comment and the answer are on pages 33045 and 33046. The 2017 proposal used an industry standard that allowed an angle up to 30 degrees.

**Did three comments really change it?** They asked, and the agency wrote that it agrees, based on the Mannen Study. So the comments were not the only reason, and we do not say they were.

**What does 703 mean?** Asks where the agency said yes or partly yes and the final rule's text changed. 515 are from the three water rules and 188 from the five new ones, out of 3,673. Claude reads each answer and labels it, and code checks that every quote is in the document.

**Is the baby sleeper rule on the live site?** Not yet. It is one of the five new rules on our own machine.
