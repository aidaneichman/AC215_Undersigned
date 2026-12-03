// Team dashboard: visitors, the main funnel, and open problem reports. Team accounts only (ADMIN_EMAILS).
import "./pages.css";
import "./account.css";
import { initAuth, accountWidget, authFetch, ready, onMe } from "./auth.js";
import "./platform.css";
import { esc, fmt, siteHeader, initShared, whoami } from "./shared.js";
import { api, demo, ago, pipeline, toast, gate } from "./ui.js";

const $ = (s) => document.querySelector(s);
const LABEL = { "view:landing": "Opened the home page", "view:rule": "Opened a rule map", "open:ask": "Read an ask", "open:list": "Opened a list",
  "ask:sent": "Asked Iris", "coach:run": "Ran the coach", "view:org": "Opened a scorecard", signin: "Signed in" };

// ------------------------------------------------------------------ rule requests
// Approve starts the pipeline. In this prototype nothing runs behind the states: an admin moves a
// request along by hand to show the flow (collect -> split -> link -> ready).
const NEXT = { collect: "Mark collected", split: "Mark split", link: "Mark linked" };
let tab = "open";
async function requests(w) {
  const el = $("#requests");
  const d = await api("/api/admin/requests");
  if (d._err) { el.innerHTML = `<section class="panel unbuilt" style="margin-top:30px"><h2>${esc(d._err)}</h2><p>${w.dev ? "In local dev, Aidan is the admin. Switch identity in the header." : "Ask a team admin for access."}</p></section>`; return; }
  const c = d.counts;
  const rows = d.requests.filter((q) => (tab === "open" ? !["ready", "rejected"].includes(q.state) : q.state === tab));
  el.innerHTML = `<div class="up-head"><div><div class="eyebrow">Admin</div><h1>Rule requests</h1>
      <p>Approving a request starts the pipeline: collect the comments, split them into passages, link passages to sections. For a final rule, src/jobs/process_request.py finds the agency's response document in the docket and downloads it; its result shows under the state.</p></div>
      <div class="pills">${[["open", "Open", c.waiting + c.running + (c.failed || 0)], ["ready", "Ready", c.ready], ["rejected", "Rejected", c.rejected]].map(([k, l, n]) => `<button type="button" data-t="${k}" class="${tab === k ? "on" : ""}">${l} <span>${n}</span></button>`).join("")}</div></div>
    <div class="stats4"><div class="stat"><b>${c.waiting}</b><span>waiting for approval</span></div><div class="stat"><b>${c.running}</b><span>in the pipeline</span></div><div class="stat"><b>${c.ready}</b><span>finished</span></div><div class="stat"><b>${c.rejected}</b><span>rejected</span></div></div>
    <section class="panel">${rows.length ? `<div class="tbl-wrap"><table class="tbl"><thead><tr><th>Rule</th><th>Requested by, and why</th><th>State</th><th>Updated</th><th>Action</th></tr></thead><tbody>
      ${rows.map((q) => { const first = q.requesters[0] || {}; const why = q.requesters.map((x) => x.why).filter(Boolean)[0]; return `<tr><td style="min-width:230px"><a href="${esc(q.href || "#")}"><b>${esc(q.title)}</b></a>${demo(q.demo)}<small class="mono">${esc(q.docket)}</small></td>
        <td style="min-width:200px">${esc(first.name || "")}${q.requesters.length > 1 ? ` <span class="dim">and ${q.requesters.length - 1} more, merged</span>` : first.org ? ` <span class="dim">· ${esc(first.org)}</span>` : ""}<small>${esc(why || "No reason given")}</small></td>
        <td class="nowrap">${pipeline(q.state, d.pipeline, d.labels)}<small>${esc(d.labels[q.state])}</small>${[...q.history].reverse().find((h) => h.note) ? `<small class="dim" style="white-space:normal;max-width:320px">${esc([...q.history].reverse().find((h) => h.note).note)}</small>` : ""}</td><td class="nowrap dim">${ago(q.history[q.history.length - 1]?.at || q.updated_at)}<small>by ${esc(q.history[q.history.length - 1]?.by || "")}</small></td>
        <td class="nowrap"><div class="form-row">${q.state === "waiting" ? `<button type="button" class="btn sm primary" data-act="approve" data-d="${esc(q.docket)}">Approve</button><button type="button" class="btn sm danger" data-act="reject" data-d="${esc(q.docket)}">Reject</button>` : NEXT[q.state] ? `<button type="button" class="btn sm" data-act="advance" data-d="${esc(q.docket)}">${NEXT[q.state]}</button>` : q.state === "rejected" || q.state === "failed" ? `<button type="button" class="btn sm" data-act="reopen" data-d="${esc(q.docket)}">Reopen</button>` : `<a class="btn sm" href="${esc(q.href || "#")}">Open</a>`}</div></td></tr>`; }).join("")}</tbody></table></div>`
      : `<div class="none">${tab === "open" ? "No open requests." : tab === "ready" ? "No request has finished yet." : "Nothing rejected."}</div>`}
      <div class="foot">A second request for the same rule joins the first, and everyone who asked hears when it is ready.${d.manual ? " Prototype: no job runs behind these states here. An admin moves a request along by hand to show the flow, and reaching Ready does not build the rule." : ""}</div></section>`;
  el.querySelectorAll("[data-t]").forEach((b) => b.addEventListener("click", () => { tab = b.dataset.t; requests(w); }));
  el.querySelectorAll("[data-act]").forEach((b) => b.addEventListener("click", async () => {
    const r = await api(`/api/admin/requests/${encodeURIComponent(b.dataset.d)}`, { json: { action: b.dataset.act } });
    if (r._err) return toast(r._err);
    requests(w);
  }));
}

async function render(m) {
  const main = $("#usage");
  if (!main) return;
  if (!m) { main.innerHTML = `<div class="empty">Sign in with a team account.</div>`; return; }
  const r = await authFetch("/api/metrics?days=14");
  if (!r.ok) { main.innerHTML = `<div class="empty">This page is for the team.</div>`; return; }
  const d = await r.json();
  const max = Math.max(1, ...d.daily.map((x) => x.visitors)), top = Math.max(1, d.funnel[0]?.[1] || 1);
  main.innerHTML = `<div style="margin-top:44px"><div class="eyebrow">Usage</div><h1 class="big" style="font-size:26px">Last ${d.days} days</h1>
    <p class="sub">${fmt(d.users)} account${d.users === 1 ? "" : "s"}. First-party events only; visitors are browsers, counted by a random id.</p></div>
    <section class="sec"><h2>Visitors per day</h2><div class="card" style="display:flex;align-items:flex-end;gap:6px;height:180px">
      ${d.daily.map((x) => `<div title="${x.day}: ${x.visitors} visitors" style="flex:1;display:flex;flex-direction:column;justify-content:flex-end;align-items:center;gap:4px;height:100%"><span class="sub" style="font-size:11px">${x.visitors}</span><div style="width:100%;height:${(x.visitors / max) * 120}px;background:linear-gradient(#8fb6ff,#3d7bff);border-radius:6px 6px 2px 2px"></div><span class="sub" style="font-size:10px">${String(x.day).slice(5)}</span></div>`).join("") || `<div class="empty" style="width:100%">No events yet.</div>`}</div></section>
    <section class="sec"><h2>Funnel</h2><div class="card">${d.funnel.map(([k, n]) => `<div style="display:grid;grid-template-columns:220px 1fr 60px;gap:12px;align-items:center;margin:6px 0"><span>${esc(LABEL[k] || k)}</span><div class="recbar" style="height:10px"><div style="flex:${n};background:#3ddc97"></div><div style="flex:${top - n}"></div></div><b class="n">${fmt(n)}</b></div>`).join("")}</div></section>
    <section class="sec"><h2>Open problem reports (${d.reports.length})</h2><div class="card tbl-wrap"><table class="nums"><thead><tr><th>When</th><th>Problem</th><th>Where</th><th>Note</th></tr></thead><tbody>
      ${d.reports.map((x) => `<tr><td>${new Date(x.created_at).toLocaleString()}</td><td>${esc(x.problem)}</td><td>${x.url ? `<a href="${esc(x.url)}">${esc(x.node_id || "page")}</a>` : esc(x.node_id || "")}</td><td>${esc(x.note || "")}<small>${esc(x.who)}</small></td></tr>`).join("") || `<tr><td colspan="4" class="sub">None.</td></tr>`}</tbody></table></div></section>
    <section class="sec"><h2>All events</h2><div class="card tbl-wrap"><table class="nums"><thead><tr><th>Event</th><th>Count</th><th>Browsers</th></tr></thead><tbody>${d.events.map((e) => `<tr><td>${esc(e.name)}</td><td class="n">${fmt(e.n)}</td><td class="n">${fmt(e.people)}</td></tr>`).join("")}</tbody></table></div></section>`;
}

async function main() {
  siteHeader($("#top"), { active: "admin" });
  const cfg = await initAuth();
  accountWidget($("#account"));
  initShared("admin");
  document.title = "Admin · Undersigned";
  const w = await whoami();
  if (!w.me) { gate($("#main"), { title: "Admin", lede: "The queue of rule requests, for team admins.", rows: [["Approve", "Start the pipeline for a requested rule."], ["Track", "See each request move through collect, split and link."]] }); return; }
  $("#main").innerHTML = `<div id="requests"></div><div id="usage"></div>`;
  requests(w);
  if (cfg?.accounts) { render(await ready); onMe(render); }  // usage metrics need the database
}
main();
