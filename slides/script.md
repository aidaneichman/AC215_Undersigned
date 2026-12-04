# Undersigned Underground: the script

Aidan shares the tab and presses the keys. 878 words, about 8 minutes at the pace we really ran Milestone 3, plus one question to Iris.

## 1 · Aadil · cold

In 2017, a proposed federal safety rule let a baby sleeper tilt up to thirty degrees. Seven comments came in. Three said, that's not safe.

*No hello, no introduction. Start cold and slow. Leave a beat after, not safe.*

## 2 · Aadil · cold2

Four years later, the final rule says ten. The agency had ordered its own study, and it wrote back, we agree. Government rules are full of moments like that, and almost nobody sees them. We built a way to find them.

*Press on, says ten. Say it flat, not like a win. Babies died in these products. If asked: Consumer Product Safety Commission, 86 Federal Register 33045 and 33046. The agency says it agrees, based on the Mannen Study, so do not say the three comments alone did it.*

## 3 · Aadil · city

Quick recap. Last time, we did this for water. Aidan?

*Aidan holds V, says, Iris, lift up the city, and lets go. It takes about two seconds. If nothing moves after four seconds, press the right arrow and carry on.*

## 4 · Aadil · lift

Some homes near our classroom still have a lead pipe.

*Stay quiet until the ground has lifted. Six homes nearby are on the city's list.*

## 5 · Aadil · who

The half under your yard is yours. So who pays to dig it up?

*This is a typical house, not a real address. 1,303 Boston lines have lead on the owner's side. In 1,238 of them the city's side is not lead.*

## 6 · Aadil · dive

People asked EPA for 832 things on that rule.

*Green is adopted, red is declined. The key is on screen.*

## 7 · Aadil · answer

One of them was, make the water system pay. EPA said no.

*277 commenters asked. Page 1,786 of 3,529.*

## 8 · Aadil · tap

That's the recap. Here's what's new. Last time, you had to know which dot to click. Now it's an app anyone can use. Andrew?

## 9 · Andrew · s_search

So it's your house. You type one word. Lead.

## 10 · Andrew · s_rule

Here's the rule. Of those 832 asks, 131 got the wording changed. So asking can work.

*If asked why not 139 or 536: we now only count a change if EPA also said yes to the ask. That is stricter.*

## 11 · Andrew · s_ask

You read what people asked. Right below it is EPA's answer, with the page number, so you can check us.

## 12 · Andrew · s_iris

Or you ask Iris, like last time.

*The clip is a real run, sped up.*

## 13 · Andrew · states

While she works, you see each thing she looks up. If it fails, Retry keeps your question. And if we don't have your rule, you can ask for it. Aadil?

*The waiting picture is our live app, caught mid-answer.*

## 14 · Aadil · request

Ask for any rule, from any agency. The app tells you when it's ready, or if we couldn't build it. We turn the two yellow wheels by hand, because each build costs real money. Livia, what's under this?

*We said in Milestone 3 that we would automate this. Asking and telling are automatic. Approving and starting the build are not. A rule can fail to build if the agency has no separate response document.*

## 15 · Livia · works

Five parts. The page you see. Our server. Claude. The rule files. And the accounts. Why one server? Fewer things to break. The white drop is one question. We tell Claude never to answer from memory. It looks in our files.

*One server sends the page and answers the questions. Fewer things to break. The cost is they grow together.*

## 16 · Livia · before

The slow part is reading thousands of pages. We do that once, before you ask. The model we trained last time helps. On the lead pipe rule, it matches comments to the section they're about.

*outcome-graph/src/jobs/link_excerpts.py. The ask page says, Linked by our section linker. It has been run on the lead pipe rule only.*

## 17 · Livia · code

The code is split the same way. If something breaks, you know which room to walk into.

*If she wants files: outcome-graph/web, src, tests and e2e. The integration tests live in api-service.*

## 18 · Livia · run

And you can run it yourself. One command starts the app, the database and the sign-in. Andrew, what happens when I press Ask?

*Clone, git checkout milestone4, and make an empty .env first. All in the README. Iris needs a key. Everything else works without one. The three finished rules come with it.*

## 19 · Andrew · api

One question goes out through our API. Small messages come back. I'm searching. Here's what I found. Here's the answer. One big reply would be simpler, but you would stare at nothing for five seconds.

*Server-sent events. outcome-graph/src/server.py and agent.py. The lookups arrive one by one. On the live site the words of the answer arrived all together when we timed it.*

## 20 · Andrew · mcp

You told us to get the agent fully running. She's live, and she's the one who lifted the city. She still slips sometimes, and Livia will tell you how. Some of her tools move this world. The others read EPA's record, and any Claude can use those. Aidan, ask her one.

*Aidan holds V, or presses slash and types, What was the most argued about ask in the lead rule? Let her answer sit for a moment. If she says, let me get back to you, press the right arrow. If Aidan used the arrow to lift the city, skip, and she's the one who lifted the city.*

## 21 · Rishi · tests

How do we know it works? We test one piece at a time. We test the pieces together. And a robot clicks through the app like a person. The goal was 50 percent of our server code. We're at 82.

*Server tests: outcome-graph/tests. Integration: api-service/tests/integration. Browser: outcome-graph/e2e.*

## 22 · Rishi · pick

Every lamp is one of our 172 server tests. All green. So we broke our own app on purpose. One person can have three rule requests open. We made it three thousand.

*Press the right arrow for the break. Keys 1, 2 and 3 still play the three different breaks in Q&A.*

## 23 · Rishi · burst

One line changed, and five tests caught it in about two seconds. That's the real output.

*We can run one live in Q&A. The changed lines are on the breaks card.*

## 24 · Rishi · missed

But this week, every test passed, and that same limit still leaked. If we turned your rule down, you could ask again and get past it. I found that reading the code, and Aadil fixed it. Tests only check what somebody thought of.

*Pull requests 103, 105 and 106. One of the four new tests covers this leak, test_reopening_a_rejected_request_counts_against_the_cap. The others cover bugs found in the same round.*

## 25 · Rishi · ci

Nobody has to remember to run these. Every pull request goes through 14 checks. Build it, check the style, run the tests. Livia?

*Commit fb38cd7 on the storefront branch. 82 percent of the server's lines are tested, and a push that drops it below 75 fails. The checks run on every pull request and on pushes to main and milestone4. If asked, do they block a merge: no, GitHub does not offer that on our free private repo. It shows red and we do not merge.*

## 26 · Livia · done

Four valves, for the four things you're grading. All open.

*Let the four valves open before you talk.*

## 27 · Livia · risks

Three things still worry us. On the map page, we asked Iris one question three times. Twice, she pointed at the map and didn't answer. We fix that first. The scripts that build a rule are barely tested. And one of us still starts each build by hand. Aidan?

*The app itself is 82 percent tested. The three scripts that build a rule are 7 percent together: extract.py, assign.py and build.py. The three tries were on Wednesday, December 2.*

## 28 · Aidan · next

And answers can change. In 2024, EPA limited forever chemicals in tap water. This May, it proposed taking part of that back. Next, we want to show which of our 526 answers are in doubt.

*Comments on that proposal closed on 20 July 2026. Do not say people can still comment. The app does not track this yet.*

## 29 · Aidan · ms5

You told us going live was still by hand. It still is. That's Milestone 5, with scaling on Kubernetes.

*Also in Milestone 5: more tests and automatic retraining. They are on screen, no need to say them.*

## 30 · Aidan · home

And you asked us about going beyond water. So we ran five new rules on our own machine.

*Press, then stop talking until the city is floating.*

## 31 · Aidan · w_copper

Copper smelters. The industry told EPA, add these two numbers, don't average them. EPA agreed, and did.

*Wait for Ember to cool down before you talk. If asked: page 28 of EPA's response document. Ember and the others are characters for the story. Iris is the only assistant, and she answers for every rule.*

## 32 · Aidan · w_hearing

Hearing aids, at the FDA. People said, tell us on the box if we need a phone. Now the box has to.

*If asked: 87 Federal Register, page 50716. The box must say whether you need a phone or another device that is not included.*

## 33 · Aidan · w_drones

Drones, at the FAA. 524 asks.

*Let Blip land the flip first.*

## 34 · Aidan · w_bat

A bat. Some people said, keep it at threatened. The agency said no, it's endangered now.

*The northern long-eared bat, Fish and Wildlife Service, November 2022.*

## 35 · Aidan · w_nursery

And baby sleepers. Thirty degrees became ten.

*Slow down here. This is the room we started in.*

## 36 · Aidan · close

3,673 times, somebody asked the government to change a rule. 703 times, the rule changed. All of that was already public. It was just buried in thousands of pages. So the next time a rule touches your water, or your job, or your baby's bed, you don't have to wonder if anybody listens. You can look. Thank you.

*Press, wait two seconds, and start talking while they gather. The words come up about 15 seconds in. Pause after, the rule changed. Say, you can look, to the camera, then stop. 703 is asks the agency said yes or partly yes to and the text changed, over all 8 rules. The five new rules run on our machine and are not on the live site yet. Paste the link in the Meet chat. Stay on this picture for questions.*
