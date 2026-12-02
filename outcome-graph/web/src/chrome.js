/* Undersigned page chrome: left sidebar, top bar with the Cmd+K palette, chips, toast and the Iris rail.

   Every platform page (Inbox, Ask, Rule grid, Org report, Draft workspace) mounts it once:

     import { mountChrome } from "./chrome.js";
     const ui = mountChrome({
       active: "rule:LCRI",          // sidebar item to highlight: "inbox" | "org" | "rule:<KEY>" | "view:<id>" | "start"
       crumbs: [{ label: "LCRI", href: "/rules/LCRI" }, { label: "Ask" }],   // last one renders bold, no link
       rule: { key: "LCRI", docket: "EPA-HQ-OW-2022-0801" },                 // optional: scopes "My org" and Oversight links
     });
     ui.main          // <main> element: render the page into it
     ui.data          // Promise<{ me, rules, watched, views, claim, team, dev }> from GET /api/chrome (me is null signed out)
     ui.refresh()     // re-fetch /api/chrome and redraw the sidebar (call after saving a view, watching a rule, ...)
     ui.setCrumbs([...])
     ui.setRule({ key, docket })
     ui.openPalette(query?)          // also opened by Cmd+K, "/", or ?palette=<query> in the URL

   Helpers for pages:
     api(url, opts)         fetch with the dev identity header (opts.json = body for a POST); returns parsed JSON or throws {status, detail}
     esc(s), fmt(n), date(iso) -> "Oct 30, 2024"
     OUTCOME[verdict] = { label, color }; chip(verdict, { lg })  -> HTML for an outcome chip
     TYPES[stakeholder] = label; outcomeBar(counts) -> HTML for a stacked verdict bar
     toast(text)
     irisPanel(el, { scope, docket, ruleKey, context, suggestions })  -> collapsed Iris rail; [[ask:..]] cites link to ask pages
     demo  -> HTML for the small "demo" tag every seeded item carries

   Links the sidebar always carries (pages may not exist yet): /inbox, /org/<slug>/rule/<docket>, /rule/<docket>/draft.
   The older Oversight explorer stays at /rule/<KEY> (map, Iris, coach), /org/<slug> (scorecards) and /map. */
import "./account.css";
import "./chrome.css";
import { initAuth, config, accountWidget, onMe, ready, signedIn } from "./auth.js";
import { teamFetch, devUser } from "./team-client.js";
import { storeNav, placeOf } from "./nav.js";

export const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
export const fmt = (n) => Number(n || 0).toLocaleString("en-US");
export function date(iso) {
  if (!iso) return "";
  const d = new Date(String(iso).slice(0, 10) + "T12:00:00");
  return isNaN(d) ? String(iso) : d.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
}
export const OUTCOME = {
  adopted: { label: "Adopted", color: "#3ddc97" },
  partly_adopted: { label: "Partly adopted", color: "#f5c451" },
  declined: { label: "Rejected", color: "#ff6b6b" },
  clarified: { label: "Explained", color: "#8b9bb4" },
  already_required: { label: "Already in rule", color: "#a98bff" },
};
export const OUTCOME_ORDER = ["adopted", "partly_adopted", "declined", "clarified", "already_required"];
export const TYPES = { utility: "Utility", trade: "Trade group", state: "State", local: "Local government", advocacy: "Advocacy", industry: "Industry",
  individual: "Individuals", academic: "Academic", labor: "Labor", federal: "Federal", campaign: "Form-letter campaign", other: "Other", unknown: "Unknown",
  none: "No backers on record" };
// Whether the rule text changed for an ask (src/provenance.py): "changed" only when EPA adopted it, "edited" when EPA
// edited the text but did not adopt the ask. Never shown as "Text changed" next to a Rejected or Explained chip.
export const TEXT = { changed: "Rule text changed", edited: "Text edited, not as asked", none: "No text change" };
export const textTag = (t, short = false) => (t === "changed" ? `<span class="tchg">${short ? "Text changed" : TEXT.changed}</span>`
  : t === "edited" ? `<span class="tedit" title="EPA edited this text, but its answer to this ask was not to adopt it">${short ? "Edited, not as asked" : TEXT.edited}</span>` : "");
export const demo = `<span class="demo" title="Seeded for the prototype. Not real activity.">demo</span>`;
export function chip(v, { lg = false } = {}) {
  const o = OUTCOME[v] || { label: v || "Unknown", color: "#6f7a90" };
  return `<span class="chip${lg ? " lg" : ""}" style="--c:${o.color}">${esc(o.label)}</span>`;
}
export function outcomeBar(counts) {
  const tot = OUTCOME_ORDER.reduce((s, k) => s + (counts[k] || 0), 0) || 1;
  return `<div class="obar">${OUTCOME_ORDER.filter((k) => counts[k]).map((k) => `<i style="width:${(100 * counts[k]) / tot}%;background:${OUTCOME[k].color}" title="${OUTCOME[k].label}: ${counts[k]}"></i>`).join("")}</div>`;
}

export async function api(url, opts = {}) {
  const r = await teamFetch(url, opts);
  let body = null;
  try { body = await r.json(); } catch { /* empty */ }
  if (!r.ok) throw { status: r.status, detail: (body && body.detail) || r.statusText };
  return body;
}

let toastEl, toastT;
export function toast(text) {
  if (!toastEl) { toastEl = document.createElement("div"); toastEl.className = "ch-toast"; document.body.appendChild(toastEl); }
  toastEl.textContent = text;
  toastEl.classList.add("on");
  clearTimeout(toastT);
  toastT = setTimeout(() => toastEl.classList.remove("on"), 2400);
}

// ------------------------------------------------------------------ icons (16px, stroke)
const I = (d, s = 15) => `<svg width="${s}" height="${s}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${d}</svg>`;
export const ICON = {
  inbox: I('<path d="M3 13h5l1.5 2.5h5L16 13h5"/><path d="M5 5h14l2 8v6H3v-6z"/>'),
  eye: I('<path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>'),
  org: I('<path d="M4 21V5l8-3 8 3v16"/><path d="M9 21v-5h6v5M8 9h1M15 9h1M8 13h1M15 13h1"/>'),
  view: I('<path d="M6 3h12v18l-6-4-6 4z"/>'),
  rule: I('<path d="M6 2h9l4 4v16H6z"/><path d="M14 2v5h5M9 12h7M9 16h7"/>'),
  map: I('<circle cx="12" cy="12" r="2.5"/><circle cx="5" cy="6" r="1.8"/><circle cx="19" cy="7" r="1.8"/><circle cx="6" cy="18" r="1.8"/><circle cx="18" cy="18" r="1.8"/><path d="m7 7 3.5 3.5M17 8.5l-3.2 2.4M7.5 16.8l2.8-3M16.4 16.6l-2.6-2.8"/>'),
  iris: I('<circle cx="12" cy="12" r="8"/><circle cx="12" cy="12" r="3"/>'),
  coach: I('<path d="M4 20h4L19 9l-4-4L4 16z"/><path d="m13.5 6.5 4 4"/>'),
  score: I('<path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/>'),
  team: I('<circle cx="9" cy="8" r="3.2"/><path d="M3 20c0-3.3 2.7-5.5 6-5.5s6 2.2 6 5.5"/><path d="M16 4.8a3 3 0 0 1 0 6M18 14.8c1.9.7 3 2.6 3 5.2"/>', 14),
  search: I('<circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/>', 14),
  section: I('<path d="M14 5.5C13 4.5 11.8 4 10.5 4 8.5 4 7 5.2 7 6.8c0 3.7 10 2.8 10 7.2 0 1.7-1.6 3-3.7 3M10 7c-2 0-3.5 1.3-3.5 3 0 4.4 10 3.5 10 7.2 0 1.7-1.5 2.8-3.5 2.8-1.3 0-2.5-.5-3.5-1.5"/>', 14),
  ask: I('<path d="M4 5h16v11H9l-5 4z"/>', 14),
  share: I('<path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1"/><path d="M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1"/>', 14),
  flag: I('<path d="M5 21V4M5 4h11l-2 4 2 4H5"/>', 14),
  check: I('<path d="m5 12 4.5 4.5L19 7"/>', 14),
  ext: I('<path d="M14 4h6v6M20 4l-9 9M18 14v6H4V6h6"/>', 12),
  x: I('<path d="M6 6l12 12M18 6 6 18"/>', 14),
};

// "National Primary Drinking Water Regulation for Perchlorate" -> "Perchlorate"
const shortTitle = (t) => { const s = String(t || "").replace(/^National Primary Drinking Water Regulations? (for|on) /i, ""); return s.charAt(0).toUpperCase() + s.slice(1); };

// ------------------------------------------------------------------ mount
const DEV_NAMES = ["Aidan", "Aadil", "Livia", "Rishi", "Andrew"];
const LCRI = "EPA-HQ-OW-2022-0801";

export function mountChrome({ active = "", crumbs = [], rule = null } = {}) {
  document.body.classList.add("chb");
  const root = document.createElement("div");
  root.className = "ch";
  root.innerHTML = `<aside class="ch-side"><a class="ch-brand" href="/"><span class="ch-ring"></span>Undersigned</a><nav class="ch-nav"></nav><div class="ch-foot"></div></aside>
    <div class="ch-body"><header class="ch-top"><div class="ch-crumbs"></div>
      <button type="button" class="ch-search" aria-label="Search">${ICON.search}<span>Jump to a rule, org, section or ask</span><kbd>⌘K</kbd></button>
      <div class="ch-right"><div class="ch-dev" hidden></div></div></header><main class="ch-main"></main></div>`;
  document.body.prepend(root);
  const top = storeNav(document.createElement("header"), { active: placeOf(location.pathname) });  // the storefront nav above the sidebar
  document.body.prepend(top);
  top.querySelector("[data-palette]").addEventListener("click", () => openPalette());
  const S = { active, rule, data: null };
  PK_RULE = rule?.key || "";
  const nav = root.querySelector(".ch-nav"), foot = root.querySelector(".ch-foot");

  const setCrumbs = (cs) => {
    root.querySelector(".ch-crumbs").innerHTML = cs.map((c, i) => (i === cs.length - 1 ? `<b>${esc(c.label)}</b>` : `<a href="${esc(c.href)}">${esc(c.label)}</a><i>/</i>`)).join("");
  };
  setCrumbs(crumbs);

  function draw() {
    const d = S.data || { me: null, rules: [] };
    const ruleKey = S.rule?.key || "LCRI", ruleDocket = S.rule?.docket || (d.rules.find((r) => r.key === ruleKey) || {}).docket || LCRI;
    const a = (href, label, ic, key, extra = "", cls = "") =>
      `<a class="ch-a ${cls} ${S.active === key ? "on" : ""}" href="${esc(href)}">${ic || ""}<span class="l">${esc(label)}</span>${extra}</a>`;
    const r2 = (href, k, title, key, extra = "") =>  // a rule: short name on top, full title under it
      `<a class="ch-a two ${S.active === key ? "on" : ""}" href="${esc(href)}" title="${esc(title)}">${ICON.rule}<span class="l"><b>${esc(k)}</b><small>${esc(title)}</small></span>${extra}</a>`;
    let h = "";
    if (d.me) {
      h += a("/inbox", "Inbox", ICON.inbox, "inbox");
      h += `<div class="ch-h">Watched rules</div>`;
      h += (d.watched || []).map((w) => (w.ready ? r2(`/rules/${w.key}`, w.key, w.title, `rule:${w.key}`, w.demo ? demo : "")
        : r2(`/rule/${w.docket}/overview`, shortTitle(w.title), w.docket, `rule:${w.key}`, w.demo ? demo : ""))).join("")
        || `<div class="ch-empty">Use Watch on a rule to list it here.</div>`;
      h += `<div class="ch-h">My org</div>`;
      h += d.claim ? a(`/org/${d.claim.slug}/rule/${ruleDocket}`, d.claim.name, ICON.org, "org", d.claim.demo ? demo : "", "wrap")
        : `<div class="ch-empty"><a href="/inbox">Claim your organization</a> to get its outcome report.</div>`;
      h += `<div class="ch-h">Saved views</div>`;
      h += (d.views || []).map((v) => a(v.href, v.name, ICON.view, `view:${v.id}`, v.demo ? demo : "")).join("")
        || `<div class="ch-empty">Save a filtered rule grid to pin it here.</div>`;
    } else {
      h += `<div class="ch-h">Rules</div>`;
      h += d.rules.map((r) => r2(`/rules/${r.key}`, r.key, r.title, `rule:${r.key}`, `<span class="n">${fmt(r.asks)}</span>`)).join("");
    }
    h += `<div class="ch-h">Oversight</div>`;
    h += a(`/rule/${ruleKey}`, "Outcome map", ICON.map, "ov:map");
    h += a(`/rule/${ruleKey}?tab=ask`, "Iris", ICON.iris, "ov:iris");
    h += a(`/rule/${ruleKey}?tab=coach`, "Comment coach", ICON.coach, "ov:coach");
    h += a(d.claim ? `/org/${d.claim.slug}` : `/rule/${ruleKey}?tab=score`, "Org scorecards", ICON.score, "ov:org");
    nav.innerHTML = h;
    foot.innerHTML = d.me ? a("/team", d.team ? `Team room · ${d.team}` : "Team room", ICON.team, "team") : a("/methods", "How this is built", "", "methods");
    if (import.meta.env.DEV && d.dev) devMenu(root.querySelector(".ch-dev"), d);
    else if (S.data) accountSlot(root.querySelector(".ch-dev"), d);  // only once sign-in has restored
  }

  const load = () => api("/api/chrome").catch(() => ({ me: null, rules: [] }));
  const data = initAuth().then(() => ready).catch(() => null).then(seedFromURL).then(load).then((d) => { S.data = d; draw(); return d; });
  draw();

  root.querySelector(".ch-search").addEventListener("click", () => openPalette());
  document.addEventListener("keydown", (e) => {
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") { e.preventDefault(); openPalette(); }
    else if (e.key === "/" && !/INPUT|TEXTAREA|SELECT/.test(document.activeElement?.tagName || "")) { e.preventDefault(); openPalette(); }
  });
  const pq = new URLSearchParams(location.search).get("palette");
  if (pq !== null) data.then(() => openPalette(pq));

  return {
    main: root.querySelector(".ch-main"),
    data,
    refresh: () => load().then((d) => { S.data = d; draw(); return d; }),
    setCrumbs,
    setRule: (r) => { S.rule = r; PK_RULE = r?.key || ""; draw(); },
    setActive: (k) => { S.active = k; draw(); },
    openPalette,
  };
}

// ------------------------------------------------------------------ ?seed=demo (local dev convenience)
// Runs the same calls a person makes in the first-run flow: claim AMWA, watch LCRI and PFAS, save one grid view.
// Nothing it creates is marked as demo data, because it is ordinary state made through the ordinary endpoints.
export const SEED = { org: "association-of-metropolitan-water-agencies", rules: ["LCRI", "PFAS"],
  view: { name: "Utility asks on LCRI", key: "LCRI", qs: "type=utility&group=section" } };
async function seedFromURL() {
  const u = new URL(location.href);
  if (u.searchParams.get("seed") !== "demo") return;
  u.searchParams.delete("seed");
  history.replaceState(null, "", u.pathname + (u.searchParams.toString() ? `?${u.searchParams}` : "") + u.hash);
  try {
    const me = await api("/api/platform/me");
    if (!me.me) return;
    if (!me.claim) await api("/api/org-claim", { json: { slug: SEED.org } });
    const w = await api("/api/watch");
    const have = new Set((w.mine || []).filter((x) => x.kind === "rule").map((x) => x.rule?.key || x.key));
    for (const k of SEED.rules) if (!have.has(k)) await api("/api/watch", { json: { kind: "rule", key: k } });
    const c = await api("/api/chrome");
    if (!(c.views || []).some((v) => v.name === SEED.view.name)) await api("/api/views", { json: SEED.view });
  } catch (e) { console.warn("seed=demo did not finish", e); }
}

// Production: the real Google sign-in from auth.js. A change of user reloads the page, since every
// page's content (inbox, my org, drafts) depends on who is signed in.
let ACCT = false;
function accountSlot(slot, d) {
  if (ACCT || !slot) return;
  ACCT = true;
  slot.hidden = false;
  accountWidget(slot, { compact: true });
  const was = signedIn();  // the browser's own sign-in state, so a server hiccup cannot cause a reload loop
  onMe((m) => { if (!!m !== was) location.reload(); });
}

function devMenu(slot, d) {
  if (!import.meta.env.DEV || !d.dev) return;
  const name = d.me?.name || "";
  slot.hidden = false;
  slot.innerHTML = `<button type="button" title="Local dev identity. Not a real sign-in.">${name ? `<span class="ch-av">${esc(name[0])}</span>${esc(name)}` : "Sign in (dev)"}</button>
    <div class="ch-menu" hidden><div class="ch-h">Local dev identity</div>${DEV_NAMES.map((n) => `<button type="button" data-as="${n}" class="${n === name ? "on" : ""}">${n}${n === "Aidan" ? "<em>admin</em>" : ""}</button>`).join("")}
    <button type="button" data-as="out">Signed out</button></div>`;
  const menu = slot.querySelector(".ch-menu");
  slot.querySelector(":scope > button").addEventListener("click", (e) => { e.stopPropagation(); menu.hidden = !menu.hidden; });
  document.addEventListener("click", (e) => { if (!slot.contains(e.target)) menu.hidden = true; });
  slot.querySelectorAll("[data-as]").forEach((b) => b.addEventListener("click", () => {
    const u = new URL(location.href);
    u.searchParams.set("as", b.dataset.as);
    location.href = u.toString();
  }));
}

// ------------------------------------------------------------------ Cmd+K palette
let PK = null, PK_RULE = "";  // the open rule's key ranks first in results
const KIND_IC = { rule: ICON.rule, section: ICON.section, org: ICON.org, ask: ICON.ask };
function openPalette(q = "") {
  if (!PK) PK = buildPalette();
  PK.el.hidden = false;
  PK.input.value = q;
  PK.input.focus();
  PK.run(q);
}
function buildPalette() {
  const el = document.createElement("div");
  el.className = "pk";
  el.hidden = true;
  el.innerHTML = `<div class="pk-back"></div><div class="pk-box" role="dialog" aria-label="Jump to">
    <label class="pk-in">${ICON.search}<input placeholder="Docket ID, organization, § section, or words from an ask" autocomplete="off" spellcheck="false"></label>
    <div class="pk-list"></div><div class="pk-foot"><span><kbd>↑</kbd> <kbd>↓</kbd> move</span><span><kbd>↵</kbd> open</span><span><kbd>esc</kbd> close</span></div></div>`;
  document.body.appendChild(el);
  const input = el.querySelector("input"), list = el.querySelector(".pk-list");
  let rows = [], sel = 0, seq = 0, timer;
  const close = () => { el.hidden = true; };
  el.querySelector(".pk-back").addEventListener("click", close);
  const mark = (label, q) => {
    let s = esc(label);
    for (const t of q.toLowerCase().split(/\s+/).filter((x) => x.length > 1).slice(0, 4)) {
      s = s.replace(new RegExp(`(${t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")})`, "ig"), "<mark>$1</mark>");
    }
    return s;
  };
  const paint = (groups, q) => {
    rows = [];
    let h = "";
    for (const g of groups) {
      h += `<div class="pk-g">${esc(g.label)}${g.total > g.items.length ? `<em>${fmt(g.items.length)} of ${fmt(g.total)}</em>` : ""}</div>`;
      for (const it of g.items) {
        const ic = it.verdict ? `<span class="pk-dot" style="background:${(OUTCOME[it.verdict] || {}).color || "#6f7a90"}"></span>` : KIND_IC[g.kind] || "";
        h += `<a class="pk-row" href="${esc(it.href)}" data-i="${rows.length}"><span class="pk-ic">${ic}</span><span class="pk-l">${mark(it.label, q)}</span><span class="pk-h">${esc(it.hint || "")}</span></a>`;
        rows.push(it);
      }
    }
    list.innerHTML = h || `<div class="pk-empty">Nothing matches “${esc(q)}”. Try a docket ID like EPA-HQ-OW-2022-0801, an org like AWWA, or § 141.84.</div>`;
    sel = 0;
    hi();
  };
  const hi = () => list.querySelectorAll(".pk-row").forEach((r, i) => { r.classList.toggle("on", i === sel); if (i === sel) r.scrollIntoView({ block: "nearest" }); });
  const run = (q) => {
    clearTimeout(timer);
    const mine = ++seq;
    if (!q.trim()) {
      api("/api/chrome").then((d) => {
        if (mine !== seq) return;
        const groups = [{ kind: "rule", label: "Rules", total: d.rules.length, items: d.rules.map((r) => ({ label: r.title, hint: `${r.key} · ${fmt(r.asks)} asks`, href: `/rules/${r.key}` })) }];
        if (d.views?.length) groups.push({ kind: "view", label: "Saved views", total: d.views.length, items: d.views.map((v) => ({ label: v.name, hint: v.key, href: v.href })) });
        paint(groups, "");
      }).catch(() => paint([], ""));
      return;
    }
    timer = setTimeout(() => api(`/api/jump?q=${encodeURIComponent(q)}${PK_RULE ? `&rule=${encodeURIComponent(PK_RULE)}` : ""}`).then((r) => { if (mine === seq) paint(r.groups, q); }).catch(() => {}), 90);
  };
  input.addEventListener("input", () => run(input.value));
  input.addEventListener("keydown", (e) => {
    if (e.key === "Escape") close();
    else if (e.key === "ArrowDown") { e.preventDefault(); sel = Math.min(rows.length - 1, sel + 1); hi(); }
    else if (e.key === "ArrowUp") { e.preventDefault(); sel = Math.max(0, sel - 1); hi(); }
    else if (e.key === "Enter" && rows[sel]) location.href = rows[sel].href;
  });
  list.addEventListener("mousemove", (e) => { const r = e.target.closest(".pk-row"); if (r && +r.dataset.i !== sel) { sel = +r.dataset.i; hi(); } });
  document.addEventListener("keydown", (e) => { if (e.key === "Escape" && !el.hidden) close(); });
  return { el, input, run };
}

// ------------------------------------------------------------------ Iris, a right rail scoped to the open object
export function irisPanel(el, { scope = "", docket = null, ruleKey = "", context = "", suggestions = [] } = {}) {
  el.classList.add("iris", "closed");
  el.innerHTML = `<button type="button" class="iris-open" title="Ask Iris about this">${ICON.iris}<span>Iris</span></button>
    <div class="iris-head">${ICON.iris}<b>Iris</b><span class="muted">${esc(scope)}</span><button type="button" class="iris-x" aria-label="Close Iris">${ICON.x}</button></div>
    <div class="iris-log"></div><form><input class="inp" placeholder="Ask about this ${docket ? "" : "page"}" autocomplete="off"><button class="b" type="submit">Ask</button></form>`;
  const log = el.querySelector(".iris-log"), form = el.querySelector("form"), input = form.querySelector("input");
  input.placeholder = `Ask about ${scope || "this page"}`;
  const history = [];
  const intro = () => {
    const on = config()?.agent;
    log.innerHTML = (on ? `<div class="iris-note">Answers cite asks from the record. Scoped to ${esc(scope)}.</div>`
      : `<div class="iris-note">Iris is off on this server, because no model key is set. Questions will run once it is on.</div>`)
      + (suggestions.length ? `<div class="iris-sugg">${suggestions.map((s) => `<button type="button">${esc(s)}</button>`).join("")}</div>` : "");
    log.querySelectorAll(".iris-sugg button").forEach((b) => b.addEventListener("click", () => { input.value = b.textContent; form.requestSubmit(); }));
  };
  el.querySelector(".iris-open").addEventListener("click", () => { el.classList.remove("closed"); if (!log.innerHTML) intro(); input.focus(); });
  el.querySelector(".iris-x").addEventListener("click", () => el.classList.add("closed"));
  if (new URLSearchParams(location.search).get("iris") === "1") el.querySelector(".iris-open").click();  // ?iris=1 opens it (links, screenshots)
  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const q = input.value.trim();
    if (!q) return;
    input.value = "";
    log.querySelector(".iris-sugg")?.remove();
    log.insertAdjacentHTML("beforeend", `<div class="iris-q">${esc(q)}</div>`);
    const a = document.createElement("div");
    a.className = "iris-a";
    a.textContent = "…";
    log.appendChild(a);
    if (!config()?.agent) { a.className = "iris-note"; a.textContent = "Iris is off on this server, so this question was not sent."; return; }
    let text = "";
    try {
      const r = await teamFetch("/api/ask", { json: { question: `${context}\n\n${q}`, docket, history } });
      if (!r.ok) throw new Error((await r.json().catch(() => ({}))).detail?.message || "Iris could not answer.");
      const rd = r.body.getReader(), dec = new TextDecoder();
      let buf = "";
      for (;;) {
        const { value, done } = await rd.read();
        if (done) break;
        buf += dec.decode(value, { stream: true });
        let i;
        while ((i = buf.indexOf("\n\n")) >= 0) {
          const line = buf.slice(0, i); buf = buf.slice(i + 2);
          if (!line.startsWith("data: ")) continue;
          const ev = JSON.parse(line.slice(6));
          if (ev.type === "text") { text += ev.delta; a.innerHTML = esc(text).replace(/\[\[(ask:[0-9A-Za-z.]+:\d+|org:\d+|sec:[0-9.]+)\]\]/g, (_, id) => {
            const m = id.match(/^ask:(.+):(\d+)$/);
            return m && ruleKey ? `<a class="cite" href="/ask/${ruleKey}-${m[1]}-${m[2]}">${esc(ruleKey)} ${esc(m[1])}</a>` : `<span class="cite">${esc(id)}</span>`;
          }); }
          if (ev.type === "error") throw new Error(ev.message || "Iris could not answer.");
        }
      }
      history.push({ role: "user", content: q }, { role: "assistant", content: text });
    } catch (err) { a.className = "iris-note"; a.textContent = err.message; }
    log.scrollTop = log.scrollHeight;
  });
}

export { devUser };
