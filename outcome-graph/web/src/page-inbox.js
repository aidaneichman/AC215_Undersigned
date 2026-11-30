import { signIn } from "./auth.js";
// /inbox, the signed-in home: one sentence per event, each opening one object.
// j/k move, enter opens, e marks done, u toggles unread.
import { mountChrome, api, esc, fmt, date, toast, ICON, demo } from "./chrome.js";
import "./page-inbox.css";

const ui = mountChrome({ active: "inbox", crumbs: [{ label: "Inbox" }] });
const KIND = {
  final: { ic: ICON.rule, label: "Final rule" },
  close: { ic: `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><circle cx="12" cy="13" r="8"/><path d="M12 9v4l2.5 2M9 2h6"/></svg>`, label: "Deadline" },
  draft: { ic: ICON.coach, label: "Draft" },
  campaign: { ic: ICON.team, label: "Campaign" },
  flag: { ic: ICON.flag, label: "Link flagged" },
  confirm: { ic: ICON.check, label: "Link confirmed" },
};
let rows = [], filter = "all", sel = 0;
try { filter = localStorage.getItem("ib-filter") || "all"; } catch { /* private mode */ }

const when = (r) => {
  if (r.kind === "close") return "Today";
  const s = String(r.when || "");
  if (s.length > 10) {  // a timestamp: the time for today, the date otherwise
    const d = new Date(s);
    if (!isNaN(d) && d.toDateString() === new Date().toDateString()) return d.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" });
  }
  return date(s);
};
const visible = () => rows.filter((r) => (filter === "unread" ? !r.read && !r.done : true));
const paletteOpen = () => { const p = document.querySelector(".pk"); return p && !p.hidden; };

function paint() {
  const vis = visible();
  sel = Math.max(0, Math.min(sel, vis.length - 1));
  const unread = rows.filter((r) => !r.read && !r.done).length;
  const list = ui.main.querySelector(".ib-list");
  ui.main.querySelectorAll(".seg [data-f]").forEach((b) => b.classList.toggle("on", b.dataset.f === filter));
  ui.main.querySelector(".ib-unread").textContent = unread ? fmt(unread) : "";
  if (!vis.length) {
    list.innerHTML = filter === "unread" && rows.length
      ? `<div class="ib-empty"><b>Nothing unread.</b><span class="muted">${fmt(rows.filter((r) => r.done).length)} done, ${fmt(rows.filter((r) => r.read && !r.done).length)} read.</span><div class="ib-start"><button type="button" class="b" data-f="all">Show all</button></div></div>`
      : emptyState();
    list.querySelector("[data-f]")?.addEventListener("click", () => setFilter("all"));
    return;
  }
  list.innerHTML = vis.map((r, i) => {
    const k = KIND[r.kind] || { ic: "", label: r.kind };
    return `<a class="ib-r${r.read ? " read" : ""}${r.done ? " done" : ""}${i === sel ? " on" : ""}${r.kind === "flag" ? " warn" : ""}" href="${esc(r.href)}" data-i="${i}">
      <span class="ib-dot" title="${r.read ? "" : "Unread"}"></span>
      <span class="ib-ic" title="${esc(k.label)}">${k.ic}</span>
      <span class="ib-m"><span class="ib-t">${esc(r.text)}</span>${r.sub ? `<span class="ib-s">${esc(r.sub)}</span>` : ""}</span>
      <span class="ib-tags">${r.demo ? demo : ""}<span class="ib-rule">${esc(r.rule || "")}</span></span>
      <span class="ib-w num">${esc(when(r))}</span>
      <span class="ib-act"><button type="button" class="ib-done" data-done="${i}" title="${r.done ? "Move back to the inbox" : "Mark done (e)"}">${r.done ? "Undo" : `${ICON.check}Done`}</button></span></a>`;
  }).join("");
}

function emptyState() {
  return `<div class="ib-empty"><b>Nothing here yet.</b>
    <span class="muted">Rows land here when a rule you watch is finalized, a form-letter campaign appears on it, or someone checks a link on your asks.</span></div>`;
}

// ------------------------------------------------------------------ first run: claim an organization, watch rules
function setupCard(R, d) {
  const watched = new Set((d.watched || []).map((w) => w.docket));
  if (R.claim && watched.size) return "";
  const rules = (d.rules || []).map((r) => `<button type="button" class="su-rule${watched.has(r.docket) ? " on" : ""}" data-watch="${esc(r.key)}" data-docket="${esc(r.docket)}">
      <span class="su-k">${esc(r.key)}</span><span class="su-t">${esc(r.title)}</span><span class="su-b">${watched.has(r.docket) ? `${ICON.check}Watching` : `${ICON.eye}Watch`}</span></button>`).join("");
  return `<section class="su">
    <div class="su-step${R.claim ? " done" : ""}"><div class="su-h"><span class="su-n">1</span><b>Claim your organization</b>
        ${R.claim ? `<span class="su-ok">${ICON.check}${esc(R.claim.name)}</span>` : `<span class="muted">Its outcome report opens from the sidebar, and its asks land here.</span>`}</div>
      ${R.claim ? "" : `<label class="su-q">${ICON.search}<input class="inp" placeholder="Search organizations that commented, e.g. AMWA or water works" autocomplete="off" spellcheck="false"></label><div class="su-res"></div>`}</div>
    <div class="su-step${watched.size ? " done" : ""}"><div class="su-h"><span class="su-n">2</span><b>Watch rules</b><span class="muted">A watched rule sits in your sidebar. Its final rule and campaigns land here.</span></div>
      <div class="su-rules">${rules}</div></div></section>`;
}

function wireSetup(d) {
  const box = ui.main.querySelector(".su");
  if (!box) return;
  const input = box.querySelector(".su-q input"), res = box.querySelector(".su-res");
  let t, seq = 0;
  input?.addEventListener("input", () => {
    clearTimeout(t);
    const q = input.value.trim(), mine = ++seq;
    if (q.length < 2) { res.innerHTML = ""; return; }
    t = setTimeout(async () => {
      const r = await api(`/api/jump?q=${encodeURIComponent(q)}&limit=6`).catch(() => ({ groups: [] }));
      if (mine !== seq) return;
      const g = r.groups.find((x) => x.kind === "org");
      res.innerHTML = g ? g.items.map((o) => `<div class="su-o"><span class="su-on">${esc(o.label)}</span><span class="muted su-oh">${esc(o.hint)}</span><button type="button" class="b" data-claim="${esc(o.href.split("/").pop())}">This is us</button></div>`).join("")
        : `<div class="muted su-none">No commenter by that name on ${fmt((d.rules || []).length)} mapped rules.</div>`;
    }, 120);
  });
  const pre = new URLSearchParams(location.search).get("find");  // ?find=<name> fills the search (links, screenshots)
  if (input && pre) { input.value = pre; input.dispatchEvent(new Event("input")); }
  res?.addEventListener("click", async (e) => {
    const b = e.target.closest("[data-claim]");
    if (!b) return;
    try { await api("/api/org-claim", { json: { slug: b.dataset.claim } }); toast("Organization claimed"); await reload(); } catch (err) { toast(err.detail || "Could not claim it"); }
  });
  box.querySelectorAll("[data-watch]").forEach((b) => b.addEventListener("click", async () => {
    try {
      if (b.classList.contains("on")) await api(`/api/watch/${encodeURIComponent(`user:${d.me.id}:rule:${b.dataset.docket.toLowerCase()}`)}`, { method: "DELETE" });
      else await api("/api/watch", { json: { kind: "rule", key: b.dataset.watch } });
      await reload();
    } catch (err) { toast(err.detail || "Could not change that"); }
  }));
}

let reload = async () => {};

function setFilter(f) {
  filter = f;
  try { localStorage.setItem("ib-filter", f); } catch { /* private mode */ }
  sel = 0;
  paint();
}

async function mark(r, action) {
  Object.assign(r, action === "done" ? { done: true, read: true } : action === "undone" ? { done: false } : action === "unread" ? { read: false, done: false } : { read: true });
  paint();
  try { await api("/api/inbox/mark", { json: { id: r.id, action } }); } catch (e) { toast(e.detail || "Could not save that"); }
}

async function open(i) {
  const r = visible()[i];
  if (!r) return;
  if (!r.read) await mark(r, "read");
  location.href = r.href;
}

async function main() {
  const d = await ui.data;
  if (!d.me) {
    ui.main.innerHTML = `<div class="ib"><header class="ib-head"><h1>Inbox</h1></header><div class="ib-empty"><b>Sign in to get an inbox.</b>
      <span class="muted">It tells you when a rule you watch is finalized, how your organization's asks did, and when a comment period is about to close.</span>
      <div class="ib-start"><button type="button" class="b" data-signin>Sign in with Google</button><a class="b" href="/rules/LCRI">Browse LCRI asks</a></div></div></div>`;
    ui.main.querySelector("[data-signin]")?.addEventListener("click", () => signIn());
    return;
  }
  reload = async () => { const d2 = await ui.refresh(); await draw(d2); };
  await draw(d);
}

let wired = false;
async function draw(d) {
  const R = await api("/api/inbox");
  rows = R.rows;
  const nw = (d.watched || []).length;
  ui.main.innerHTML = `<div class="ib">${setupCard(R, d)}
    <header class="ib-head"><h1>Inbox</h1>
      <div class="seg" role="group" aria-label="Filter"><button type="button" data-f="all">All</button><button type="button" data-f="unread">Unread <span class="ib-unread num"></span></button></div>
      <span class="ib-sp"></span>
      <span class="ib-scope muted">${R.claim ? `For <a href="/org/${esc(R.claim.slug)}">${esc(R.claim.name)}</a>${R.claim.demo ? " " + demo : ""} and ${fmt(nw)} watched rule${nw === 1 ? "" : "s"}` : `${fmt(nw)} watched rule${nw === 1 ? "" : "s"}`}</span>
    </header>
    <div class="ib-list"></div>
    <footer class="ib-keys"><span><kbd>j</kbd> <kbd>k</kbd> move</span><span><kbd>↵</kbd> open</span><span><kbd>e</kbd> done</span><span><kbd>u</kbd> read or unread</span></footer>
  </div>`;
  wireSetup(d);
  ui.main.querySelectorAll(".seg [data-f]").forEach((b) => b.addEventListener("click", () => setFilter(b.dataset.f)));
  const list = ui.main.querySelector(".ib-list");
  list.addEventListener("click", (e) => {
    const b = e.target.closest("[data-done]");
    if (b) { e.preventDefault(); const r = visible()[+b.dataset.done]; mark(r, r.done ? "undone" : "done"); return; }
    const a = e.target.closest(".ib-r");
    if (a && !e.metaKey && !e.ctrlKey && !e.shiftKey) { e.preventDefault(); open(+a.dataset.i); }
  });
  list.addEventListener("mousemove", (e) => {
    const a = e.target.closest(".ib-r");
    if (a && +a.dataset.i !== sel) { sel = +a.dataset.i; list.querySelectorAll(".ib-r").forEach((x, i) => x.classList.toggle("on", i === sel)); }
  });
  if (wired) { paint(); return; }
  wired = true;
  document.addEventListener("keydown", (e) => {
    if (e.metaKey || e.ctrlKey || e.altKey || paletteOpen() || /INPUT|TEXTAREA|SELECT/.test(document.activeElement?.tagName || "")) return;
    const vis = visible();
    if (e.key === "j" || e.key === "ArrowDown") { e.preventDefault(); sel = Math.min(vis.length - 1, sel + 1); paint(); scrollSel(); }
    else if (e.key === "k" || e.key === "ArrowUp") { e.preventDefault(); sel = Math.max(0, sel - 1); paint(); scrollSel(); }
    else if (e.key === "Enter" && vis[sel]) { e.preventDefault(); open(sel); }
    else if (e.key === "e" && vis[sel]) { const r = vis[sel]; mark(r, r.done ? "undone" : "done"); }
    else if (e.key === "u" && vis[sel]) { const r = vis[sel]; mark(r, r.read ? "unread" : "read"); }
  });
  paint();
}
const scrollSel = () => ui.main.querySelector(".ib-r.on")?.scrollIntoView({ block: "nearest" });

main().catch((e) => {
  if (!e.status) console.error(e);
  ui.main.innerHTML = `<div class="ib"><div class="ib-empty"><b>Could not load the inbox.</b><span class="muted">${esc(e.detail || "")}</span></div></div>`;
});
