// The Copilot: the panel beside the response editor (plan item F8, src/copilot.py). page-response.js calls
// mountCopilot once, when the issue and its draft have loaded.
//
//   panel  <aside id="copilot">, empty
//   ws     the open issue and its draft (docs/response-workspace.md):
//     ws.key, ws.docket, ws.issueId
//     ws.data             the reply of GET /api/workspace/<key>/issue/<id>
//     ws.api(url, opts)   fetch as the signed-in person; errors come back as { _err, _status }
//     ws.draft()          { body, option, version, dirty }, as it is in the editor now
//     ws.append(text)     put text below the draft; it cannot replace anything
//     ws.setOption(key)   "adopt" | "partly_adopt" | "decline" | "clarify" | null
//     ws.on(event, fn)    "change" (the draft was edited) or "saved"; returns a function that stops it
//
// Evidence and checks come from plain code and need no model. The options and a draft are written by the
// model, streamed into this panel, and reach the editor only when the person presses Insert.
import { $, $$, esc, fmt, ago, copy, VERDICT } from "./ui.js";
import { teamFetch } from "./team-client.js";
import { plural } from "./queue.js";
import "./copilot.css";

const NAMES = { adopt: "Adopt", partly_adopt: "Partly adopt", decline: "Decline", clarify: "Clarify" };
const TABS = [["evidence", "Evidence"], ["options", "Options"], ["draft", "Draft"], ["checks", "Checks"]];
const regs = (id) => `https://www.regulations.gov/comment/${encodeURIComponent(id)}`;

/** POST, and call `on(event)` for each server-sent event. Throws with a message for the person. */
async function stream(url, json, on, signal) {
  let r;
  try { r = await teamFetch(url, { json, signal }); } catch (e) { throw signal.aborted ? e : new Error("Can't reach the server. Try again."); }
  if (!r.ok) {
    const d = (await r.json().catch(() => ({}))).detail;
    throw new Error(typeof d === "string" ? d : "That didn't work. Try again.");
  }
  const rd = r.body.getReader(), dec = new TextDecoder();
  let buf = "", last = null;
  for (;;) {
    const { value, done } = await rd.read();
    if (done) break;
    buf += dec.decode(value, { stream: true });
    for (let i; (i = buf.indexOf("\n\n")) >= 0; buf = buf.slice(i + 2)) {
      if (!buf.startsWith("data: ")) continue;
      last = JSON.parse(buf.slice(6, i));
      if (last.type === "error") throw new Error(last.message);
      on(last);
    }
  }
  if (last?.type !== "done") throw new Error("The connection dropped before the Copilot finished. Try again.");
}

export async function mountCopilot(panel, ws) {
  const base = `/api/workspace/${encodeURIComponent(ws.key)}/issue/${encodeURIComponent(ws.issueId)}`;
  // what the panel knows: the server's reply, what is being written now, and the last checks
  const S = { tab: "evidence", d: null, cases: {}, busy: null, pick: ws.data.response.option || "decline", live: "", error: {}, inserted: false, note: "", rows: null, stale: true, started: 0 };
  panel.innerHTML = `<div class="ws-panel-h"><h2 class="sf-h2">Copilot</h2><span class="cp-left sf-muted"></span></div>
    <nav class="ws-tabs cp-tabs" role="tablist" aria-label="Copilot">${TABS.map(([k, l]) => `<button type="button" role="tab" data-cp="${k}">${l}<i></i></button>`).join("")}</nav>
    <div class="cp-body" role="tabpanel"><p class="sf-muted">Looking for evidence.</p></div>`;
  const body = $(".cp-body", panel);

  const d = await ws.api(`${base}/copilot`);
  if (d._err) { body.innerHTML = `<p class="cp-msg">${esc(d._err)}</p>`; return; }
  S.d = d;
  S.cases = Object.fromEntries((d.written.options?.items || []).map((o) => [o.key, o]));

  // ---------------------------------------------------------------- evidence
  const index = () => Object.fromEntries([...d.comments, ...d.sections.flatMap((s) => s.paras), ...d.notes, ...d.past].map((x) => [x.id, x]));
  const name = (m, r) => (m[0] === "C" ? `comment ${r.letter_id.split("-").pop()}` : m[0] === "R" ? r.cite : m[0] === "N" ? `proposal ${r.cite.includes(",") ? `p. ${r.cite.split(", ").pop()}` : ""}` : `${r.rule} ask`);
  /** [C1, R2] in the model's text becomes links to that evidence. Text written before the evidence changed
   *  keeps its own copy of what the marks meant. */
  function marks(text, refs, old) {
    return esc(text).replace(/\[([CRNP]\d+(?:, [CRNP]\d+)*)\]/g, (_, ms) => `<span class="cp-refs">${ms.split(", ").map((m) => {
      const r = refs?.[m];
      if (!r) return "";
      const title = esc(String(r.quote || r.ask || r.cite || ""));
      return old ? `<span title="${title}">${esc(name(m, r))}</span>` : `<button type="button" data-ref="${m}" title="${title}">${esc(name(m, r))}</button>`;
    }).filter(Boolean).join("")}</span>`);
  }
  const diff = (t) => esc(t).replace(/\[-([\s\S]*?)-\]/g, "<del>$1</del>").replace(/\{\+([\s\S]*?)\+\}/g, "<ins>$1</ins>");
  const verdict = (v) => `<span class="ws-verdict" style="--c:${VERDICT[v]?.c || "var(--sf-ink3)"}">${esc(VERDICT[v]?.l || v)}</span>`;

  const VIEW = {
    evidence() {
      const n = d.comments.length, more = n > 3;
      const against = d.comments.filter((c) => c.side === "against").length;
      return `<h3>Comments that raise it <span>${fmt(d.letters)}</span></h3>
        <p class="ws-hint">${plural(n, "comment")} picked to show the range${against ? `, ${fmt(against)} of them against` : ""}. All ${fmt(d.letters)} IDs are under Comment IDs on this page.</p>
        ${d.comments.map((c, i) => `<div class="cp-item" id="cp-${c.id}" ${more && i > 2 ? "data-more hidden" : ""}><p class="q">“${esc(c.quote)}”</p><small>${esc(c.who)}${c.copies > 1 ? `, campaign of ${fmt(c.copies)}` : ""}${c.side === "against" ? ", against" : ""} · <a href="${regs(c.letter_id)}" target="_blank" rel="noopener">${esc(c.letter_id)}</a>${c.checked === null ? ". Not checked: no letters on this server" : ""}</small></div>`).join("")}
        ${more ? `<button type="button" class="linkish" data-all>Show ${fmt(n - 3)} more</button>` : ""}
        <h3>Rule sections a response would cite</h3>
        ${d.sections.map((s) => `<div class="cp-item"><b>§ ${esc(s.section)}</b> ${esc(s.title)}<small>${esc(s.why.join(", ").replace(/^./, (x) => x.toUpperCase()))}.</small>
          ${s.paras.map((p) => `<details id="cp-${p.id}"><summary>${esc(p.cite)} <span>${esc({ unchanged: "same in the final rule", modified: "changed in the final rule", added: "added in the final rule", removed: "proposed, then dropped" }[p.op])}</span></summary><p class="rule">${diff(p.text)}</p></details>`).join("")}</div>`).join("") || `<p class="ws-hint">No section of this rule is close to the issue.</p>`}
        ${d.notes.length ? `<h3>What the agency wrote when it proposed the rule</h3>${d.notes.map((p) => `<details class="cp-item" id="cp-${p.id}"><summary>${esc(p.text.slice(0, 120))}... <span>${esc(p.cite)}</span></summary><p class="rule">${esc(p.text)}</p><small><a href="${esc(p.url)}" target="_blank" rel="noopener">Open the proposal</a></small></details>`).join("")}` : ""}
        <h3>Similar asks on other rules</h3>
        ${d.past.length ? `<p class="ws-hint">Matched by wording, so one can be about something else or ask for the opposite. Open it before you rely on it.</p>${d.past.map((p) => `<div class="cp-item" id="cp-${p.id}"><small>${esc(p.rule)}${p.final ? `, ${esc(p.final)}` : ""}. Verdict on that ask: ${verdict(p.verdict)}</small><a href="${esc(p.href)}" target="_blank">${esc(p.ask)}</a></div>`).join("")}`
          : `<p class="ws-hint">No ask on another built rule is close to this issue.</p>`}`;
    },

    options() {
      const w = d.written.options, busy = S.busy === "options", n = Object.keys(S.cases).length;
      const refs = w && !busy ? w.refs : index(), old = !busy && w?.old;
      const counts = (o) => [o.comments.length && `${plural(o.comments.length, "comment")}`, o.rule.length && `${plural(o.rule.length, "rule paragraph")}`, o.past.length && `${plural(o.past.length, "similar past ask")} decided this way`].filter(Boolean).join(", ");
      return `<p class="ws-hint">In the order of the decision buttons, not ranked. Staff decide.</p>
        ${busy ? `<p class="cp-busy" role="status">${n ? `Written ${n} of 4.` : `Reading ${reading(true)}.`} <button type="button" class="linkish" data-stop>Stop</button></p>` : ""}
        ${S.error.options ? `<p class="cp-msg" role="alert">${esc(S.error.options)}</p>` : ""}
        ${!busy ? (n ? `<p class="cp-was">${w ? `Written by the model for ${esc(w.by)}, ${ago(w.at)}.${old ? " The comments on this issue changed since." : ""}` : ""} <button type="button" class="linkish" data-write>Write again</button></p>` : `<button type="button" class="sf-btn primary block" data-write ${d.model.on ? "" : "disabled"}>Write the case for each option</button>`) : ""}
        ${d.options.map((o) => { const c = S.cases[o.key]; return `<div class="cp-opt" data-o="${o.key}"><div class="top"><b>${esc(o.label)}</b><button type="button" class="sf-btn sm" data-draft="${o.key}" ${d.model.on ? "" : "disabled"}>Draft this</button></div>
          ${counts(o) ? `<small>Evidence: ${counts(o)}</small>` : ""}
          ${c ? `${c.means ? `<p>${marks(c.means, refs, old)}</p>` : ""}<dl>${c.for ? `<dt>For</dt><dd>${marks(c.for, refs, old)}</dd>` : ""}${c.against ? `<dt>Against</dt><dd>${marks(c.against, refs, old)}</dd>` : ""}</dl>` : ""}</div>`; }).join("")}`;
    },

    draft() {
      const busy = S.busy === "draft", w = d.written.drafts[S.pick], text = busy ? S.live : w?.text || "";
      const set = ws.draft().option;
      return `<fieldset class="cp-pick"><legend>Draft a response that says</legend>${Object.entries(NAMES).map(([k, l]) => `<label><input type="radio" name="cp-option" value="${k}" ${k === S.pick ? "checked" : ""} ${busy ? "disabled" : ""}><span>${l}</span></label>`).join("")}</fieldset>
        <label class="cp-note">Anything the draft should say <textarea rows="2" maxlength="500" placeholder="Optional. For example, the reason for the decision." ${busy ? "disabled" : ""}>${esc(S.note)}</textarea></label>
        ${busy ? `<p class="cp-busy" role="status">${S.live ? "Writing." : `Reading ${reading(false)}.`} <button type="button" class="linkish" data-stop>Stop</button></p>`
          : `<button type="button" class="sf-btn ${text ? "" : "primary"} block" data-draft="${S.pick}" ${d.model.on ? "" : "disabled"}>${text ? "Write it again" : "Write the draft"}</button>`}
        ${S.error.draft ? `<p class="cp-msg" role="alert">${esc(S.error.draft)}</p>` : ""}
        ${text ? `${busy ? "" : `<p class="cp-was">Written by the model for ${esc(w.by)}, ${ago(w.at)}.${w.old ? " The comments on this issue changed since." : ""}</p>`}
          <div class="cp-draft" ${busy ? 'aria-busy="true"' : ""}>${draftHtml(text)}</div>` : ""}
        ${text && !busy ? `${S.draftRows?.[S.pick] ? summary(S.draftRows[S.pick]) : ""}
          <div class="cp-acts"><button type="button" class="sf-btn primary" data-insert>Insert into response</button><button type="button" class="sf-btn" data-copytext>Copy</button></div>
          ${S.inserted ? `<p class="cp-done" role="status">Added below what was in the editor. Nothing was replaced.${set !== S.pick ? ` The decision is still ${set ? NAMES[set] : "Undecided"}. <button type="button" class="linkish" data-set>Set it to ${NAMES[S.pick]}</button>` : ""}</p>` : `<p class="ws-hint">It goes below what is in the editor. Nothing is replaced.</p>`}` : ""}`;
    },

    checks() {
      if (!ws.draft().body.trim()) return `<p class="ws-hint">These run on the text in the editor, with no model. There is no text yet.</p>`;
      if (!S.rows) return `<p class="cp-busy">Checking.</p>`;
      const bad = S.rows.filter((r) => !r.ok).length;
      return `<p class="ws-hint">Run by code on the text in the editor, not by a model. They run again after each edit${bad ? "" : " and before the response is marked final"}.</p>
        ${S.rows.map((r) => `<div class="cp-check"><div class="top"><b>${esc(r.label)}</b>${stamp(r)}</div><small>${esc(r.why || r.test)}</small>
          ${r.items.filter((i) => !i.ok).map(item).join("")}
          ${r.items.some((i) => i.ok) ? `<details><summary>${fmt(r.items.filter((i) => i.ok).length)} passed</summary>${r.items.filter((i) => i.ok).map(item).join("")}</details>` : ""}${r.note ? `<small>${esc(r.note)}</small>` : ""}</div>`).join("")}`;
    },
  };

  const reading = (past) => [plural(d.comments.length, "comment"), plural(d.sections.reduce((n, s) => n + s.paras.length, 0), "rule paragraph"), plural(d.notes.length, "proposal passage"), past && plural(d.past.length, "past ask")].filter(Boolean).join(", ");
  const draftHtml = (t) => esc(t).replace(/\[staff:[^\]]*\]?/gi, (m) => `<mark>${m}</mark>`).split(/\n\s*\n/).map((p) => `<p>${p}</p>`).join("");
  const stamp = (r) => (!r.n && r.ok ? `<span class="cp-st idle">Nothing to check</span>` : `<span class="cp-st ${r.ok ? "ok" : "bad"}">${r.ok ? "Pass" : "Fail"}</span>`);
  const item = (i) => `<div class="cp-i ${i.ok ? "" : "bad"}"><p>${esc(i.what)}</p><small>${esc(i.why)}</small>${i.change ? `<p class="rule">${diff(i.change.diff.length > 700 ? `${i.change.diff.slice(0, 700)}...` : i.change.diff)}</p>` : ""}</div>`;
  const summary = (rows) => { const bad = rows.filter((r) => !r.ok); return `<div class="cp-sum ${bad.length ? "bad" : ""}"><b>${bad.length ? `${plural(bad.length, "check")} to look at` : "All checks pass on this draft"}</b>${bad.map((r) => `<div><small>${esc(r.label)}: ${[...new Set(r.items.filter((i) => !i.ok).map((i) => esc(i.why)))].join(" ")}</small></div>`).join("")}</div>`; };

  // ---------------------------------------------------------------- drawing
  function head() {
    $(".cp-left", panel).textContent = d.model.on ? `${plural(d.model.left, "model call")} left today` : "";
    $$("[data-cp]", panel).forEach((b) => {
      const on = b.dataset.cp === S.tab;
      b.classList.toggle("on", on); b.setAttribute("aria-selected", on);
      const bad = S.rows?.filter((r) => !r.ok).length || 0;
      $("i", b).textContent = b.dataset.cp === "checks" && bad && ws.draft().body.trim() ? bad : "";
    });
  }
  function draw() {
    head();
    const at = body.scrollTop;
    body.innerHTML = `${d.model.on ? "" : `<p class="cp-msg">${esc(d.model.message)}</p>`}${VIEW[S.tab]()}`;
    body.scrollTop = at;
  }
  function show(tab) { S.tab = tab; draw(); body.scrollTop = 0; if (tab === "checks") check(); }
  function goTo(id) {
    show("evidence");
    const el = $(`#cp-${id}`, panel);
    if (!el) return;
    $$("[data-more]", body).forEach((x) => { x.hidden = false; });
    $("[data-all]", body)?.remove();
    if (el.tagName === "DETAILS") el.open = true;
    el.classList.add("here");
    el.scrollIntoView({ block: "center" });
  }

  // ---------------------------------------------------------------- the model's two steps
  let stop = null;
  async function run(what, url, json, on) {
    if (S.busy) return;
    stop = new AbortController();
    S.busy = what; S.error[what] = ""; S.inserted = false;
    show(what);
    try { await stream(url, json, (ev) => { on(ev); if (ev.type === "done") d.model = ev.model; }, stop.signal); } catch (e) {
      S.error[what] = stop.signal.aborted ? "Stopped." : e.message;
      const now = await ws.api(`${base}/copilot`);  // the limit and whether the model is there
      if (!now._err) { d.model = now.model; d.written = now.written; }
      if (what === "options") S.cases = Object.fromEntries((d.written.options?.items || []).map((o) => [o.key, o]));
    }
    S.busy = null;
    if (S.tab === what) draw(); else head();
    if (S.tab === what && what === "draft" && !S.error.draft) body.scrollTop = body.scrollHeight;  // the checks and the Insert button
  }
  const writeOptions = () => { S.cases = {}; return run("options", `${base}/copilot/options`, {}, (ev) => {
    if (ev.type === "option") S.cases[ev.key] = ev;
    if (ev.type === "options") d.written.options = ev;
    if (S.tab === "options") draw();
  }); };
  const writeDraft = (option) => { S.pick = option; S.live = ""; return run("draft", `${base}/copilot/draft`, { option, note: S.note }, (ev) => {
    if (ev.type === "text") {
      S.live += ev.delta;
      const box = S.tab === "draft" && $(".cp-draft", body);
      if (box) { box.innerHTML = draftHtml(S.live); body.scrollTop = body.scrollHeight; } else if (S.tab === "draft") draw();
    }
    if (ev.type === "draft") { d.written.drafts[ev.option] = ev; (S.draftRows ??= {})[ev.option] = ev.checks; }
  }); };

  // ---------------------------------------------------------------- the checks on the editor's text
  let timer = 0, seq = 0;
  async function check() {
    clearTimeout(timer);
    const text = ws.draft().body, mine = ++seq;
    if (!text.trim()) { S.rows = null; return S.tab === "checks" ? draw() : head(); }
    const r = await ws.api(`${base}/checks`, { json: { body: text } });
    if (mine !== seq) return;
    if (r._err) { if (S.tab === "checks") body.innerHTML = `<p class="cp-msg">${esc(r._err)}</p>`; return; }
    S.rows = r.checks;
    if (S.tab === "checks") draw(); else head();
  }
  ws.on("change", () => { clearTimeout(timer); timer = setTimeout(check, 900); });

  panel.addEventListener("click", (e) => {
    const b = e.target.closest("button");
    if (!b) return;
    if (b.dataset.cp) show(b.dataset.cp);
    else if (b.dataset.ref) goTo(b.dataset.ref);
    else if (b.hasAttribute("data-all")) { $$("[data-more]", body).forEach((x) => { x.hidden = false; }); b.remove(); }
    else if (b.hasAttribute("data-write")) writeOptions();
    else if (b.dataset.draft) writeDraft(b.dataset.draft);
    else if (b.hasAttribute("data-stop")) stop?.abort();
    else if (b.hasAttribute("data-copytext")) copy(d.written.drafts[S.pick].text, b);
    else if (b.hasAttribute("data-insert")) { ws.append(d.written.drafts[S.pick].text); S.inserted = true; draw(); body.scrollTop = body.scrollHeight; check(); }
    else if (b.hasAttribute("data-set")) { ws.setOption(S.pick); draw(); }
  });
  panel.addEventListener("input", (e) => { if (e.target.closest(".cp-note")) S.note = e.target.value; });
  panel.addEventListener("change", (e) => { if (e.target.name === "cp-option") { S.pick = e.target.value; S.inserted = false; S.error.draft = ""; draw(); } });
  draw();
  check();
}
