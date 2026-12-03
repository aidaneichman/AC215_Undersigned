# Undersigned Underground: the script

Aidan shares the tab and presses the keys. 1025 words, about 7 minutes of talking, plus the moving parts and one question to Iris.

## 1 · Aidan · city

Alyssa, this is us. That blue building is the SEC. Everything here is the real map.

*Start here before she joins. Do not rush.*

## 2 · Aidan · lift

Last time we ended with, the pipes are still buried. So today we dig them up.

*Say it, then press. Stop talking while the ground lifts. Better: hold V and say, Iris, lift up the city.*

## 3 · Aidan · lead

Six homes near here still have a lead pipe. This is from the city's own public records.

*If asked: the street pipes follow the real roads. They are not the utility's map. The six homes are from the utility's list.*

## 4 · Aidan · house

Here is what that looks like, cut open. The city owns the half under the street. That half is fine. The family owns the half under their yard. That half is lead.

*This is a typical house, not one of the six. Never name a street.*

## 5 · Aidan · who

So who pays for the red half? That is Iris, our AI assistant. She will help us find out. Over thirteen hundred pipes in Boston are like this. People asked EPA that exact question.

*1,303 lines have lead on the owner's side. In 1,238 of them the city's side is not lead.*

## 6 · Aidan · dive

They asked for 832 things. Every bead is one. Green means EPA said yes. Red means EPA said no.

## 7 · Aidan · answer

And here is ours. You know this dot. Make the water system pay. Declined. Last time, it took us thousands of pages to find that. Aadil.

*277 commenters asked. Page 1,786 of 3,529.*

## 8 · Aadil · tap

Now you just turn on the tap. This milestone, we turned all of that into an app anyone can use.

## 9 · Aadil · s_search

You type one word. Lead.

## 10 · Aadil · s_rule

You open the rule. 832 asks, and 131 of them changed the text the way people wanted.

*If asked why not 139 or 536: we now only count a change if EPA also said yes to the ask. That is stricter.*

## 11 · Aadil · s_ask

You read what people asked, and right below it, EPA's own answer with the page number. You can check us.

## 12 · Aadil · s_iris

Or you skip all of that and ask Iris. Andrew will show you what happens while she thinks.

## 13 · Andrew · states

An answer takes a few seconds. That feels long if nothing moves. So you see every lookup as it happens. If it fails, you get a Retry button that keeps your question. If there is nothing to find, you can ask us to add it.

*The waiting picture is our live app, caught mid-answer.*

## 14 · Aadil · request

Like this. Any rule, from any agency. You ask, and the app tells you when it is ready. The two yellow wheels are still turned by us. Each rule costs real money to build, so a stranger can't spend it.

*We said in Milestone 3 that we would automate this. Asking and telling are automatic. Approving and starting the build are not.*

## 15 · Livia · works

So what is under the app? Five parts. The page you see. Our server. Claude. The rule files. And the accounts. Watch the white drop. That is one question. Claude never answers from memory. It has to go back to our files.

*One server sends the page and answers the questions. Fewer things to break. The cost is they grow together.*

## 16 · Livia · before

The hard part is reading thousands of letters and pages. We do that once, before you ask. That is why an answer takes seconds.

*This is the pipeline from Milestones 2 and 3.*

## 17 · Livia · code

The code is split the same way. What you see. The server. And two kinds of tests. If something breaks, you know which room to walk into.

*If she wants files: outcome-graph/web, src, tests and e2e.*

## 18 · Livia · run

And you can run it yourself. One command starts the app, the database and the sign-in. The three finished rules come with it. Andrew.

*Clone the repo and make an empty .env first, both in the README. Iris needs a key. Everything else works without one.*

## 19 · Andrew · api

This is the pipe between the page and the server. That is our API. One question goes out. Small messages come back. I'm searching. Here's what I found. Here's the answer. We could have sent one big reply, but then you would stare at nothing for five seconds.

*Server-sent events. outcome-graph/src/server.py and agent.py. The lookups arrive one by one. On the live site the words of the answer arrived all together when we timed it.*

## 20 · Andrew · mcp

And here is the fun part. Iris can run this whole talk. She has two sets of tools. One moves this world. The other is our app's own public one, so any Claude can plug in and ask. Alyssa, do you want to ask her something?

*Type her question with slash, or hold V. One question only. If it is slow, press the right arrow and move on. Then hand to Rishi.*

## 21 · Rishi · tests

How do we know it works? Three ways. We test one piece at a time. We test the pieces joined together. And we have a robot open the app and click through it like a person. The server tests alone cover 82 percent of our server code. The goal was 50.

*Server tests: outcome-graph/tests. Integration: api-service/tests/integration. Browser: outcome-graph/e2e.*

## 22 · Rishi · pick

Every lamp is one of our 172 server tests. Right now they are all green. So Alyssa, break it. One, let one person ask for endless rules. Two, make everyone an admin. Three, let made-up quotes through.

*Wait for her. Press her number, or hold V and say it. If she is quiet, press 2.*

## 23 · Rishi · burst

You changed one line, and the tests caught it in about two seconds. We ran all three for real before today. This is what came back.

*We can run one live in Q&A. The changed lines are on the breaks card.*

## 24 · Rishi · missed

But this week, every lamp was green and it still leaked. You could get around the limit on requests by asking again for one we had rejected. I found it by reading Aadil's code. He fixed it and added four tests. A test only checks what somebody thought of.

*Pull requests 103 and 105. In tests/test_platform.py look for, Rishi's sequence on #103.*

## 25 · Rishi · ci

And nobody has to remember to run these. Every time we push code, it has to get past 14 checks. It builds, checks the style, and runs the tests, and the result shows up on the pull request. Two take the longest. One clicks through the app in a real browser. The other starts everything and makes sure it all talks.

*Commit fb38cd7 on the storefront branch. 82 percent of the server's lines are tested, and a push that drops it below 75 fails.*

## 26 · Rishi · done

So that is the milestone. The design, the app, the tests, and the checks on every push. All running. Andrew.

*Let the four valves open before you talk.*

## 27 · Andrew · risks

Three things still worry us. We asked Iris one question three times, and twice she pointed at the map and didn't answer. That is first on our list. The scripts that build a rule are barely tested. And one of us still has to start each new rule.

*The app itself is 82 percent tested. The three scripts that build a rule are 7 percent together: extract.py, assign.py and build.py. If Iris is fixed by Friday, say it was true on Wednesday and give the new count.*

## 28 · Aidan · next

Here is why this matters after a rule is done. In 2024, EPA limited PFAS in tap water. This May, it proposed taking part of that back. Proposed, not done. So the valve is half closed. We hold 526 answers from that rule. Next, we want to show which ones are now in doubt.

*Comments on that proposal closed on 20 July 2026. Do not say people can still comment. The app does not track this yet.*

## 29 · Aidan · ms5

And we make it bigger. Kubernetes, automatic deploys, more tests, automatic retraining.

## 30 · Aidan · home

Everything you saw today was water. So this week we tried it on five new rules.

*Press, then stop talking until the city is floating.*

## 31 · Aidan · w_copper

Copper smelters, at EPA. One commenter said, add these two numbers up, don't average them. EPA agreed, and that is how it set the limit.

*Wait for Ember to cool down before you talk. If asked: page 28 of EPA's response document. Ember and the others are characters for the story. Iris is the only assistant, and she answers for every rule.*

## 32 · Aidan · w_hearing

Hearing aids you can buy without a prescription, at the FDA. People said, tell us on the box if we need a phone to use it. Now the box has to say.

*If asked: 87 Federal Register, page 50716. The box must say whether you need a phone or another device that is not included.*

## 33 · Aidan · w_drones

Drones, at the FAA. 524 asks, the biggest of the new ones.

*Let Blip land the flip first.*

## 34 · Aidan · w_bat

A bat. Some people said, leave it listed as threatened. The agency said no, it is endangered now.

*The northern long-eared bat, Fish and Wildlife Service, November 2022.*

## 35 · Aidan · w_nursery

And the things babies sleep in, at the safety commission.

*Keep this one quiet.*

## 36 · Aidan · close

Five agencies. 953 more answers, each with the agency's own words. Water was the first one. Thank you.

*Press, let them all come in, and talk when they have landed. The five new rules run on our machine and are not on the live site yet, so say that if asked. If they are deployed by Friday, drop this note. Paste the link in the Meet chat. Stay on this picture for questions.*
