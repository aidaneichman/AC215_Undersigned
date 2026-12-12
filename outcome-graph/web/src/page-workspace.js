// The response queue for one rule: /rule/<KEY>/workspace. The deadline, how far along the team is, the
// ranked issues (src/queue.js), and who has which section.
import { $, $$, boot, api, esc, fmt, toast, day } from "./ui.js";
import { onMe } from "./auth.js";
import { beat } from "./team-client.js";
import { mountQueue, assigneeSelect, STATUS_LABEL, plural, refused } from "./queue.js";

const KEY = decodeURIComponent(location.pathname.split("/")[2]);
const BASE = `/rule/${encodeURIComponent(KEY)}/workspace`;
const API = `/api/workspace/${encodeURIComponent(KEY)}`;
const TABS = [["queue", "Issues"], ["sections", "Sections"]];
const main = $("#main");
main.className = "sf-page";
let D = null;

/** Whole days from today (the reader's date) to an ISO date. */
const daysTo = (iso) => Math.round((new Date(`${iso}T00:00`) - new Date(new Date().toDateString())) / 864e5);
const countdown = (n) => (n > 0 ? plural(n, "day") + " left" : n === 0 ? "Due today" : `${plural(-n, "day")} past the deadline`);

function progressBar(p) {
  const total = Object.values(p).reduce((a, b) => a + b, 0) || 1;
  return `<div class="ws-meter" role="img" aria-label="${Object.entries(p).map(([k, n]) => `${fmt(n)} ${STATUS_LABEL[k].toLowerCase()}`).join(", ")}">${["final", "in review", "drafting"].map((s) => (p[s] ? `<i data-s="${s}" style="width:${(100 * p[s]) / total}%"></i>` : "")).join("")}</div>`;
}

function drawPlan(editing = false) {
  const n = D.deadline && daysTo(D.deadline.date);
  $("#plan").innerHTML = `<div class="ws-due">${editing ? `<form class="ws-dl"><label>Responses due <input type="date" class="sf-input" name="date" value="${esc(D.deadline?.date || "")}"></label>
        <button class="sf-btn sm primary">Save</button>${D.deadline ? `<button type="button" class="sf-btn sm" data-none>Remove</button>` : ""}<button type="button" class="sf-btn sm ghost" data-cancel>Cancel</button></form>`
    : D.deadline ? `<b class="${n < 0 ? "late" : ""}">${countdown(n)}</b><span>Responses due ${day(D.deadline.date)}, set by ${esc(D.deadline.by)}. <button type="button" class="linkish" data-edit>Change</button></span>`
      : `<b>No deadline yet</b><span><button type="button" class="linkish" data-edit>Set the response deadline</button></span>`}</div>
    <div class="ws-prog">${progressBar(D.progress)}<div class="ws-key">${D.statuses.map((s) => `<span data-s="${s}"><b>${fmt(D.progress[s])}</b> ${STATUS_LABEL[s].toLowerCase()}</span>`).join("")}</div></div>`;
  const save = async (date) => {
    const r = await api(`${API}/deadline`, { method: "PUT", json: { date } });
    if (r._err) return toast(r._err);
    D = r; drawPlan();
  };
  $("[data-edit]", main)?.addEventListener("click", () => { drawPlan(true); $(".ws-dl input").focus(); });
  $("[data-cancel]", main)?.addEventListener("click", () => drawPlan());
  $("[data-none]", main)?.addEventListener("click", () => save(null));
  $(".ws-dl")?.addEventListener("submit", (e) => { e.preventDefault(); const v = e.target.date.value; if (v) save(v); });
}

const refresh = async () => { const r = await api(API); if (!r._err) { D = r; drawPlan(); } };

const VIEW = {
  queue(el) {
    const q = document.createElement("div");
    el.append(q);
    mountQueue(q, { key: KEY, onChange: refresh });
  },
  sections(el) {
    const draw = () => {
      el.innerHTML = `<p class="ws-hint">Whoever has a section has every issue in it, unless the issue is given to someone else.</p>
        <div class="ws-list"><div class="ws-sec hd"><span>Section</span><span class="ws-n">Issues</span><span>Progress</span><span>Assignee</span></div>
        ${D.sections.map((s) => `<div class="ws-sec" data-ref="${esc(s.section_ref)}"><span class="ws-t"><b>${esc(s.label)}</b> ${esc(s.title)}</span><span class="ws-n">${fmt(s.n_issues)} <em>issues</em></span>
          <span>${progressBar(s.progress)}<small>${s.progress.unassigned === s.n_issues ? "not started" : `${fmt(s.progress.final)} of ${fmt(s.n_issues)} final`}</small></span><span>${assigneeSelect(D.members, s.assignee, { label: `Assignee of ${s.label}` })}</span></div>`).join("")}</div>`;
    };
    draw();
    el.addEventListener("change", async (e) => {
      const ref = e.target.closest("[data-ref]")?.dataset.ref;
      if (!ref) return;
      const r = await api(`${API}/section`, { method: "PUT", json: { section_ref: ref, assignee: e.target.value || null } });
      if (r._err) toast(r._err); else D = r;
      draw(); drawPlan();
    });
  },
};

function draw() {
  const view = new URLSearchParams(location.search).get("view");
  const on = VIEW[view] ? view : "queue";
  main.innerHTML = `<div class="crumb"><a href="/rules">Rules</a> / <a href="/rule/${esc(KEY)}/overview">${esc(D.rule.key)}</a> / Responses</div>
    <h1 class="sf-h1">Response queue</h1><p class="ws-lede">What the letters on the ${esc(D.rule.title)} ask for, most independent backers first. Shared with ${esc(D.team.name)} only.</p>
    <section class="sf-card ws-plan" id="plan"></section>
    <nav class="ws-tabs" aria-label="Views">${TABS.map(([k, l]) => `<a href="${BASE}?view=${k}" class="${k === on ? "on" : ""}" ${k === on ? 'aria-current="page"' : ""}>${l}</a>`).join("")}</nav><div id="view"></div>`;
  drawPlan();
  VIEW[on]($("#view"));
  $$(".ws-tabs a").forEach((a) => a.addEventListener("click", (e) => { if (e.metaKey || e.ctrlKey) return; e.preventDefault(); history.pushState(null, "", a.href); draw(); }));
}

async function start() {
  D = await api(API);
  if (D._err) return refused(main, D);
  document.title = `Response queue, ${D.rule.key} · Undersigned`;
  beat({ page: "workspace", label: `Response queue, ${D.rule.key}`, docket: D.rule.docket });
  draw();
}
await boot("workspace", "rules");
await start();
onMe(() => { if (D?._err) start(); });
addEventListener("popstate", () => { if (!D?._err) draw(); });
