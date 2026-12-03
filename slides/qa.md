# Q&A: likely questions and short answers

**Is this our app or a separate thing?** The 3D world is only for the talk. The app is live, and its own tools are what Iris uses to look up EPA's answers.

**What did you build in this milestone?** The front door (search, rule page, ask page), asking for new rules, the tests and the CI. Iris and the map existed in part before, and now they are in one app.

**Why one server?** Fewer things to start and break. The cost is that the page and the API scale together. That gets revisited with Kubernetes.

**Why are the rules in files and not in the database?** They only change when we build a rule. The database holds what people do: accounts, requests, chats.

**Why not React?** The app pages are mostly reading. The older rule page from Milestone 2 is React.

**How do you know Iris is not making it up?** She has to look things up, and the ask she used is a link. Every EPA quote we store was matched word for word by code.

**What happens if Claude is down?** The rest of the app works. Iris shows a message and a Retry button, and the question is not counted.

**What is not tested?** 18% of the server's lines. Almost all of that is the scripts that build a rule, which we run by hand, and the code that serves the pages, which the browser tests cover instead. The count also leaves out the scheduled jobs, which need the network and the database.

**Show me a test.** `outcome-graph/tests/test_platform.py`, `test_at_most_three_open_requests_per_account`.

**Show me an end-to-end test.** `outcome-graph/e2e/storefront.spec.js`: search, open the best match.

**What runs in CI?** 14 jobs on every push: Ruff and pytest for each Python container, lint, tests and build for the older page, a build of the app pages, browser tests against the running app, and an integration run of the containers together.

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
