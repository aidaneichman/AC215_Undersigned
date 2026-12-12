# Evaluating the Copilot

Design for issue #168 (plan item F10). Nothing here has been run. It needs the rebuilt bundle and two readers.

## The question

Given the comments on one lead and copper issue, does the Copilot find what the EPA found, cite what it cited, and draft something staff could use? The answer key is the EPA's response document: 832 asks under 134 topics, each with a verdict.

| Verdict | Asks |
|---|---|
| Declined | 442 |
| Clarified | 152 |
| Adopted | 141 |
| Already required | 56 |
| Partly adopted | 41 |

Always answering "declined" is right on 53% of them. That is the number to beat.

## What has to be hidden

| Leak | What to do |
|---|---|
| The final rule's text shows what was adopted | Run as if the rule were not final: proposed text only, `final=False`. This needs a switch in `gather()`, for the evaluation only |
| The response document | Already never read. Past asks come from other rules only |
| The PFAS rule was final in April 2024, after these comments closed | Leave its asks out. Keep the 2021 lead rule |
| The topics used while building | Leave out the topics of issues `I005674`, `I001382`, `I004421` and `I015099`. Prompts and thresholds were tuned on them |
| The model may remember the rule, final in October 2024 | Cannot be removed. The "Claude Sonnet alone" baseline measures it. Report the gain over that baseline, not the raw number |

Freeze the prompts and thresholds before the first run, and record the commit.

## Sample

Draw 40 topics at random with a fixed seed, in proportion to chapter size. From each, take up to four asks. That gives about 150 asks. Keep only asks matched to an issue, and check each match by hand first: the match is by wording and can be wrong. Two people check, and the asks they disagree on are dropped and counted.

Asks in one topic are alike, so intervals come from resampling topics, not asks.

## Four measures

| Measure | How | Compared with |
|---|---|---|
| Citation | Of the sections the EPA cited for the ask, the share among the panel's sections, and the share of the panel's sections the EPA cited. Only asks with a section of their own: 231 in all | The section the issue is filed under, alone |
| Recall | Of the EPA's comment points in the sampled topics, the share with at least one issue that makes the same point. Two people judge the nearest three issues for each point | None |
| Agreement | The option picked against the verdict | Always "declined"; Claude Sonnet with the issue's text alone |
| Drafts | Two readers score 30 drafts and the EPA's own text, unlabelled and in random order | The EPA's text |

**Agreement needs a step the product does not have.** The Copilot never recommends. The evaluation asks the same model, with the same evidence, which option the agency is most likely to choose. It must live in `eval/` and never in the panel. "Clarified" and "already required" both count as clarify. Report accuracy, the confusion table, and accuracy on the asks that were not declined, where the first baseline scores zero.

**Draft scores.** Three questions, 1 to 5: is each statement supported by the evidence shown, are the citations right, and how much editing is needed. Report how often the readers are within one point, before they talk.

With 150 asks, a 95% interval on agreement is about 8 points each way, and wider once topics are resampled. A gain of less than 10 points over a baseline should be reported as no clear difference.

## Cost

| Step | Calls | Each | Total |
|---|---|---|---|
| Options | 150 | $0.035 | $5.25 |
| Pick an option, with evidence | 150 | $0.03 | $4.50 |
| Pick an option, Sonnet alone | 150 | $0.01 | $1.50 |
| Drafts | 30 | $0.025 | $0.75 |
| A second run of both picks, to see how stable they are | 300 | $0.02 | $6.00 |
| **Total** | 780 | | **$18.00** |

The options and draft prices are from 19 calls the panel made on 12 December 2026 through `claude -p`. The others are estimates. Set a cap of $25. At about 12 seconds for options and 8 for the rest, one at a time, the calls take about 2 hours.

People's time is the larger cost: about 4 hours each for two people to check matches and points, and 3 hours each to read 60 texts.

## Order of work

1. Add the `final=False` switch and a test that no final text reaches the prompt.
2. Draw the sample and check the matches.
3. Run citation, which needs no model.
4. Run the picks and the drafts. Save every prompt and reply.
5. Read the drafts, then compare with the key.
6. Report all four results, and the asks that were dropped.
