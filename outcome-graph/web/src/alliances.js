// Alliance map: organizations linked by the asks they argued the same side of.
// Every number comes from alliances-data.json (built from the PFAS and LCRI graphs; layout is ForceAtlas2).
import "./pages.css";
import "./account.css";
import "./alliances.css";
import Graph from "graphology";
import Sigma from "sigma";
import { createNodeBorderProgram } from "@sigma/node-border";
import { initAuth, accountWidget } from "./auth.js";
import { esc, fmt, siteHeader, initShared, VERDICT } from "./shared.js";
import D from "./alliances-data.json";

const $ = (s, el = document) => el.querySelector(s);
const Q = new URLSearchParams(location.search);
const STATIC = Q.has("static") || matchMedia("(prefers-reduced-motion: reduce)").matches;
const BG = "#06080d", GREEN = "#3ddc97", RED = "#ff6b6b";
const COLOR = { state: "#6ea8ff", utility: "#2fd4e6", trade: "#f59e6b", advocacy: "#ff7ab6", industry: "#c084fc", federal: "#facc15", academic: "#94a3b8", local: "#7dd3a8", labor: "#94a3b8", other: "#5f6b82" };
const GROUP = { utility: "Utilities", trade: "Trade groups", advocacy: "Advocacy", state: "States", local: "Local government", industry: "Industry", federal: "Federal", academic: "Academic", labor: "Labor", other: "Other" };
const ONE = { utility: "Utility", trade: "Trade group", advocacy: "Advocacy group", state: "State agency", local: "Local government", industry: "Industry", federal: "Federal agency", academic: "Academic", labor: "Labor", other: "Other" };
const ORDER = ["utility", "trade", "industry", "local", "state", "federal", "advocacy", "academic", "labor", "other"];
const MODES = ["both", "PFAS", "LCRI"];
const N = D.nodes;
// sigma draws edges without premultiplying alpha, so every tint is mixed into the background instead
const BGC = [6, 8, 13];
const tint = (rgb, a) => `rgb(${rgb.map((v, k) => Math.round(BGC[k] + (v - BGC[k]) * Math.max(0, Math.min(1, a)))).join(",")})`;
const hex = (h) => [1, 3, 5].map((k) => parseInt(h.slice(k, k + 2), 16));
const dimmed = (h) => tint(hex(h), 0.16);
// rAF can stall (hidden tab, headless); a timer keeps every animation moving
const tick = (fn) => { let ran = false; const run = () => { if (ran) return; ran = true; fn(performance.now()); }; requestAnimationFrame(run); setTimeout(run, 34); };
const sz = (c) => 3.5 + 0.75 * Math.sqrt(c);
const short = (n) => {
  if (n.a) return n.a;
  const s = n.n.replace(/,? et al\.?$/i, "").replace(/^The /, "");
  return s.length > 24 ? s.slice(0, 22).trimEnd() + "…" : s;
};
const share = (r) => { const d = r[0] + r[1] + r[2]; return d ? (r[0] + 0.5 * r[1]) / d : null; };

const st = { mode: MODES.includes(Q.get("rule")) ? Q.get("rule") : "both", sel: null, hover: null, group: null, tug: null, allies: new Map(), opps: new Map(), edgeFade: 1, focusFade: 1 };

// ------------------------------------------------------------------ page shell
siteHeader($("#top"));
$("#main").innerHTML = `
  <section class="al-stage" id="stage">
    <div id="al-graph"></div>
    <div class="al-bar">
      <div class="al-title"><h1>Alliance map</h1><p>Allies sit together. Click an organization.</p></div>
      <div class="al-seg" id="seg" role="tablist" aria-label="Rule">${MODES.map((m) => `<button type="button" data-m="${m}">${m === "both" ? "Both rules" : m}</button>`).join("")}</div>
      <button type="button" class="al-btn" id="tugbtn" title="Pick one ask. Everyone slides to the side they argued."><svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M3 12h18M7 8l-4 4 4 4M17 8l4 4-4 4"/></svg>Tug of war</button>
      <div class="al-search"><svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg>
        <input id="q" placeholder="Find an organization" autocomplete="off" spellcheck="false" aria-label="Find an organization" /><div class="al-hits" id="hits" hidden></div></div>
    </div>
    <div class="al-tug" id="tug">
      <div class="al-pick"><button type="button" id="prev" aria-label="Previous ask"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><path d="m15 5-7 7 7 7"/></svg></button>
        <select id="asksel" aria-label="Ask"></select>
        <button type="button" id="next" aria-label="Next ask"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><path d="m9 5 7 7-7 7"/></svg></button><em id="askn"></em></div>
      <div class="al-sidehd" id="hd-a"><b>Against</b><strong></strong></div>
      <div class="al-sidehd" id="hd-f"><b>For</b><strong></strong></div>
      <div class="al-verdict" id="verdict"></div>
      <div class="al-rope" id="rope"><span class="mid"></span><span class="al-knot" id="knot"></span></div>
      <div class="al-quote" id="quote"></div>
      <div class="al-mix" id="mix-a"></div><div class="al-mix" id="mix-f"></div>
    </div>
    <div class="al-legend" id="legend"></div>
    <div class="al-count" id="count"></div>
    <div class="al-tip" id="tip" hidden></div>
  </section>
  <aside class="al-side" id="side"></aside>`;

// ------------------------------------------------------------------ graph
const graph = new Graph({ type: "undirected", multi: true });
N.forEach((n, i) => {
  const m = n.m[st.mode];
  const p = m || n.m.both || n.m.PFAS || n.m.LCRI;
  graph.addNode(i, { x: STATIC ? p.x : p.x * 0.12, y: STATIC ? p.y : p.y * 0.12, size: STATIC && m ? sz(m.c) : 0, hidden: !(STATIC && m), color: COLOR[n.g] || COLOR.other, borderColor: BG, label: short(n), g: n.g, type: "ring" });
});
const setEdges = (mode) => {
  graph.forEachEdge((e, a) => { if (!a.f) graph.dropEdge(e); });
  for (const [a, b, c] of D.edges[mode]) graph.addEdge(a, b, { c, size: 0.5 + Math.min(1.2, c / 20) });
};

function nodeReducer(k, a) {
  const i = +k, r = { ...a };
  if (st.tug) {
    r.label = a.size > 0.5 && (N[i].a || N[i].n.length <= 15) ? a.label : "";   // long names wait for the hover card
    if (st.hover === i || st.sel === i) { r.borderColor = "#ffffff"; r.zIndex = 3; }
    return r;
  }
  if (st.sel != null) {
    if (i === st.sel) { r.borderColor = "#ffffff"; r.forceLabel = true; r.zIndex = 4; r.labelColor = "#ffffff"; r.size = a.size + 2; r.above = true; }
    else if (st.allies.has(i)) { r.borderColor = GREEN; r.zIndex = 3; r.forceLabel = st.allies.get(i).rank < 3; r.labelColor = "#bff3dc"; }
    else if (st.opps.has(i)) { r.borderColor = RED; r.zIndex = 3; r.forceLabel = st.opps.get(i).rank < 3; r.labelColor = "#ffc4c4"; }
    else { r.color = dimmed(a.color); r.dim = true; r.label = ""; r.zIndex = 0; }
  } else if (st.group && a.g !== st.group) { r.color = dimmed(a.color); r.dim = true; r.label = ""; r.zIndex = 0; }
  else if (st.group) r.forceLabel = a.size > 6;
  if (st.hover === i) { r.borderColor = "#ffffff"; r.forceLabel = true; r.zIndex = 5; if (r.dim) { r.color = a.color; r.label = a.label; } }
  return r;
}
function edgeReducer(e, a) {
  const r = { ...a };
  if (a.f) {
    const al = (0.28 + Math.min(0.5, a.c / 40)) * st.focusFade;
    r.color = tint(a.f === "ally" ? [61, 220, 151] : [255, 107, 107], al);
    r.zIndex = 2;
    if (st.tug) r.hidden = true;
    return r;
  }
  if (st.tug || st.sel != null) { r.hidden = true; return r; }
  if (st.group) {
    const [s, t] = graph.extremities(e);
    if (N[s].g !== st.group || N[t].g !== st.group) { r.hidden = true; return r; }
    r.color = tint([160, 180, 220], 0.24 * st.edgeFade);
    return r;
  }
  r.color = tint([150, 172, 215], (0.085 + Math.min(0.11, a.c / 200)) * st.edgeFade);
  r.zIndex = a.c;
  return r;
}
// labels never overlap: one that would collide is skipped, or flipped to the left if it is a forced one
const boxes = [];
const hit = (b) => boxes.some((o) => b.x < o.x + o.w && o.x < b.x + b.w && b.y < o.y + o.h && o.y < b.y + b.h);
function drawLabel(ctx, d, settings) {
  if (!d.label) return;
  const s = settings.labelSize;
  ctx.font = `${d.forceLabel ? 600 : 500} ${s}px Inter, system-ui, sans-serif`;
  const w = ctx.measureText(d.label).width;
  const spots = d.above ? [[d.x - w / 2, d.y - d.size - 6], [d.x - d.size - 5 - w, d.y + s / 3], [d.x - w / 2, d.y + d.size + s + 2]] : [[d.x + d.size + 4, d.y + s / 3], [d.x - d.size - 4 - w, d.y + s / 3], [d.x - w / 2, d.y + d.size + s + 2], [d.x - w / 2, d.y - d.size - 5]];
  let at = null;
  for (const [x, y] of d.forceLabel ? spots : spots.slice(0, 1)) {
    const b = { x: x - 3, y: y - s, w: w + 6, h: s + 5 };
    if (!hit(b)) { at = [x, y, b]; break; }
  }
  if (!at) { if (!d.forceLabel) return; at = [spots[0][0], spots[0][1], { x: spots[0][0] - 3, y: spots[0][1] - s, w: w + 6, h: s + 5 }]; }
  boxes.push(at[2]);
  ctx.lineJoin = "round"; ctx.lineWidth = 3.5; ctx.strokeStyle = "rgba(6,8,13,0.9)";
  ctx.strokeText(d.label, at[0], at[1]);
  ctx.fillStyle = d.labelColor || "#b9c2d4";
  ctx.fillText(d.label, at[0], at[1]);
}

const stageEl = $("#stage");
const phone = () => innerWidth <= 900;
const renderer = new Sigma(graph, $("#al-graph"), {
  nodeProgramClasses: { ring: createNodeBorderProgram({ borders: [{ size: { value: 0.17 }, color: { attribute: "borderColor" } }, { size: { fill: true }, color: { attribute: "color" } }] }) },
  defaultNodeType: "ring",
  renderLabels: true, labelSize: 11, labelDensity: 0.9, labelGridCellSize: 90, labelRenderedSizeThreshold: 8.5,
  defaultDrawNodeLabel: drawLabel, defaultDrawNodeHover: () => {},
  enableEdgeEvents: false, zIndex: true, minCameraRatio: 0.15, maxCameraRatio: 1.6,
  stagePadding: phone() ? 34 : 64, allowInvalidContainer: true,
  nodeReducer, edgeReducer,
});
renderer.setCustomBBox({ x: [-1.68, 1.68], y: [-1.34, 1.16] });
renderer.on("beforeRender", () => { boxes.length = 0; });
const repaint = () => renderer.refresh({ skipIndexation: true });

// ------------------------------------------------------------------ tween engine: every node glides to a target
let anim = 0;
const ease = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
function glide(target, { dur = 950, stagger = 260, done } = {}) {
  const my = ++anim, t0 = performance.now();
  const plan = N.map((_, i) => {
    const a = graph.getNodeAttributes(i), to = target(i, a);
    const from = { x: a.x, y: a.y, size: a.size };
    if (a.size < 0.3 && to.size > 0 && !to.fly) { from.x = to.x; from.y = to.y; }   // newcomers grow in place
    if (to.size === 0 && !to.fly) { to.x = a.x; to.y = a.y; }                        // leavers shrink in place
    return { from, to, delay: stagger * (((i * 0.61803) % 1)) };
  });
  const apply = (now) => {
    const t = STATIC ? Infinity : now - t0;
    graph.updateEachNodeAttributes((k, a) => {
      const p = plan[+k], u = ease(Math.max(0, Math.min(1, (t - p.delay) / dur)));
      a.x = p.from.x + (p.to.x - p.from.x) * u; a.y = p.from.y + (p.to.y - p.from.y) * u;
      a.size = p.from.size + (p.to.size - p.from.size) * u; a.hidden = a.size < 0.25;
      return a;
    });
  };
  const step = (now) => {
    if (my !== anim) return;
    apply(now);
    if (!STATIC && now - t0 < dur + stagger) tick(step); else done?.();
  };
  if (STATIC) step(0); else tick(step);
}
function fade(key, from, to, dur = 500) {
  if (STATIC) { st[key] = to; repaint(); return; }
  const t0 = performance.now();
  const step = (now) => { const u = Math.min(1, (now - t0) / dur); st[key] = from + (to - from) * u; repaint(); if (u < 1) tick(step); };
  st[key] = from; tick(step);
}
const home = (i) => { const m = N[i].m[st.mode]; return m ? { x: m.x, y: m.y, size: sz(m.c) } : { size: 0 }; };

// ------------------------------------------------------------------ focus: allies green, opponents red
function focusEdges() {
  graph.forEachEdge((e, a) => { if (a.f) graph.dropEdge(e); });
  st.allies = new Map(); st.opps = new Map();
  const m = st.sel != null && N[st.sel].m[st.mode];
  if (!m) return;
  m.al.forEach(([j, c], rank) => { st.allies.set(j, { c, rank }); graph.addEdge(st.sel, j, { f: "ally", c, size: 1 + Math.min(2.6, c / 9) }); });
  m.op.forEach(([j, c], rank) => { if (st.allies.has(j)) return; st.opps.set(j, { c, rank }); graph.addEdge(st.sel, j, { f: "opp", c, size: 1 + Math.min(2.6, c / 6) }); });
}
function select(i, { quiet = false } = {}) {
  if (i != null && !N[i].m[st.mode]) { setMode(N[i].m.both ? "both" : N[i].m.PFAS ? "PFAS" : "LCRI", { keep: i }); return; }
  st.sel = i; st.group = null;
  focusEdges();
  card(); legend(); url();
  if (!quiet) fade("focusFade", 0, 1, 420); else repaint();
}

// ------------------------------------------------------------------ rule switch
function setMode(mode, { keep = st.sel, first = false } = {}) {
  st.mode = mode;
  document.querySelectorAll("#seg button").forEach((b) => b.classList.toggle("on", b.dataset.m === mode));
  st.sel = keep != null && N[keep].m[mode] ? keep : null;
  $("#count").textContent = `${D.counts[mode]} organizations · ${fmt(D.edges[mode].length)} links`;
  legend(); card(); url();
  if (st.tug) { fillAsks(); const list = asks(); tug(list.includes(st.tug) ? st.tug : list[0], true); return; }
  graph.forEachEdge((e, a) => { if (!a.f) graph.dropEdge(e); });
  focusEdges(); st.focusFade = 0;
  glide(home, { dur: first ? 1500 : 950, stagger: first ? 500 : 260, done: () => { setEdges(mode); fade("edgeFade", 0, 1, 600); if (st.sel != null) fade("focusFade", 0, 1, 420); } });
}

// ------------------------------------------------------------------ tug of war
const asks = () => D.tugs.filter((t) => st.mode === "both" || t.rule === st.mode);
function fillAsks() {
  const list = asks();
  $("#asksel").innerHTML = list.map((t) => `<option value="${esc(t.id)}">${esc(t.rule)} · ${esc(t.label.length > 78 ? t.label.slice(0, 76) + "…" : t.label)}</option>`).join("");
}
const PULL = { adopted: 1, partly_adopted: 0.4, declined: -1, clarified: 0, already_required: 0 };
const WON = { adopted: "EPA adopted it. The for side got its way.", partly_adopted: "EPA adopted part of it.", declined: "EPA declined. The against side got its way.", clarified: "EPA explained its position. No change.", already_required: "EPA said the rule already does this." };
function tug(t, moved = false, instant = false) {
  const entering = !st.tug;
  st.tug = t; st.group = null;
  stageEl.classList.add("tugging"); $("#tug").classList.add("on"); $("#tugbtn").classList.add("on");
  const cam = renderer.getCamera();
  cam.setState({ x: 0.5, y: 0.5, ratio: 1, angle: 0 }); cam.disable();
  renderer.resize();
  renderer.setSetting("labelRenderedSizeThreshold", 5); renderer.setSetting("labelGridCellSize", 70);
  const W = stageEl.clientWidth, H = stageEl.clientHeight, ph = phone();
  const cardW = ph ? 150 : 320, cy = H * 0.6;
  const halfW = (W / 2 - cardW / 2 - 20 - 12) / 2, cxA = 12 + halfW, cxF = W - 12 - halfW;
  const rmax = Math.max(40, Math.min(halfW - 14, cy - (ph ? 250 : 236), H - cy - (ph ? 40 : 110)));
  // screen px to graph units, from sigma's own forward transform at the reset camera
  const cs = { cameraState: { x: 0.5, y: 0.5, ratio: 1, angle: 0 } };
  const o = renderer.graphToViewport({ x: 0, y: 0 }, cs), ux = renderer.graphToViewport({ x: 1, y: 0 }, cs), uy = renderer.graphToViewport({ x: 0, y: 1 }, cs);
  const toGraph = (px, py) => ({ x: (px - o.x) / (ux.x - o.x), y: (py - o.y) / (uy.y - o.y) });
  const place = (ids, cx) => {
    const list = [...ids].sort((a, b) => ORDER.indexOf(N[a].g) - ORDER.indexOf(N[b].g) || (N[b].m.both?.c || 0) - (N[a].m.both?.c || 0));
    const gap = Math.min(ph ? 15 : 27, rmax / Math.sqrt(list.length + 0.5));
    const out = new Map();
    list.forEach((i, k) => {
      const r = gap * Math.sqrt(k + 0.5), th = k * 2.39996323;
      const p = toGraph(cx + r * Math.cos(th), cy + r * Math.sin(th));
      out.set(i, { x: p.x, y: p.y, size: Math.max(3, Math.min(gap * 0.4, 5.5 + 0.34 * Math.sqrt(N[i].m.both?.c || N[i].m[t.rule]?.c || 4))), fly: true });
    });
    return [out, gap * Math.sqrt(list.length)];
  };
  const [A, rA] = place(t.against, cxA), [F, rF] = place(t.for, cxF);
  glide((i, a) => A.get(i) || F.get(i) || { x: a.x, y: a.y, size: 0 }, instant ? { dur: 1, stagger: 0 } : { dur: 1000, stagger: 320 });
  // overlay
  const v = VERDICT[t.verdict] || { l: t.verdict, c: "#8b9bb4" };
  $("#asksel").value = t.id;
  const list = asks();
  $("#askn").textContent = `${list.indexOf(t) + 1} / ${list.length}`;
  $("#verdict").innerHTML = `<div class="tp">${esc(t.rule)} · ${esc(t.topic)}</div><div class="al-ask">${esc(t.label)}</div>
    <div class="vd" style="--vc:${v.c}"><i></i>EPA: ${esc(v.l)}</div><div class="won">${WON[t.verdict] || ""}</div>`;
  if (t.quote) $("#quote").innerHTML = `<b>EPA's words</b>“${esc(t.quote)}”`;
  else $("#quote").textContent = "";
  const pull = PULL[t.verdict] ?? 0;
  const hd = (el, cx, n, win, r) => { el.style.left = cx + "px"; el.style.top = Math.max(ph ? 150 : 124, cy - r - 96) + "px"; $("strong", el).textContent = n; el.classList.toggle("win", win > 0.5); el.classList.toggle("lose", win < -0.5); };
  hd($("#hd-a"), cxA, t.against.length, -pull, rA); hd($("#hd-f"), cxF, t.for.length, pull, rF);
  const mix = (el, cx, ids, r) => {
    const c = {}; ids.forEach((i) => { c[N[i].g] = (c[N[i].g] || 0) + 1; });
    el.style.left = cx + "px"; el.style.top = Math.min(H - 62, cy + r + 30) + "px";
    el.innerHTML = ORDER.filter((g) => c[g]).sort((a, b) => c[b] - c[a]).slice(0, 4).map((g) => `<span><i class="dot" style="--c:${COLOR[g]}"></i>${c[g]} ${esc((c[g] === 1 ? ONE[g] : GROUP[g]).toLowerCase())}</span>`).join("");
  };
  mix($("#mix-a"), cxA, t.against, rA); mix($("#mix-f"), cxF, t.for, rF);
  const x0 = cxA + rA + 22, x1 = cxF - rF - 22, rope = $("#rope"), knot = $("#knot");
  rope.style.left = x0 + "px"; rope.style.width = Math.max(40, x1 - x0) + "px";
  knot.style.setProperty("--vc", v.c);
  if (entering || moved) { knot.style.transition = "none"; knot.style.transform = "translateX(0)"; void knot.offsetWidth; knot.style.transition = ""; }
  if (STATIC) knot.style.transition = "none";
  requestAnimationFrame(() => { knot.style.transform = `translateX(${(pull * (Math.max(40, x1 - x0) / 2 - 14)).toFixed(1)}px)`; });
  card(); url(); repaint();
}
function endTug() {
  if (!st.tug) return;
  st.tug = null;
  stageEl.classList.remove("tugging"); $("#tug").classList.remove("on"); $("#tugbtn").classList.remove("on");
  renderer.getCamera().enable();
  renderer.setSetting("labelRenderedSizeThreshold", 8.5); renderer.setSetting("labelGridCellSize", 90);
  setMode(st.mode);
}
const stepAsk = (d) => { const list = asks(); if (list.length) tug(list[(list.indexOf(st.tug) + d + list.length) % list.length]); };

// ------------------------------------------------------------------ side card
function row(i, c, word) {
  const n = N[i];
  return `<button type="button" class="al-row" data-i="${i}"><i class="dot" style="--c:${COLOR[n.g] || COLOR.other}"></i><span class="nm" title="${esc(n.n)}">${esc(n.a ? `${n.a} · ${n.n}` : n.n)}</span><span class="ct">${c} ${word}</span></button>`;
}
function card() {
  const el = $("#side");
  if (st.sel == null) {
    const m = st.mode;
    const top = ["utility", "trade", "advocacy", "state", "industry"].map((g) => N.map((n, i) => [i, n]).filter(([, n]) => n.g === g && n.m[m]).sort((a, b) => b[1].m[m].c - a[1].m[m].c)[0]).filter(Boolean);
    el.innerHTML = `<div class="al-start"><div class="eyebrow">Start here</div><p>The loudest voice in each bloc.</p>
      ${top.map(([i, n]) => row(i, n.m[m].k, "asks")).join("")}</div>
      <div class="al-key"><span><i style="background:#3ddc97"></i>argued the same side</span><span><i style="background:#ff6b6b"></i>argued opposite sides</span><span><i class="o"></i>bigger dot, more comments quoted</span></div>`;
  } else {
    const n = N[st.sel], m = n.m[st.mode], sh = share(m.r), dec = m.r[0] + m.r[1] + m.r[2];
    const bar = [["#3ddc97", m.r[0]], ["#f5c451", m.r[1]], ["#ff6b6b", m.r[2]]].filter(([, v]) => v).map(([c, v]) => `<i style="flex:${v} 0 0;background:${c}"></i>`).join("");
    const rules = ["PFAS", "LCRI"].filter((r) => n.m[r]);
    const opps = m.op.filter(([j]) => !m.al.some(([k]) => k === j));
    el.innerHTML = `<button type="button" class="al-x" aria-label="Clear selection">×</button>
      <div class="eyebrow">${n.a ? esc(n.a) : "Organization"}</div><h2>${esc(n.n)}</h2>
      <div class="al-meta"><span class="grp"><i class="dot" style="--c:${COLOR[n.g] || COLOR.other}"></i>${esc(ONE[n.g] || n.g)}</span>${rules.map((r) => `<span class="rule">${r}</span>`).join("")}<span>${fmt(m.k)} asks</span></div>
      <div class="al-win"><b>${sh == null ? "n/a" : Math.round(sh * 100) + "%"}</b><span>got their way<br>across ${fmt(dec)} decided asks</span></div>
      <div class="al-rec">${bar}</div>
      <div class="al-reck"><span><b>${m.r[0]}</b> won</span><span><b>${m.r[1]}</b> partly</span><span><b>${m.r[2]}</b> lost</span></div>
      <div class="al-sec ally"><h3><i></i>Fights alongside</h3>${m.al.slice(0, 3).map(([j, c]) => row(j, c, "shared")).join("") || `<div class="al-none">No steady ally on this rule.</div>`}</div>
      <div class="al-sec opp"><h3><i></i>Fights against</h3>${opps.slice(0, 3).map(([j, c]) => row(j, c, "clashes")).join("") || `<div class="al-none">No repeat opponent on this rule.</div>`}</div>
      <a class="al-link" href="/org/${esc(n.s)}">Full scorecard →</a>`;
  }
}
$("#side").addEventListener("click", (e) => {
  if (e.target.closest(".al-x")) return select(null);
  const r = e.target.closest(".al-row");
  if (r) { if (st.tug) { st.sel = +r.dataset.i; endTug(); } else select(+r.dataset.i); }
});
$("#side").addEventListener("mouseover", (e) => { const r = e.target.closest(".al-row"); const h = r ? +r.dataset.i : null; if (h !== st.hover) { st.hover = h; repaint(); } });
$("#side").addEventListener("mouseleave", () => { if (st.hover != null) { st.hover = null; repaint(); } });

// ------------------------------------------------------------------ legend, search, tooltip, url
function legend() {
  const c = {};
  N.forEach((n) => { if (n.m[st.mode]) c[n.g] = (c[n.g] || 0) + 1; });
  const el = $("#legend");
  el.classList.toggle("filtered", !!st.group);
  el.innerHTML = ORDER.filter((g) => c[g] && !["labor", "academic", "other"].includes(g)).map((g) => `<button type="button" data-g="${g}" class="${st.group === g ? "on" : ""}" title="Show only ${esc(GROUP[g].toLowerCase())}"><i class="dot" style="--c:${COLOR[g]}"></i>${esc(GROUP[g])} ${c[g]}</button>`).join("");
}
$("#legend").addEventListener("click", (e) => {
  const b = e.target.closest("button"); if (!b) return;
  const g = st.group === b.dataset.g ? null : b.dataset.g;
  if (st.sel != null) select(null, { quiet: true });
  st.group = g; legend(); repaint();
});
const qEl = $("#q"), hits = $("#hits");
let hitRows = [], hitSel = 0;
function search() {
  const q = qEl.value.trim().toLowerCase();
  if (!q) { hits.hidden = true; return; }
  hitRows = N.map((n, i) => [i, n]).filter(([, n]) => (n.a || "").toLowerCase().startsWith(q) || n.n.toLowerCase().includes(q))
    .sort((a, b) => ((b[1].a || "").toLowerCase() === q) - ((a[1].a || "").toLowerCase() === q) || (b[1].m.both?.c || 0) - (a[1].m.both?.c || 0)).slice(0, 7);
  hitSel = 0;
  hits.hidden = false;
  hits.innerHTML = hitRows.map(([i, n], k) => `<button type="button" data-i="${i}" class="${k === 0 ? "sel" : ""}"><i class="dot" style="--c:${COLOR[n.g] || COLOR.other}"></i><span>${esc(n.a ? `${n.a} · ${n.n}` : n.n)}</span></button>`).join("") || `<button type="button" disabled><span>No organization on the map matches.</span></button>`;
}
const pick = (i) => { hits.hidden = true; qEl.value = ""; qEl.blur(); if (st.tug) { st.sel = i; endTug(); } else select(i); };
qEl.addEventListener("input", search);
qEl.addEventListener("keydown", (e) => {
  if (e.key === "Enter" && hitRows[hitSel]) pick(hitRows[hitSel][0]);
  else if (e.key === "Escape") { hits.hidden = true; qEl.blur(); }
  else if (e.key === "ArrowDown" || e.key === "ArrowUp") { e.preventDefault(); hitSel = Math.max(0, Math.min(hitRows.length - 1, hitSel + (e.key === "ArrowDown" ? 1 : -1))); [...hits.children].forEach((b, k) => b.classList.toggle("sel", k === hitSel)); }
});
hits.addEventListener("mousedown", (e) => { const b = e.target.closest("button[data-i]"); if (b) { e.preventDefault(); pick(+b.dataset.i); } });
qEl.addEventListener("blur", () => setTimeout(() => { hits.hidden = true; }, 120));

const tip = $("#tip");
function showTip(i, ev) {
  const n = N[i], m = n.m[st.mode] || n.m.both || n.m.PFAS || n.m.LCRI, sh = share(m.r);
  let rel = "";
  if (st.tug) rel = `<span class="${st.tug.for.includes(i) ? "ally" : "opp"}">Argued ${st.tug.for.includes(i) ? "for" : "against"}</span>`;
  else if (st.sel != null && st.allies.has(i)) rel = `<span class="ally">Same side as ${esc(short(N[st.sel]))} on ${st.allies.get(i).c} asks</span>`;
  else if (st.sel != null && st.opps.has(i)) rel = `<span class="opp">Opposite ${esc(short(N[st.sel]))} on ${st.opps.get(i).c} asks</span>`;
  tip.innerHTML = `<b>${esc(n.n)}</b><span>${esc(ONE[n.g] || n.g)} · ${fmt(m.k)} asks${sh == null ? "" : ` · ${Math.round(sh * 100)}% got their way`}</span>${rel ? "<br>" + rel : ""}`;
  tip.hidden = false; moveTip(ev);
}
function moveTip(ev) {
  if (tip.hidden || !ev) return;
  const r = stageEl.getBoundingClientRect(), x = ev.clientX - r.left, y = ev.clientY - r.top;
  tip.style.left = Math.min(x, r.width - 300) + "px"; tip.style.top = Math.min(y, r.height - 90) + "px";
}
renderer.on("enterNode", ({ node, event }) => { st.hover = +node; $("#al-graph").style.cursor = "pointer"; showTip(+node, event.original); repaint(); });
renderer.on("leaveNode", () => { st.hover = null; $("#al-graph").style.cursor = ""; tip.hidden = true; repaint(); });
renderer.getMouseCaptor().on("mousemovebody", (e) => moveTip(e.original));
renderer.on("clickNode", ({ node }) => { if (st.tug) { st.sel = +node; card(); repaint(); } else select(st.sel === +node ? null : +node); });
renderer.on("clickStage", () => { if (st.tug) return; if (st.group) { st.group = null; legend(); repaint(); } else if (st.sel != null) select(null); });

function url() {
  const p = new URLSearchParams();
  if (st.mode !== "both") p.set("rule", st.mode);
  if (st.tug) p.set("tug", st.tug.id);
  else if (st.sel != null) p.set("focus", N[st.sel].a ? N[st.sel].a.toLowerCase() : N[st.sel].s);
  if (Q.has("static")) p.set("static", "1");
  const s = p.toString();
  history.replaceState(null, "", location.pathname + (s ? "?" + s : ""));
}

$("#seg").addEventListener("click", (e) => { const b = e.target.closest("button"); if (b && b.dataset.m !== st.mode) setMode(b.dataset.m); });
$("#tugbtn").addEventListener("click", () => { if (st.tug) endTug(); else { fillAsks(); tug(asks()[0]); } });
$("#asksel").addEventListener("change", (e) => tug(D.tugs.find((t) => t.id === e.target.value)));
$("#prev").addEventListener("click", () => stepAsk(-1));
$("#next").addEventListener("click", () => stepAsk(1));
addEventListener("keydown", (e) => {
  if (e.target.matches("input, select, textarea")) return;
  if (st.tug && e.key === "ArrowRight") stepAsk(1);
  else if (st.tug && e.key === "ArrowLeft") stepAsk(-1);
  else if (e.key === "Escape") { if (st.tug) endTug(); else select(null); }
});
addEventListener("resize", () => { if (st.tug) tug(st.tug, true, true); });

// ------------------------------------------------------------------ start: ?focus=awwa, ?rule=PFAS, ?tug=1 or an ask id, ?demo=1
const want = (Q.get("focus") || (Q.has("demo") ? "awwa" : "")).toLowerCase();
const found = want ? N.findIndex((n) => (n.a || "").toLowerCase() === want || n.s === want) : -1;
const tugWant = Q.get("tug");
if (found >= 0 && !N[found].m[st.mode]) st.mode = "both";
setMode(st.mode, { keep: found >= 0 ? found : null, first: true });
if (tugWant) setTimeout(() => { fillAsks(); tug(asks().find((t) => t.id === tugWant) || asks()[0]); }, STATIC ? 0 : 1900);

initShared("alliances");
(async () => {
  try { await initAuth(); accountWidget($("#account")); } catch { /* the map works signed out */ }
})();
