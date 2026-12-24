// The response workspace for one issue: /rule/<KEY>/workspace/issue/<ID>. The evidence on the left, the
// response in the middle, and the Copilot's panel (src/copilot-slot.js) on the right.
import { $, $$, boot, api, esc, fmt, toast, ago, copy, VERDICT } from "./ui.js";
import { onMe } from "./auth.js";
import { beat, teamFetch } from "./team-client.js";
import { docketCredit } from "./credit.js";
import { editDialogs } from "./issue-edits.js";
import { statusSelect, assigneeSelect, plural, refused, download, setIssues } from "./queue.js";
import { mountCopilot } from "./copilot-slot.js";

const seg = location.pathname.split("/").map(decodeURIComponent);
const KEY = seg[2], ID = seg[5];
const QUEUE = `/rule/${encodeURIComponent(KEY)}/workspace`;
const API = `/api/workspace/${encodeURIComponent(KEY)}`;
const regs = (id) => `https://www.regulations.gov/comment/${encodeURIComponent(id)}`;
const main = $("#main");
main.className = "sf-page ws-wide";
let D = null;

// ------------------------------------------------------------------ evidence
const source = (c) => `${esc(c.who)}${c.copies > 1 ? `, campaign of ${fmt(c.copies)} letters` : ""}${c.side === "against" ? ", arguing against" : ""} · <a href="${regs(c.letter_id)}" target="_blank" rel="noopener">${esc(c.letter_id)}</a>`;
const quote = (c, ask = false) => `<blockquote class="ws-quote">${ask && c.ask ? `<p class="ask">${esc(c.ask)}</p>` : ""}<p>${esc(c.quote)}</p>
  <footer><span>${source(c)}</span><button type="button" class="linkish" data-cite="${esc(c.claim_id)}">Quote in response</button></footer></blockquote>`;
const verdict = (v) => `<span class="ws-verdict" style="--c:${VERDICT[v]?.c || "var(--sf-ink3)"}">${esc(VERDICT[v]?.l || v)}</span>`;
const MATCH = { same: "A model read both and found the same request.", opposite: "A model read both and found the opposite request.", unchecked: "Matched by wording only. It may ask for something else." };

const EVIDENCE = {
  quotes: ["Quotes", () => D.quotes.length, () => `${D.quotes.length ? `<p class="ws-hint">${D.quotes[0].checked ? `${D.quotes.length < D.claims ? `${fmt(D.quotes.length)} of ${plural(D.claims, "claim")}, chosen to show each kind of commenter.` : ""} Each quote was checked word for word against its letter.` : "The letters are not on this server, so these quotes were not checked again here."}</p>` : ""}
      <div class="ws-list">${D.quotes.map((c) => quote(c)).join("") || `<p class="ws-empty">No quote for this issue matches its letter word for word.</p>`}</div>
      ${D.quotes_failed ? `<p class="ws-hint after">${plural(D.quotes_failed, "quote")} left out because the words are not in the letter.</p>` : ""}`],
  letters: ["Comment IDs", () => D.letters.letters, () => `<div class="ws-ids-h"><p class="ws-hint">${plural(D.letters.letters, "comment")} from ${plural(D.letters.independent, "independent commenter")}. Campaign copies are listed with their campaign.</p><button type="button" class="sf-btn sm" id="copy-ids">Copy all IDs</button></div>
      <div class="ws-list">${D.letters.items.map((l) => `<div class="ws-letter"><b>${l.ids.length > 1 ? `Campaign of ${fmt(l.ids.length)} letters` : esc(l.organization || { individual: "An individual", unknown: "Anonymous" }[l.commenter_type] || l.type_label)}</b>${l.ids.length > 1 && l.organization ? ` <span class="sf-muted">${esc(l.organization)}</span>` : ""}${l.how === "manual" ? ` <span class="sf-muted">placed by your team</span>` : ""}
        <div class="idlist">${l.ids.map((i) => `<a href="${regs(i)}" target="_blank" rel="noopener">${esc(i)}</a>`).join("")}</div></div>`).join("")}</div>`],
  offers: ["Data and alternatives", () => D.offers.reduce((n, o) => n + o.items.length, 0), () => D.offers.map((o) => `<h3 class="ws-h3">${esc(o.label)} <span class="sf-muted">${fmt(o.items.length)}</span></h3><div class="ws-list">${o.items.slice(0, 12).map((c) => quote(c, true)).join("")}</div>${o.items.length > 12 ? `<button type="button" class="sf-btn sm ws-all" data-all="${o.kind}">Show all ${fmt(o.items.length)}</button>` : ""}`).join("")
      || `<div class="ws-list"><p class="ws-empty">No commenter offered data, costs or an alternative on this issue.</p></div>`],
  precedent: ["Precedent", () => D.precedent.length + (D.similar_ask ? 1 : 0), () => `<p class="ws-hint">Past asks that read like this issue, with the agency's verdict on each one. They are matches by wording, so a past ask can want the opposite. None of them is the agency's answer to this issue.</p>
      <div class="ws-list">${D.precedent.map((p) => `<div class="ws-past"><div class="top"><span class="sf-muted">${esc(p.rule)}${p.final ? `, final ${esc(p.final)}` : ""}. Verdict on that ask:</span>${verdict(p.verdict)}</div><a href="${esc(p.href)}" target="_blank">${esc(p.ask)}</a>${p.agency_said ? `<p>The agency wrote: “${esc(p.agency_said)}”${p.page ? ` <span class="sf-muted">p. ${esc(p.page)}</span>` : ""}</p>` : ""}</div>`).join("")
        || `<p class="ws-empty">No ask on another built rule is close to this issue. Only a few rules have their outcomes mapped so far.</p>`}</div>
      ${D.similar_ask ? `<h3 class="ws-h3">Similar past ask on this rule</h3><div class="ws-list"><div class="ws-past"><div class="top"><span class="sf-muted">${esc(D.rule.key)} response document. Verdict on that ask:</span>${verdict(D.similar_ask.verdict)}</div><a href="${esc(D.similar_ask.href)}" target="_blank">${esc(D.similar_ask.label)}</a><p>${MATCH[D.similar_ask.match] || MATCH.unchecked}</p></div></div>` : ""}`],
};

function drawEvidence(tab) {
  const el = $("#evidence");
  el.innerHTML = `<nav class="ws-tabs" role="tablist" aria-label="Evidence">${Object.entries(EVIDENCE).map(([k, [l, n]]) => `<button type="button" role="tab" data-tab="${k}" aria-selected="${k === tab}" class="${k === tab ? "on" : ""}">${l} <span>${fmt(n())}</span></button>`).join("")}</nav><div role="tabpanel">${EVIDENCE[tab][2]()}</div>`;
  $$("[data-tab]", el).forEach((b) => b.addEventListener("click", () => drawEvidence(b.dataset.tab)));
  $("#copy-ids")?.addEventListener("click", (e) => copy(D.letters.items.flatMap((l) => l.ids).join(", "), e.target));
  $$("[data-all]", el).forEach((b) => b.addEventListener("click", () => {
    b.previousElementSibling.innerHTML = D.offers.find((o) => o.kind === b.dataset.all).items.map((c) => quote(c, true)).join("");
    b.remove();
  }));
}

// ------------------------------------------------------------------ the response
const editor = { version: 0, dirty: false, saving: null, timer: 0, covers: new Set(), fns: { change: new Set(), saved: new Set() } };
const emit = (event) => editor.fns[event].forEach((fn) => fn());
const ta = () => $("#body");
const option = () => $("#options input:checked")?.value || null;

function state(text, bad = false) { const s = $("#save-state"); s.textContent = text; s.classList.toggle("bad", bad); }
function touched() {
  editor.dirty = true;
  state("Not saved yet");
  clearTimeout(editor.timer);
  editor.timer = setTimeout(save, 1200);
  emit("change");
}

async function save() {
  clearTimeout(editor.timer);
  if (editor.saving) { await editor.saving; return editor.dirty ? save() : true; }
  if (!editor.dirty) return true;
  editor.dirty = false;
  state("Saving");
  editor.saving = put({ body: ta().value, option: option(), version: editor.version, covers: [...editor.covers] });
  const ok = await editor.saving;
  editor.saving = null;
  return ok;
}

async function put(json) {
  let r, body;
  try { r = await teamFetch(`${API}/issue/${encodeURIComponent(D.issue.issue_id)}/response`, { method: "PUT", json }); body = await r.json(); }
  catch { editor.dirty = true; state("Not saved. Can't reach the server.", true); return false; }
  if (r.status === 409) { editor.dirty = true; conflict(body.detail); return false; }
  if (!r.ok) { editor.dirty = true; state(typeof body.detail === "string" ? body.detail : "Not saved.", true); return false; }
  editor.version = body.response.version;
  D.response = body.response;
  D.work = body.work;
  drawWork();
  if (!editor.dirty) state(`Saved ${ago(body.response.at)}`);
  emit("saved");
  return true;
}

/** Two people wrote at once. Show the saved text next to yours and let the person choose; neither is lost. */
function conflict({ message, saved }) {
  clearTimeout(editor.timer);
  state("Not saved", true);
  const el = $("#conflict");
  el.hidden = false;
  el.innerHTML = `<b>${esc(message)}</b><p>Your text is still in the editor. Theirs reads:</p><div class="ws-other">${esc(saved.body)}</div>
    <div class="row-btns"><button type="button" class="sf-btn sm" data-add>Add theirs below mine and save</button><button type="button" class="sf-btn sm" data-theirs>Use theirs</button></div>`;
  const done = (text) => { el.hidden = true; editor.version = saved.version; setBody(text); save(); };
  $("[data-add]", el).addEventListener("click", () => done(`${ta().value}\n\n${saved.body}`));
  $("[data-theirs]", el).addEventListener("click", () => done(saved.body));
}

// execCommand keeps the browser's own undo, which setting .value throws away
function insert(text) {
  const t = ta();
  t.focus();
  if (!document.execCommand("insertText", false, text)) { t.setRangeText(text, t.selectionStart, t.selectionEnd, "end"); touched(); }
}
/** Add text below what is there. Unlike insert, it cannot replace a selection. */
function append(text) {
  const t = ta(), gap = !t.value.trim() ? "" : t.value.endsWith("\n\n") ? "" : t.value.endsWith("\n") ? "\n" : "\n\n";
  t.focus();
  t.setSelectionRange(t.value.length, t.value.length);
  insert(gap + text);
}
function setBody(text) { ta().focus(); ta().select(); insert(text); }
function setOption(key) {
  $$("#options input").forEach((i) => { i.checked = i.value === (key || ""); });
  touched();
}

function drawOthers() {
  const left = D.others.filter((o) => !editor.covers.has(o.issue_id));
  $("#others").innerHTML = left.map((o) => `<div class="ws-merged" data-o="${esc(o.issue_id)}"><b>${esc(o.by || "Someone")} also drafted a response to an issue that is now part of this one</b><div class="ws-other">${esc(o.body)}</div>
    <div class="row-btns"><button type="button" class="sf-btn sm" data-take>Add to this response</button><button type="button" class="sf-btn sm ghost" data-skip>Not needed</button></div></div>`).join("");
  $$("#others [data-o]").forEach((el) => {
    const o = left.find((x) => x.issue_id === el.dataset.o);
    const finish = (text) => { editor.covers.add(o.issue_id); if (text) { const t = ta(); t.focus(); t.setSelectionRange(t.value.length, t.value.length); insert(text); } touched(); save(); drawOthers(); };
    $("[data-take]", el).addEventListener("click", () => finish(`${ta().value.trim() ? "\n\n" : ""}${o.body}`));
    $("[data-skip]", el).addEventListener("click", () => finish(""));
  });
}

function drawResponse() {
  const r = D.response;
  editor.version = r.version;
  $("#response").innerHTML = `<div class="ws-panel-h"><h2 class="sf-h2">Response</h2><span id="save-state" role="status">${r.at ? `Saved by ${esc(r.by)} ${ago(r.at)}` : "No response yet"}</span></div>
    <fieldset id="options"><legend>Decision</legend>${[["", "Undecided"], ...Object.entries(D.options)].map(([k, l]) => `<label><input type="radio" name="option" value="${k}" ${(r.option || "") === k ? "checked" : ""}><span>${esc(l)}</span></label>`).join("")}</fieldset>
    <div id="conflict" class="ws-merged" hidden></div>
    <textarea id="body" aria-label="Response" placeholder="Write the agency's response to this issue.">${esc(r.body)}</textarea>
    <div class="ws-foot"><span class="sf-muted" id="words"></span><button type="button" class="sf-btn sm" id="word">Download for Word</button><button type="button" class="sf-btn sm primary" id="save">Save</button></div>
    <div id="others"></div>`;
  const words = () => { $("#words").textContent = plural((ta().value.match(/\S+/g) || []).length, "word"); };
  words();
  ta().addEventListener("input", () => { words(); touched(); });
  $("#options").addEventListener("change", touched);
  $("#save").addEventListener("click", async () => { editor.dirty = true; if (await save()) toast("Saved.", true); });
  $("#word").addEventListener("click", async () => { if (await save()) download(`${API}/issue/${encodeURIComponent(D.issue.issue_id)}/response.docx`); });
  drawOthers();
}

// ------------------------------------------------------------------ the head: status and assignee
function drawWork() {
  $("#work").innerHTML = `<label>Status ${statusSelect(D.work.status, "Status")}</label><label>Assignee ${assigneeSelect(D.members, D.work.assignee, { bySection: D.work.by_section })}</label>`;
}

function draw() {
  const x = D.issue;
  main.innerHTML = `<div class="crumb"><a href="/rules">Rules</a> / <a href="/rule/${esc(KEY)}/overview">${esc(D.rule.key)}</a> / <a href="${esc(QUEUE)}">Responses</a> / ${esc(x.section_info.label)}</div>
    <div class="ws-head"><div><h1 class="ws-title">${esc(x.label)}</h1>
      <p class="ws-lede">${plural(x.backers, "independent backer")}, ${fmt(x.opponents)} against, ${plural(x.n_letters_incl_copies, "letter")} counting copies.${x.theme ? ` Theme: ${esc(x.theme.name)}.` : ""} <button type="button" class="linkish" id="rename">Rename</button>${x.n_claims > 1 ? ` <button type="button" class="linkish" id="split">Split</button>` : ""}</p></div><div class="ws-work" id="work"></div></div>
    <div class="ws-cols"><section id="evidence" aria-label="Evidence"></section><section id="response" class="sf-card" aria-label="Response"></section><aside id="copilot" class="sf-card" aria-label="Copilot"></aside></div>${docketCredit(D.rule)}`;
  drawWork();
  drawEvidence("quotes");
  drawResponse();
  $("#work").addEventListener("change", async (e) => {
    const json = { issue_ids: [x.issue_id], [e.target.dataset.f]: e.target.value };
    if (json.status === "final" && !(await save())) { drawWork(); return; }  // the checks read the saved text
    const r = await setIssues(API, json);
    if (r?._err) toast(r._err); else if (r) D.work = r.items[0];
    drawWork();
  });
  $("#evidence").addEventListener("click", (e) => {
    const id = e.target.dataset?.cite;
    if (!id) return;
    const c = [...D.quotes, ...D.offers.flatMap((o) => o.items)].find((q) => q.claim_id === id);
    insert(`“${c.quote}” (${c.letter_id})`);
  });
  const edits = editDialogs(API), reload = async (r) => { if (await save()) { location.href = `${QUEUE}/issue/${encodeURIComponent(r.issue)}`; } };
  $("#rename").addEventListener("click", () => edits.renameIssue(x, reload));
  $("#split")?.addEventListener("click", () => edits.splitIssue(x, reload));
  mountCopilot($("#copilot"), {
    key: D.rule.key, docket: D.rule.docket, issueId: x.issue_id, get data() { return D; }, api, insert, append, setBody, setOption, save,
    draft: () => ({ body: ta().value, option: option(), version: editor.version, dirty: editor.dirty }),
    on: (event, fn) => { editor.fns[event].add(fn); return () => editor.fns[event].delete(fn); },
  });
}

async function start() {
  D = await api(`${API}/issue/${encodeURIComponent(ID)}`);
  if (D._err) return refused(main, D);
  if (D.issue.issue_id !== ID) history.replaceState(null, "", `${QUEUE}/issue/${encodeURIComponent(D.issue.issue_id)}${location.search}`);  // merged since the link was made
  document.title = `${D.issue.label.slice(0, 70)} · Undersigned`;
  beat({ page: "workspace", label: `Answering: ${D.issue.label.slice(0, 100)}`, docket: D.rule.docket });
  draw();
}
await boot("workspace", "rules");
await start();
onMe(() => { if (D?._err) start(); });
addEventListener("beforeunload", (e) => { if (editor.dirty || editor.saving) e.preventDefault(); });
