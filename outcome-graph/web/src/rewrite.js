// The Rewrite: the regulation's own text, morphing from proposal to final rule.
// Everything on the page comes from rewrite-data.json (built from rule_diff.parquet and the outcome graph).
import "./pages.css";
import "./account.css";
import "./rewrite.css";
import { initAuth, accountWidget } from "./auth.js";
import { esc, fmt, siteHeader, initShared, VERDICT } from "./shared.js";
import DATA from "./rewrite-data.json";

const $ = (s, el = document) => el.querySelector(s);
const Q = new URLSearchParams(location.search);
const STATIC = Q.has("static") || matchMedia("(prefers-reduced-motion: reduce)").matches;
const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
const ease = (x) => x * x * (3 - 2 * x);
const STAKE = { state: "State", local: "Local", utility: "Utility", trade: "Trade group", industry: "Industry", advocacy: "Advocacy", academic: "Academic", federal: "Federal", individual: "Individual", campaign: "Campaign", other: "Other" };
const OPS = [["modified", "reworded", "var(--mod)"], ["added", "new", "var(--add)"], ["removed", "cut", "var(--del)"], ["unchanged", "same", "rgba(255,255,255,.14)"]];

const ruleKey = Object.keys(DATA.rules).find((k) => k.toLowerCase() === (Q.get("rule") || "").toLowerCase()) || "LCRI";
const R = DATA.rules[ruleKey];
const P = R.paras, S = R.secs;
const secOf = new Int16Array(P.length);
S.forEach((s, si) => { for (let i = s.p0; i < s.p0 + s.n; i++) secOf[i] = si; });

const st = { t: 0, sel: -1, view: 0, playing: false, hover: -1 };

// ------------------------------------------------------------------ shell
function shell() {
  const T = R.tot;
  $("#main").innerHTML = `
  <div class="rw-top">
    <div class="rw-head">
      <div class="rw-kick"><a href="/rule/${ruleKey}/overview" style="color:inherit">${ruleKey}</a> / Changes<span class="rw-rules">${Object.keys(DATA.rules).map((k) => `<a href="?rule=${k}" class="${k === ruleKey ? "on" : ""}">${k}</a>`).join("")}</span><em>Drag the slider to watch the proposal become the final rule.</em></div>
      <h1><b id="n-sec">${T.sections_changed}</b> sections changed, <b id="n-w">${fmt(T.add + T.del)}</b> words rewritten.</h1>
    </div>
    <div class="rw-scrub">
      <button type="button" class="rw-play" id="play" aria-label="Play the rewrite"><svg viewBox="0 0 16 16" width="14" height="14"><path d="M4 2.5v11l9-5.5z" fill="currentColor"/></svg></button>
      <button type="button" class="rw-end l" data-t="0"><b>Proposed</b><span>${esc(R.proposed || "")}</span></button>
      <div class="rw-track"><i class="rw-fill" id="fill"></i><i class="rw-mid"></i><input type="range" id="t" min="0" max="1000" value="0" aria-label="Proposal to final rule" /><i class="rw-knob" id="knob"></i></div>
      <button type="button" class="rw-end r" data-t="1"><b>Final</b><span>${esc(R.final || "")}</span></button>
    </div>
  </div>
  <div class="rw-body">
    <aside class="rw-map" id="map" title="Every paragraph of the rule. Click to jump."><canvas id="mm"></canvas><div class="rw-tip" id="tip" hidden></div></aside>
    <section class="rw-doc" id="doc" tabindex="0"><div class="rw-sheet" id="sheet"></div></section>
    <aside class="rw-side" id="side"></aside>
  </div>`;
}

// ------------------------------------------------------------------ the document
function paraHtml(p, i) {
  const body = p.o === "m"
    ? p.k.map(([k, t]) => (k === 0 ? esc(t) + " " : `<span class="${k === 1 ? "a" : "r"}">${esc(t)} </span>`)).join("")
    : esc(p.k[0][1]);
  return `<p class="p o-${p.o} d${p.d}${p.a ? " lk" : ""}" data-i="${i}">${body}</p>`;
}
function docHtml() {
  return S.map((s, si) => {
    let h = `<header class="sh" data-s="${si}"><span>§ ${esc(s.id)}</span><h2>${esc(s.title || "Untitled section")}</h2><em>${s.add ? `<b class="ca">+${fmt(s.add)}</b>` : ""}${s.del ? `<b class="cr">−${fmt(s.del)}</b>` : ""}</em></header>`;
    for (let i = s.p0; i < s.p0 + s.n; i++) h += paraHtml(P[i], i);
    return `<section class="sec" id="s-${s.id}">${h}</section>`;
  }).join("");
}

// morph variables for a given t: cuts strike, fade, then close up; additions open, then settle
function vars(t) {
  return {
    "--ds": (1 - ease(clamp((t - 0.45) / 0.55))).toFixed(3),
    "--do": (1 - 0.72 * clamp(t / 0.6)).toFixed(3),
    "--dk": clamp(t / 0.15).toFixed(3),
    "--as": ease(clamp(t / 0.55)).toFixed(3),
    "--ao": clamp((t - 0.05) / 0.5).toFixed(3),
    "--ag": (1 - 0.55 * clamp((t - 0.7) / 0.3)).toFixed(3),
  };
}
const setVars = (el, t) => { const v = vars(t); for (const k in v) el.style.setProperty(k, v[k]); };
const clearVars = (el) => { for (const k of ["--ds", "--do", "--dk", "--as", "--ao", "--ag"]) el.style.removeProperty(k); };

let doc, sheet, els = [], visible = new Set(), dirty = new Set(), io;

function anchor() {  // the first paragraph on screen and where it sits, so reflow does not move the reader
  const top = doc.getBoundingClientRect().top;
  if (st.sel >= 0) { const r = els[st.sel].getBoundingClientRect(); if (r.bottom > top && r.top < top + doc.clientHeight) return [els[st.sel], r.top]; }
  for (const i of [...visible].sort((a, b) => a - b)) {
    const r = els[i].getBoundingClientRect();
    if (r.bottom > top + 40 && r.height > 2) return [els[i], r.top];
  }
  return null;
}
function settle() {  // apply t to the whole document once
  const a = anchor();
  setVars(sheet, st.t);
  dirty.forEach((el) => clearVars(el));
  dirty.clear();
  if (a) doc.scrollTop += a[0].getBoundingClientRect().top - a[1];
  sheet.dataset.at = st.t < 0.02 ? "proposed" : st.t > 0.98 ? "final" : "mid";
}
function setT(t, { live = true } = {}) {
  st.t = clamp(t);
  $("#t").value = Math.round(st.t * 1000);
  $("#fill").style.width = st.t * 100 + "%";
  $("#knob").style.left = st.t * 100 + "%";
  document.querySelectorAll(".rw-end").forEach((b) => b.classList.toggle("on", +b.dataset.t === Math.round(st.t) && Math.abs(st.t - b.dataset.t) < 0.02));
  if (live) {
    const a = anchor();
    visible.forEach((i) => { setVars(els[i], st.t); dirty.add(els[i]); });
    if (a) doc.scrollTop += a[0].getBoundingClientRect().top - a[1];
    sheet.dataset.at = "mid";
  } else settle();
  drawMap();
}
let raf = 0;
function play(to = st.t > 0.5 ? 0 : 1, ms = 2600) {
  cancelAnimationFrame(raf);
  if (STATIC) { setT(to, { live: false }); return; }
  const from = st.t, t0 = performance.now();
  st.playing = true; $("#play").classList.add("on");
  const step = (now) => {
    const x = clamp((now - t0) / ms);
    setT(from + (to - from) * (x < 0.5 ? 2 * x * x : 1 - 2 * (1 - x) * (1 - x)));
    if (x < 1) raf = requestAnimationFrame(step);
    else { st.playing = false; $("#play").classList.remove("on"); settle(); }
  };
  raf = requestAnimationFrame(step);
}
// replay one paragraph's change in place
function replay(el) {
  if (STATIC || st.t < 0.98 || st.playing) return;
  const t0 = performance.now();
  const step = (now) => {
    const x = clamp((now - t0) / 1500);
    if (st.playing || st.t < 0.98) { clearVars(el); return; }
    setVars(el, ease(x));
    if (x < 1) requestAnimationFrame(step); else clearVars(el);
  };
  requestAnimationFrame(step);
}

let flyRaf = 0;
function fly(i, { instant = false } = {}) {
  cancelAnimationFrame(flyRaf);
  const target = () => clamp(els[i].getBoundingClientRect().top - doc.getBoundingClientRect().top + doc.scrollTop - Math.min(150, doc.clientHeight * 0.22), 0, doc.scrollHeight - doc.clientHeight);
  if (instant || STATIC) { doc.scrollTop = target(); return; }
  const from = doc.scrollTop, t0 = performance.now(), ms = clamp(Math.abs(target() - from) / 6, 350, 1100);
  const step = (now) => {
    const x = clamp((now - t0) / ms), e = x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2;
    doc.scrollTop = from + (target() - from) * e;
    if (x < 1) flyRaf = requestAnimationFrame(step);
  };
  flyRaf = requestAnimationFrame(step);
}

// ------------------------------------------------------------------ minimap: one cell is about W words, in reading order
const M = { cells: [], rows: 0, cols: 0, cs: 4, gut: 52, first: [], last: [], secRow: [], w: 0, h: 0 };
function layoutMap() {
  const box = $("#map"), cv = $("#mm");
  const w = box.clientWidth, h = box.clientHeight - 20;
  if (w < 40 || h < 80) return;
  const dpr = Math.min(devicePixelRatio || 1, 2);
  M.w = w; M.h = h; M.cs = 4; M.cols = Math.floor((w - M.gut - 6) / M.cs);
  const maxRows = Math.floor((h - 12) / M.cs);
  const kinds = P.map((p) => { const a = []; for (const [k, t] of p.k) { const n = t.split(" ").length; for (let j = 0; j < n; j++) a.push(k); } return a; });
  const build = (W) => {
    const cells = [], first = [], last = [], secRow = [];
    let row = 0, col = 0;
    S.forEach((s, si) => {
      if (col) { row++; col = 0; }
      if (si) row += 1;
      secRow.push(row);
      for (let i = s.p0; i < s.p0 + s.n; i++) {
        const ks = kinds[i], n = Math.max(1, Math.round(ks.length / W));
        first[i] = cells.length;
        for (let c = 0; c < n; c++) {
          const a0 = Math.floor((c * ks.length) / n), a1 = Math.max(a0 + 1, Math.floor(((c + 1) * ks.length) / n));
          let ad = 0, rm = 0;
          for (let j = a0; j < a1; j++) { if (ks[j] === 1) ad++; else if (ks[j] === 2) rm++; }
          cells.push({ i, row, col, a: ad / (a1 - a0), r: rm / (a1 - a0) });
          if (++col >= M.cols) { col = 0; row++; }
        }
        last[i] = cells.length - 1;
      }
    });
    return { cells, first, last, secRow, rows: row + 1 };
  };
  let lo = 2, hi = 200, best = build(200);
  while (hi - lo > 0.25) { const mid = (lo + hi) / 2, b = build(mid); if (b.rows <= maxRows) { best = b; hi = mid; } else lo = mid; }
  Object.assign(M, best);
  M.grid = new Map(M.cells.map((c, j) => [c.row * 1000 + c.col, j]));
  cv.width = w * dpr; cv.height = h * dpr; cv.style.width = w + "px"; cv.style.height = h + "px";
  M.ctx = cv.getContext("2d"); M.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  M.oy = 4;
}
function drawMap() {
  const c = M.ctx; if (!c) return;
  const { cs, gut, oy } = M, t = st.t;
  c.clearRect(0, 0, M.w, M.h);
  const ga = 0.16 + 0.84 * ease(t), ra = 0.16 + 0.84 * (1 - ease(t));
  const sel = st.sel, hov = st.hover, hs = hov >= 0 ? secOf[hov] : -1;
  for (const k of M.cells) {
    const x = gut + k.col * cs, y = oy + k.row * cs;
    c.fillStyle = "rgba(170,179,197,0.13)"; c.fillRect(x, y, cs - 1, cs - 1);
    if (k.a) { c.fillStyle = `rgba(61,220,151,${(Math.min(1, 0.35 + k.a) * ga).toFixed(3)})`; c.fillRect(x, y, cs - 1, cs - 1); }
    if (k.r) { c.fillStyle = `rgba(255,107,107,${(Math.min(1, 0.35 + k.r) * ra).toFixed(3)})`; c.fillRect(x, y, cs - 1, cs - 1); }
  }
  // what is on screen
  if (visibleRange) {
    const [a, b] = visibleRange, y0 = oy + M.cells[M.first[a]].row * cs - 2, y1 = oy + (M.cells[M.last[b]].row + 1) * cs + 1;
    c.fillStyle = "rgba(143,182,255,0.10)"; c.fillRect(gut - 4, y0, M.cols * cs + 7, y1 - y0);
    c.fillStyle = "#8fb6ff"; c.fillRect(gut - 4, y0, 2, y1 - y0);
  }
  const ring = (i, color) => {
    if (i < 0) return;
    c.fillStyle = color;
    for (let j = M.first[i]; j <= M.last[i]; j++) { const k = M.cells[j]; c.fillRect(gut + k.col * cs - 1, oy + k.row * cs - 1, cs + 1, cs + 1); }
  };
  ring(hov, "rgba(255,255,255,0.85)"); ring(sel, "#8fb6ff");
  // section numbers in the gutter
  c.font = '500 9.5px "JetBrains Mono", ui-monospace, monospace'; c.textBaseline = "top"; c.textAlign = "right";
  let lastY = -99;
  const cur = st.view;
  S.forEach((s, si) => {
    const y = oy + M.secRow[si] * cs - 2;
    const on = si === cur || si === hs;
    if (y - lastY < 11 && !on) return;
    if (y - lastY < 11) c.clearRect(0, lastY, gut - 6, 11);
    c.fillStyle = on ? "#e7ebf3" : "#6f7a90";
    c.fillText(s.id, gut - 8, y);
    lastY = y;
  });
}
function mapHit(e) {
  const r = $("#mm").getBoundingClientRect();
  const col = Math.floor((e.clientX - r.left - M.gut) / M.cs), row = Math.floor((e.clientY - r.top - M.oy) / M.cs);
  for (const [dr, dc] of [[0, 0], [0, -1], [0, 1], [-1, 0], [1, 0]]) { const j = M.grid.get((row + dr) * 1000 + clamp(col + dc, 0, M.cols - 1)); if (j != null) return M.cells[j].i; }
  // gutter or gap: first paragraph on that row or below
  for (let rr = row; rr < row + 4; rr++) { const j = M.grid.get(rr * 1000); if (j != null) return M.cells[j].i; }
  return -1;
}

// ------------------------------------------------------------------ side panel
const pill = (v) => { const x = VERDICT[v] || { l: v, c: "#8b9bb4" }; return `<span class="pill" style="--vc:${x.c}">${x.l}</span>`; };
const short = (l) => { const x = l.replace(/\s+et al\.?$/, "").replace(/^(.{14,}?)\s*\([^)]*\)?$/, "$1"); return x.length > 40 ? x.slice(0, 38).trimEnd() + "…" : x; };
const chip = (oi, cls = "") => { const [l, s] = R.orgs[oi]; return `<span class="oc s-${s} ${cls}" title="${esc(l)} · ${esc(STAKE[s] || s)}">${esc(short(l))}</span>`; };
function askCard(ai, sim, i) {
  const a = R.asks[ai];
  const more = a.ns - a.s.length;
  return `<article class="ak" style="--vc:${(VERDICT[a.v] || {}).c || "#8b9bb4"};--d:${i * 70}ms">
    <div class="ak-h">${pill(a.v)}<span class="ak-n">${a.ns ? `${fmt(a.ns)} for` : ""}${a.ns && a.no ? " · " : ""}${a.no ? `${fmt(a.no)} against` : ""}</span></div>
    <h3>${esc(a.l)}</h3>
    ${a.f ? `<p class="ak-f"><b>What changed</b>${esc(a.f)}</p>` : ""}
    ${a.q ? `<blockquote title="${esc(a.q)}">${esc(a.q)}<cite>EPA${a.pg ? `, response to comments p. ${a.pg}` : ""}</cite></blockquote>` : ""}
    ${a.s.length ? `<div class="ak-o">${a.s.map((o) => chip(o)).join("")}${more > 0 ? `<span class="oc more">+${more}</span>` : ""}</div>` : ""}
    ${a.o.length ? `<div class="ak-o opp"><i>against</i>${a.o.map((o) => chip(o, "no")).join("")}</div>` : ""}
  </article>`;
}
function opsBar(s) {
  const tot = s.n;
  return `<div class="ops"><div class="ops-b">${OPS.map(([k, , c]) => (s.ops[k] ? `<i style="flex:${s.ops[k]};background:${c}"></i>` : "")).join("")}</div>
    <div class="ops-l">${OPS.map(([k, l, c]) => (s.ops[k] ? `<span><i style="background:${c}"></i>${s.ops[k]} ${l}</span>` : "")).join("")}</div></div>`;
}
const legend = () => `<div class="lg">${Object.entries(STAKE).filter(([k]) => usedStakes.has(k)).map(([k, l]) => `<span class="oc s-${k}">${l}</span>`).join("")}</div>`;
let usedStakes = new Set();
function side() {
  const el = $("#side");
  const i = st.sel, s = S[i >= 0 ? secOf[i] : st.view];
  let h;
  if (i >= 0) {
    const p = P[i];
    const na = p.k.reduce((n, [k, t]) => n + (k === 1 ? t.split(" ").length : 0), 0), nr = p.k.reduce((n, [k, t]) => n + (k === 2 ? t.split(" ").length : 0), 0);
    const list = p.a || [];
    usedStakes = new Set(list.flatMap(([ai]) => [...R.asks[ai].s, ...R.asks[ai].o].map((o) => R.orgs[o][1])));
    h = `<div class="sd-h"><span class="sd-k">§ ${esc(s.id)} · this paragraph</span><button type="button" class="sd-x" id="unsel" aria-label="Close">×</button></div>
      <div class="sd-n">${na ? `<b class="ca">+${fmt(na)} words</b>` : ""}${nr ? `<b class="cr">−${fmt(nr)} words</b>` : ""}</div>
      <h2 class="sd-t">Who pushed for this</h2>
      ${list.length ? list.map(([ai, sim], j) => askCard(ai, sim, j)).join("") : `<p class="sd-e">No ask matches this paragraph closely. Asks on this section:</p>${s.a.slice(0, 3).map((ai, j) => askCard(ai, 0, j)).join("") || `<p class="sd-e">None on record.</p>`}`}
      ${usedStakes.size ? legend() : ""}
      <p class="sd-m" title="Asks come from the topics that cite this section. They are ranked against the paragraph by text similarity.">Asks tied to § ${esc(s.id)}, closest in wording first.</p>`;
  } else {
    usedStakes = new Set(s.a.slice(0, 4).flatMap((ai) => [...R.asks[ai].s, ...R.asks[ai].o].map((o) => R.orgs[o][1])));
    h = `<div class="sd-h"><span class="sd-k">§ ${esc(s.id)} · in view</span></div>
      <h2 class="sd-t big">${esc(s.title || "Untitled section")}</h2>
      <div class="sd-n">${s.add ? `<b class="ca">+${fmt(s.add)} words</b>` : ""}${s.del ? `<b class="cr">−${fmt(s.del)} words</b>` : ""}</div>
      ${opsBar(s)}
      <p class="sd-hint"><i></i>Click a changed paragraph to see who asked for it.</p>
      ${s.a.length ? `<h2 class="sd-t">Most backed asks here</h2>${s.a.slice(0, 4).map((ai, j) => askCard(ai, 0, j)).join("")}${legend()}` : `<p class="sd-e">No asks cite this section.</p>`}`;
  }
  el.innerHTML = h;
  el.scrollTop = 0;
  el.classList.toggle("open", i >= 0);
}

function select(i, { move = true, instant = false, push = true } = {}) {
  if (st.sel >= 0) els[st.sel].classList.remove("sel");
  st.sel = i;
  if (i >= 0) {
    els[i].classList.add("sel");
    if (move) fly(i, { instant });
    replay(els[i]);
  }
  side(); drawMap();
  if (push) {
    const q = new URLSearchParams(location.search);
    if (i >= 0) { q.set("sec", S[secOf[i]].id); q.set("p", i); } else { q.delete("p"); q.delete("sec"); }
    history.replaceState(null, "", "?" + q.toString());
  }
}

// ------------------------------------------------------------------ boot
let visibleRange = null;
function track() {
  const top = doc.getBoundingClientRect().top, bot = top + doc.clientHeight;
  let a = Infinity, b = -1;
  visible.forEach((i) => { const r = els[i].getBoundingClientRect(); if (r.bottom > top && r.top < bot) { if (i < a) a = i; if (i > b) b = i; } });
  if (b < 0) return;
  visibleRange = [a, b];
  // the section holding the reading line
  let v = secOf[a];
  for (const i of [...visible].sort((x, y) => x - y)) { const r = els[i].getBoundingClientRect(); if (r.bottom > top + 120) { v = secOf[i]; break; } }
  if (v !== st.view) { st.view = v; if (st.sel < 0) side(); }
  drawMap();
}

function boot() {
  shell();
  doc = $("#doc"); sheet = $("#sheet");
  sheet.innerHTML = docHtml();
  sheet.querySelectorAll(".p").forEach((el) => { els[+el.dataset.i] = el; });
  io = new IntersectionObserver((es) => {
    es.forEach((e) => { const i = +e.target.dataset.i; if (e.isIntersecting) { visible.add(i); } else visible.delete(i); });
    track();
  }, { root: doc, rootMargin: "500px 0px 500px 0px" });
  els.forEach((el) => io.observe(el));

  layoutMap();
  const t0 = Q.has("t") ? clamp(+Q.get("t")) : STATIC ? 1 : 0;
  setT(t0, { live: false });

  // selection from the URL
  let i = -1;
  if (Q.has("p") && P[+Q.get("p")]) i = +Q.get("p");
  else if (Q.has("sec")) { const s = S.find((x) => x.id === Q.get("sec").replace(/^sec:/, "")); if (s) i = s.hero ?? s.p0; }
  if (i >= 0) { st.view = secOf[i]; select(i, { instant: true, push: false }); } else side();

  doc.addEventListener("scroll", () => requestAnimationFrame(track), { passive: true });
  sheet.addEventListener("click", (e) => {
    const p = e.target.closest(".p"), h = e.target.closest(".sh");
    if (p && !p.classList.contains("o-u")) select(+p.dataset.i === st.sel ? -1 : +p.dataset.i, { move: false });
    else if (h) { const s = S[+h.dataset.s]; if (s.hero != null) select(s.hero); }
  });
  $("#side").addEventListener("click", (e) => { if (e.target.closest("#unsel")) select(-1); });

  const range = $("#t");
  range.addEventListener("input", () => { cancelAnimationFrame(raf); st.playing = false; $("#play").classList.remove("on"); setT(range.value / 1000); });
  range.addEventListener("change", settle);
  $("#play").addEventListener("click", () => (st.playing ? (cancelAnimationFrame(raf), st.playing = false, $("#play").classList.remove("on"), settle()) : play()));
  document.querySelectorAll(".rw-end").forEach((b) => b.addEventListener("click", () => play(+b.dataset.t, 1400)));

  const mm = $("#mm"), tip = $("#tip");
  let drag = false;
  mm.addEventListener("pointerdown", (e) => { drag = true; mm.setPointerCapture(e.pointerId); const i = mapHit(e); if (i >= 0) fly(i, { instant: true }); });
  mm.addEventListener("pointermove", (e) => {
    const i = mapHit(e);
    if (drag && i >= 0) fly(i, { instant: true });
    if (i !== st.hover) { st.hover = i; drawMap(); }
    if (i >= 0) {
      const s = S[secOf[i]];
      tip.hidden = false; tip.innerHTML = `<b>§ ${esc(s.id)}</b> ${esc(s.title)}`;
      tip.style.top = clamp(e.clientY - $("#map").getBoundingClientRect().top - 12, 0, M.h - 30) + "px";
    } else tip.hidden = true;
  });
  mm.addEventListener("pointerup", (e) => { drag = false; const i = mapHit(e); if (i >= 0) select(P[i].o === "u" ? -1 : i, { instant: true }); });
  mm.addEventListener("pointerleave", () => { st.hover = -1; tip.hidden = true; drawMap(); });

  addEventListener("keydown", (e) => {
    if (/INPUT|TEXTAREA|SELECT/.test(document.activeElement?.tagName) && document.activeElement.type !== "range") return;
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    if (e.key === " ") { e.preventDefault(); $("#play").click(); }
    else if (e.key === "j" || e.key === "k") {  // next or previous paragraph with asks behind it
      const d = e.key === "j" ? 1 : -1;
      let i = st.sel >= 0 ? st.sel : (visibleRange ? visibleRange[0] : 0);
      do { i += d; } while (P[i] && !P[i].a);
      if (P[i]) select(i);
    } else if (e.key === "Escape") select(-1);
  });
  let rz = 0;
  new ResizeObserver(() => { clearTimeout(rz); rz = setTimeout(() => { layoutMap(); drawMap(); }, 60); }).observe($("#map"));
  let touched = false;
  for (const ev of ["wheel", "pointerdown", "keydown", "touchstart"]) addEventListener(ev, () => { touched = true; }, { once: true, passive: true });
  addEventListener("resize", () => { layoutMap(); drawMap(); });
  const again = () => { layoutMap(); drawMap(); if (st.sel >= 0 && !touched) fly(st.sel, { instant: true }); };
  document.fonts?.ready.then(again); setTimeout(again, 400);

  if (!Q.has("t") && !STATIC) setTimeout(() => play(1, 3200), 900);
}

siteHeader($("#top"), { active: "explore" });
boot();
try {
  await initAuth();
  accountWidget($("#account"));
} catch { /* the page reads fine signed out */ }
initShared("rewrite");
