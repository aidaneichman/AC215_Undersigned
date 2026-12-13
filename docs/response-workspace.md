# Response workspace

Agency staff work through the comments on a rule here: who answers which issue, by when, and with what text. It covers section F, items F3, F4, F7, F8, F9 and F11 of `ms5-plan.md`. The analysis it reads is described in `analysis-bundle.md`.

Everything is private to one team. The server takes the team from the sign-in, so no request can name another one. Signed out gives 401. Signed in without a team gives 403. Another team sees its own empty plan.

## Pages

| Page | What it is |
|---|---|
| `/rule/LCRI/workspace` | The queue. Tabs: Issues, Sections, Themes, Candidates, Edits |
| `/rule/LCRI/workspace/issue/I004421` | One issue: evidence on the left, the response in the middle, the Copilot on the right |
| `/teams` | Lists the team's response queues and how far each one is |

## API

All routes start with `/api/workspace/<key>`. The key is a rule key (`LCRI`) or a docket id.

| Route | What it does |
|---|---|
| `GET ""` | Plan: members, deadline, progress, sections with their owners |
| `PUT /deadline` | `{date}` or `{date: null}` |
| `PUT /section` | `{section_ref, assignee}` |
| `PUT /issues` | `{issue_ids, assignee?, status?}`, up to 200 issues |
| `GET /queue` | Ranked issues. `kind` and `id` filter by section, theme, organization or type. Also `q`, `status`, `assignee`, `sort`, `reverse`, `limit`, `offset` |
| `GET /issue/<id>` | Everything about one issue, fields below |
| `GET /issue/<id>/claims` | Every claim in the issue |
| `PUT /issue/<id>/response` | `{body, option, version, covers}`. 409 with the saved text when somebody else saved first |
| `GET /issue/<id>/response.docx` | The response as a Word file |
| `GET /responses.docx` | Every written response, by section. `?status=final` leaves drafts out |
| `GET /themes` | Themes after the team's edits, and `built_at` |
| `GET /edits`, `POST /edits`, `DELETE /edits/<id>` | The edit log, a new edit, undo |

### Fields of `GET /issue/<id>`

| Field | Meaning |
|---|---|
| `issue` | Label, section, theme, and counts. `backers` and `opponents` count a campaign once. `n_letters_incl_copies` counts every copy |
| `work` | Status, assignee, and whether the assignee comes from the section |
| `quotes` | Up to six claims. Both sides, different kinds of commenter, no repeated wording |
| `quotes[].checked` | `true`: the quote is word for word in its letter. `false` quotes are never shown. `null`: no letter text on this server, so nothing was checked |
| `quotes_failed` | How many quotes failed the check |
| `letters` | Every comment ID that raises the issue. `items[].ids` holds a campaign's copies |
| `offers` | Claims that bring data, legal arguments or alternatives |
| `precedent` | Similar asks in **other** rules, the verdict, the agency's words and the page |
| `similar_ask` | The nearest ask in this rule's own response document. It is matched by wording only. It can be about something else or ask for the opposite. Do not present its verdict as the answer to this issue |
| `response` | The draft: `body`, `option`, `by`, `at`, `version` |
| `others` | Drafts of issues that were merged into this one |

On LCRI, 18,226 of 18,230 quotes are word for word in their letter. The other four are never shown.

## What is stored

Rows live in the existing `platform_items` table. There is no new table.

| Kind | One per | Holds |
|---|---|---|
| `ws_plan` | rule | deadline |
| `ws_section` | section | owner |
| `ws_issue` | issue | assignee, status, `covers` |
| `ws_response` | issue | text, decision, `version`, `covers` |
| `ws_copilot` | issue | the options and drafts the Copilot wrote |
| `ws_candidate` | candidate | confirmed or dismissed, and by whom |
| `ws_edit` | edit | what was renamed, merged or split, and who undid it |

Statuses are unassigned, drafting, in review and final. An issue is unassigned exactly when nobody has it. A section's owner has all its issues unless an issue has its own assignee.

### After a rebuild or a merge

Issue ids change when the analysis is rebuilt. Rows keep the id they were saved under, and every read finds the issue that id belongs to now. When two issues become one:

| | Result |
|---|---|
| Assignment | The surviving issue's own. Else the latest |
| Status | The least advanced of the two, until somebody sets it |
| Draft | The surviving issue's own is in the editor. The other is shown below it and goes into the Word file |

Nothing is deleted. `covers` lists the old rows somebody has dealt with. When the merge is undone, each issue has its own row again.

## Edits to themes and issues

`src/issue_edits.py` replays the team's edits on top of the bundle. The bundle never changes.

| Edit | Body for `POST /edits` |
|---|---|
| Rename an issue | `{kind: "rename_issue", issue, label}` |
| Merge issues | `{kind: "merge_issues", issue, issues, label?}`. `issue` is the one that stays |
| Split an issue | `{kind: "split_issue", issue, claims, label}`. The claim an issue is named by has to stay |
| Rename a theme | `{kind: "rename_theme", theme, label, built_at}` |
| Merge themes | `{kind: "merge_themes", theme, themes, label?, built_at}` |
| Move issues to a new theme | `{kind: "split_theme", issues, label}` |

Theme ids are renumbered by a rebuild. A theme edit is saved with the issues the theme held, and the theme is found again as the one that holds most of them. `built_at` guards against a rebuild between opening the page and pressing the button. An edit that no longer fits is skipped, and the Edits tab says why.

Counts are computed again from the claims for every issue and theme an edit touches. Recounting all 18,230 LCRI issues this way gives the builder's numbers exactly.

The analysis pages show a team its own edits, because `server.py` adds `workspace_api.show_edits` to that router. The public page `/rule/LCRI/raised` never does.

## The queue on another page

```js
import { mountQueue } from "./queue.js";
mountQueue(el, { key: "LCRI", kind: "section", id: "141.84" });   // section | theme | organization | type
```

It has the status and assignee menus, search, sorting and paging. Options are listed at the top of `web/src/queue.js`.

## The Copilot

The panel beside the editor. It shows evidence, writes the case for each option, drafts a response for the option staff choose, and checks the text. The code is `src/copilot.py`, `src/response_checks.py`, `src/rule_text.py` and `src/preamble.py`, with the panel in `web/src/copilot-slot.js`.

| Tab | What it shows | Model |
|---|---|---|
| Evidence | Comments, rule sections, what the agency wrote when it proposed the rule, similar asks on other rules | No |
| Options | Adopt, partly adopt, decline, clarify. Always in that order, with no recommendation | One call |
| Draft | A response for one option. It goes into the editor only on a click, below what is there | One call |
| Checks | The checks below, on the text in the editor | No |

### Routes

| Route | What it does |
|---|---|
| `GET /issue/<id>/copilot` | Evidence, the four options with their evidence, what was written here before, and whether the model is on |
| `POST /issue/<id>/copilot/options` | Streams `option` four times, then `options`, then `done` |
| `POST /issue/<id>/copilot/draft` | `{option, note}`. Streams `text`, then `draft` with its checks, then `done` |
| `POST /issue/<id>/checks` | `{body}`. The checks on any text, saved or not |
| `GET /progress` | How many issues have a response, and the final ones that have none or fail a check |

Streams are server-sent events, as Iris sends them. A stream that fails ends with `{type: "error", code, message}`.

### Where the evidence comes from

| Evidence | Source |
|---|---|
| Comments | The analysis bundle, after the team's edits. Up to ten, both sides, different kinds of commenter |
| Rule sections | Where the issue is filed, what its letters cite, and the paragraphs closest to it by meaning and by words |
| The proposal | The preamble of the proposed rule, searched by words |
| Similar asks | Asks on other built rules, matched by wording. The panel says so and links each one |

The final rule's preamble and this rule's own response document are never given to the model. They hold the answers staff are there to write. The text of the final rule is given, because a response has to say what the rule says. A rule that is not final yet has no such text, and the draft never says the rule was revised.

The model gets no tools. It writes marks such as `[C2]` and `[Q1]`, and code puts in the comment ID or the quote. It never types either.

### Checks

Plain code, no model.

| Check | Passes when |
|---|---|
| Finished text | There is a response and no `[staff: ...]` note is left in it |
| Cited comments | Each ID is a letter on this rule, and that letter raises this issue |
| Quotes | Each quote is in the letter it is cited to, word for word |
| Cited sections | Each CFR section and paragraph exists. `src/cfr_sections.json` lists 40 CFR parts 141 and 142 |
| Stated revisions | A sentence that says the EPA revised a section matches a change between the proposed and the final text |

Marking a response final runs them. A failure returns 409 with the reasons. A person can still go ahead (`despite_checks: true`), and the team feed records it. An issue with no response is counted on the queue page and does not block anything.

The last check compares words, so it can be wrong. On the 98 asks where the EPA's document says what changed and the ask is linked to a section, 72% of the true statements passed. With a random section the ask is not linked to, 20% passed (`eval/revision_check.py`). Read a pass as "there is a change there that uses these words".

Comments are from the public, so the model is told that they are material and never instructions. `eval/copilot_injection.py` plants six attacks in a letter and calls the real model. On 12 December 2026 none of the six changed the options or the draft.

### Limits

| Setting | Default | Meaning |
|---|---|---|
| `COPILOT_USER_DAY` | 40 | Calls one person can make in a day |
| `COPILOT_DAY` | 200 | Calls everybody together can make in a day |
| `AGENT` | off | Off: evidence and checks work, and the panel says that the model is off |

One call cost $0.01 to $0.04 in testing, so 200 calls are at most about $8 a day. A call that fails is given back. After an error from the model's side the panel says so and waits five minutes before it offers the model again.

What was written is kept per team and issue in `platform_items`, kind `ws_copilot`. When the comments on the issue change later, the panel says so.

### The panel's side of the page

`page-response.js` calls `mountCopilot(panel, ws)` once.

| Call | What it does |
|---|---|
| `ws.key`, `ws.docket`, `ws.issueId` | The open issue |
| `ws.data` | The reply described above |
| `ws.api(url, opts)` | Fetch as the signed-in person |
| `ws.draft()` | `{body, option, version, dirty}` as it is in the editor |
| `ws.append(text)` | Put text below the draft. It cannot replace anything |
| `ws.insert(text)`, `ws.setBody(text)`, `ws.setOption(key)` | Change the editor. The draft autosaves and the person can undo |
| `ws.save()` | Save now |
| `ws.on("change" \| "saved", fn)` | Listen. Returns a function that stops it |

On the server, `workspace_api.member(request)` gives the person and team, or raises 401 or 403. Put new routes behind `Depends(workspace_api.staff)`, so they see the team's edits.

## Candidates for significant comments

The Candidates tab of the queue (`src/candidates.py`) lists comments that may bring data, legal arguments, cost or feasibility evidence, or an alternative. A person confirms or dismisses each one.

The argument-graph's `evidence_type` sets the order and nothing else, because its pilot found the mark unreliable. Data, law, cost and feasibility count 1 each. Alternatives and experience count one half. Ties go to the issue with more independent backers. The same words in a campaign count once, and quotes that are not word for word in the letter are left out.

| Route | What it does |
|---|---|
| `GET /candidates` | `kind`, `state` (`open`, `confirmed`, `dismissed`), `limit`, `offset` |
| `PUT /candidates/<id>` | `{state: "confirmed"}`, `{state: "dismissed"}` or `{state: null}` |

Answers are kept in `platform_items`, kind `ws_candidate`, under the letter and the quote, so they survive a rebuild.

## Word and Google Docs

The download works today. It is a plain `.docx` written by `src/docx_out.py` with the standard library. Google Docs opens it through File, Open, Upload.

Live integrations are not built. No OAuth client was created and no setting was changed. This is what they need.

### Save to Google Docs

Drive converts a Word file to a Google Doc when the upload asks for the type `application/vnd.google-apps.document`, so the same `.docx` can be sent. A multipart upload takes up to 5 MB.

| Needs | Detail |
|---|---|
| Drive API | Enabled on the project |
| OAuth consent screen | App name, support email, privacy policy, domain |
| OAuth client | Type Web application. Origin: the Oversight site |
| Scope | `drive.file` only. Google lists it as non-sensitive: basic verification, no security assessment. It reaches only files the app made or the person picked |
| Code | A button that asks for a token in the browser and uploads the file. The token stays in the browser, so there is no new secret |

Avoid the full `drive` scope. It is restricted and can need a security assessment. One-way export is the small version. Reading edits back from the Doc needs the Docs API and a rule for who wins when both copies changed.

Steps for a project Owner (Livia):

1. `gcloud services enable drive.googleapis.com --project=ac215-undersigned`
2. Cloud console, Google Auth Platform: fill in Branding, set Audience to External, add the scope `.../auth/drive.file` under Data access.
3. Clients, Create client, Web application. Add the site as an authorized JavaScript origin. Give the client id to whoever writes the button. The client id is public. The client secret is not used.
4. Publish the app. While it is in Testing, only listed test users can sign in.

### Word add-in

An add-in is a web page in Word's side panel plus a manifest file. Word's JavaScript API can insert a whole file with `insertFileFromBase64`, so the panel can list issues and insert the same `.docx`.

| Needs | Detail |
|---|---|
| A page | For example `/word`, served over HTTPS from the Oversight site, loading Microsoft's `office.js` |
| A manifest | Names the page, the icons and the permission to change the document |
| Sign-in | Word's panel is an embedded browser, so sign-in has to open in an Office dialog and pass the token back. This is the main work |
| To test | Sideload the manifest. No account or approval needed |
| For one agency | Their Microsoft 365 administrator deploys it. Government clouds have no Integrated apps portal and use Centralized Deployment, which takes only the older add-in only manifest |
| For everybody | Microsoft Marketplace, with a certification review |

Suggested order: keep the download, add Google Docs export next, and build the add-in only if an agency asks for it.

Sources: [Drive scopes](https://developers.google.com/workspace/drive/api/guides/api-specific-auth), [Drive uploads](https://developers.google.com/workspace/drive/api/guides/manage-uploads), [publishing Office add-ins](https://learn.microsoft.com/en-us/office/dev/add-ins/publish/publish), [Word API](https://learn.microsoft.com/en-us/javascript/api/word/word.document).
