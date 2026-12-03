// Odds Lab: a what-if simulator. Pick a real ask, change who backs it, watch the modelled chance move.
// Every number comes from odds-data.json (built by tools/odds/build.py). No server calls.
import "./pages.css";
import "./account.css";
import "./odds.css";
import { initAuth, accountWidget } from "./auth.js";
import { esc, siteHeader, initShared } from "./shared.js";
import D from "./odds-data.json";

const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const Q = new URLSearchParams(location.search);
const REDUCED = matchMedia("(prefers-reduced-motion: reduce)").matches || Q.has("static");
const DEFAULT = "PFAS-2.4-7";

const TOK = [
  { k: "state", name: "State agency", icon: '<path d="M4 20h16M6 20V10m4 10V10m4 10V10m4 10V10M3 10l9-6 9 6z"/>' },
  { k: "advocacy", name: "Advocacy group", icon: '<path d="M4 10v4h3l7 4V6l-7 4H4zm13-1.5a4 4 0 0 1 0 7"/>' },
  { k: "utility", name: "Water utility", icon: '<path d="M12 3.5s6 6.3 6 10.5a6 6 0 0 1-12 0c0-4.2 6-10.5 6-10.5z"/>' },
  { k: "trade", name: "Trade association", icon: '<path d="M4 8h16v11H4zM9 8V5h6v3M4 13h16"/>' },
];
const VERD = { adopted: ["Adopted", "won"], partly_adopted: ["Partly adopted", "partly"], declined: ["Declined", "lost"] };
const RULE = { PFAS: "PFAS rule, 2024", LCRI: "Lead and Copper Rule Improvements, 2024" };
const BY_ID = new Map(D.asks.map((a, i) => [a.id, i]));
const SMAX = 1000, LMAX = Math.log1p(SMAX);

// ------------------------------------------------------------------ model
const sig = (z) => 1 / (1 + Math.exp(-z));
const logit = (p) => Math.log(p / (1 - p));
const dot = (b, x) => { let s = 0; for (let i = 0; i < x.length; i++) s += b[i] * x[i]; return s; };
const xvec = (f, n, tb) => [1, f[0], f[1], f[2], f[3], Math.log1p(n), logit(tb)];
function predict(f, n, tb) {
  const x = xvec(f, n, tb);
  const ps = D.draws.map((b) => sig(dot(b, x))).sort((a, b) => a - b);
  const q = (t) => ps[Math.min(ps.length - 1, Math.max(0, Math.round(t * (ps.length - 1))))];
  return { p: sig(dot(D.beta, x)), lo: q(0.05), hi: q(0.95) };
}

// ------------------------------------------------------------------ state
const S = { i: 0, f: [0, 0, 0, 0], n: 0 };
const ask = () => D.asks[S.i];
const filed = () => predict(ask().f, ask().n, ask().tb);
const changed = () => S.n !== ask().n || S.f.some((v, k) => v !== ask().f[k]);

// ------------------------------------------------------------------ gauge geometry
const G = { w: 600, h: 318, cx: 300, cy: 286, r: 236 };
const pt = (p, r = G.r) => { const a = Math.PI * (1 - p); return [G.cx + r * Math.cos(a), G.cy - r * Math.sin(a)]; };
const arc = (a, b, r = G.r) => { const [x0, y0] = pt(a, r), [x1, y1] = pt(b, r); return `M${x0.toFixed(1)} ${y0.toFixed(1)}A${r} ${r} 0 0 1 ${x1.toFixed(1)} ${y1.toFixed(1)}`; };
function gaugeSvg() {
  const ticks = [0, 0.25, 0.5, 0.75, 1].map((t) => {
    const [x0, y0] = pt(t, G.r - 22), [x1, y1] = pt(t, G.r - 32), [lx, ly] = pt(t, G.r - 50);
    return `<line class="tk" x1="${x0}" y1="${y0}" x2="${x1}" y2="${y1}"/><text class="tl" x="${lx}" y="${ly + 4}" text-anchor="middle">${t * 100}</text>`;
  }).join("");
  const minor = Array.from({ length: 21 }, (_, k) => k / 20).filter((t) => (t * 4) % 1).map((t) => { const [x0, y0] = pt(t, G.r - 22), [x1, y1] = pt(t, G.r - 27); return `<line class="tk m" x1="${x0}" y1="${y0}" x2="${x1}" y2="${y1}"/>`; }).join("");
  return `<svg class="gauge" viewBox="0 0 ${G.w} ${G.h}" role="img" aria-label="Chance EPA adopts this ask">
    <defs><linearGradient id="og" gradientUnits="userSpaceOnUse" x1="${G.cx - G.r}" y1="0" x2="${G.cx + G.r}" y2="0">
      <stop offset="0" stop-color="#ff6b6b"/><stop offset=".5" stop-color="#f5c451"/><stop offset="1" stop-color="#3ddc97"/></linearGradient></defs>
    <path class="trk" d="${arc(0, 1)}"/>
    <path class="val" id="g-val" d="${arc(0, 0.001)}"/>
    <path class="band" id="g-band" d=""/>
    <g id="g-caps"></g>
    ${minor}${ticks}
    <g id="g-filed"><line x1="0" y1="0" x2="0" y2="0"/><text></text></g>
    <circle id="g-bead" r="8.5"/>
  </svg>`;
}

// spring-animated values: p, lo, hi
const A = { p: 0, lo: 0, hi: 0, vp: 0, vlo: 0, vhi: 0, tp: 0, tlo: 0, thi: 0, raf: 0, t: 0 };
function drawGauge() {
  const p = Math.min(0.999, Math.max(0.001, A.p)), lo = Math.min(0.999, Math.max(0.001, A.lo)), hi = Math.min(0.999, Math.max(0.001, A.hi));
  $("#g-val").setAttribute("d", arc(0, p));
  $("#g-band").setAttribute("d", arc(lo, hi, G.r + 20));
  $("#g-caps").innerHTML = [lo, hi].map((t) => { const [x0, y0] = pt(t, G.r + 14), [x1, y1] = pt(t, G.r + 26); return `<line x1="${x0.toFixed(1)}" y1="${y0.toFixed(1)}" x2="${x1.toFixed(1)}" y2="${y1.toFixed(1)}"/>`; }).join("");
  const [nx, ny] = pt(p);
  $("#g-bead").setAttribute("cx", nx.toFixed(1)); $("#g-bead").setAttribute("cy", ny.toFixed(1));
  $("#pct").textContent = Math.round(A.p * 100);
  $("#pct-wrap").style.setProperty("--pc", `color-mix(in srgb, ${A.p < 0.5 ? "#ff6b6b" : "#f5c451"} ${Math.round((1 - Math.abs(A.p - (A.p < 0.5 ? 0 : 0.5)) * 2) * 100)}%, ${A.p < 0.5 ? "#f5c451" : "#3ddc97"})`);
  $("#band-txt").textContent = `${Math.round(A.lo * 100)} to ${Math.round(A.hi * 100)}%`;
}
function tick(now) {
  const dt = Math.min(0.032, (now - A.t) / 1000 || 0.016); A.t = now;
  let moving = false;
  for (const [k, stiff, damp] of [["p", 150, 13], ["lo", 110, 17], ["hi", 110, 17]]) {
    const v = "v" + k, t = "t" + k;
    A[v] += (stiff * (A[t] - A[k]) - damp * A[v]) * dt; A[k] += A[v] * dt;
    if (Math.abs(A[t] - A[k]) > 0.0004 || Math.abs(A[v]) > 0.002) moving = true; else { A[k] = A[t]; A[v] = 0; }
  }
  drawGauge();
  A.raf = moving ? requestAnimationFrame(tick) : 0;
}
function aim(r) {
  A.tp = r.p; A.tlo = r.lo; A.thi = r.hi;
  if (REDUCED) { A.p = r.p; A.lo = r.lo; A.hi = r.hi; drawGauge(); return; }
  if (!A.raf) { A.t = performance.now(); A.raf = requestAnimationFrame(tick); }
}

// ------------------------------------------------------------------ render
const pts = (d) => (d >= 0 ? "+" : "−") + Math.abs(Math.round(d * 100));
const dots = (f) => `<span class="bd">${TOK.map((t, k) => `<i class="${f[k] ? "on" : ""}" style="--c:var(--${t.k})" title="${t.name}${f[k] ? "" : ": no"}"></i>`).join("")}</span>`;

function shell() {
  return `<section class="lab">
    <div class="stage">
      <div class="pick">
        <div class="kick"><span>Odds Lab</span> Pick a real ask. Change who backs it. Watch the odds.</div>
        <div class="search"><svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg>
          <input id="q" type="text" placeholder="Search ${D.n.toLocaleString()} real asks" autocomplete="off" spellcheck="false" aria-label="Search asks" />
          <button type="button" id="dice" title="Random declined ask" aria-label="Random declined ask"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="4" y="4" width="16" height="16" rx="3.5"/><circle cx="9" cy="9" r="1" fill="currentColor"/><circle cx="15" cy="15" r="1" fill="currentColor"/><circle cx="15" cy="9" r="1" fill="currentColor"/><circle cx="9" cy="15" r="1" fill="currentColor"/></svg></button>
          <div class="results" id="results" hidden></div></div>
      </div>
      <div class="askcard" id="askcard"></div>
      <div class="dial" id="drop">
        <div class="gw">${gaugeSvg()}
<div class="pctw" id="pct-wrap"><b id="pct">0</b><i>%</i></div></div>
        <div class="cap">chance EPA adopts it · likely range <span id="band-txt"></span></div>
        <div class="delta" id="delta"></div>
      </div>
      <div class="play">
        <div class="zone on" id="dock"><em>Backing this ask</em><div class="slots" data-zone="1"></div><span class="hint">Drag a backer here</span></div>
        <div class="zone" id="bench"><em>Not backing</em><div class="slots" data-zone="0"></div></div>
      </div>
      <div class="sign">
        <label for="sl">Signers</label>
        <div class="slw"><input id="sl" type="range" min="0" max="100" step="0.5" /><i id="sl-mark" title="As filed"></i></div>
        <b id="sl-n">0</b>
        <button type="button" id="reset" class="reset">Reset</button>
      </div>
    </div>
    <aside class="near"><div class="near-h"><b>Nearest real cases</b><span id="near-sum"></span></div><div id="near"></div></aside>
  </section>
  <p class="fine" id="fine"></p>`;
}

function renderAsk() {
  const a = ask(), [vl, vc] = VERD[a.v];
  $("#askcard").innerHTML = `<div class="am"><span class="vp ${vc}">EPA: ${vl.toLowerCase()}</span><span>${esc(RULE[a.r])}</span><span class="tp">${esc(a.t)}</span></div>
    <h1>${esc(a.l)}</h1>${a.q ? `<p class="aq" title="${esc(a.q)}">EPA: “${esc(a.q)}”</p>` : ""}`;
  $("#near").innerHTML = a.nn.map(([j, s], k) => {
    const b = D.asks[j], [bl, bc] = VERD[b.v];
    const who = b.o.length ? b.o.slice(0, 2).map((o) => esc(o[0])).join(", ") + (b.no > 2 ? ` +${b.no - 2}` : "") : "No named organization";
    return `<button type="button" class="nc ${bc}" data-i="${j}" style="--d:${k * 60}ms">
      <div class="nc-t"><span class="vp ${bc}">${bl}</span><span class="sim" title="Similarity of the two asks">${Math.round(s * 100)}% alike</span></div>
      <div class="nc-l">${esc(b.l)}</div>
      <div class="nc-b">${dots(b.f)}<span class="who">${who}</span><span class="ns">${b.n} ${b.n === 1 ? "signer" : "signers"}</span></div></button>`;
  }).join("");
  const won = a.nn.filter(([j]) => D.asks[j].v !== "declined").length;
  $("#near-sum").innerHTML = a.nn.map(([j]) => `<i class="${VERD[D.asks[j].v][1]}"></i>`).join("") + `<em>${won} of 5 adopted</em>`;
  const fl = filed(), [x0, y0] = pt(fl.p, G.r - 16), [x1, y1] = pt(fl.p, G.r + 9), [tx, ty] = pt(fl.p, G.r + 40);
  const gl = $("#g-filed line"); gl.setAttribute("x1", x0); gl.setAttribute("y1", y0); gl.setAttribute("x2", x1); gl.setAttribute("y2", y1);
  const gt = $("#g-filed text"); gt.setAttribute("x", tx); gt.setAttribute("y", ty + 4); gt.setAttribute("text-anchor", fl.p < 0.42 ? "end" : fl.p > 0.58 ? "start" : "middle"); gt.textContent = `as filed ${Math.round(fl.p * 100)}%`;
  $("#sl-mark").style.left = (Math.log1p(a.n) / LMAX) * 100 + "%";
}

function update({ place = true } = {}) {
  const a = ask(), r = predict(S.f, S.n, a.tb), fl = filed();
  aim(r);
  const d = r.p - fl.p, dl = $("#delta");
  dl.textContent = changed() ? `${pts(d)} pts vs as filed` : "as filed";
  dl.className = "delta" + (!changed() ? " same" : d >= 0 ? " up" : " down");
  $("#g-filed").classList.toggle("show", changed() && Math.abs(d) > 0.03);
  $("#sl").value = (Math.log1p(S.n) / LMAX) * 100;
  $("#sl").style.setProperty("--f", (Math.log1p(S.n) / LMAX) * 100 + "%");
  $("#sl-n").textContent = S.n.toLocaleString();
  $("#reset").disabled = !changed();
  // each token shows what flipping it would do right now
  $$(".tok").forEach((el) => {
    const k = +el.dataset.k, f2 = S.f.slice(); f2[k] = 1 - f2[k];
    const on = S.f[k] ? r.p - predict(f2, S.n, a.tb).p : predict(f2, S.n, a.tb).p - r.p;
    $("small", el).textContent = pts(on) + " pts";
    el.classList.toggle("on", !!S.f[k]);
    el.setAttribute("aria-pressed", S.f[k] ? "true" : "false");
  });
  if (place) placeTokens();
  $("#dock").classList.toggle("empty", !S.f.some(Boolean));
}

// move tokens into their zone, animating from where they were (FLIP)
function placeTokens() {
  const toks = $$(".tok"), first = toks.map((el) => el.getBoundingClientRect());
  const act = document.activeElement;
  toks.forEach((el) => { el.style.transition = "none"; el.style.transform = ""; });
  for (const z of [0, 1]) { const box = $(`.slots[data-zone="${z}"]`); TOK.forEach((_, k) => { if (!!S.f[k] === !!z) box.appendChild(toks.find((el) => +el.dataset.k === k)); }); }
  if (act && act.classList.contains("tok")) act.focus({ preventScroll: true });
  if (REDUCED) return;
  toks.forEach((el, i) => {
    const b = el.getBoundingClientRect(), dx = first[i].left - b.left, dy = first[i].top - b.top;
    if (!dx && !dy) { el.style.transition = ""; return; }
    el.style.transform = `translate(${dx}px,${dy}px)`;
    requestAnimationFrame(() => requestAnimationFrame(() => { el.style.transition = "transform .42s cubic-bezier(.2,1.25,.35,1)"; el.style.transform = ""; }));
  });
}

function setAsk(i, { keep = false } = {}) {
  S.i = i; const a = ask();
  if (!keep) { S.f = a.f.slice(); S.n = a.n; }
  renderAsk(); update();
  const u = new URL(location.href); u.searchParams.set("ask", a.id); u.searchParams.delete("demo");
  history.replaceState(null, "", u);
}

// ------------------------------------------------------------------ interaction
function tokens() {
  $(`.slots[data-zone="0"]`).innerHTML = TOK.map((t, k) => `<button type="button" class="tok" data-k="${k}" style="--c:var(--${t.k})" aria-pressed="false" title="Drag onto the ask, or click">
    <span class="disc"><svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${t.icon}</svg></span>
    <b>${t.name}</b><small></small></button>`).join("");
  $$(".tok").forEach((el) => {
    let sx = 0, sy = 0, drag = false, down = false;
    const inside = (e, node) => { const r = node.getBoundingClientRect(); return e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom; };
    const over = (e) => inside(e, $("#drop")) || inside(e, $("#dock"));
    el.addEventListener("pointerdown", (e) => { if (e.button) return; down = true; drag = false; sx = e.clientX; sy = e.clientY; el.setPointerCapture(e.pointerId); });
    el.addEventListener("pointermove", (e) => {
      if (!down) return;
      const dx = e.clientX - sx, dy = e.clientY - sy;
      if (!drag && Math.hypot(dx, dy) > 6) { drag = true; el.classList.add("drag"); el.style.transition = "none"; document.body.classList.add("odds-dragging"); }
      if (!drag) return;
      el.style.transform = `translate(${dx}px,${dy}px) scale(1.08)`;
      const o = over(e); $("#drop").classList.toggle("hot", o); $("#dock").classList.toggle("hot", o);
      // live preview while hovering: the dial swings before you let go
      const k = +el.dataset.k, want = o ? 1 : 0;
      if (S.f[k] !== want) { S.f[k] = want; if (want) S.n = Math.max(S.n, S.f.reduce((a, b) => a + b, 0)); update({ place: false }); }
    });
    const end = (e) => {
      if (!down) return; down = false;
      const k = +el.dataset.k;
      if (drag) { S.f[k] = over(e) ? 1 : 0; el.classList.remove("drag"); document.body.classList.remove("odds-dragging"); $("#drop").classList.remove("hot"); $("#dock").classList.remove("hot"); }
      else S.f[k] = 1 - S.f[k];
      if (S.f[k]) S.n = Math.max(S.n, S.f.reduce((a, b) => a + b, 0));
      drag = false; update();
    };
    el.addEventListener("pointerup", end);
    el.addEventListener("pointercancel", end);
    el.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); down = true; drag = false; end(e); } });
    el.addEventListener("click", (e) => e.preventDefault());
  });
}

function search() {
  const q = $("#q"), box = $("#results");
  let hits = [], sel = 0;
  const show = () => {
    const words = q.value.toLowerCase().split(/\s+/).filter(Boolean);
    hits = [];
    if (words.length) for (let i = 0; i < D.asks.length && hits.length < 7; i++) { const s = (D.asks[i].l + " " + D.asks[i].t + " " + D.asks[i].r).toLowerCase(); if (words.every((w) => s.includes(w))) hits.push(i); }
    sel = 0;
    box.hidden = !words.length;
    box.innerHTML = hits.length ? hits.map((i, n) => `<button type="button" class="${n === sel ? "sel" : ""}" data-i="${i}"><i class="${VERD[D.asks[i].v][1]}"></i><span>${esc(D.asks[i].l)}</span><em>${D.asks[i].r}</em></button>`).join("") : `<p>No ask matches.</p>`;
  };
  const go = (i) => { q.value = ""; box.hidden = true; q.blur(); setAsk(i); };
  q.addEventListener("input", show);
  q.addEventListener("keydown", (e) => {
    if (e.key === "Escape") { q.value = ""; box.hidden = true; q.blur(); }
    if (e.key === "Enter" && hits.length) go(hits[sel]);
    if (e.key === "ArrowDown" || e.key === "ArrowUp") { e.preventDefault(); if (!hits.length) return; sel = (sel + (e.key === "ArrowDown" ? 1 : hits.length - 1)) % hits.length; $$("button", box).forEach((b, n) => b.classList.toggle("sel", n === sel)); }
  });
  box.addEventListener("pointerdown", (e) => { const b = e.target.closest("button"); if (b) { e.preventDefault(); go(+b.dataset.i); } });
  q.addEventListener("blur", () => setTimeout(() => { box.hidden = true; }, 120));
  q.addEventListener("focus", () => { if (q.value) show(); });
  const declined = D.asks.map((a, i) => i).filter((i) => D.asks[i].v === "declined" && D.asks[i].q);
  $("#dice").addEventListener("click", () => setAsk(declined[Math.floor(Math.random() * declined.length)]));
}

function fine() {
  const h = D.holdout[0], f = (x) => x.toFixed(2);
  const g = D.holdout[1], pc = (x) => Math.round(x * 100) + "%";
  $("#fine").title = `Other direction, trained on ${g.train}, tested on ${g.test}: AUC ${f(g.model.auc)} against ${f(g.topic_only.auc)}. Calling every ${h.test} ask at a 50% cut gets ${pc(h.acc_model)} right. Always guessing declined gets ${pc(h.acc_always_no)}.`;
  $("#fine").innerHTML = `Logistic model on ${D.n.toLocaleString()} decided asks. Trained on ${h.train}, tested on ${h.test}: AUC ${f(h.model.auc)}, against ${f(h.topic_only.auc)} from the topic alone. A weak signal. Range covers 90% of ${D.draws.length} bootstrap refits. <b>Correlation, not cause.</b>`;
}

// ------------------------------------------------------------------ boot
siteHeader($("#top"));
const main = $("#main");
main.classList.add("odds");
document.body.classList.add("odds-page");
if (REDUCED) document.body.classList.add("odds-static");
main.innerHTML = shell();
tokens(); search(); fine();
$("#sl").addEventListener("input", (e) => { S.n = Math.max(S.f.reduce((a, b) => a + b, 0), Math.round(Math.expm1((+e.target.value / 100) * LMAX))); update({ place: false }); });
$("#reset").addEventListener("click", () => setAsk(S.i));
$("#near").addEventListener("click", (e) => { const b = e.target.closest(".nc"); if (b) setAsk(+b.dataset.i); });
const demo = Q.has("demo");
setAsk(BY_ID.get(Q.get("ask")) ?? BY_ID.get(DEFAULT) ?? 0);
if (demo) {
  // preset what-if: add a state agency and an advocacy group
  const go = () => { S.f[0] = 1; S.f[1] = 1; S.n = Math.max(S.n, S.f.reduce((a, b) => a + b, 0)); update(); };
  if (REDUCED) go(); else setTimeout(go, 900);
}
try {
  await initAuth();
  accountWidget($("#account"));
} catch { /* reads fine signed out */ }
initShared("odds");
