// The working queue: a rule's issues ranked by independent backers, each with its status and assignee.
// The queue page mounts it for the whole rule, and an item page mounts it under its graph:
//
//   import { mountQueue } from "./queue.js";
//   mountQueue(el, { key: "LCRI", kind: "section", id: "141.84" });   // kind: section | theme | organization | type
//
// Options: title (text before the count), onChange (called after a status or assignee was saved), actions (an
// array of { label, min, run(ids, issues) } buttons shown while issues are picked). Returns { reload }.
// It needs a signed-in team member; anyone else sees why it is empty.
import { $, $$, api, esc, fmt, toast, gate, modal } from "./ui.js";
import { teamFetch } from "./team-client.js";
import "./workspace.css";

export const STATUS_LABEL = { unassigned: "Unassigned", drafting: "Drafting", "in review": "In review", final: "Final" };
const PAGE = 50;
const COLS = [["backers", "Backers"], ["opponents", "Against"], ["status", "Status"], ["assignee", "Assignee"]];
export const plural = (n, one, many = `${one}s`) => `${fmt(n)} ${n === 1 ? one : many}`;
export const issueHref = (key, id) => `/rule/${encodeURIComponent(key)}/workspace/issue/${encodeURIComponent(id)}`;

export const statusSelect = (st, label) => `<select class="ws-st" data-s="${esc(st)}" data-f="status" aria-label="${esc(label)}">${Object.entries(STATUS_LABEL).map(([k, l]) => `<option value="${k}" ${k === st ? "selected" : ""}>${l}</option>`).join("")}</select>`;
export function assigneeSelect(members, a, { bySection = false, none = "Nobody", label = "Assignee" } = {}) {
  const gone = a && !members.some((m) => m.id === a.id);
  return `<select class="ws-who" data-f="assignee" aria-label="${esc(label)}"><option value="">${esc(none)}</option>${gone ? `<option value="${esc(a.id)}" selected disabled>${esc(a.name)} (left the team)</option>` : ""}${members.map((m) => `<option value="${esc(m.id)}" ${a?.id === m.id ? "selected" : ""}>${esc(m.name)}${bySection && a?.id === m.id ? " (section)" : ""}</option>`).join("")}</select>`;
}

/** Download a file the server only gives to team members. A plain link would not carry the sign-in. */
export async function download(url) {
  const r = await teamFetch(url).catch(() => null);
  if (!r?.ok) return toast((await r?.json().catch(() => null))?.detail || "The download did not work. Try again.");
  const a = document.createElement("a");
  a.href = URL.createObjectURL(await r.blob());
  a.download = /filename="([^"]+)"/.exec(r.headers.get("content-disposition") || "")?.[1] || "responses.docx";
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

/** Save a status or an assignee. Marking a response final runs the checks on the server first; when one
 *  fails, the person sees which and decides. Resolves null when they go back. */
export async function setIssues(url, json) {
  const r = await api(`${url}/issues`, { method: "PUT", json });
  const failed = r._detail?.failed;
  if (!failed) return r;
  return new Promise((done) => {
    let sure = false;
    const m = modal(`<h3>${esc(r._detail.message)}</h3><div class="ws-failed">${failed.slice(0, 12).map((f) => `<p>${json.issue_ids.length > 1 ? `<b>${esc(f.label)}</b>` : ""}${f.failed.map((x) => `<span>Failed: ${esc(x)}</span>`).join("")}</p>`).join("")}${failed.length > 12 ? `<p>${plural(failed.length - 12, "more response")}</p>` : ""}</div>
      <p>The Checks tab beside each response says what is wrong.</p><div class="row-btns"><button type="button" class="sf-btn" data-anyway>Mark final anyway</button><button type="button" class="sf-btn primary" data-close>Go back</button></div>`, () => { if (!sure) done(null); });
    $("[data-anyway]", m.el).addEventListener("click", () => { sure = true; m.close(); done(api(`${url}/issues`, { method: "PUT", json: { ...json, despite_checks: true } })); });
  });
}

/** What a visitor without a team sees on any workspace page. */
export function refused(el, r) {
  if (r._status === 401) gate(el, { title: "The response workspace is for teams", lede: "Sign in to assign issues and write responses.", rows: [["Queue", "Every issue the letters raise, ranked by independent backers"], ["Assignments", "Who answers what, and by when"], ["Responses", "One page per issue with its evidence and your draft"]] });
  else if (r._status === 403) el.innerHTML = `<section class="panel gate"><div class="eyebrow">Undersigned</div><h1>Join a team first</h1><p>Assignments and drafts are shared by a team, and only its members can see them.</p><div class="row-btns"><a class="btn primary" href="/team">Start or join a team</a></div></section>`;
  else el.innerHTML = `<h1 class="sf-h1">Nothing to show</h1><p class="ws-lede">${esc(r._err)}</p>`;
}

export function mountQueue(el, { key, kind = "", id = "", title = "", onChange, actions = [] } = {}) {
  const S = { sort: "backers", reverse: false, q: "", status: "", assignee: "", items: [], picked: new Set(), data: null };
  const url = `/api/workspace/${encodeURIComponent(key)}`;
  let seq = 0;
  el.classList.add("ws-queue");
  el.innerHTML = `<div class="ws-qbar"><h2 class="sf-h2">${title ? `${esc(title)} <span class="sf-muted" data-n></span>` : `<span data-n></span>`}</h2>
      <div class="ws-tools"><input class="sf-input" type="search" placeholder="Search issues" aria-label="Search issues">
        <select class="ws-sel" data-filter="status" aria-label="Filter by status"></select>
        <select class="ws-sel" data-filter="assignee" aria-label="Filter by assignee"></select></div></div>
    <div class="ws-bulk" hidden></div><div data-list><p class="sf-muted">Loading the queue.</p></div>`;
  const list = $("[data-list]", el), bulk = $(".ws-bulk", el);

  const row = (i) => `<div class="ws-row${S.picked.has(i.issue_id) ? " on" : ""}" data-i="${esc(i.issue_id)}">
    <label class="ws-pick"><input type="checkbox" ${S.picked.has(i.issue_id) ? "checked" : ""} aria-label="Pick: ${esc(i.label)}"></label>
    <span class="ws-rank">${fmt(i.rank)}</span>
    <span class="ws-t"><a href="${esc(issueHref(key, i.issue_id))}">${esc(i.label)}</a><small>${esc(i.section)}${i.n_campaigns ? `, ${plural(i.n_campaigns, "campaign")}` : ""}${i.n_letters_incl_copies > i.backers + i.opponents ? `, ${plural(i.n_letters_incl_copies, "letter")} with copies` : ""}${i.has_response ? `, <b>response saved</b>` : ""}</small></span>
    <span class="ws-n">${fmt(i.backers)} <em>${i.backers === 1 ? "backer" : "backers"}</em></span><span class="ws-n">${fmt(i.opponents)} <em>against</em></span>
    <span>${statusSelect(i.status, `Status of: ${i.label}`)}</span><span>${assigneeSelect(S.data.members, i.assignee, { bySection: i.by_section, label: `Assignee of: ${i.label}` })}</span></div>`;

  function draw() {
    const d = S.data;
    $("[data-n]", el).textContent = plural(d.total, "issue");
    const total = Object.values(d.counts).reduce((a, b) => a + b, 0);
    $('[data-filter="status"]', el).innerHTML = `<option value="">Any status (${fmt(total)})</option>${d.statuses.map((s) => `<option value="${s}" ${s === S.status ? "selected" : ""}>${STATUS_LABEL[s]} (${fmt(d.counts[s])})</option>`).join("")}`;
    $('[data-filter="assignee"]', el).innerHTML = `<option value="">Anyone</option>${[["me", "Me"], ["none", "Nobody"], ...d.members.filter((m) => m.id !== d.me).map((m) => [m.id, m.name])].map(([v, l]) => `<option value="${esc(v)}" ${v === S.assignee ? "selected" : ""}>${esc(l)}</option>`).join("")}`;
    list.innerHTML = S.items.length ? `<div class="ws-list"><div class="ws-row hd"><span></span><span>Rank</span><span>Issue</span>${COLS.map(([k, l]) => `<button type="button" data-sort="${k}" class="${k === "backers" || k === "opponents" ? "ws-n" : ""}${S.sort === k ? " on" : ""}" aria-pressed="${S.sort === k}">${l}${S.sort === k ? (S.reverse ? " ↑" : " ↓") : ""}</button>`).join("")}</div>${S.items.map(row).join("")}</div>
      ${S.items.length < d.total ? `<div class="ws-more"><button type="button" class="sf-btn" data-more>Show ${fmt(Math.min(PAGE, d.total - S.items.length))} more</button></div>` : ""}`
      : `<div class="ws-list"><p class="ws-empty">${S.q || S.status || S.assignee ? "No issue matches these filters." : "No issues here."}</p></div>`;
    drawBulk();
  }

  function drawBulk() {
    bulk.hidden = !S.picked.size;
    if (bulk.hidden) return;
    bulk.innerHTML = `<b>${plural(S.picked.size, "issue")} picked</b>
      <select class="ws-sel" data-bulk="assignee" aria-label="Assign the picked issues"><option value="" selected disabled>Assign to</option>${S.data.members.map((m) => `<option value="${esc(m.id)}">${esc(m.name)}</option>`).join("")}</select>
      <select class="ws-sel" data-bulk="status" aria-label="Set the status of the picked issues"><option value="" selected disabled>Set status</option>${S.data.statuses.map((s) => `<option value="${s}">${STATUS_LABEL[s]}</option>`).join("")}</select>
      ${actions.map((a, n) => (S.picked.size >= (a.min || 1) ? `<button type="button" class="sf-btn sm" data-act="${n}">${esc(a.label)}</button>` : "")).join("")}
      <button type="button" class="sf-btn sm ghost" data-clear>Clear</button>`;
  }

  async function load(more = false) {
    const mine = ++seq;
    const p = new URLSearchParams({ kind, id, q: S.q, status: S.status, assignee: S.assignee, sort: S.sort, reverse: S.reverse, limit: PAGE, offset: more ? S.items.length : 0 });
    const r = await api(`${url}/queue?${p}`);
    if (mine !== seq) return;
    if (r._err) {
      $(".ws-tools", el).hidden = true;
      list.innerHTML = `<p class="sf-muted">${r._status === 401 ? "Sign in as a team member to see who is answering these issues." : r._status === 403 ? `Status and assignees are kept per team. <a href="/team">Start or join a team</a>.` : esc(r._err)}</p>`;
      return;
    }
    S.items = more ? S.items.concat(r.items) : r.items;
    S.data = r;
    draw();
  }

  async function save(ids, change) {
    const r = await setIssues(url, { issue_ids: ids, ...change });
    if (!r || r._err) { if (r) toast(r._err); draw(); return; }
    const by = Object.fromEntries(r.items.map((x) => [x.issue_id, x]));
    S.items = S.items.map((i) => ({ ...i, ...(by[i.issue_id] || {}) }));
    draw();
    onChange?.();
  }

  el.addEventListener("change", (e) => {
    const t = e.target, at = t.closest("[data-i]")?.dataset.i;
    if (t.dataset.filter) { S[t.dataset.filter] = t.value; load(); }
    else if (t.type === "checkbox" && at) { S.picked[t.checked ? "add" : "delete"](at); t.closest(".ws-row").classList.toggle("on", t.checked); drawBulk(); }
    else if (t.dataset.f && at) save([at], { [t.dataset.f]: t.value });
    else if (t.dataset.bulk) { const ids = [...S.picked]; S.picked.clear(); save(ids, { [t.dataset.bulk]: t.value }); }
  });
  el.addEventListener("click", (e) => {
    const b = e.target.closest("button");
    if (!b) return;
    if (b.dataset.sort) { S.reverse = S.sort === b.dataset.sort && !S.reverse; S.sort = b.dataset.sort; load(); }
    else if (b.hasAttribute("data-more")) load(true);
    else if (b.hasAttribute("data-clear")) { S.picked.clear(); draw(); }
    else if (b.dataset.act) actions[+b.dataset.act].run([...S.picked], S.items.filter((i) => S.picked.has(i.issue_id)));
  });
  let t;
  $("input[type=search]", el).addEventListener("input", (e) => { clearTimeout(t); t = setTimeout(() => { S.q = e.target.value.trim(); load(); }, 220); });
  load();
  return { reload: () => { S.picked.clear(); return load(); } };
}
