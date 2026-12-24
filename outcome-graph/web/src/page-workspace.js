// The response queue for one rule: /rule/<KEY>/workspace. The deadline, how far along the team is, the
// ranked issues (src/queue.js), and who has which section.
import { $, $$, boot, api, esc, fmt, toast, day, ago } from "./ui.js";
import { onMe } from "./auth.js";
import { beat } from "./team-client.js";
import { docketCredit } from "./credit.js";
import { editDialogs } from "./issue-edits.js";
import { mountQueue, assigneeSelect, issueHref, STATUS_LABEL, plural, refused, download } from "./queue.js";

const KEY = decodeURIComponent(location.pathname.split("/")[2]);
const BASE = `/rule/${encodeURIComponent(KEY)}/workspace`;
const API = `/api/workspace/${encodeURIComponent(KEY)}`;
const TABS = [["queue", "Issues"], ["sections", "Sections"], ["themes", "Themes"], ["candidates", "Candidates"], ["edits", "Edits"]];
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

/** How many issues have a response, and which final ones are not ready (src/copilot.py). A count for the
 *  team, not a gate. */
async function drawAnswered() {
  const r = await api(`${API}/progress`), el = $("#answered");
  if (!el || r._err) return;
  const links = (rows, why) => rows.slice(0, 5).map((x) => `<li><a href="${issueHref(KEY, x.issue_id)}">${esc(x.label)}</a> <span class="sf-muted">${esc(why(x))}</span></li>`).join("") + (rows.length > 5 ? `<li class="sf-muted">and ${fmt(rows.length - 5)} more</li>` : "");
  const bad = r.failing.length + r.empty.length;
  el.innerHTML = `<p><b>${fmt(r.with_response)}</b> of ${plural(r.issues, "issue")} ${r.with_response === 1 ? "has" : "have"} a response.${r.final ? ` ${bad ? `${plural(bad, "final response")} ${bad === 1 ? "needs" : "need"} another look:` : `${r.final === 1 ? "The final one passes" : `All ${fmt(r.final)} final ones pass`} the checks.`}` : ""}</p>
    ${bad ? `<ul>${links(r.failing, (x) => `Failed: ${x.failed.join(", ").toLowerCase()}`)}${links(r.empty, () => "Marked final with no response")}</ul>` : ""}`;
}

const refresh = async () => { const r = await api(API); if (!r._err) { D = r; drawPlan(); drawAnswered(); } };

const edits = editDialogs(API);

const VIEW = {
  queue(el) {
    const q = mountQueue(el, { key: KEY, onChange: refresh, actions: [{ label: "Merge", min: 2, run: (_, issues) => edits.mergeIssues(issues, () => { q.reload(); refresh(); }) }] });
  },
  /** The themes, or the issues of one (?theme=), where picked issues can leave for a theme of their own. */
  async themes(el) {
    const r = await api(`${API}/themes`);
    if (r._err) { el.innerHTML = `<p class="sf-muted">${esc(r._err)}</p>`; return; }
    const one = r.themes.find((t) => t.theme_id === new URLSearchParams(location.search).get("theme"));
    if (one) {
      el.innerHTML = `<div class="ws-theme-h"><a href="${BASE}?view=themes">All themes</a><h2 class="sf-h2">${esc(one.name)}</h2><button type="button" class="sf-btn sm" data-rename>Rename</button></div><p class="ws-hint">Pick issues to move them into a new theme.</p><div></div>`;
      $("[data-rename]", el).addEventListener("click", () => edits.renameTheme(one, r.built_at, redraw));
      mountQueue(el.lastElementChild, { key: KEY, kind: "theme", id: one.theme_id, onChange: refresh,
        actions: [{ label: "Move to a new theme", run: (_, issues) => edits.splitTheme(issues, redraw) }, { label: "Merge", min: 2, run: (_, issues) => edits.mergeIssues(issues, redraw) }] });
      return;
    }
    el.innerHTML = `<p class="ws-hint">Themes group issues about the same thing. Pick two or more to merge them, or open one to split it. Changes show on your team's analysis pages too.</p>
      <div class="ws-bulk" hidden></div><div class="ws-list">${r.themes.map((t) => `<div class="ws-theme" data-t="${esc(t.theme_id)}"><label class="ws-pick"><input type="checkbox" aria-label="Pick ${esc(t.name)}"></label><span class="ic">${t.svg}</span>
        <span class="ws-t"><a href="${BASE}?view=themes&theme=${encodeURIComponent(t.theme_id)}">${esc(t.name)}</a></span><span class="ws-n">${plural(t.n_issues, "issue")}</span><span class="ws-n">${plural(t.independent, "backer")}</span><button type="button" class="sf-btn sm" data-rename>Rename</button></div>`).join("")}</div>`;
    const bulk = $(".ws-bulk", el), picked = () => $$("input:checked", el).map((i) => r.themes.find((t) => t.theme_id === i.closest("[data-t]").dataset.t));
    el.addEventListener("change", () => {
      const n = picked().length;
      bulk.hidden = !n;
      bulk.innerHTML = `<b>${plural(n, "theme")} picked</b>${n > 1 ? `<button type="button" class="sf-btn sm" data-merge>Merge</button>` : `<span class="sf-muted">Pick one more to merge.</span>`}`;
      $("[data-merge]", bulk)?.addEventListener("click", () => edits.mergeThemes(picked(), r.built_at, redraw));
    });
    $$("[data-rename]", el).forEach((b) => b.addEventListener("click", () => edits.renameTheme(r.themes.find((t) => t.theme_id === b.closest("[data-t]").dataset.t), r.built_at, redraw)));
  },
  /** Comments that may be significant (src/candidates.py). The order is a guess, the answer is a person's. */
  async candidates(el) {
    const at = { state: "open", kind: "", offset: 0 }, size = 25;
    const states = { open: "To look at", confirmed: "Confirmed", dismissed: "Dismissed" };
    const show = async () => {
      const r = await api(`${API}/candidates?${new URLSearchParams({ ...at, limit: size })}`);
      if (r._err) { el.innerHTML = `<p class="sf-muted">${esc(r._err)}</p>`; return; }
      if (!r.items.length && at.offset) { at.offset = 0; return show(); }
      el.innerHTML = `<p class="ws-hint">Comments that may be significant, for a person to confirm. They are ordered by what a model read in each one: data, law, costs, feasibility, then alternatives and experience. An early test found that reading unreliable, so it only sets the order.</p>
        <div class="ws-cand-f"><select class="sf-input" data-c="state" aria-label="Show">${Object.entries(states).map(([k, l]) => `<option value="${k}" ${k === at.state ? "selected" : ""}>${l} (${fmt(r.counts[k])})</option>`).join("")}</select>
          <select class="sf-input" data-c="kind" aria-label="Kind"><option value="">Any kind</option>${r.kinds.map(([k, l]) => `<option value="${k}" ${k === at.kind ? "selected" : ""}>${esc(l)}</option>`).join("")}</select></div>
        <div class="ws-list">${r.items.map((c) => `<div class="ws-cand" data-id="${esc(c.id)}"><div><p>“${esc(c.quote)}”</p><small>${esc(c.who)} · <a href="https://www.regulations.gov/comment/${encodeURIComponent(c.letter_id)}" target="_blank" rel="noopener">${esc(c.letter_id)}</a>. May bring: ${esc(c.kinds.join(", ").toLowerCase())}</small>
            <small>${c.label === c.quote ? "" : "Issue: "}<a href="${issueHref(KEY, c.issue_id)}">${c.label === c.quote ? "Open its issue" : esc(c.label)}</a>${c.by ? `. ${states[c.state]} by ${esc(c.by)}, ${ago(c.at)}` : ""}</small></div>
          <div class="row-btns">${c.state ? `<button type="button" class="sf-btn sm" data-say="">Take back</button>` : `<button type="button" class="sf-btn sm" data-say="confirmed">Confirm</button><button type="button" class="sf-btn sm ghost" data-say="dismissed">Dismiss</button>`}</div></div>`).join("") || `<p class="ws-empty">Nothing here.</p>`}</div>
        ${r.total > size ? `<div class="ws-cand-p"><button type="button" class="sf-btn sm" data-go="-1" ${at.offset ? "" : "disabled"}>Previous</button><span>${fmt(at.offset + 1)} to ${fmt(at.offset + r.items.length)} of ${fmt(r.total)}</span><button type="button" class="sf-btn sm" data-go="1" ${at.offset + size < r.total ? "" : "disabled"}>Next</button></div>` : ""}`;
    };
    el.addEventListener("change", (e) => { if (e.target.dataset.c) { at[e.target.dataset.c] = e.target.value; at.offset = 0; show(); } });
    el.addEventListener("click", async (e) => {
      const b = e.target.closest("button");
      if (b?.dataset.go) { at.offset += size * b.dataset.go; await show(); el.scrollIntoView(); } else if (b && "say" in b.dataset) {
        b.disabled = true;
        const r = await api(`${API}/candidates/${b.closest("[data-id]").dataset.id}`, { method: "PUT", json: { state: b.dataset.say || null } });
        if (r._err) toast(r._err);
        show();
      }
    });
    await show();
  },
  async edits(el) {
    const show = (r) => {
      if (r._err) { toast(r._err); return; }
      el.innerHTML = `<p class="ws-hint">Every rename, merge and split your team made. They are applied on top of the analysis, so they stay when it is rebuilt, and any of them can be undone.</p>
        <div class="ws-list">${r.edits.map((e) => `<div class="ws-edit${e.undone_by ? " undone" : ""}"><span class="ws-t">${esc(e.summary)}<small>${esc(e.by)}, ${ago(e.at)}${e.undone_by ? `. Undone by ${esc(e.undone_by)}` : ""}${e.skipped ? `. <b class="warn">Not applied: ${esc(e.skipped)}</b>` : ""}</small></span>${e.undone_by ? "" : `<button type="button" class="sf-btn sm" data-undo="${esc(e.id)}">Undo</button>`}</div>`).join("") || `<p class="ws-empty">Nothing changed yet. Merge issues from the Issues list, or open Themes.</p>`}</div>`;
      $$("[data-undo]", el).forEach((b) => b.addEventListener("click", async () => { b.disabled = true; show(await api(`${API}/edits/${b.dataset.undo}`, { method: "DELETE" })); refresh(); }));
    };
    show(await api(`${API}/edits`));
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

/** The page as it is now: after an edit the counts above the tabs change too. */
async function redraw() {
  const r = await api(API);
  if (r._err) return toast(r._err);
  D = r; draw();
}

function draw() {
  const view = new URLSearchParams(location.search).get("view");
  const on = VIEW[view] ? view : "queue";
  main.innerHTML = `<div class="crumb"><a href="/rules">Rules</a> / <a href="/rule/${esc(KEY)}/overview">${esc(D.rule.key)}</a> / Responses</div>
    <div class="ws-head"><h1 class="sf-h1">Response queue</h1><button type="button" class="sf-btn sm" id="word">Download responses for Word</button></div><p class="ws-lede">What the letters on the ${esc(D.rule.title)} ask for, most independent backers first. Shared with ${esc(D.team.name)} only.</p>
    <section class="sf-card ws-plan" id="plan"></section><div id="answered"></div>
    <nav class="ws-tabs" aria-label="Views">${TABS.map(([k, l]) => `<a href="${BASE}?view=${k}" class="${k === on ? "on" : ""}" ${k === on ? 'aria-current="page"' : ""}>${l}</a>`).join("")}</nav><div id="view"></div>${docketCredit(D.rule)}`;
  $("#word").addEventListener("click", () => download(`${API}/responses.docx`));
  drawPlan();
  drawAnswered();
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
