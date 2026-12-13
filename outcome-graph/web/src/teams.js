// Team workspace: section assignments, one memo, a shared watchlist, drafts and activity.
// The 3D team room stays at /team. This is the same team, as a page of tables.
import { $, $$, boot, api, esc, demo, day, ago, who, av, gate, toast, statusBadge, copy } from "./ui.js";

let D = null, W = null, editing = false;
const VERB = { stand: "stood with", note: "noted", draft: "shared a draft", find: "found", joined: "" };
const sBadge = (s) => `<span class="badge ${s === "Done" ? "ok" : s === "Not started" ? "" : "info"}">${esc(s)}</span>`;

function draw() {
  const t = D.team, on = D.members.filter((m) => m.online).length;
  const open = D.drafts.filter((c) => c.rule.days_left != null);
  const soon = open[0]?.rule;
  document.title = `${t.name} · Undersigned`;
  $("#main").innerHTML = `<div class="up-head"><div><div class="eyebrow">Team</div><h1>${esc(t.name)}</h1>
      <div class="who"><span>${esc(t.org || "")}</span><span>· ${D.members.length} members, ${on} online now</span>${D.claim ? `<span>· commenting as <a href="/org/${esc(D.claim.slug)}">${esc(D.claim.name)}</a>${demo(D.claim.demo)}</span>` : ""}</div></div>
      <div class="up-actions"><button type="button" class="btn" id="invite">Copy invite link</button><a class="btn primary" href="/team">Enter team room</a></div></div>
    ${soon ? `<div class="banner"><span><span class="badge warn">Deadline</span>&nbsp; ${esc(soon.title)}: comments close in ${soon.days_left} days. ${open.length} draft${open.length === 1 ? "" : "s"} in progress.${demo(soon.demo_close)}</span><a href="#drafts">See drafts</a></div>` : ""}
    <div class="up-cols"><div class="up-stack">
      <section class="panel"><header><h2>Section assignments</h2><span class="sub">${D.assignments.length} sections · ${D.assignments.filter((a) => !a.owner_id).length} unassigned</span></header>
        ${D.assignments.length ? `<div class="tbl-wrap"><table class="tbl fixed"><colgroup><col><col style="width:124px"><col style="width:128px"><col style="width:108px"><col style="width:80px"></colgroup><thead><tr><th>Section</th><th>Owner</th><th>Status</th><th>Due</th><th></th></tr></thead><tbody>
          ${D.assignments.map((a) => `<tr><td><a href="${esc(a.href || "#")}"><b>${esc(a.section)}</b> ${esc(a.title)}</a>${demo(a.demo)}<small>${esc(a.rule)}${a.passages != null ? ` · ${a.passages} citing passages` : ""}</small></td>
            <td><select data-a="${esc(a.id)}" data-f="owner_id" aria-label="Owner"><option value="">Unassigned</option>${D.members.map((m) => `<option value="${esc(m.id)}" ${m.id === a.owner_id ? "selected" : ""}>${esc(m.name)}</option>`).join("")}</select></td>
            <td><select data-a="${esc(a.id)}" data-f="status" aria-label="Status">${D.statuses.map((s) => `<option ${s === a.status ? "selected" : ""}>${s}</option>`).join("")}</select></td>
            <td class="nowrap dim">${day(a.due)}</td><td class="n"><button type="button" class="linkish" data-del="${esc(a.id)}">Remove</button></td></tr>`).join("")}</tbody></table></div>` : `<div class="none">No sections assigned. Split a rule's sections below so two people do not read the same one.</div>`}
        <form class="foot form-row" id="assign"><select class="sel" name="docket" aria-label="Rule">${D.section_rules.map((r) => `<option value="${esc(r.docket)}">${esc(r.key)}</option>`).join("")}</select>
          <select class="sel" name="section" aria-label="Section" style="max-width:260px"></select>
          <select class="sel" name="owner_id" aria-label="Owner"><option value="">Unassigned</option>${D.members.map((m) => `<option value="${esc(m.id)}">${esc(m.name)}</option>`).join("")}</select>
          <input class="inp" type="date" name="due" aria-label="Due"><button class="btn sm">Assign a section</button></form></section>
      <section class="panel"><header><h2>Team memo</h2><span class="sub">${D.memo ? `Edited by ${esc(D.memo.by || "")} · ${ago(D.memo.at)}${demo(D.memo.demo)}` : ""}</span></header>
        <div class="body">${editing ? `<textarea class="ta" id="memo" rows="10">${esc(D.memo?.body || "")}</textarea><div class="form-row" style="margin-top:10px"><button type="button" class="btn primary" id="memo-save">Save memo</button><button type="button" class="btn" id="memo-cancel">Cancel</button></div>`
          : `${D.memo?.body ? `<p class="memo">${esc(D.memo.body)}</p>` : `<p class="note" style="margin:0">One page the whole team writes: what you plan to argue, who does what, open questions.</p>`}<div class="form-row" style="margin-top:12px"><button type="button" class="btn" id="memo-edit">${D.memo?.body ? "Edit memo" : "Write the memo"}</button>${D.memo?.body ? `<button type="button" class="btn" id="memo-copy">Copy text</button>` : ""}</div>`}</div></section>
      <section class="panel" id="drafts"><header><h2>Drafts</h2><span class="sub">${D.drafts.length} in progress</span></header>
        ${D.drafts.length ? `<div class="tbl-wrap"><table class="tbl fixed"><colgroup><col><col style="width:112px"><col style="width:210px"><col style="width:86px"><col style="width:96px"></colgroup><thead><tr><th>Draft</th><th>By</th><th>Rule</th><th class="n">Points</th><th>Edited</th></tr></thead><tbody>
          ${D.drafts.map((c) => `<tr><td>${c.by_id === D.me.id ? `<a href="/comments?c=${esc(c.id)}"><b>${esc(c.title)}</b></a>` : `<b>${esc(c.title)}</b>`}${demo(c.demo)}</td><td>${who(c.by)}</td><td class="clip"><a href="${esc(c.rule.href)}" title="${esc(c.rule.title)}">${esc(c.rule.short || c.rule.title)}</a>${c.rule.days_left != null ? `<small>closes in ${c.rule.days_left} d</small>` : ""}</td><td class="n">${c.points.total ? `${c.points.done} of ${c.points.total}` : ""}</td><td class="nowrap dim">${ago(c.updated_at)}</td></tr>`).join("")}</tbody></table></div>` : `<div class="none">Nobody has a draft in progress.</div>`}</section>
    </div>
    <aside class="up-stack">
      <section class="panel" id="queues" hidden><header><h2>Response queues</h2></header><ul class="mini"></ul></section>
      <section class="panel"><header><h2>Members</h2><a class="more" href="/team">Team room</a></header><ul class="mini">${D.members.map((m) => `<li><div class="row"><span class="who-cell">${av(m.name)}<b style="font-weight:500">${esc(m.name)}</b>${m.id === D.me.id ? ` <span class="dim">you</span>` : ""}</span><span class="dim">${m.role === "owner" ? "owner" : ""}${m.online ? ` <span class="badge ok">online</span>` : ""}</span></div>${m.online && m.status?.label ? `<small>${esc(m.status.label)}</small>` : ""}</li>`).join("")}</ul></section>
      <section class="panel"><header><h2>Shared watchlist</h2><a class="more" href="/watchlist">Edit</a></header>
        ${D.watch.length ? `<ul class="mini">${D.watch.map((w) => `<li>${w.kind === "rule" ? `<a href="${esc(w.rule?.href || "#")}">${esc(w.label)}</a>` : `<b style="font-weight:500">"${esc(w.key)}"</b> <span class="dim">topic</span>`}${demo(w.demo)}<small>${w.kind === "rule" && w.rule ? (w.rule.days_left != null ? `comments close in ${w.rule.days_left} d` : w.rule.status === "ready" ? `final ${esc(w.rule.final)}` : "") + " · " : ""}added by ${esc(w.by || "")}</small></li>`).join("")}</ul>` : `<div class="none">Nothing shared yet.</div>`}</section>
      <section class="panel"><header><h2>Activity</h2></header>
        ${D.feed.length ? `<ul class="mini">${D.feed.map((f) => { const it = f.item || {}; const label = it.href ? `<a href="${esc(it.href)}">${esc(it.label || "")}</a>` : esc(it.label || ""); return `<li><b>${esc(f.name)}</b> ${VERB[f.kind] ?? ""}${VERB[f.kind] ? ": " : ""}${label}${demo(it.demo)}<small>${it.detail ? esc(it.detail) + " · " : ""}${ago(f.at)}</small></li>`; }).join("")}</ul>` : `<div class="none">Nothing shared yet.</div>`}</section>
    </aside></div>`;
  wire();
}

const SECS = {};
async function fillSections() {
  const f = $("#assign"); if (!f || !f.docket.value) return;
  const key = f.docket.selectedOptions[0].textContent;
  SECS[key] ||= (await api(`/api/rule/${encodeURIComponent(key)}/sections`)).sections || [];
  const taken = new Set(D.assignments.filter((a) => a.docket === f.docket.value).map((a) => a.section));
  f.section.innerHTML = SECS[key].filter((s) => !taken.has(s.label)).map((s) => `<option value="${esc(s.label)}">${esc(s.label)} ${esc(s.title.slice(0, 40))} (${s.passages})</option>`).join("");
}

/** Rules whose letters are analyzed, and how far the team is with its responses (src/page-workspace.js). */
async function queues() {
  const r = await api("/api/workspace");
  if (r._err || !r.rules.length) return;
  $("#queues .mini").innerHTML = r.rules.map((q) => { const n = Object.values(q.progress).reduce((a, b) => a + b, 0); return `<li><a href="/rule/${encodeURIComponent(q.key)}/workspace">${esc(q.title)}</a><small>${(n - q.progress.unassigned).toLocaleString()} of ${n.toLocaleString()} issues assigned, ${q.progress.final.toLocaleString()} final${q.deadline ? `. Due ${day(q.deadline.date)}` : ""}</small></li>`; }).join("");
  $("#queues").hidden = false;
}

function wire() {
  queues();
  const set = (r) => { if (r._err) return toast(r._err); D = r; draw(); };
  $$("select[data-a]").forEach((s) => s.addEventListener("change", async () => set(await api(`/api/team/assignments/${s.dataset.a}`, { method: "PUT", json: { [s.dataset.f]: s.value } }))));
  $$("[data-del]").forEach((b) => b.addEventListener("click", async () => set(await api(`/api/team/assignments/${b.dataset.del}`, { method: "DELETE" }))));
  const f = $("#assign");
  f?.docket.addEventListener("change", fillSections); fillSections();
  f?.addEventListener("submit", async (e) => { e.preventDefault(); if (!f.section.value) return toast("Every cited section of that rule is assigned."); set(await api("/api/team/assignments", { json: { docket: f.docket.value, section: f.section.value, owner_id: f.owner_id.value, due: f.due.value } })); });
  $("#memo-edit")?.addEventListener("click", () => { editing = true; draw(); $("#memo").focus(); });
  $("#memo-cancel")?.addEventListener("click", () => { editing = false; draw(); });
  $("#memo-save")?.addEventListener("click", async () => { const r = await api("/api/team/memo", { method: "PUT", json: { body: $("#memo").value } }); editing = false; set(r); });
  $("#memo-copy")?.addEventListener("click", (e) => copy(D.memo.body, e.target));
  $("#invite").addEventListener("click", async (e) => { const r = await api("/api/team/invite", { json: {} }); if (r._err) return toast(r._err); copy(`${location.origin}/team?join=${encodeURIComponent(r.token)}`, e.target); });
}

W = await boot("teams");
document.title = "Teams · Undersigned";
if (!W.me) {
  gate($("#main"), { title: "Teams", lede: "Work on a rule with the people you file with.",
    rows: [["Assignments", "Split a rule's sections so no two people read the same one."], ["Memo", "One page the team writes together."], ["Shared watchlist", "Rules and topics the whole team follows."], ["Team room", "See who is reading what, live."]] });
} else {
  D = await api("/api/team/workspace");
  if (D._err) $("#main").innerHTML = `<div class="none">${esc(D._err)}</div>`;
  else if (!D.team) $("#main").innerHTML = `<section class="panel unbuilt" style="margin-top:30px"><h2>You are not on a team yet</h2><p>Start a team and send the invite link, or open a link a teammate sent you. A team shares a watchlist, section assignments and one memo.</p><div class="up-actions"><a class="btn primary" href="/team">Start or join a team</a></div></section>`;
  else draw();
}
