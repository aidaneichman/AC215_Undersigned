// The side panel beside the response editor, reserved for the Copilot (plan item F8). page-response.js
// calls mountCopilot once, when the issue and its draft have loaded. To build the Copilot, replace the
// body of this function. Nothing else on the page has to change.
//
//   panel  <aside id="copilot">, empty. Yours to fill. Put a .ws-panel-h heading first.
//   ws     the open issue and its draft:
//     ws.key, ws.docket, ws.issueId
//     ws.data             the reply of GET /api/workspace/<key>/issue/<id> (docs/response-workspace.md)
//     ws.api(url, opts)   fetch as the signed-in person; errors come back as { _err, _status }
//     ws.draft()          { body, option, version, dirty }, as it is in the editor now
//     ws.insert(text)     put text in at the cursor
//     ws.setBody(text)    replace the whole draft
//     ws.setOption(key)   "adopt" | "partly_adopt" | "decline" | "clarify" | null
//     ws.save()           save now; resolves true when saved, false when it could not be
//     ws.on(event, fn)    "change" (the draft was edited) or "saved"; returns a function that stops it
//
// insert, setBody and setOption change the editor the way typing does: the draft autosaves, and the
// person can undo. Staff decide, so call setOption or setBody only when they press a button.
export function mountCopilot(panel, _ws) {
  panel.innerHTML = `<div class="ws-panel-h"><h2 class="sf-h2">Copilot</h2></div><p class="sf-muted">The Copilot is not connected yet. It will find evidence for this issue and draft a response here.</p>`;
}
