// The map: the whole platform on one zoomable canvas. Every rule in the catalog is a node; a built
// rule opens in place into its asks, topics, sections and commenters. Follows, deadlines, your own
// asks and your teammates are drawn on the nodes instead of listed on other pages.
import "./pages.css";
import "./map.css";
import { initAuth, accountWidget, toast } from "./auth.js";
import { esc, fmt, siteHeader, whoami, VERDICT, OUTCOME } from "./shared.js";
import { docketCredit } from "./credit.js";
import { teamFetch, beat } from "./team-client.js";

const $ = (s, el = document) => el.querySelector(s);
const BG = "#080a11", INK = "#e7ebf3", DIM = "#8a96ad", BLUE = "#8fb6ff", AMBER = "#f5c451";
const TAU = Math.PI * 2;
const cv = $("#map"), ctx = cv.getContext("2d");
const S = { rules: [], byKey: {}, top: [], links: [], orgLinks: [], me: null, graphs: {}, sections: {}, cam: { x: 0, y: 0, k: 1 },
  sel: null, hover: null, anim: null, W: 0, H: 0, dirty: true, pass: null, agent: false };  // prettier-ignore
const clip = (s, n) => ((s || "").length > n ? s.slice(0, n - 1).trimEnd() + "…" : s || "");

async function get(url) {
  const r = await teamFetch(url).catch(() => null);
  return r && r.ok ? r.json() : null;
}
async function send(url, method, json) {
  const r = await teamFetch(url, { method, json }).catch(() => null);
  return r && r.ok ? r.json() : null;
}

// ------------------------------------------------------------------ layout
// Rules sit where their subject puts them: lead on the left, PFAS on the right, the contaminant
// list chain above, perchlorate below. A rule the table does not know goes on an outer ring.
const SPOT = {
  LCRR: [-455, 10], LCRI: [0, 0], PFAS: [475, 10],
  "EPA-HQ-OW-2021-0255": [-218, -6], "EPA-HQ-OW-2015-0680": [-640, 300],
  "EPA-HQ-OW-2025-0654": [672, -170], "EPA-HQ-OW-2024-0456": [545, -292], "EPA-HQ-OW-2022-0946": [705, -352],
  "EPA-HQ-OW-2018-0594": [390, -352], "EPA-HQ-OW-2019-0583": [235, -292],
  "EPA-HQ-OW-2024-0592": [-70, 345], "EPA-HQ-OW-2018-0780": [-300, 372],
  "EPA-HQ-OW-2023-0469": [-190, -300], "EPA-HQ-OW-2023-0572": [-410, -338], "EPA-HQ-OW-2022-0260": [-640, -262],
};
const ruleR = (r) => (r.status === "ready" ? 80 + Math.sqrt(r.asks || 0) * 2.4 : r.status === "requested" ? 21 : 15);

function layout(d) {
  let spare = 0;
  S.top = d.rules.map((r) => {
    const p = SPOT[r.key] || [Math.cos(spare * 2.4) * 620, 420 + 60 * (spare++ % 2)];
    return { id: `rule:${r.key}`, kind: "rule", rule: r, x: p[0], y: p[1], r: ruleR(r) };
  });
  S.byKey = Object.fromEntries(S.top.map((t) => [t.rule.key, t]));
  // organizations that commented on more than one built rule sit between those rules
  const keep = d.orgs.filter((o, i) => i < 12 || o.slug === d.me?.org || d.me?.follow_orgs?.[o.slug]);
  keep.forEach((o, i) => {
    const rs = o.rules.map((k) => S.byKey[k]).filter(Boolean);
    if (rs.length < 2) return;
    const [a, b] = rs, mx = (a.x + a.r + b.x - b.r) / 2, my = (a.y + b.y) / 2;
    const ang = i * 2.39996, rad = Math.sqrt(i + 0.6) / Math.sqrt(keep.length);  // sunflower spread, biggest in the middle
    const t = { id: `torg:${o.slug}`, kind: "torg", org: o, x: mx + Math.cos(ang) * rad * 62, y: my + Math.sin(ang) * rad * 190, r: 4 + Math.sqrt(o.asks) * 0.42 };
    S.top.push(t);
    for (const r of rs) S.orgLinks.push([t, r]);
  });
  S.links = d.links.map((l) => [S.byKey[l.a], S.byKey[l.b]]).filter(([a, b]) => a && b);
}

// ------------------------------------------------------------------ rule graphs
async function loadGraph(key) {
  const d = await get(`/api/graph?docket=${encodeURIComponent(key)}`);
  if (!d) return;
  const t = S.byKey[key], s = (t.r * 0.94) / d.stats.rings.rmax;
  const g = { key, nodes: {}, asks: {}, topics: [], sections: [], orgs: [], chapters: [], adj: {}, s };
  for (const n of d.nodes) {
    if (n.kind === "org" && !n.drawn) continue;
    n.wx = t.x + n.x * s; n.wy = t.y - n.y * s; n.rule = key;
    g.nodes[n.id] = n;
    if (n.kind === "ask") (g.asks[VERDICT[n.verdict]?.c || "#777"] ||= []).push(n);
    else if (n.kind === "topic") g.topics.push(n);
    else if (n.kind === "section") g.sections.push(n);
    else if (n.kind === "org") g.orgs.push(n);
    else if (n.kind === "chapter") g.chapters.push(n);
  }
  for (const e of d.edges) {
    if (e.kind === "commented" || e.kind === "in_chapter" || !g.nodes[e.source] || !g.nodes[e.target]) continue;
    (g.adj[e.source] ||= []).push([e.target, e.kind]);
    (g.adj[e.target] ||= []).push([e.source, e.kind]);
  }
  S.graphs[key] = g;
  S.dirty = true;
  if (t.rule.sections) get(`/api/rule/${encodeURIComponent(key)}/sections`).then((x) => {
    if (x) S.sections[key] = Object.fromEntries(x.sections.map((sec) => [`sec:${sec.num}`, sec]));
    S.dirty = true;
  });
}
const nodeOf = (id) => {
  if (!id) return null;
  if (id.startsWith("rule:") || id.startsWith("torg:")) return S.top.find((t) => t.id === id) || null;
  const [key, nid] = id.split("|");
  const n = S.graphs[key]?.nodes[nid];
  return n ? { ...n, id, nid, x: n.wx, y: n.wy, key } : null;
};

// ------------------------------------------------------------------ camera
const sx = (x) => (x - S.cam.x) * S.cam.k + S.W / 2;
const sy = (y) => (y - S.cam.y) * S.cam.k + S.H / 2;
function fit(pad = 70) {
  let x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9;
  for (const t of S.top) { const lab = t.kind === "rule" && t.rule.status !== "ready" ? 95 : 0; x0 = Math.min(x0, t.x - t.r - lab); x1 = Math.max(x1, t.x + t.r + lab); y0 = Math.min(y0, t.y - t.r); y1 = Math.max(y1, t.y + t.r + (lab ? 26 : 0)); }
  const top = 64, bottom = 96;
  const k = Math.min((S.W - pad * 2) / (x1 - x0), (S.H - top - bottom - 40) / (y1 - y0));
  return { x: (x0 + x1) / 2, y: (y0 + y1) / 2 + ((bottom - top) / 2) / k, k };
}
function fly(to, ms = 700) {
  if (!ms) { S.cam = { ...to }; S.dirty = true; return; }
  S.anim = { from: { ...S.cam }, to, t0: performance.now(), ms };
}
const ruleView = (t) => ({ x: t.x, y: t.y + 14 / (Math.min(S.W, S.H - 150) / (t.r * 2.5)), k: Math.min(S.W, S.H - 150) / (t.r * 2.5) });
function flyTo(id) {
  const n = nodeOf(id);
  if (!n) return;
  if (n.kind === "rule") return fly(n.rule.status === "ready" ? ruleView(n) : { x: n.x, y: n.y, k: Math.max(S.cam.k, 1.6) });
  if (n.kind === "torg") return fly({ x: n.x, y: n.y, k: Math.max(S.cam.k, 2.2) });
  const v = ruleView(S.byKey[n.key]);
  fly({ x: (n.x + v.x) / 2, y: (n.y + v.y) / 2, k: v.k * 1.25 });
}
const screenR = (t) => (t.rule.status === "ready" ? t.r * S.cam.k : Math.min(t.r * S.cam.k, t.r * 1.7));
function focusRule() {
  let best = null, bd = 1e9;
  for (const t of S.top) if (t.kind === "rule" && t.rule.status === "ready" && detail(t) > 0.5) { const dd = Math.hypot(sx(t.x) - S.W / 2, sy(t.y) - S.H / 2); if (dd < bd) { bd = dd; best = t; } }
  return best;
}
const detail = (t) => Math.max(0, Math.min(1, (t.r * S.cam.k - 190) / 110));  // 0 = a rule seen from afar, 1 = opened

// ------------------------------------------------------------------ draw
function resize() {
  const dpr = Math.min(devicePixelRatio || 1, 2);
  S.W = innerWidth; S.H = innerHeight;
  cv.width = S.W * dpr; cv.height = S.H * dpr;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  S.dirty = true;
}
function text(str, x, y, { size = 12, color = INK, weight = 500, align = "center", alpha = 1, mono = false } = {}) {
  ctx.globalAlpha = alpha;
  ctx.font = `${weight} ${size}px ${mono ? "JetBrains Mono, monospace" : "Inter, system-ui, sans-serif"}`;
  ctx.textAlign = align; ctx.textBaseline = "middle"; ctx.fillStyle = color;
  ctx.fillText(str, x, y);
  ctx.globalAlpha = 1;
}
function ring(x, y, r, color, { width = 1.5, dash = null, alpha = 1 } = {}) {
  ctx.globalAlpha = alpha; ctx.strokeStyle = color; ctx.lineWidth = width; ctx.setLineDash(dash || []);
  ctx.beginPath(); ctx.arc(x, y, r, 0, TAU); ctx.stroke();
  ctx.setLineDash([]); ctx.globalAlpha = 1;
}
function line(a, b, color, alpha, width = 1) {  // between two nodes, from edge to edge
  const dx = b.x - a.x, dy = b.y - a.y, len = Math.hypot(dx, dy) || 1, ra = (a.r || 0) + (a.r ? 5 / S.cam.k : 0), rb = (b.r || 0) + (b.r ? 5 / S.cam.k : 0);
  if (len <= ra + rb) return;
  ctx.globalAlpha = alpha; ctx.strokeStyle = color; ctx.lineWidth = width;
  ctx.beginPath(); ctx.moveTo(sx(a.x + (dx / len) * ra), sy(a.y + (dy / len) * ra)); ctx.lineTo(sx(b.x - (dx / len) * rb), sy(b.y - (dy / len) * rb)); ctx.stroke();
  ctx.globalAlpha = 1;
}
function avatar(x, y, name, demo) {
  ctx.fillStyle = "#1b2740"; ctx.beginPath(); ctx.arc(x, y, 10, 0, TAU); ctx.fill();
  ring(x, y, 10, "#57d39a", { width: 1.6, dash: demo ? [3, 2.5] : null });
  text(name[0].toUpperCase(), x, y + 0.5, { size: 10.5, weight: 700 });
}

function drawRuleGraph(t, g, d) {
  const k = S.cam.k, selIn = S.sel && S.sel.key === t.rule.key ? S.sel : null;
  const lit = selIn ? new Set([selIn.nid, ...(g.adj[selIn.nid] || []).map((e) => e[0])]) : null;
  const dotR = Math.max(1.05, 0.46 * g.s * k);
  for (const [color, list] of Object.entries(g.asks)) {
    ctx.fillStyle = color;
    for (const pass of lit ? [0, 1] : [1]) {
      ctx.globalAlpha = pass ? 0.95 : 0.16;
      ctx.beginPath();
      for (const n of list) {
        if (lit && lit.has(n.id) !== !!pass) continue;
        const x = sx(n.wx), y = sy(n.wy);
        if (x < -9 || y < -9 || x > S.W + 9 || y > S.H + 9) continue;
        if (dotR < 1.7) ctx.rect(x - dotR, y - dotR, dotR * 2, dotR * 2);
        else { ctx.moveTo(x + dotR, y); ctx.arc(x, y, dotR, 0, TAU); }
      }
      ctx.fill();
    }
  }
  ctx.globalAlpha = 1;
  if (d > 0.5 && !lit) {  // asks that changed the final rule carry a white ring, as on the rule map
    ctx.strokeStyle = "#f4f7fb"; ctx.lineWidth = 1; ctx.globalAlpha = (lit ? 0.25 : 0.8) * d;
    ctx.beginPath();
    for (const list of Object.values(g.asks)) for (const n of list) if (n.changed) { const x = sx(n.wx), y = sy(n.wy); ctx.moveTo(x + dotR + 1.6, y); ctx.arc(x, y, dotR + 1.6, 0, TAU); }
    ctx.stroke(); ctx.globalAlpha = 1;
  }
  if (d > 0) {
    const a = d * (lit ? 0.3 : 1);
    ctx.fillStyle = "#5b6883"; ctx.globalAlpha = a * 0.9;
    for (const n of g.topics) { const r = Math.max(1, 0.3 * g.s * k); ctx.beginPath(); ctx.arc(sx(n.wx), sy(n.wy), r, 0, TAU); ctx.fill(); }
    for (const n of g.orgs) {
      const r = (0.3 + Math.min(Math.sqrt(n.comments || 0) * 0.04, 0.45)) * g.s * k;
      ctx.globalAlpha = (lit ? (lit.has(n.id) ? 1 : 0.1) : 0.38) * d; ctx.fillStyle = "#8a96ad";
      ctx.fillRect(sx(n.wx) - r, sy(n.wy) - r, r * 2, r * 2);
    }
    const secs = S.sections[t.rule.key] || {}, taken = [];
    for (const n of [...g.sections].sort((a, b) => (secs[b.id]?.passages || 0) - (secs[a.id]?.passages || 0))) {
      const has = secs[n.id], r = (has ? 0.7 + Math.sqrt(has.passages) * 0.07 : 0.5) * g.s * k, x = sx(n.wx), y = sy(n.wy);
      ctx.globalAlpha = (lit ? (lit.has(n.id) ? 1 : 0.2) : 1) * d * (has || !t.rule.sections ? 1 : 0.45);
      ctx.fillStyle = "#2fd4e6";
      ctx.beginPath(); ctx.moveTo(x, y - r); ctx.lineTo(x + r, y); ctx.lineTo(x, y + r); ctx.lineTo(x - r, y); ctx.closePath(); ctx.fill();
      if (has && r > 5 && !lit && !taken.some((b) => Math.abs(b[0] - x) < 58 && Math.abs(b[1] - (y + r + 9)) < 13)) { taken.push([x, y + r + 9]); text(n.label, x, y + r + 9, { size: 10.5, color: "#9fdfe8", alpha: d }); }
    }
    ctx.globalAlpha = 1;
    const boxes = [];
    if (d > 0.6 && !lit && S.focus === t) for (const n of g.chapters) {
      const ang = Math.atan2(n.wy - t.y, n.wx - t.x), rr = t.r * k + 14, x = sx(t.x) + Math.cos(ang) * rr, y = sy(t.y) + Math.sin(ang) * rr;
      const label = clip(n.label, 30), align = Math.cos(ang) > 0.25 ? "left" : Math.cos(ang) < -0.25 ? "right" : "center";
      ctx.font = "500 11px Inter, system-ui, sans-serif";
      const w = ctx.measureText(label).width, x0 = align === "left" ? x : align === "right" ? x - w : x - w / 2;
      if (boxes.some((b) => x0 < b[0] + b[2] + 8 && x0 + w + 8 > b[0] && Math.abs(b[1] - y) < 14)) continue;
      boxes.push([x0, y, w]);
      text(label, x, y, { size: 11, color: "#aab4c8", align, alpha: (d - 0.6) / 0.4 });
    }
  }
  if (selIn) {  // the selection's ties: who backed it, who opposed it, what it cites
    const me = g.nodes[selIn.nid];
    for (const [other, kind] of g.adj[selIn.nid] || []) {
      const o = g.nodes[other];
      line({ x: me.wx, y: me.wy }, { x: o.wx, y: o.wy }, kind === "supports" ? "#3ddc97" : kind === "opposes" ? "#ff6b6b" : "#8fb6ff", 0.35);
    }
    ring(sx(me.wx), sy(me.wy), Math.max(7, dotR + 5), "#fff", { width: 1.5 });
  }
  // your own asks: a ring in the outcome color, and a tick or a cross once there is room
  const mine = S.me?.asks?.[t.rule.key];
  if (mine) for (const [id, out] of Object.entries(mine)) {
    const n = g.nodes[id];
    if (!n) continue;
    const x = sx(n.wx), y = sy(n.wy), c = OUTCOME[out]?.[1] || DIM, r = Math.max(3.4, dotR + 3);
    ring(x, y, r, c, { width: d > 0.5 ? 2 : 1.3 });
    if (d > 0.5 && dotR > 3) {
      ctx.strokeStyle = "#0b0e16"; ctx.lineWidth = 1.6; ctx.beginPath();
      const u = dotR * 0.45;
      if (out === "won" || out === "partly") { ctx.moveTo(x - u, y); ctx.lineTo(x - u * 0.2, y + u * 0.8); ctx.lineTo(x + u, y - u * 0.7); }
      else if (out === "lost") { ctx.moveTo(x - u, y - u); ctx.lineTo(x + u, y + u); ctx.moveTo(x + u, y - u); ctx.lineTo(x - u, y + u); }
      ctx.stroke();
    }
  }
}

function drawRule(t) {
  const r = t.rule, x = sx(t.x), y = sy(t.y), R = screenR(t), me = S.me;
  if (x + R < -80 || x - R > S.W + 80 || y + R < -80 || y - R > S.H + 80) return;
  const d = r.status === "ready" ? detail(t) : 0, g = S.graphs[r.key];
  if (r.status === "ready") {
    ctx.fillStyle = "rgba(143,182,255,0.028)"; ctx.beginPath(); ctx.arc(x, y, R, 0, TAU); ctx.fill();
    if (g) drawRuleGraph(t, g, d); else ring(x, y, R * 0.9, "#2a3550", { width: 1 });
    if (d < 1) {
      text(r.label, x, y - 7, { size: Math.max(15, Math.min(26, R * 0.22)), weight: 700, alpha: 1 - d });
      text(`${fmt(r.asks)} asks`, x, y + Math.max(13, R * 0.14), { size: 11.5, color: DIM, alpha: 1 - d });
    }
  } else {
    ctx.fillStyle = r.status === "requested" ? "#1a2130" : "#141a27"; ctx.beginPath(); ctx.arc(x, y, R, 0, TAU); ctx.fill();
    ring(x, y, R, r.status === "requested" ? "#3a4560" : "#2a3347", { width: 1 });
    if (r.request) {  // progress ring: asked, collect, split, link
      const n = 4, gap = 0.16;
      for (let i = 0; i < n; i++) {
        const a0 = -Math.PI / 2 + (i * TAU) / n + gap / 2, a1 = -Math.PI / 2 + ((i + 1) * TAU) / n - gap / 2;
        ctx.strokeStyle = i <= r.request.step ? AMBER : "#2c3650"; ctx.lineWidth = 2.5; ctx.globalAlpha = i <= r.request.step ? 0.95 : 1;
        ctx.beginPath(); ctx.arc(x, y, R + 4.5, a0, a1); ctx.stroke();
      }
      ctx.globalAlpha = 1;
    }
    text(r.label, x, y + R + (r.request ? 20 : 15), { size: 11.5, color: r.status === "requested" ? "#c9d1e0" : "#8893a9" });
  }
  let out = R + (r.request ? 10 : 5);
  if (me?.follow?.[r.key]) { ring(x, y, out, BLUE, { width: 1.6, alpha: 0.9 * (1 - d * 0.7) }); out += 5; }
  if (me?.team_watch?.includes(r.key)) ring(x, y, out, BLUE, { width: 1.3, dash: [5, 4], alpha: 0.75 * (1 - d * 0.7) });
  if (r.days_left != null && r.days_left <= 30) {  // comment window closing
    const bx = x + (out + 4) * 0.72, by = y - (out + 4) * 0.72, label = `${r.days_left}d`;
    ctx.font = "700 10.5px Inter, sans-serif";
    const w = ctx.measureText(label).width + 12;
    ctx.fillStyle = AMBER; ctx.beginPath(); ctx.roundRect(bx - w / 2, by - 9, w, 18, 9); ctx.fill();
    text(label, bx, by + 0.5, { size: 10.5, weight: 700, color: "#1a1404" });
  }
  if (S.sel?.id === t.id && d < 0.5) ring(x, y, R + (r.status === "ready" ? 2 : 16), "#fff", { width: 1.2, alpha: 0.7 });
}

function draw() {
  ctx.globalAlpha = 1; ctx.setLineDash([]); ctx.fillStyle = BG; ctx.fillRect(0, 0, S.W, S.H);
  S.focus = focusRule();
  const far = Math.max(0, 1 - Math.max(0, S.cam.k - 1.4) / 1.6);  // top-level ties fade as you go in
  for (const [a, b] of S.links) line(a, b, "#55617c", 0.5 * Math.max(far, 0.25), 1.2);
  const hot = S.sel?.kind === "torg" ? S.sel.id : S.hover?.kind === "torg" ? S.hover.id : null;
  for (const [o, r] of S.orgLinks) line(o, r, o.id === hot ? BLUE : "#55617c", (o.id === hot ? 0.8 : 0.13) * Math.max(far, 0.15));
  for (const t of S.top) if (t.kind === "rule") drawRule(t);
  for (const t of S.top) {
    if (t.kind !== "torg") continue;
    const x = sx(t.x), y = sy(t.y), r = Math.max(2.5, Math.min(t.r * S.cam.k, t.r * 1.5)), own = S.me?.org === t.org.slug, on = t.id === hot;
    if (S.focus && !on && !own) { ctx.fillStyle = "#8a96ad"; ctx.globalAlpha = 0.3; ctx.fillRect(x - r, y - r, r * 2, r * 2); ctx.globalAlpha = 1; continue; }
    ctx.fillStyle = on ? "#dfe6f2" : "#8a96ad"; ctx.globalAlpha = on ? 1 : 0.8;
    ctx.fillRect(x - r, y - r, r * 2, r * 2); ctx.globalAlpha = 1;
    let rr = r * 1.42 + 3;
    if (own) { ring(x, y, rr, "#57d39a", { width: 1.6 }); rr += 4; }
    if (S.me?.follow_orgs?.[t.org.slug]) { ring(x, y, rr, BLUE, { width: 1.3 }); rr += 4; }
    if (on || own || (t.org.acronym && t.org.asks >= 90) || (S.cam.k > 1.7 && !S.focus))
      text(t.org.acronym || clip(t.org.name, 26), x, y + (rr > r * 1.42 + 3 ? rr + 7 : r + 10), { size: 10.5, color: on || own ? INK : "#8893a9" });
  }
  // teammates: an avatar on the node each one is on right now
  const used = {};
  for (const p of S.me?.presence || []) {
    const t = S.byKey[p.rule];
    if (!t) continue;
    const n = p.node && S.graphs[p.rule]?.nodes[p.node];
    let x, y;
    if (n && detail(t) > 0.15) { x = sx(n.wx) + 11; y = sy(n.wy) - 13; }
    else { const i = (used[p.rule] = (used[p.rule] || 0) + 1) - 1, a = -2.3 - i * (26 / Math.max(26, t.r * S.cam.k + 12)); x = sx(t.x) + Math.cos(a) * (t.r * S.cam.k + 12); y = sy(t.y) + Math.sin(a) * (t.r * S.cam.k + 12); }
    p.sx = x; p.sy = y;
    avatar(x, y, p.name, p.demo);
  }
  $("#legend").hidden = !S.focus;
  placePanel();
}
function frame(now) {
  if (S.anim) {
    const u = Math.min(1, (now - S.anim.t0) / S.anim.ms), e = u < 0.5 ? 2 * u * u : 1 - (-2 * u + 2) ** 2 / 2, { from, to } = S.anim;
    const lk = Math.log(from.k) + (Math.log(to.k) - Math.log(from.k)) * e;
    S.cam = { x: from.x + (to.x - from.x) * e, y: from.y + (to.y - from.y) * e, k: Math.exp(lk) };
    if (u >= 1) S.anim = null;
    S.dirty = true;
  }
  if (S.dirty) { S.dirty = false; draw(); }
  requestAnimationFrame(frame);
}

// ------------------------------------------------------------------ hit testing
function hit(px, py) {
  for (const p of S.me?.presence || []) if (p.sx != null && Math.hypot(px - p.sx, py - p.sy) < 12) return { id: `who:${p.name}`, kind: "who", p, x: 0, y: 0 };
  for (const t of S.top) {
    if (t.kind !== "torg") continue;
    const r = Math.max(7, Math.min(t.r * S.cam.k, t.r * 1.5) + 4);
    if (Math.abs(px - sx(t.x)) < r && Math.abs(py - sy(t.y)) < r) return t;
  }
  for (const t of S.top) {
    if (t.kind !== "rule") continue;
    const R = screenR(t), dist = Math.hypot(px - sx(t.x), py - sy(t.y));
    if (dist > Math.max(R + 8, 14)) continue;
    const g = S.graphs[t.rule.key];
    if (g && detail(t) > 0.35) {
      let best = null, bd = 1e9;
      const secs = S.sections[t.rule.key] || {};
      for (const n of Object.values(g.nodes)) {
        if (n.kind === "chapter") continue;
        const reach = n.kind === "section" ? Math.max(9, (secs[n.id] ? 0.7 + Math.sqrt(secs[n.id].passages) * 0.07 : 0.5) * g.s * S.cam.k + 3) : Math.max(6, 0.5 * g.s * S.cam.k + 2);
        const dd = Math.hypot(px - sx(n.wx), py - sy(n.wy));
        if (dd < reach && dd - (n.kind === "section" ? 4 : 0) < bd) { bd = dd - (n.kind === "section" ? 4 : 0); best = n; }
      }
      if (best) return nodeOf(`${t.rule.key}|${best.id}`);
      return null;  // inside an opened rule, empty space is empty space
    }
    return t;
  }
  return null;
}

// ------------------------------------------------------------------ the floating panel
const panel = $("#panel");
const demoTag = `<span class="mp-demo" title="Seeded for the demo">demo</span>`;
const btn = (label, act, primary) => `<button type="button" class="mp-btn${primary ? " primary" : ""}" data-act="${act}">${label}</button>`;
const link = (label, href, primary) => `<a class="mp-btn${primary ? " primary" : ""}" href="${esc(href)}">${label}</a>`;

const STEP = { waiting: "Waiting for approval", collect: "Collecting comments", split: "Splitting passages", link: "Linking to sections" };
function panelFor(n) {
  const me = S.me;
  if (n.kind === "rule") {
    const r = n.rule, follow = me ? btn(me.follow[r.key] ? "Following" : "Follow", "follow") : "";
    if (r.status === "ready") return { title: r.title, lines: [`${fmt(r.asks)} asks. ${fmt(r.changed)} changed the final rule.`, me?.asks?.[r.key] ? `Your comment: ${Object.values(me.asks[r.key]).filter((o) => o === "won").length} of ${Object.keys(me.asks[r.key]).length} asks went your way. ${me.demo ? demoTag : ""}` : `Final ${r.final}.`], acts: link("Full record", `/rule/${r.key}`, true) + follow };
    const open = r.days_left != null;
    const l2 = open ? `Comments close in ${r.days_left} days. ${r.demo_close && !r.request?.demo ? demoTag : ""}` : r.final ? `Final ${r.final}.` : `Proposed ${r.proposed}.`;
    if (r.request) return { title: r.title, lines: [`${r.request.n} asked. ${STEP[r.request.state] || r.request.label}. ${r.request.demo ? demoTag : ""}`, l2],
      acts: (open && me ? link(me.drafts[r.key] ? "Continue draft" : "Draft a comment", me.drafts[r.key] ? `/comments?c=${me.drafts[r.key]}` : `/comments?new=${r.docket}`, true) : me && !r.request.mine ? btn("Add my request", "request", true) : "") + follow };  // prettier-ignore
    return { title: clip(r.title.replace(/^National Primary Drinking Water Regulations?[;:] /, ""), 72), lines: [`Not built yet. ${l2}`], acts: (me ? btn("Request this rule", "request", true) : link("Federal Register", r.fr_url || "#", true)) + follow };
  }
  if (n.kind === "torg") {
    const o = n.org;
    return { title: o.name, lines: [`${Math.round(o.share * 100)}% of ${o.decided} decided asks went their way.`, me?.org === o.slug ? `Your organization. ${demoTag}` : `On ${o.rules.join(" and ")}.`],
      acts: link("Scorecard", `/org/${o.slug}`, true) + (me ? btn(me.follow_orgs[o.slug] ? "Following" : "Follow", "follow-org") : "") };
  }
  if (n.kind === "who") return { title: n.p.name, lines: [`On ${n.p.label || S.byKey[n.p.rule].rule.label}. ${n.p.demo ? demoTag : ""}`], acts: link("Open team room", "/team", true) };
  const full = link(n.kind === "ask" ? "Read EPA's answer" : "Open", `/rule/${n.key}?n=${encodeURIComponent(n.nid)}`, true);
  if (n.kind === "ask") {
    const mine = me?.asks?.[n.key]?.[n.nid];
    return { title: clip(n.label, 96), lines: [`EPA: ${VERDICT[n.verdict]?.l || n.verdict}.${n.changed ? " Changed the final rule." : ""}`, mine ? `Your ask. ${OUTCOME[mine][0].replace("Got their way", "Went your way")}. ${me.demo ? demoTag : ""}` : n.for || n.against ? `${fmt(n.for || 0)} for, ${fmt(n.against || 0)} against.` : ""], acts: full };
  }
  if (n.kind === "topic") { const v = n.verdicts || {}; return { title: clip(n.label, 90), lines: [`${Object.values(v).reduce((a, b) => a + b, 0)} asks. ${fmt((v.adopted || 0) + (v.partly_adopted || 0))} adopted or partly.`], acts: full }; }
  if (n.kind === "org") { const rec = n.record || {}; return { title: clip(n.label, 80), lines: [`${rec.won || 0} went their way, ${rec.lost || 0} did not.`], acts: n.slug ? link("Scorecard", `/org/${n.slug}`, true) : full }; }
  if (n.kind === "section") {
    const sec = S.sections[n.key]?.[n.nid];
    const title = `${n.label} ${clip(n.title || sec?.title || "", 60)}`;
    if (sec) return { title, lines: [`${fmt(sec.passages)} passages in ${fmt(sec.letters)} letters cite it.`], acts: btn("See passages", "passages", true) + link("What changed", `/rewrite?rule=${n.key}`) };
    return { title, lines: [n.changed ? `${n.changed} paragraphs changed in the final rule.` : "No change in the final rule.", S.byKey[n.key].rule.sections ? "No comment passage cites it." : "Citing passages are not built for this rule."], acts: link("What changed", `/rewrite?rule=${n.key}`, true) };
  }
  return null;
}
function renderPanel() {
  const n = S.sel;
  if (!n) { panel.hidden = true; return; }
  if (S.pass) {
    const p = S.pass, it = p.items[p.i - p.offset];
    panel.innerHTML = `<button type="button" class="mp-x" data-act="close" aria-label="Close">×</button><div class="mp-k">${esc(n.label)} · ${p.i + 1} of ${fmt(p.total)}</div>
      <p class="mp-quote">${it ? esc(clip(it.text, 170)) : "Loading"}</p>
      <div class="mp-acts">${btn("Next", "pnext", true)}${p.i ? btn("Back", "pprev") : ""}${it?.url ? `<a class="mp-btn" href="${esc(it.url)}" target="_blank" rel="noopener">Letter</a>` : ""}</div>${docketCredit(S.byKey[n.key]?.rule)}`;
  } else {
    const c = panelFor(n);
    if (!c) { panel.hidden = true; return; }
    panel.innerHTML = `<button type="button" class="mp-x" data-act="close" aria-label="Close">×</button><h2>${esc(c.title)}</h2>
      ${c.lines.filter(Boolean).map((l) => `<p>${l}</p>`).join("")}${c.acts ? `<div class="mp-acts">${c.acts}</div>` : ""}`;
  }
  panel.hidden = false;
  placePanel();
}
function placePanel() {
  const n = S.sel;
  if (!n || panel.hidden) return;
  const w = panel.offsetWidth, h = panel.offsetHeight;
  let x, y;
  if (n.kind === "who") { x = n.p.sx + 16; y = n.p.sy - 10; }
  else if (n.kind === "rule" && detail(n) > 0.4) { x = 24; y = 84; }
  else { const r = n.kind === "rule" ? screenR(n) : Math.min((n.r || 2) * S.cam.k, 14); x = sx(n.x) + r + 16; y = sy(n.y) - 24; if (x + w > S.W - 16) x = sx(n.x) - r - 16 - w; }
  panel.style.transform = `translate(${Math.round(Math.max(12, Math.min(S.W - w - 12, x)))}px, ${Math.round(Math.max(72, Math.min(S.H - h - 96, y)))}px)`;
}
function select(n, { move = false } = {}) {
  S.sel = n; S.pass = null; S.dirty = true;
  renderPanel();
  $("#legend").hidden = !S.top.some((t) => t.kind === "rule" && t.rule.status === "ready" && detail(t) > 0.5) && !(n && n.kind === "rule" && n.rule.status === "ready");
  if (n && move) flyTo(n.id);
  if (S.me && n) beat({ page: "map", label: n.kind === "rule" ? n.rule.label : n.kind === "section" ? `${n.label} ${clip(n.title || "", 40)}` : clip(n.label || n.org?.name || "", 60), detail: n.nid || null, docket: n.key || n.rule?.key || null, href: "/home" });
}
async function passages(i) {
  const n = S.sel, sec = S.sections[n.key][n.nid];
  S.pass ||= { i: 0, offset: 0, items: [], total: sec.passages };
  const p = S.pass;
  p.i = Math.max(0, Math.min(p.total - 1, i));
  if (!p.items[p.i - p.offset]) {
    renderPanel();
    const d = await get(`/api/rule/${n.key}/passages?ref=${encodeURIComponent(sec.ref)}&offset=${p.i}&limit=10`);
    if (S.pass !== p || !d) return;
    p.offset = p.i; p.items = d.items; p.total = d.total;
  }
  renderPanel();
}
panel.addEventListener("click", async (e) => {
  const act = e.target.closest("[data-act]")?.dataset.act, n = S.sel;
  if (!act) return;
  if (act === "close") return select(null);
  if (act === "passages") return passages(0);
  if (act === "pnext") return passages(S.pass.i + 1);
  if (act === "pprev") return passages(S.pass.i - 1);
  if (act === "follow" || act === "follow-org") {
    const org = act === "follow-org", key = org ? n.org.slug : n.rule.key, map = org ? S.me.follow_orgs : S.me.follow;
    if (map[key]) { await send(`/api/watch/${encodeURIComponent(map[key])}`, "DELETE"); delete map[key]; }
    else if (await send("/api/watch", "POST", { kind: org ? "org" : "rule", key: org ? key : n.rule.docket, scope: "me" })) map[key] = `user:dev:${S.me.name.toLowerCase()}:${org ? "org" : "rule"}:${(org ? key : n.rule.docket).toLowerCase()}`;
    await refresh();
  }
  if (act === "request") {
    // Not send(): a refused request (the 3-request cap, a rule already built) must say why, not look like a dead click.
    const r = await teamFetch("/api/requests", { method: "POST", json: { docket: n.rule.docket, why: "", org: "" } }).catch(() => null);
    if (!r) toast("Can't reach the server. Try again.");
    else if (!r.ok) toast((await r.json().catch(() => ({}))).detail || "That request didn't go through.");
    await refresh();
  }
  renderPanel(); S.dirty = true;
});
async function refresh() {
  const d = await get("/api/map");
  if (!d) return;
  S.me = d.me;
  for (const r of d.rules) if (S.byKey[r.key]) { S.byKey[r.key].rule = r; S.byKey[r.key].r = ruleR(r); }
  if (S.sel?.kind === "rule") S.sel = S.byKey[S.sel.rule.key];
  S.dirty = true;
}

// ------------------------------------------------------------------ pointer
let drag = null;
cv.addEventListener("pointerdown", (e) => { drag = { x: e.clientX, y: e.clientY, cx: S.cam.x, cy: S.cam.y, moved: false }; cv.setPointerCapture(e.pointerId); });
cv.addEventListener("pointermove", (e) => {
  if (drag) {
    const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
    if (Math.abs(dx) + Math.abs(dy) > 4) drag.moved = true;
    if (drag.moved) { S.anim = null; S.cam.x = drag.cx - dx / S.cam.k; S.cam.y = drag.cy - dy / S.cam.k; S.dirty = true; }
    return;
  }
  const h = hit(e.clientX, e.clientY), tip = $("#tip");
  if (h?.id !== S.hover?.id) { S.hover = h; S.dirty = true; }
  cv.style.cursor = h ? "pointer" : "grab";
  const label = h && (h.kind === "who" ? h.p.name : h.kind === "torg" ? h.org.name : h.kind === "rule" ? (h.rule.status === "ready" ? "" : h.rule.title) : h.kind === "section" ? `${h.label} ${h.title || ""}` : h.label);
  tip.hidden = !label;
  if (label) { tip.textContent = clip(label, 84); tip.style.transform = `translate(${Math.min(e.clientX + 14, S.W - tip.offsetWidth - 8)}px, ${e.clientY + 16}px)`; }
});
cv.addEventListener("pointerup", (e) => {
  const d = drag; drag = null;
  if (!d || d.moved) return;
  const h = hit(e.clientX, e.clientY);
  if (!h) return select(null);
  select(h, { move: h.kind === "rule" && h.rule.status === "ready" && detail(h) < 0.5 });
});
cv.addEventListener("wheel", (e) => {
  e.preventDefault();
  S.anim = null;
  const f = Math.exp(-e.deltaY * (e.ctrlKey ? 0.012 : 0.0018)), k = Math.max(S.home.k * 0.7, Math.min(60, S.cam.k * f));
  const wx = S.cam.x + (e.clientX - S.W / 2) / S.cam.k, wy = S.cam.y + (e.clientY - S.H / 2) / S.cam.k;
  S.cam = { x: wx - (e.clientX - S.W / 2) / k, y: wy - (e.clientY - S.H / 2) / k, k };
  $("#legend").hidden = !S.top.some((t) => t.kind === "rule" && t.rule.status === "ready" && detail(t) > 0.5);
  S.dirty = true;
}, { passive: false });
$("#home-view").addEventListener("click", () => { select(null); fly(S.home); });

// ------------------------------------------------------------------ the bar: search, or ask Iris
const bar = $("#bar input"), hits = $("#hits");
let found = [], at = 0, seq = 0, timer = null;
function localHits(q) {
  const out = [];
  for (const t of S.top) {
    const hay = t.kind === "rule" ? `${t.rule.label} ${t.rule.title} ${t.rule.docket}` : `${t.org.acronym || ""} ${t.org.name}`;
    if (hay.toLowerCase().includes(q)) out.push({ id: t.id, label: t.kind === "rule" ? t.rule.title : t.org.name, hint: t.kind === "rule" ? "Rule" : "Organization" });
  }
  return out;
}
function showHits() {
  hits.hidden = !found.length;
  hits.innerHTML = found.map((h, i) => `<button type="button" data-i="${i}" class="${i === at ? "on" : ""}"><span>${esc(clip(h.label, 64))}</span><em>${esc(h.hint)}</em></button>`).join("");
}
async function search() {
  const q = bar.value.trim().toLowerCase(), mine = ++seq;
  if (q.length < 2) { found = []; return showHits(); }
  found = localHits(q).slice(0, 6); at = 0; showHits();
  const d = await get(`/api/find?q=${encodeURIComponent(q)}`);
  if (mine !== seq || !d) return;
  const have = new Set(found.map((f) => f.id));
  for (const o of d.orgs || []) if (!have.has(`torg:${o.slug}`)) found.push({ org: o, label: o.name, hint: "Organization" });
  for (const it of d.items || []) found.push({ id: `${it.rule}|${it.id}`, rule: it.rule, label: it.label, hint: `${it.rule} ${it.kind}` });
  found = found.slice(0, 7); showHits();
}
function pick(h) {
  if (!h) { if (S.agent && bar.value.trim()) location.href = `/rule/LCRI?tab=ask&q=${encodeURIComponent(bar.value.trim())}`; return; }
  found = []; showHits(); bar.blur();
  if (h.org) {  // not on the top level: find its square inside a rule, else open the scorecard
    for (const key of h.org.rules) {
      const n = Object.values(S.graphs[key]?.nodes || {}).find((x) => x.kind === "org" && x.slug === h.org.slug);
      if (n) return select(nodeOf(`${key}|${n.id}`), { move: true });
    }
    location.href = `/org/${h.org.slug}`; return;
  }
  const n = nodeOf(h.id);
  if (n) select(n, { move: true });
  else if (h.rule) { select(S.byKey[h.rule], { move: true }); }
}
bar.addEventListener("input", () => { clearTimeout(timer); timer = setTimeout(search, 140); });
bar.addEventListener("keydown", (e) => {
  if (e.key === "ArrowDown" || e.key === "ArrowUp") { e.preventDefault(); at = (at + (e.key === "ArrowDown" ? 1 : found.length - 1)) % Math.max(1, found.length); showHits(); }
  if (e.key === "Enter") pick(found[at]);
  if (e.key === "Escape") { bar.value = ""; found = []; showHits(); bar.blur(); }
});
hits.addEventListener("pointerdown", (e) => { const b = e.target.closest("[data-i]"); if (b) { e.preventDefault(); pick(found[+b.dataset.i]); } });
addEventListener("keydown", (e) => {
  if ((e.key === "k" && (e.metaKey || e.ctrlKey)) || (e.key === "/" && document.activeElement !== bar)) { e.preventDefault(); bar.focus(); bar.select(); }
  if (e.key === "Escape" && document.activeElement !== bar) { if (S.sel) select(null); else fly(S.home); }
});

// ------------------------------------------------------------------ boot
async function boot() {
  siteHeader($("#top"), { active: "map" });
  try { await initAuth(); accountWidget($("#account")); } catch { /* dev identities work without sign-in */ }
  await whoami();
  const d = await get("/api/map");
  if (!d) { $("#bar input").placeholder = "Can't reach the server"; return; }
  S.rules = d.rules; S.me = d.me;
  layout(d);
  resize();
  S.home = fit();
  S.cam = { ...S.home };
  addEventListener("resize", () => { resize(); S.home = fit(); });
  $("#legend").innerHTML = ["adopted", "partly_adopted", "already_required", "clarified", "declined"].map((k) => `<span><i style="background:${VERDICT[k].c}"></i>${VERDICT[k].l}</span>`).join("");
  requestAnimationFrame(frame);
  document.fonts?.ready.then(() => { S.dirty = true; });
  get("/api/health").then((h) => { S.agent = !!h && h.agent !== false; bar.placeholder = S.agent ? "Search, or ask Iris" : "Search rules, organizations, topics"; });
  await Promise.all(S.top.filter((t) => t.kind === "rule" && t.rule.status === "ready").map((t) => loadGraph(t.rule.key)));
  if (S.me) { beat({ page: "map", label: "The map", href: "/home" }); setInterval(() => { if (!document.hidden) refresh(); }, 10000); }
  // deep links: ?rule=LCRI opens a rule, &n=sec:141.84 picks a node on it, &passages=1 opens its passages
  const q = new URLSearchParams(location.search), key = q.get("rule"), t = key && S.byKey[key];
  if (t) {
    const nid = q.get("n");
    if (t.rule.status === "ready") S.cam = ruleView(t);
    if (nid && t.rule.sections && !S.sections[key]) await new Promise((r) => setTimeout(r, 600));
    const n = nid ? nodeOf(`${key}|${nid}`) : t;
    if (n) { select(n); if (nid) { const v = ruleView(t); const z = +(q.get("zoom") || 1.25); S.cam = { x: (n.x + v.x) / 2, y: (n.y + v.y) / 2, k: v.k * z }; } if (q.get("passages") && S.sections[key]?.[nid]) await passages(0); }
    $("#legend").hidden = t.rule.status !== "ready";
    S.dirty = true;
  }
  window.__map = S;
}
boot();
