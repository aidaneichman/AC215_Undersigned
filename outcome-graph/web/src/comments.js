// My comments: draft -> submitted -> outcome. A submitted comment is linked to a commenter in the
// outcome graph, and each ask that commenter made comes back with the agency's verdict.
import { $, $$, boot, api, esc, fmt, pct, demo, day, ago, gate, modal, outcomeBar, toast, VERDICT, OUTCOME } from "./ui.js";

const Q = new URLSearchParams(location.search);
let LIST = null, CUR = null, W = null;
const setUrl = (id) => { const u = new URL(location.href); u.search = id ? `?c=${id}` : ""; history.replaceState(null, "", u); };

function listHtml() {
  const row = (c) => `<a href="?c=${esc(c.id)}" data-id="${esc(c.id)}" class="${CUR?.id === c.id ? "is-sel" : ""}">
    <div class="r1"><span>${esc(c.rule.short || c.rule.key || "")}${c.rule.days_left != null ? ` · closes in ${c.rule.days_left} d` : c.rule.final ? ` · final ${esc(c.rule.final)}` : ""}</span>${demo(c.demo)}</div>
    <b>${esc(c.title)}</b>
    <small>${c.status === "draft" ? (c.points.total ? `${c.points.done} of ${c.points.total} points written` : `${c.words} words`) + ` · edited ${ago(c.updated_at)}`
      : c.outcome?.total ? `${c.outcome.won} of ${c.outcome.total} asks went your way` : c.outcome ? "No asks linked" : "Waiting for the final rule"}</small>
    ${c.status === "draft" && c.points.total ? `<div class="bar"><i style="width:${(100 * c.points.done) / c.points.total}%"></i></div>` : ""}
    ${c.outcome?.total ? `<div style="margin-top:7px">${outcomeBar(c.outcome)}</div>` : ""}</a>`;
  const drafts = LIST.comments.filter((c) => c.status === "draft"), subs = LIST.comments.filter((c) => c.status !== "draft");
  return `${drafts.length ? `<div class="grp">Drafts</div>${drafts.map(row).join("")}` : ""}${subs.length ? `<div class="grp">Submitted</div>${subs.map(row).join("")}` : ""}` || `<div class="none">No comments yet. Start a draft on a rule you follow.</div>`;
}

function record() {
  const r = LIST.record, subs = LIST.comments.filter((c) => c.status === "submitted" && c.outcome?.total);
  if (!subs.length) return "";
  return `<section class="panel"><header><h2>Track record</h2><span class="sub">${r.share == null ? "" : `${pct(r.share)} of ${r.decided} decided asks went your way`}</span></header>
    <div class="tbl-wrap"><table class="tbl"><thead><tr><th>Rule</th><th>Final</th><th class="n">Asks</th><th class="n">Your way</th><th class="n">Partly</th><th class="n">Did not</th><th class="n">No decision</th><th class="n">Changed the rule</th></tr></thead><tbody>
    ${subs.sort((a, b) => (a.rule.final_on || "").localeCompare(b.rule.final_on || "")).map((c) => `<tr class="click" data-id="${esc(c.id)}"><td><b>${esc(c.rule.short || c.rule.title)}</b>${demo(c.demo)}</td><td class="nowrap dim">${day(c.rule.final_on) || esc(c.rule.final || "")}</td><td class="n">${c.outcome.total}</td><td class="n" style="color:#3ddc97">${c.outcome.won}</td><td class="n">${c.outcome.partly}</td><td class="n" style="color:#ff8a8a">${c.outcome.lost}</td><td class="n dim">${c.outcome.no_change}</td><td class="n">${c.outcome.changed}</td></tr>`).join("")}
    ${subs.length > 1 ? `<tr><td><b>All</b></td><td></td><td class="n"><b>${r.total}</b></td><td class="n"><b>${r.won}</b></td><td class="n"><b>${r.partly}</b></td><td class="n"><b>${r.lost}</b></td><td class="n"><b>${r.no_change}</b></td><td class="n"><b>${r.changed}</b></td></tr>` : ""}</tbody></table></div>
    <div class="foot">Your way means EPA adopted what you asked for, or declined what you argued against. Partly counts as half in the percentage.</div></section>`;
}

function path(c) {
  const steps = [["Draft", c.status === "draft" ? "in progress" : "done"], ["Submitted", c.submitted_on ? day(c.submitted_on) : "not yet"],
    ["Final rule", c.rule.final_on ? day(c.rule.final_on) : c.rule.final || "not yet"], ["Outcome", c.outcome?.total ? `${c.outcome.total} asks answered` : "not yet"]];
  const done = [true, c.status === "submitted", c.status === "submitted" && !!(c.rule.final_on || c.rule.final) && c.rule.stage === "final", !!c.outcome?.total];
  const now = done.lastIndexOf(true);
  return `<div class="path">${steps.map(([l, v], i) => `<div class="${done[i] ? "done" : ""} ${i === now ? "now" : ""}"><b>${l}</b>${esc(v)}</div>`).join("")}</div>`;
}

function draftHtml(c) {
  const r = c.rule, ready = r.status === "ready";
  return `<section class="panel"><header><h2>Draft</h2><span class="sub"><a href="${esc(r.href)}" style="color:var(--accent);text-decoration:none">${esc(r.title)}</a>${r.days_left != null ? ` · comments close ${day(r.comments_close)}, ${r.days_left} days left${demo(r.demo_close)}` : ""}</span></header>
    <div class="body">${path(c)}
      <label class="fld">Title<input class="inp" id="c-title" value="${esc(c.title)}" maxlength="140"></label>
      <div class="form-row" style="justify-content:space-between;margin:16px 0 6px"><b style="font-size:13px">Points to make</b><span class="note">${c.points.done} of ${c.points.total} written${c.points.total ? ` (${Math.round((100 * c.points.done) / c.points.total)}%)` : ""}</span></div>
      <ul class="points" id="pts">${c.point_list.map((p, i) => `<li class="${p.done ? "done" : ""}"><input type="checkbox" data-i="${i}" ${p.done ? "checked" : ""} aria-label="Written"><span>${esc(p.label)}</span></li>`).join("") || `<li class="dim">No points yet. List what the comment has to say, then tick each one off as you write it.</li>`}</ul>
      <form class="form-row" id="pt-add" style="margin-top:6px"><input class="inp grow" name="label" placeholder="Add a point, for example: compliance date for small systems" maxlength="160"><button class="btn sm">Add</button></form>
      <label class="fld" style="margin-top:16px">Text<textarea class="ta" id="c-body" rows="12" placeholder="Write the comment here.">${esc(c.body)}</textarea></label>
      <div class="form-row" style="justify-content:space-between;margin-top:12px">
        <div class="form-row"><button type="button" class="btn primary" id="save">Save</button>
          ${ready ? `<a class="btn" href="/rule/${esc(r.key)}?tab=coach">Check with the coach</a>` : `<button type="button" class="btn" disabled title="The coach needs the rule's text and a past record to compare against">Check with the coach</button>`}
          <button type="button" class="btn" id="submit">Mark as submitted</button></div>
        <button type="button" class="linkish" id="del">Delete draft</button></div>
      ${ready ? "" : `<p class="note" style="margin:10px 0 0">The coach works on rules with a built record. This rule is ${r.status === "requested" ? "requested and in the pipeline" : "summary only"}. Until then, the <a href="/rule/LCRI?tab=coach">coach on a ready rule</a> shows how EPA answered similar points.</p>`}
    </div></section>`;
}

function submittedHtml(c) {
  const o = c.outcome, r = c.rule;
  const linked = c.org ? `Linked to <a href="/org/${esc(c.org.slug)}" style="color:var(--accent);text-decoration:none">${esc(c.org.name)}</a> in the ${esc(r.short || "rule")} record` : "Not linked to a commenter in the record";
  let body;
  if (r.status !== "ready") body = `<div class="none">No final rule with a traced record yet. When the final rule and the agency's response document are out, each ask in this comment shows up here with the verdict.</div>`;
  else if (!c.org) body = `<div class="body"><p class="note" style="margin:0 0 10px">Tell us which commenter this was. The record lists every named commenter EPA answered, and the asks each one made.</p>
      <input class="inp" id="org-q" placeholder="Search the commenters EPA answered: your utility, association, agency" style="width:100%" autocomplete="off"><div id="org-hits"></div></div>`;
  else if (!o?.total) body = `<div class="none">${esc(c.org.name)} has no asks in the ${esc(r.short)} record. EPA may not have quoted this commenter by name. <button type="button" class="linkish" id="unlink">Link a different commenter</button></div>`;
  else body = `<div class="body">${outcomeBar(o)}<div class="vkey"><span><i class="dot" style="--c:#3ddc97"></i>Went your way <b>${o.won}</b></span><span><i class="dot" style="--c:#f5c451"></i>Partly <b>${o.partly}</b></span><span><i class="dot" style="--c:#ff6b6b"></i>Did not <b>${o.lost}</b></span><span><i class="dot" style="--c:#5b6579"></i>No decision <b>${o.no_change}</b></span><span>Changed the final rule <b>${o.changed}</b></span></div></div>
    <div class="tbl-wrap"><table class="tbl"><thead><tr><th>Ask, and what EPA said</th><th>Your side</th><th>EPA's verdict</th><th>For you</th></tr></thead><tbody>
    ${c.asks.map((a) => { const v = VERDICT[a.verdict] || { l: a.verdict, c: "#8b9bb4" }, oc = OUTCOME[a.outcome]; return `<tr><td><a href="/rule/${esc(r.key)}?n=${encodeURIComponent(a.id)}"><b>${esc(a.label)}</b></a>
      ${a.quote ? `<small style="margin-top:5px;line-height:1.5">EPA: "${esc(a.quote.length > 230 ? a.quote.slice(0, 229) + "…" : a.quote)}"${a.page ? ` <span class="mono">p. ${a.page}</span>` : ""}</small>` : ""}<small>Topic ${esc(a.code || "")}${a.changed ? " · changed the final rule" : ""}</small></td>
      <td class="nowrap dim">${a.side === "for" ? "Asked for it" : "Argued against"}</td><td class="nowrap"><span class="pill" style="--vc:${v.c}">${v.l}</span></td><td class="nowrap"><span class="who-cell"><i class="dot" style="--c:${oc[1]}"></i>${oc[0].replace("Got their way", "Your way")}</span></td></tr>`; }).join("")}</tbody></table></div>
    <div class="foot">Asks are the ones EPA attributed to ${esc(c.org.name)} in its response document. Open an ask to see it on the map with everyone who argued each side. <button type="button" class="linkish" id="unlink">Link a different commenter</button></div>`;
  return `<section class="panel"><header><h2>${esc(c.title)}${demo(c.demo)}</h2><span class="sub"><a href="${esc(r.href)}" style="color:var(--accent);text-decoration:none">${esc(r.title)}</a></span></header>
    <div class="body" style="padding-bottom:0">${path(c)}<p class="note" style="margin:0 0 14px">Submitted ${day(c.submitted_on)}${c.tracking ? ` · tracking number ${esc(c.tracking)}` : ""} · ${linked}. <button type="button" class="linkish" id="reopen">Move back to drafts</button></p></div></section>
    <section class="panel"><header><h2>What the agency did with each ask</h2><span class="sub">${o?.total ? `${o.won} of ${o.total} went your way` : ""}</span></header>${body}</section>`;
}

const pointsNow = () => CUR.point_list.map((p, i) => ({ ...p, done: $(`#pts input[data-i="${i}"]`)?.checked ?? p.done }));
async function save(extra = {}, quiet = false) {
  const json = CUR.status === "draft" ? { title: $("#c-title")?.value ?? CUR.title, body: $("#c-body")?.value ?? CUR.body, points: pointsNow(), ...extra } : extra;
  const r = await api(`/api/comments/${CUR.id}`, { method: "PUT", json });
  if (r._err) { toast(r._err); return false; }
  CUR = r; LIST = await api("/api/comments");
  if (!quiet) toast("Saved.", true);
  draw(); return true;
}

function wire() {
  $$(".clist a, tr.click[data-id]").forEach((a) => a.addEventListener("click", (e) => { e.preventDefault(); open(a.dataset.id); }));
  $("#new")?.addEventListener("click", () => newDialog());
  if (!CUR) return;
  $("#save")?.addEventListener("click", () => save());
  $$("#pts input").forEach((b) => b.addEventListener("change", () => save({}, true)));
  $("#pt-add")?.addEventListener("submit", (e) => { e.preventDefault(); const v = e.target.label.value.trim(); if (v) save({ points: [...pointsNow(), { label: v, done: false }] }, true); });
  $("#del")?.addEventListener("click", async () => { if (!confirm("Delete this draft?")) return; await api(`/api/comments/${CUR.id}`, { method: "DELETE" }); CUR = null; setUrl(""); LIST = await api("/api/comments"); draw(); });
  $("#submit")?.addEventListener("click", () => {
    const m = modal(`<h3>Mark as submitted</h3><p>Undersigned does not file the comment for you. Submit it on Regulations.gov, then record it here so the outcome can be traced when the final rule is out.</p>
      <label class="fld">Date submitted<input class="inp" type="date" id="s-date" value="${new Date().toISOString().slice(0, 10)}"></label>
      <label class="fld">Regulations.gov tracking number (optional)<input class="inp" id="s-track" maxlength="60" placeholder="From the confirmation page"></label>
      <div class="row-btns"><button type="button" class="btn" data-close>Cancel</button><button type="button" class="btn primary" id="s-go">Mark submitted</button></div>`);
    $("#s-go", m.el).addEventListener("click", async () => { const ok = await save({ status: "submitted", submitted_on: $("#s-date", m.el).value, tracking: $("#s-track", m.el).value }); if (ok) m.close(); });
  });
  $("#reopen")?.addEventListener("click", () => save({ status: "draft" }));
  $("#unlink")?.addEventListener("click", () => save({ org_slug: "" }, true));
  const q = $("#org-q");
  if (q) {
    let t = 0;
    const find = async () => {
      const hits = await api(`/api/orgs?limit=6&q=${encodeURIComponent(q.value.trim())}`);
      if (hits._err) return;
      const short = CUR.rule.short;
      $("#org-hits").innerHTML = `<div class="finder-drop">${hits.map((o) => `<button type="button" data-slug="${esc(o.slug)}"><span style="color:var(--ink);font-size:13px">${esc(o.name)}</span><span>${esc(o.group_label)} · ${o.rules.includes(short) ? `in the ${esc(short)} record` : `not in ${esc(short)}`}</span></button>`).join("") || `<div class="none">No commenter by that name.</div>`}</div>`;
      $$("#org-hits button").forEach((b) => b.addEventListener("click", () => save({ org_slug: b.dataset.slug }, true)));
    };
    q.addEventListener("input", () => { clearTimeout(t); t = setTimeout(find, 140); });
    if (W.claim) { q.value = W.claim.name; find(); }
  }
}

async function newDialog(preset) {
  const cat = await api("/api/catalog");
  if (cat._err) return toast(cat._err);
  const rules = [...cat.rules].sort((a, b) => (b.stage === "open") - (a.stage === "open"));
  const m = modal(`<h3>Start a draft</h3><p>Pick the rule you are commenting on. Rules open for comment come first.</p>
    <label class="fld">Rule<select class="sel" id="n-rule">${rules.map((r) => `<option value="${esc(r.docket)}" ${r.docket === preset ? "selected" : ""}>${r.stage === "open" ? `Open, ${r.days_left} d left: ` : ""}${esc(r.title.slice(0, 80))}</option>`).join("")}</select></label>
    <label class="fld">Title<input class="inp" id="n-title" maxlength="140" placeholder="Comment on the proposed rule"></label>
    <div class="row-btns"><button type="button" class="btn" data-close>Cancel</button><button type="button" class="btn primary" id="n-go">Create draft</button></div>`);
  $("#n-go", m.el).addEventListener("click", async () => {
    const r = await api("/api/comments", { json: { docket: $("#n-rule", m.el).value, title: $("#n-title", m.el).value || "Untitled comment", points: [] } });
    if (r._err) return toast(r._err);
    m.close(); LIST = await api("/api/comments"); CUR = r; setUrl(r.id); draw();
  });
}

async function open(id) {
  const c = await api(`/api/comments/${id}`);
  if (c._err) { toast(c._err); return; }
  CUR = c; setUrl(id); draw();
}

function draw() {
  const r = LIST.record;
  $("#main").innerHTML = `<div class="up-head"><div><div class="eyebrow">My comments</div><h1>Drafts, submissions, outcomes</h1>
      <p>A comment starts as a draft, gets submitted, and comes back with the agency's verdict on each ask once the final rule is out.</p></div>
      <div class="up-actions"><button type="button" class="btn primary" id="new">Start a draft</button></div></div>
    <div class="stats4"><div class="stat"><b>${r.drafts}</b><span>open draft${r.drafts === 1 ? "" : "s"}</span></div><div class="stat"><b>${r.submitted}</b><span>submitted</span></div>
      <div class="stat"><b>${r.total}</b><span>asks with a verdict</span></div><div class="stat"><b>${r.share == null ? "n/a" : pct(r.share)}</b><span>${r.share == null ? "no decided asks yet" : `of ${r.decided} decided asks went your way`}</span></div></div>
    <div class="up-cols left-nav"><section class="panel clist" id="list">${listHtml()}</section>
      <div class="up-stack">${CUR ? (CUR.status === "draft" ? draftHtml(CUR) : submittedHtml(CUR)) : ""}${CUR ? "" : record() || `<section class="panel"><div class="none">Pick a comment on the left, or start a draft.</div></section>`}</div></div>
    ${CUR ? `<div style="margin-top:16px">${record()}</div>` : ""}`;
  wire();
}

W = await boot("comments");
document.title = "My comments · Undersigned";
if (!W.me) {
  gate($("#main"), { title: "My comments", lede: "Every comment you write, from first draft to the agency's answer.",
    rows: [["Draft", "List the points to make and tick them off as you write."], ["Submitted", "Record the date and tracking number after you file on Regulations.gov."], ["Outcome", "When the final rule is out: the agency's verdict on each ask, in its own words."], ["Track record", "How often your asks were adopted, rule by rule."]] });
} else {
  LIST = await api("/api/comments");
  if (LIST._err) $("#main").innerHTML = `<div class="none">${esc(LIST._err)}</div>`;
  else {
    const want = Q.get("c");
    if (want && LIST.comments.some((c) => c.id === want)) await open(want); else draw();
    if (Q.has("new")) newDialog(Q.get("new") !== "1" ? Q.get("new") : undefined);
  }
}
