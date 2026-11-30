// The Rematch: asks made on both lead rules (2021 and 2024) and what EPA said each time.
// Every pair and number comes from rematch-data.json (built by tools/rematch/build.py).
import "./pages.css";
import "./account.css";
import "./rematch.css";
import { initAuth, accountWidget } from "./auth.js";
import { esc, fmt, siteHeader, initShared, VERDICT } from "./shared.js";
import D from "./rematch-data.json";

const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const Q = new URLSearchParams(location.search);
const REDUCED = matchMedia("(prefers-reduced-motion: reduce)").matches || Q.has("static");
const NS = "http://www.w3.org/2000/svg";
const svg = (tag, attrs = {}, text) => {
  const el = document.createElementNS(NS, tag);
  for (const k in attrs) el.setAttribute(k, attrs[k]);
  if (text != null) el.textContent = text;
  return el;
};

const FLOW = {
  won: { l: "Won the rematch", s: "No in 2021. Yes in 2024.", c: "#3ddc97" },
  lost: { l: "Lost it", s: "Yes in 2021. No in 2024.", c: "#ff6b6b" },
  same: { l: "Same answer", s: "EPA held its line.", c: "#8b9bb4" },
};
const VORDER = ["adopted", "partly_adopted", "already_required", "clarified", "declined"];
const STAKE = { state: "#6ea8ff", local: "#6ea8ff", utility: "#2fd4e6", trade: "#f59e6b", advocacy: "#ff7ab6", industry: "#c084fc", federal: "#facc15", academic: "#94a3b8" };
const STAKE_NAME = { state: "State agency", local: "Local government", utility: "Water utility", trade: "Trade association", advocacy: "Advocacy group", industry: "Industry", federal: "Federal", academic: "Academic", individual: "Individual", campaign: "Campaign", other: "Other" };
const P = D.pairs;
const byId = Object.fromEntries(P.map((p) => [p.id, p]));
const pill = (v) => `<span class="pill" style="--vc:${VERDICT[v].c}">${VERDICT[v].l}</span>`;

const S = { mode: Q.get("group") === "topic" ? "topic" : "verdict", solo: FLOW[Q.get("show")] ? Q.get("show") : null, hover: null, open: null, y: {}, drawn: false };

// ------------------------------------------------------------------ page
siteHeader($("#top"));
$("#main").className = "rm";
$("#main").innerHTML = `
  <section class="rm-top">
    <div class="rm-title">
      <div class="eyebrow">Lead in drinking water, 2021 and 2024</div>
      <h1>The Rematch</h1>
      <p>EPA wrote the lead rule twice. ${D.n} asks came back. Click a ribbon.</p>
    </div>
    <div class="rm-flows" role="group" aria-label="Filter by outcome">
      ${["won", "lost", "same"].map((k) => `<button class="rm-flow" data-flow="${k}" style="--fc:${FLOW[k].c}" aria-pressed="false"
        title="Yes means adopted or partly adopted. Click to show only these. Click again for all.">
        <b>${D.counts[k]}</b><span><strong>${FLOW[k].l}</strong><em>${FLOW[k].s}</em></span></button>`).join("")}
    </div>
  </section>
  <section class="rm-stage" id="stage">
    <div class="rm-seg" role="group" aria-label="Group ribbons by">
      <button data-mode="verdict">By answer</button><button data-mode="topic">By topic</button>
    </div>
    <svg id="chart" role="img" aria-label="Each ribbon links an ask from the 2021 rule to the same ask in the 2024 rule."></svg>
    <div class="rm-tip" id="tip" hidden></div>
  </section>
  <section class="rm-list" id="list"></section>
  <div class="rm-split" id="split" hidden></div>`;

// ------------------------------------------------------------------ layout
const stage = $("#stage"), chart = $("#chart"), tip = $("#tip");
let G = {}; // geometry of the current layout

function layout(mode, W, H) {
  const side = Math.max(190, Math.min(300, W * 0.2));
  const x0 = side, x1 = W - side, top = 72, bottom = 16;
  const keyA = (p) => (mode === "verdict" ? p.a.verdict : p.theme);
  const keyB = (p) => (mode === "verdict" ? p.b.verdict : p.theme);
  let order;
  if (mode === "verdict") order = VORDER;
  else {
    const n = {};
    P.forEach((p) => (n[p.theme] = (n[p.theme] || 0) + 1));
    order = Object.keys(n).sort((a, b) => n[b] - n[a] || a.localeCompare(b));
  }
  const rank = Object.fromEntries(order.map((k, i) => [k, i]));
  const fr = { won: 0, lost: 1, same: 2 };
  const groups = (key, other) => {
    const g = order.map((k) => ({ k, items: P.filter((p) => key(p) === k) })).filter((g) => g.items.length);
    g.forEach((x) => x.items.sort((a, b) => rank[other(a)] - rank[other(b)] || fr[a.flow] - fr[b.flow] || P.indexOf(a) - P.indexOf(b)));
    return g;
  };
  const ga = groups(keyA, keyB), gb = groups(keyB, keyA);
  const ng = Math.max(ga.length, gb.length);
  const avail = H - top - bottom;
  let gap = mode === "verdict" ? 22 : 8, t = 0;
  for (let i = 0; i < 4; i++) {
    t = Math.max(3, Math.min(12, (avail - (ng - 1) * gap) / P.length));
    if (mode === "topic") gap = Math.max(6, 14.5 - t); // a one-ribbon topic still gets room for its label
  }
  const place = (gs) => {
    const total = P.length * t + (gs.length - 1) * gap;
    let y = top + Math.max(0, (H - top - bottom - total) / 2);
    const ys = {};
    gs.forEach((g) => {
      g.y = y; g.h = g.items.length * t;
      g.items.forEach((p, i) => (ys[p.id] = y + (i + 0.5) * t));
      y += g.h + gap;
    });
    return ys;
  };
  const ya = place(ga), yb = place(gb);
  return { W, H, x0, x1, t, ga, gb, mode, top, y: Object.fromEntries(P.map((p) => [p.id, [ya[p.id], yb[p.id]]])) };
}

const BAR = 9;
const d = (g, y) => {
  const a = g.x0 + BAR + 3, b = g.x1 - BAR - 3, m = (a + b) / 2;
  return `M${a},${y[0].toFixed(1)}C${m},${y[0].toFixed(1)} ${m},${y[1].toFixed(1)} ${b},${y[1].toFixed(1)}`;
};

function build() {
  const r = stage.getBoundingClientRect();
  if (r.width < 760) return;
  const g = (G = layout(S.mode, r.width, r.height));
  chart.setAttribute("viewBox", `0 0 ${g.W} ${g.H}`);
  chart.innerHTML = "";
  const heads = svg("g", { class: "rm-heads" });
  heads.append(
    svg("text", { x: g.x0 + BAR, y: 34, "text-anchor": "end", class: "yr" }, "2021"),
    svg("text", { x: g.x0 + BAR, y: 54, "text-anchor": "end", class: "rl" }, "Lead and Copper Rule Revisions"),
    svg("text", { x: g.x1 - BAR, y: 34, class: "yr" }, "2024"),
    svg("text", { x: g.x1 - BAR, y: 54, class: "rl" }, "Lead and Copper Rule Improvements"),
  );
  const ribbons = svg("g", { class: "rm-ribbons" }), hits = svg("g", { class: "rm-hits" }), blocks = svg("g", { class: "rm-blocks", id: "blocks" });
  // gray under, colored on top
  [...P].sort((a, b) => (a.flow === "same" ? 0 : 1) - (b.flow === "same" ? 0 : 1)).forEach((p) => {
    const path = svg("path", { d: d(g, g.y[p.id]), class: `rb ${p.flow}`, "data-id": p.id, "stroke-width": Math.max(1.5, g.t - 1.4), pathLength: 1 });
    ribbons.append(path);
    hits.append(svg("path", { d: d(g, g.y[p.id]), class: "hit", "data-id": p.id, "stroke-width": Math.max(g.t, 6), tabindex: 0, role: "button", "aria-label": `${p.a.label}. ${VERDICT[p.a.verdict].l} in 2021, ${VERDICT[p.b.verdict].l} in 2024.` }));
  });
  chart.append(heads, ribbons, blocks, hits);
  drawBlocks(g);
  S.y = g.y;
  if (!S.drawn && !REDUCED) {
    // ribbons draw themselves left to right, top to bottom
    const order = [...P].sort((a, b) => g.y[a.id][0] - g.y[b.id][0]);
    order.forEach((p, i) => {
      const el = $(`.rb[data-id="${CSS.escape(p.id)}"]`, chart);
      el.style.strokeDasharray = 1; el.style.strokeDashoffset = 1;
      el.animate([{ strokeDashoffset: 1 }, { strokeDashoffset: 0 }], { duration: 900, delay: 150 + i * 14, easing: "cubic-bezier(.2,.7,.2,1)", fill: "forwards" })
        .finished.then(() => { el.style.strokeDasharray = ""; el.style.strokeDashoffset = ""; }).catch(() => {});
    });
  }
  S.drawn = true;
  paint();
}

function drawBlocks(g) {
  const blocks = $("#blocks");
  blocks.innerHTML = "";
  const minLabel = 12;
  [[g.ga, g.x0, "end", -10], [g.gb, g.x1 - BAR, "start", BAR + 10]].forEach(([gs, x, anchor, dx]) => {
    let lastY = -99;
    gs.forEach((grp) => {
      const c = g.mode === "verdict" ? VERDICT[grp.k].c : "#6f7a90";
      blocks.append(svg("rect", { x, y: grp.y + 0.7, width: BAR, height: Math.max(1.5, grp.h - 1.4), rx: 2.5, fill: c, class: "blk" }));
      const cy = grp.y + grp.h / 2;
      if (cy - lastY < minLabel) return;
      lastY = cy;
      const tx = svg("text", { x: x + dx, y: cy, "text-anchor": anchor, "dominant-baseline": "central", class: "gl" + (g.mode === "verdict" ? " big" : "") });
      const name = g.mode === "verdict" ? VERDICT[grp.k].l : grp.k;
      if (anchor === "end") tx.append(svg("tspan", { class: "n" }, grp.items.length + "  "), svg("tspan", {}, name));
      else tx.append(svg("tspan", {}, name), svg("tspan", { class: "n" }, "  " + grp.items.length));
      blocks.append(tx);
    });
  });
}

// morph ribbons between groupings
let raf = 0;
function regroup(mode) {
  if (mode === S.mode) return;
  S.mode = mode;
  sync();
  const r = stage.getBoundingClientRect();
  if (r.width < 760) return;
  const from = S.y, g = layout(mode, r.width, r.height);
  G = g;
  const blocks = $("#blocks");
  blocks.style.opacity = 0;
  const t0 = performance.now(), dur = REDUCED ? 0 : 850;
  cancelAnimationFrame(raf);
  const els = {};
  $$(".rb, .hit", chart).forEach((el) => (els[el.dataset.id] ||= []).push(el));
  const step = (now) => {
    const u = dur ? Math.min(1, (now - t0) / dur) : 1, e = u < 0.5 ? 4 * u * u * u : 1 - Math.pow(-2 * u + 2, 3) / 2;
    const cur = {};
    P.forEach((p) => {
      const a = from[p.id], b = g.y[p.id];
      cur[p.id] = [a[0] + (b[0] - a[0]) * e, a[1] + (b[1] - a[1]) * e];
      const path = d(g, cur[p.id]);
      els[p.id].forEach((el) => el.setAttribute("d", path));
    });
    S.y = cur;
    if (u < 1) raf = requestAnimationFrame(step);
    else { $$(".rb", chart).forEach((el) => el.setAttribute("stroke-width", Math.max(1.5, g.t - 1.4))); drawBlocks(g); blocks.style.opacity = 1; }
  };
  setTimeout(() => (raf = requestAnimationFrame(step)), REDUCED ? 0 : 160);
}

// ------------------------------------------------------------------ state to pixels
const visible = (p) => !S.solo || p.flow === S.solo;
function paint() {
  const focus = S.hover || S.open;
  $$(".rb", chart).forEach((el) => {
    const p = byId[el.dataset.id];
    el.classList.toggle("off", !visible(p));
    el.classList.toggle("on", focus === p.id);
    el.classList.toggle("dim", !!focus && focus !== p.id);
  });
  $$(".hit", chart).forEach((el) => el.classList.toggle("off", !visible(byId[el.dataset.id])));
  $$(".rm-flow").forEach((b) => { const on = S.solo === b.dataset.flow; b.classList.toggle("on", on); b.classList.toggle("mute", !!S.solo && !on); b.setAttribute("aria-pressed", on); });
  $$(".rm-seg button").forEach((b) => b.classList.toggle("on", b.dataset.mode === S.mode));
  $$(".rm-row").forEach((el) => (el.hidden = !visible(byId[el.dataset.id])));
}
function sync() {
  const q = new URLSearchParams();
  if (S.open) q.set("pair", S.open);
  if (S.solo) q.set("show", S.solo);
  if (S.mode === "topic") q.set("group", "topic");
  if (Q.has("static")) q.set("static", "");
  const s = q.toString().replace(/%3A/g, ":").replace(/%7E/g, "~").replace(/=(&|$)/g, "$1");
  history.replaceState(null, "", location.pathname + (s ? "?" + s : ""));
  paint();
}

// ------------------------------------------------------------------ hover card
function showTip(p, ev) {
  tip.hidden = false;
  tip.style.setProperty("--fc", FLOW[p.flow].c);
  tip.innerHTML = `<div class="tf">${FLOW[p.flow].l}</div>
    <div class="tr"><i>2021</i>${pill(p.a.verdict)}<p>${esc(p.a.label)}</p></div>
    <div class="tr"><i>2024</i>${pill(p.b.verdict)}<p>${esc(p.b.label)}</p></div>`;
  const r = stage.getBoundingClientRect(), w = tip.offsetWidth, h = tip.offsetHeight;
  let x = ev.clientX - r.left + 16, y = ev.clientY - r.top + 16;
  if (x + w > r.width - 8) x = ev.clientX - r.left - w - 16;
  if (y + h > r.height - 8) y = Math.max(8, ev.clientY - r.top - h - 16);
  tip.style.transform = `translate(${Math.max(8, x)}px, ${y}px)`;
}
chart.addEventListener("pointermove", (ev) => {
  const el = ev.target.closest?.(".hit");
  const id = el ? el.dataset.id : null;
  if (id !== S.hover) { S.hover = id; paint(); }
  if (id) showTip(byId[id], ev); else tip.hidden = true;
});
chart.addEventListener("pointerleave", () => { S.hover = null; tip.hidden = true; paint(); });
chart.addEventListener("click", (ev) => { const el = ev.target.closest?.(".hit"); if (el) open(el.dataset.id); });
chart.addEventListener("keydown", (ev) => { if (ev.key === "Enter" && ev.target.classList?.contains("hit")) open(ev.target.dataset.id); });

// ------------------------------------------------------------------ split view
const split = $("#split");
function card(year, rule, s, extra) {
  const v = VERDICT[s.verdict];
  return `<article class="sp-card" style="--vc:${v.c}">
    <header><b>${year}</b><span>${rule}</span>${pill(s.verdict)}</header>
    <div class="sp-where">${esc(s.chapter)}</div>
    <h2>${esc(s.label)}</h2>
    ${s.quote ? `<blockquote><i>EPA said</i>${esc(s.quote)}</blockquote>` : ""}
    <div class="sp-change${s.change ? " yes" : ""}"><i>Final rule</i>${s.change ? esc(s.change) : "No change tied to this ask."}</div>
    ${extra}
  </article>`;
}
function open(id) {
  const p = byId[id];
  if (!p) return;
  S.open = id; S.hover = null; tip.hidden = true;
  const f = FLOW[p.flow];
  const orgs = p.b.orgs.map((o) => `<span class="sp-org" style="--sc:${STAKE[o.stakeholder] || "#6f7a90"}" title="${esc(o.label)} · ${STAKE_NAME[o.stakeholder] || "Other"}"><i></i><span>${esc(o.label)}</span></span>`).join("");
  const more = p.b.n_orgs - p.b.orgs.length;
  const kinds = [...new Set(p.b.orgs.map((o) => o.stakeholder))].filter((k) => STAKE[k]);
  const pushed = p.b.n_orgs
    ? `<div class="sp-orgs"><div class="sp-oh"><i>Who pushed it in 2024</i><span>${fmt(p.b.for)} commenters for${p.b.against ? `, ${fmt(p.b.against)} against` : ""}</span></div>
        <div class="sp-chips">${orgs}${more > 0 ? `<span class="sp-more">+${more} more</span>` : ""}</div>
        <div class="sp-key">${kinds.map((k) => `<span style="--sc:${STAKE[k]}"><i></i>${STAKE_NAME[k]}</span>`).join("")}</div></div>`
    : `<div class="sp-orgs"><div class="sp-oh"><i>Who pushed it in 2024</i><span>${p.b.for ? fmt(p.b.for) + " commenters, none named" : "No named backers"}</span></div></div>`;
  const list = P.filter(visible), i = list.indexOf(p);
  split.style.setProperty("--fc", f.c);
  split.innerHTML = `<div class="sp-box" role="dialog" aria-modal="true" aria-label="${esc(f.l)}">
    <div class="sp-bar">
      <div class="sp-flow"><b>${f.l}</b><span>${VERDICT[p.a.verdict].l} in 2021. ${VERDICT[p.b.verdict].l} in 2024.</span></div>
      <div class="sp-nav">${i >= 0 ? `<span>${i + 1} of ${list.length}</span>` : ""}<button data-go="-1" aria-label="Previous">←</button><button data-go="1" aria-label="Next">→</button><button data-close aria-label="Close">✕</button></div>
    </div>
    <div class="sp-grid">
      ${card("2021", "Lead and Copper Rule Revisions", p.a, `<div class="sp-orgs none"><div class="sp-oh"><i>Who pushed it in 2021</i><span>EPA's 2021 response names no commenters.</span></div></div>`)}
      <div class="sp-link" aria-hidden="true" style="--ca:${VERDICT[p.a.verdict].c};--cb:${VERDICT[p.b.verdict].c}"><i></i></div>
      ${card("2024", "Lead and Copper Rule Improvements", p.b, pushed)}
    </div></div>`;
  split.hidden = false;
  requestAnimationFrame(() => split.classList.add("in"));
  sync();
}
function close() {
  if (!S.open) return;
  S.open = null;
  split.classList.remove("in");
  split.hidden = true;
  sync();
}
function go(dir) {
  const list = P.filter(visible);
  if (!list.length) return;
  const i = list.findIndex((p) => p.id === S.open);
  open(list[(i + dir + list.length) % list.length].id);
}
split.addEventListener("click", (ev) => {
  if (ev.target === split || ev.target.closest("[data-close]")) return close();
  const b = ev.target.closest("[data-go]");
  if (b) go(+b.dataset.go);
});
addEventListener("keydown", (ev) => {
  if (!S.open) return;
  if (ev.key === "Escape") close();
  if (ev.key === "ArrowRight") go(1);
  if (ev.key === "ArrowLeft") go(-1);
});

// ------------------------------------------------------------------ controls
$$(".rm-flow").forEach((b) => b.addEventListener("click", () => { S.solo = S.solo === b.dataset.flow ? null : b.dataset.flow; sync(); }));
$$(".rm-seg button").forEach((b) => b.addEventListener("click", () => regroup(b.dataset.mode)));

// phones get a plain list of the same pairs
$("#list").innerHTML = [...P].sort((a, b) => "won lost same".indexOf(a.flow) - "won lost same".indexOf(b.flow)).map((p) => `
  <button class="rm-row" data-id="${esc(p.id)}" style="--fc:${FLOW[p.flow].c}">
    <span class="rf">${FLOW[p.flow].l}</span><strong>${esc(p.b.label)}</strong>
    <span class="rv"><i>2021</i>${pill(p.a.verdict)}<i>2024</i>${pill(p.b.verdict)}</span></button>`).join("");
$("#list").addEventListener("click", (ev) => { const r = ev.target.closest(".rm-row"); if (r) open(r.dataset.id); });

let rz = 0;
new ResizeObserver(() => { clearTimeout(rz); rz = setTimeout(build, 80); }).observe(stage);
build();
if (byId[Q.get("hover")]) { // a fixed hover state, for screenshots
  const r = stage.getBoundingClientRect(), y = G.y?.[Q.get("hover")];
  S.hover = Q.get("hover"); paint();
  if (y) showTip(byId[S.hover], { clientX: r.left + r.width / 2, clientY: r.top + (y[0] + y[1]) / 2 });
}
if (byId[Q.get("pair")]) open(Q.get("pair"));
else if (Q.has("demo")) open("3.1:1~5.9.3:0");

(async () => {
  try { await initAuth(); if ($("#account")) accountWidget($("#account")); } catch { /* reads fine signed out */ }
})();
initShared("rematch");
