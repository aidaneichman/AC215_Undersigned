// The rule grid, /rules/<KEY>: one row per ask. Group, filter, save the view, or open the same filter on the Oversight map.
import { mountChrome, api, esc, fmt, date, chip, toast, irisPanel, ICON, OUTCOME, OUTCOME_ORDER, TYPES, outcomeBar, demo, textTag } from "./chrome.js";
import { docketCredit } from "./credit.js";
import "./page-grid.css";

const KEY = decodeURIComponent(location.pathname.split("/")[2] || "");
const qs0 = new URLSearchParams(location.search);
const ui = mountChrome({ active: qs0.get("view") ? `view:${qs0.get("view")}` : `rule:${KEY.toUpperCase()}`, crumbs: [{ label: KEY }], rule: { key: KEY } });

const F = { q: qs0.get("q") || "", outcome: qs0.get("outcome") || "", type: qs0.get("type") || "", sec: qs0.get("sec") || "", changed: qs0.get("changed") || "",
  group: qs0.get("group") || "", sort: qs0.get("sort") || "" };
const ROW_H = 36, HEAD_H = 40, LK_HEAD = 34, LK_ROW = 26;
const VIA_TITLE = { direct: "Named in EPA's response to this ask", cited: "Cited in the comment letter", model: "Linked by our section linker",
  topic: "From EPA's response topic, not the ask itself" };
let G = null, items = [], offs = [], collapsed = new Set(), openAll = false, view = null;

// cut a long heading at a word, so it never ends mid-word ("... steps to small, medium …")
const wordCut = (t, n = 56) => (t.length <= n ? t : t.slice(0, n).replace(/[\s,;:]+\S*$/, "") + " …");
const GROUPS = {
  section: { label: "Section", key: (r) => r.sec || "", name: (k) => (k ? `§ ${k}` : "No section linked"), sub: (k) => (k ? wordCut(G.secTitle[k] || "") : "EPA's response topic did not cite a section") },
  type: { label: "Backer type", key: (r) => r.btype, name: (k) => TYPES[k] || k, sub: () => "" },
  outcome: { label: "Outcome", key: (r) => r.verdict, name: (k) => OUTCOME[k]?.label || k, sub: () => "" },
};
const TYPE_ORDER = ["utility", "trade", "state", "local", "advocacy", "industry", "federal", "academic", "labor", "other", "individual", "none"];
const secSort = (a, b) => {
  if (!a) return 1; if (!b) return -1;
  const x = a.split(".").map(Number), y = b.split(".").map(Number);
  for (let i = 0; i < Math.max(x.length, y.length); i++) if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) - (y[i] || 0);
  return 0;
};

function qsNow() {
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries(F)) if (v) p.set(k, v);
  return p.toString();
}
function syncURL() {
  const p = new URLSearchParams(qsNow());
  if (view && qsNow() === view.qs) p.set("view", view.id);
  history.replaceState(null, "", `${location.pathname}${p.toString() ? "?" + p : ""}`);
  if (view && qsNow() !== view.qs) { view = null; ui.setActive(`rule:${G.rule.key}`); crumbs(); }
}
function crumbs() {
  ui.setCrumbs(view ? [{ label: G.rule.key, href: `/rules/${G.rule.key}` }, { label: view.name }] : [{ label: `${G.rule.key} · ${G.rule.title}` }]);
}

function filtered() {
  const q = F.q.trim().toLowerCase().split(/\s+/).filter(Boolean);
  let rows = G.rows.filter((r) =>
    (!F.outcome || r.verdict === F.outcome) && (!F.type || r.btype === F.type) && (!F.sec || (F.sec === "none" ? !r.sec : r.sec === F.sec))
    && (!F.changed || ({ 1: "changed", 2: "edited", 0: "none" })[F.changed] === r.tstate)
    && (!q.length || q.every((t) => r._t.includes(t))));
  if (F.sort === "backers") rows = rows.slice().sort((a, b) => b.backers - a.backers);
  else if (F.sort === "campaign") rows = rows.slice().sort((a, b) => (b.campaign || 0) - (a.campaign || 0));
  else if (F.sort === "verified") rows = rows.slice().sort((a, b) => b.verified - a.verified);
  else rows = rows.slice().sort((a, b) => secSort(a.sec, b.sec));  // default and "section": rule order, asks with no section last
  return rows;
}

function build() {
  const rows = filtered();
  items = [];
  const g = GROUPS[F.group];
  if (!g) items = rows.map((r) => ({ r }));
  else {
    const by = new Map();
    for (const r of rows) { const k = g.key(r); if (!by.has(k)) by.set(k, []); by.get(k).push(r); }
    let keys = [...by.keys()];
    if (F.group === "section") keys.sort(secSort);
    else if (F.group === "type") keys.sort((a, b) => TYPE_ORDER.indexOf(a) - TYPE_ORDER.indexOf(b));
    else keys.sort((a, b) => OUTCOME_ORDER.indexOf(a) - OUTCOME_ORDER.indexOf(b));
    for (const k of keys) {
      const rs = by.get(k);
      const counts = {}, types = {};
      rs.forEach((r) => { counts[r.verdict] = (counts[r.verdict] || 0) + 1; if (r.btype !== "none" && r.btype !== "individual") types[r.btype] = (types[r.btype] || 0) + 1; });
      const open = keys.length === 1 || (openAll ? !collapsed.has(k) : collapsed.has(k));
      const topType = Object.entries(types).sort((a, b) => b[1] - a[1])[0];
      items.push({ h: k, open, name: g.name(k), sub: g.sub(k), n: rs.length, changed: rs.filter((r) => r.changed).length, counts,
        backers: rs.reduce((s, r) => s + r.backers, 0), topType: F.group === "type" ? null : topType && topType[0],
        camp: rs.filter((r) => r.campaign).length, verified: rs.reduce((s, r) => s + r.verified, 0) });
      const lk = F.group === "section" && k && G.linked.sections[k];
      if (open && lk) items.push({ lk, sec: k });
      if (open) rs.forEach((r) => items.push({ r }));
    }
  }
  offs = [0];
  for (const it of items) offs.push(offs[offs.length - 1] + (it.h !== undefined ? HEAD_H : it.lk ? LK_HEAD + LK_ROW * it.lk.items.length + 10 : ROW_H));
  const body = ui.main.querySelector(".gr-body");
  body.style.height = `${offs[offs.length - 1]}px`;
  ui.main.querySelector(".gr-count").innerHTML = `<b class="num">${fmt(rows.length)}</b> of ${fmt(G.rows.length)} asks${rows.length ? ` · <b class="num">${fmt(rows.filter((r) => r.changed).length)}</b> changed the text` : ""}`;
  ui.main.querySelector(".gr-empty").hidden = rows.length > 0;
  paintControls();
  paint(true);
}

let lastRange = "";
function paint(force = false) {
  const body = ui.main.querySelector(".gr-body");
  if (!body || !G) return;
  const top = body.getBoundingClientRect().top;
  const y0 = Math.max(0, -top - 400), y1 = -top + innerHeight + 400;
  let i = 0, lo = 0, hi = items.length;
  while (lo < hi) { const m = (lo + hi) >> 1; if (offs[m + 1] < y0) lo = m + 1; else hi = m; }
  i = lo;
  let j = i;
  while (j < items.length && offs[j] < y1) j++;
  const key = `${i}:${j}`;
  if (!force && key === lastRange) return;
  lastRange = key;
  let h = "";
  for (let k = i; k < j; k++) {
    const it = items[k];
    if (it.lk) {
      const L = it.lk;
      h += `<div class="glk" style="top:${offs[k]}px;height:${offs[k + 1] - offs[k]}px">
        <div class="glk-h"><b class="num">${fmt(L.n)}</b> comment passages our section linker tied to § ${esc(it.sec)}<span class="muted"> · ${fmt(L.sure)} with a clear margin · highest scores</span></div>
        ${L.items.map((x) => `<a class="glk-r" href="/ask/${esc(x.ask)}"><span class="glk-o" title="${esc(x.org || "")}">${esc(x.org || "Unknown")}</span><span class="glk-t" title="${esc(x.text)}">${esc(x.text)}</span><span class="glk-s num">${x.score.toFixed(2)}</span><span class="glk-a mono">${esc(x.ask)}</span></a>`).join("")}</div>`;
    } else if (it.h !== undefined) {
      const c = !it.open;
      const sec = F.group === "section";
      const lead = sec ? (it.h ? `§ ${esc(it.h)}` : "") : "";
      const title = sec ? (it.h ? it.sub : it.name) : it.name;
      const dim0 = (n, t = fmt(n)) => (n ? t : `<span class="dim">0</span>`);
      h += `<div class="gh${c ? " shut" : ""}" style="top:${offs[k]}px" data-g="${esc(it.h)}">
        <span class="c-sec gn"><svg class="car" width="10" height="10" viewBox="0 0 10 10"><path d="M3 2l4 3-4 3" fill="none" stroke="currentColor" stroke-width="1.5"/></svg>${lead}</span>
        <span class="c-ask"><span class="gt" title="${esc(sec && it.h ? G.secTitle[it.h] || title : title)}">${esc(title)}</span><span class="gs num">${fmt(it.n)} ask${it.n === 1 ? "" : "s"}${!sec && it.sub ? ` · ${esc(it.sub)}` : ""}${sec && !it.h ? ` · ${esc(it.sub)}` : ""}</span></span>
        <span class="c-num num" title="Backer links summed over these asks. An organization backing two asks counts twice.">${dim0(it.backers)}</span>
        <span class="c-type" title="${it.topType ? "Most common backer type in this group" : ""}">${it.topType ? `<span class="gs">${esc(TYPES[it.topType] || it.topType)}</span>` : ""}</span>
        ${G.has_campaigns ? `<span class="c-num num" title="Asks in this group backed by a form-letter campaign">${it.camp ? `${fmt(it.camp)} ask${it.camp === 1 ? "" : "s"}` : `<span class="dim">no</span>`}</span>` : ""}
        <span class="c-resp" title="Asks in this group whose rule text changed">${it.changed ? `<span class="tchg">${fmt(it.changed)} changed</span>` : `<span class="dim">None changed</span>`}</span>
        <span class="c-out gb">${outcomeBar(it.counts)}</span>
        <span class="c-num num">${dim0(it.verified)}</span></div>`;
    } else {
      const r = it.r;
      h += `<a class="gr" style="top:${offs[k]}px" href="/ask/${esc(r.id)}">
        <span class="c-sec mono${r.sec_via === "topic" ? " via" : r.sec_via === "model" ? " via-model" : ""}" title="${r.sec ? VIA_TITLE[r.sec_via] : "No section linked"}">${r.sec ? `§ ${esc(r.sec)}` : `<span class="dim">No section</span>`}</span>
        <span class="c-ask" title="${esc(r.text)}">${esc(r.text)}</span>
        <span class="c-num num">${r.backers ? fmt(r.backers) : `<span class="dim">0</span>`}</span>
        <span class="c-type">${r.btype === "none" ? `<span class="dim">None</span>` : esc(TYPES[r.btype] || r.btype)}</span>
        ${G.has_campaigns ? `<span class="c-num num">${r.campaign ? fmt(r.campaign) : `<span class="dim">no</span>`}</span>` : ""}
        <span class="c-resp">${textTag(r.tstate, true) || `<span class="dim">No change</span>`}</span>
        <span class="c-out">${chip(r.verdict)}</span>
        <span class="c-num num">${r.verified ? `${fmt(r.verified)}${r.vdemo ? " " + demo : ""}` : `<span class="dim">0</span>`}</span></a>`;
    }
  }
  body.innerHTML = h;
}

function paintControls() {
  const c = ui.main.querySelector(".gr-ctl");
  c.querySelectorAll("select").forEach((s) => { s.value = F[s.name] || ""; s.classList.toggle("set", !!F[s.name]); });
  c.querySelector(".gr-clear").hidden = !(F.q || F.outcome || F.type || F.sec || F.changed);
  const ex = c.querySelector(".gr-exp");
  ex.hidden = !F.group;
  ex.textContent = openAll ? "Collapse all" : "Expand all";
  ui.main.querySelectorAll(".gr-head [data-sort]").forEach((h) => h.classList.toggle("on", F.sort === h.dataset.sort));
  ui.main.querySelectorAll(".lg-k").forEach((k) => k.classList.toggle("off", !!F.outcome && F.outcome !== k.dataset.v));
}

function mapURL() {
  const p = new URLSearchParams();
  if (F.outcome) p.set("v", F.outcome);
  if (F.type && F.type !== "none") p.set("who", F.type);
  if (F.changed === "1") p.set("changed", "1");
  if (F.sec && F.sec !== "none") p.set("n", `sec:${F.sec}`);
  return `/rule/${G.rule.key}${p.toString() ? "?" + p : ""}`;
}

function defaultName() {
  const bits = [];
  if (F.type) bits.push(`${TYPES[F.type] || F.type} asks`);
  else bits.push("Asks");
  if (F.outcome) bits.push(OUTCOME[F.outcome].label.toLowerCase());
  if (F.sec) bits.push(F.sec === "none" ? "with no section" : `on § ${F.sec}`);
  if (F.changed === "1") bits.push("that changed text");
  if (F.changed === "2") bits.push("edited, not as asked");
  if (F.q) bits.push(`matching “${F.q}”`);
  let s = bits.join(", ").replace("Asks, ", "Asks ");
  s += `, ${G.rule.key}`;
  if (F.group) s += ` by ${GROUPS[F.group].label.toLowerCase()}`;
  return s;
}

function legendVia() {
  const n = G.rows.filter((r) => r.sec_via === "model").length;
  return `<span class="lg-model">§ in blue</span>: section picked by our section linker, ${fmt(n)} asks`;
}

function render() {
  const r = G.rule;
  const v = r.verdicts || {};
  document.title = `${r.key} asks · Undersigned`;
  ui.setRule({ key: r.key, docket: r.docket });
  const secOpts = G.sections.filter((s) => G.secCount[s.num]).map((s) => `<option value="${esc(s.num)}">§ ${esc(s.num)} ${esc(s.title)} (${fmt(G.secCount[s.num])})</option>`).join("");
  const types = TYPE_ORDER.filter((t) => G.typeCount[t]);
  ui.main.innerHTML = `<div class="gp"><div class="gp-wrap">
    <header class="gp-head">
      <div class="gp-t"><h1>${esc(r.title)}</h1>
        <div class="gp-meta"><span>${esc(r.agency || "EPA")}</span><i>·</i><a class="mono" href="https://www.regulations.gov/docket/${esc(r.docket)}" target="_blank" rel="noopener">${esc(r.docket)}</a>
          <i>·</i><span>Proposed ${date(r.proposed_on)}</span><i>·</i><span>Comments closed ${date(r.comments_close)}</span><i>·</i>
          ${r.fr_url ? `<a href="${esc(r.fr_url)}" target="_blank" rel="noopener">Final ${date(r.final_on)} ${ICON.ext}</a>` : `<span>Final ${date(r.final_on)}</span>`}</div></div>
      <div class="gp-acts"><div class="seg" role="group" aria-label="View"><button type="button" class="on">List</button><a href="#" class="gp-map" title="Open the Oversight graph with the outcome, backer type and section filters">Map</a></div>
        <button type="button" class="b gp-watch" data-act="watch">${ICON.eye}Watch</button>
        <button type="button" class="b" data-act="save">${ICON.view}Save view</button></div>
    </header>
    <div class="gp-out">
      <div class="gp-sum"><b class="num">${fmt(G.changed)}</b> of <b class="num">${fmt(G.rows.length)}</b> asks changed the rule text</div>
      <div class="gp-bar">${outcomeBar(v)}</div>
      <div class="gp-lg">${OUTCOME_ORDER.filter((k) => v[k]).map((k) => `<button type="button" class="lg-k" data-v="${k}"><i style="background:${OUTCOME[k].color}"></i>${OUTCOME[k].label}<em class="num">${fmt(v[k])}</em></button>`).join("")}</div>
    </div>
    <div class="savebox" hidden><input class="inp" maxlength="80"><button type="button" class="b" data-act="save-cancel">Cancel</button><button type="button" class="b primary" data-act="save-go">Save to sidebar</button></div>
    <div class="gr-ctl">
      <label class="gr-q">${ICON.search}<input class="inp" name="q" placeholder="Filter asks, backers, topics" value="${esc(F.q)}" autocomplete="off"></label>
      <select class="sel" name="outcome"><option value="">Any outcome</option>${OUTCOME_ORDER.map((k) => `<option value="${k}">${OUTCOME[k].label}</option>`).join("")}</select>
      <select class="sel" name="type"><option value="">Any backer type</option>${types.map((t) => `<option value="${t}">${esc(TYPES[t])} (${fmt(G.typeCount[t])})</option>`).join("")}</select>
      <select class="sel gr-sec" name="sec"><option value="">Any section</option>${secOpts}<option value="none">No section linked (${fmt(G.secCount[""] || 0)})</option></select>
      <select class="sel" name="changed"><option value="">Any response</option><option value="1">Text changed</option><option value="2">Edited, not as asked</option><option value="0">No text change</option></select>
      <button type="button" class="b gr-clear" hidden>Clear</button>
      <span class="gr-sp"></span>
      <button type="button" class="b gr-exp" hidden>Expand all</button>
      <select class="sel" name="group"><option value="">No grouping</option><option value="section">Group by section</option><option value="type">Group by backer type</option><option value="outcome">Group by outcome</option></select>
    </div>
    <div class="gr-tab ${G.has_campaigns ? "camp" : ""}">
      <div class="gr-head"><span data-sort="section">Section</span><span>Ask</span><span class="r" data-sort="backers">Backers</span><span>Backer type</span>${G.has_campaigns ? `<span class="r" data-sort="campaign" title="Size of the largest form-letter group among this ask's backing letters">Campaign</span>` : ""}<span class="h-resp">Response</span><span>Outcome</span><span class="r" data-sort="verified">Verified</span></div>
      <div class="gr-body"></div>
      <div class="gr-empty" hidden>No asks match these filters. <button type="button" class="lnk gr-clear2">Clear filters</button></div>
    </div>
    <div class="gr-foot"><span class="gr-count muted"></span>${G.linked.model ? `<span class="muted">${legendVia()}</span>` : ""}${G.has_backers ? "" : `<span class="muted">Backers are not recorded for ${esc(r.key)}: EPA's response document for it does not name commenters per ask.</span>`}</div>
    ${docketCredit(r, "muted")}
  </div><aside class="gp-iris"></aside></div>`;

  irisPanel(ui.main.querySelector(".gp-iris"), {
    scope: `${r.key} asks`, docket: r.docket, ruleKey: r.key,
    context: `The user is looking at a grid of every ask on ${r.title} (${r.key}). Answer about this rule and cite asks by id.`,
    suggestions: [`Which sections of ${r.key} moved the most?`, "Which backer types got the most asks adopted?", "What did utilities ask for that EPA rejected?"],
  });

  const ctl = ui.main.querySelector(".gr-ctl");
  let t;
  ctl.querySelector('input[name="q"]').addEventListener("input", (e) => { clearTimeout(t); t = setTimeout(() => { F.q = e.target.value; syncURL(); build(); }, 80); });
  ctl.querySelectorAll("select").forEach((s) => s.addEventListener("change", () => { F[s.name] = s.value; collapsed.clear(); syncURL(); build(); }));
  const clear = () => { Object.assign(F, { q: "", outcome: "", type: "", sec: "", changed: "" }); ctl.querySelector('input[name="q"]').value = ""; syncURL(); build(); };
  ctl.querySelector(".gr-clear").addEventListener("click", clear);
  ctl.querySelector(".gr-exp").addEventListener("click", () => { openAll = !openAll; collapsed.clear(); build(); });
  ui.main.querySelector(".gr-clear2").addEventListener("click", clear);
  ui.main.querySelectorAll(".lg-k").forEach((k) => k.addEventListener("click", () => { F.outcome = F.outcome === k.dataset.v ? "" : k.dataset.v; syncURL(); build(); }));
  ui.main.querySelectorAll(".gr-head [data-sort]").forEach((h) => h.addEventListener("click", () => { F.sort = F.sort === h.dataset.sort ? "" : h.dataset.sort; syncURL(); build(); }));
  ui.main.querySelector(".gr-body").addEventListener("click", (e) => {
    const gh = e.target.closest(".gh");
    if (!gh) return;
    const k = gh.dataset.g;
    collapsed.has(k) ? collapsed.delete(k) : collapsed.add(k);
    build();
  });
  ui.main.querySelector(".gp-map").addEventListener("click", (e) => { e.preventDefault(); location.href = mapURL(); });
  const box = ui.main.querySelector(".savebox"), name = box.querySelector("input");
  ui.main.querySelector('[data-act="save"]').addEventListener("click", async () => {
    const d = await ui.data;
    if (!d.me) { toast("Sign in to save views. Filters stay in the URL, so you can share this one."); return; }
    box.hidden = !box.hidden;
    if (!box.hidden) { name.value = defaultName(); name.focus(); name.select(); }
  });
  const wbtn = ui.main.querySelector('[data-act="watch"]');
  const paintWatch = (d) => {
    const on = (d.watched || []).some((w) => w.docket === G.rule.docket);
    wbtn.classList.toggle("on", on);
    wbtn.innerHTML = `${ICON.eye}${on ? "Watching" : "Watch"}`;
    return on;
  };
  ui.data.then(paintWatch);
  wbtn.addEventListener("click", async () => {
    const d = await ui.data;
    if (!d.me) { toast("Sign in to watch a rule."); return; }
    const cur = await ui.refresh();
    try {
      if ((cur.watched || []).some((w) => w.docket === G.rule.docket)) await api(`/api/watch/${encodeURIComponent(`user:${d.me.id}:rule:${G.rule.docket.toLowerCase()}`)}`, { method: "DELETE" });
      else await api("/api/watch", { json: { kind: "rule", key: G.rule.key } });
      const on = paintWatch(await ui.refresh());
      toast(on ? `Watching ${G.rule.key}. It is in your sidebar and inbox.` : `Stopped watching ${G.rule.key}`);
    } catch (e) { toast(e.detail || "Could not change that"); }
  });
  ui.main.querySelector('[data-act="save-cancel"]').addEventListener("click", () => { box.hidden = true; });
  const save = async () => {
    try {
      const r2 = await api("/api/views", { json: { name: name.value, key: G.rule.key, qs: qsNow() } });
      view = { id: r2.id, name: name.value.trim(), qs: qsNow() };
      box.hidden = true;
      await ui.refresh();
      ui.setActive(`view:${view.id}`);
      syncURL(); crumbs();
      toast("Saved to the sidebar");
    } catch (e) { toast(e.detail || "Could not save the view"); }
  };
  ui.main.querySelector('[data-act="save-go"]').addEventListener("click", save);
  name.addEventListener("keydown", (e) => { if (e.key === "Enter") save(); if (e.key === "Escape") box.hidden = true; });
  crumbs();
  build();
}

addEventListener("scroll", () => requestAnimationFrame(() => paint()), { passive: true });
addEventListener("resize", () => paint(true));

Promise.all([api(`/api/grid/${encodeURIComponent(KEY)}`), ui.data]).then(([g, d]) => {
  G = g;
  G.secTitle = Object.fromEntries(g.sections.map((s) => [s.num, s.title]));
  G.secCount = {}; G.typeCount = {};
  for (const r of g.rows) {
    r._t = `${r.text} ${(r.top || []).join(" ")} ${r.topic || ""} ${r.sec ? "§ " + r.sec : ""} ${r.id}`.toLowerCase();
    G.secCount[r.sec || ""] = (G.secCount[r.sec || ""] || 0) + 1;
    G.typeCount[r.btype] = (G.typeCount[r.btype] || 0) + 1;
  }
  const vid = qs0.get("view");
  const v = vid && (d.views || []).find((x) => x.id === vid);
  if (v) view = { id: v.id, name: v.name, qs: qsNow() };
  render();
}).catch((e) => {
  if (!e.status) console.error(e);
  ui.main.innerHTML = `<div class="gp-miss"><h1>${esc(e.status === 404 ? `No record for ${KEY}` : "Could not load this rule")}</h1><p class="muted">Rules with a full record are listed in the sidebar.</p></div>`;
});
