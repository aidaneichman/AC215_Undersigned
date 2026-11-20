// Who gets heard: what moves EPA, measured across every ask with a decision and named backers.
// Every number on the page comes from heard-data.json.
import "./pages.css";
import "./account.css";
import "./heard.css";
import { initAuth, accountWidget } from "./auth.js";
import { esc, fmt, siteHeader, initShared } from "./shared.js";
import D from "./heard-data.json";

const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
// ?static draws every finished state at once, for print and screenshots
const REDUCED = matchMedia("(prefers-reduced-motion: reduce)").matches || new URLSearchParams(location.search).has("static");

// ------------------------------------------------------------------ formatting
const MINUS = "−";
const sgn = (x, d = 1) => (x < 0 ? MINUS : "+") + Math.abs(x).toFixed(d);
const num = (x) => {
  const a = Math.abs(x), s = a > 0 && a < 1 ? a.toFixed(1) : String(Math.round(a));
  return (x < 0 && s !== "0" ? MINUS : "") + s;
};
const rng = (lo, hi) => `${num(lo)} to ${num(hi)}`;
const pc = (x) => Math.round(x * 100) + "%";
const pc1 = (x) => (x * 100).toFixed(1) + "%";
const clear = (lo, hi) => lo > 0 || hi < 0;

const backer = (k) => D.backers.find((b) => b.key === k);
const STATE = backer("has_state"), ADV = backer("has_adv"), SIGN = backer("log_sup");
const COLOR = { has_state: "state", has_adv: "advocacy", has_util: "utility", has_trade: "trade", log_sup: "ink-hi" };
const RULES = Object.keys(D.rules);
const RULE_NAME = { PFAS: "PFAS (2024)", LCRI: "Lead and Copper Rule Improvements (2024)" };

// ------------------------------------------------------------------ chart parts
const SCALE = { min: -15, max: 35, ticks: [-10, 0, 10, 20, 30] };
const xpos = (v, sc) => ((v - sc.min) / (sc.max - sc.min)) * 100;
const grid = (sc) => sc.ticks.map((t) => `<i class="g${t === 0 ? " z" : ""}" style="left:${xpos(t, sc).toFixed(2)}%"></i>`).join("");
const ticks = (sc) => sc.ticks.map((t) => `<em style="left:${xpos(t, sc).toFixed(2)}%">${t === 0 ? "0" : sgn(t, 0)}</em>`).join("");
const axis = (sc) => `<div class="fr fax" aria-hidden="true"><div class="fl"></div><div class="ft">${ticks(sc)}</div><div class="fv"></div></div>`;
const head = (sc) => `<div class="fr fhd" aria-hidden="true"><div class="fl"></div><div class="ft"><em class="l" style="right:${(100 - xpos(0, sc)).toFixed(2)}%">less likely</em><em class="r" style="left:${xpos(0, sc).toFixed(2)}%">more likely to be adopted</em></div><div class="fv"></div></div>`;

// rows: { label, sub, pts, lo, hi, color }
function forest(rows, sc = SCALE, { header = true } = {}) {
  const body = rows.map((r, i) => {
    const sig = clear(r.lo, r.hi);
    const l = xpos(r.lo, sc), w = xpos(r.hi, sc) - l;
    return `<div class="fr ${sig ? "sig" : "ns"}" style="--c:var(--${sig ? r.color || "ink-hi" : "mute"});--d:${i * 110}ms">
      <div class="fl"><b>${esc(r.label)}</b>${r.sub ? `<span>${esc(r.sub)}</span>` : ""}</div>
      <div class="ft">${grid(sc)}<i class="ci" style="left:${l.toFixed(2)}%;width:${w.toFixed(2)}%"></i><i class="pt" style="left:${xpos(r.pts, sc).toFixed(2)}%"></i></div>
      <div class="fv"><b>${sgn(r.pts)} pts</b><span>${sig ? "range " : "no clear effect · "}${rng(r.lo, r.hi)}</span></div>
    </div>`;
  }).join("");
  return `<div class="forest">${header ? head(sc) : ""}${body}${axis(sc)}</div>`;
}

// bars of raw adoption rates: { label, v, n, hot }
function rates(rows, max = 0.5) {
  return `<div class="rates">${rows.map((r, i) => `<div class="rt${r.hot ? " hot" : ""}" style="--d:${i * 140}ms">
    <div class="rt-l"><b>${esc(r.label)}</b><span>${fmt(r.n)} asks</span></div>
    <div class="rt-b"><i style="width:${((r.v / max) * 100).toFixed(1)}%"></i><em style="left:${((r.v / max) * 100).toFixed(1)}%">${pc(r.v)}</em></div>
  </div>`).join("")}</div>`;
}

const kicker = (n, t) => `<div class="hk"><span>${n}</span>${esc(t)}</div>`;

// ------------------------------------------------------------------ sections
function hero() {
  const won = Math.round(D.n_asks * D.base_win);
  return `<section class="hero">
    <div class="hk"><span>Finding</span>${fmt(D.n_asks)} asks · ${fmt(D.n_topics)} topics · ${RULES.length} rules</div>
    <h1>Who gets heard.</h1>
    <p class="hero-lede">EPA moves when a <b class="c-state">state agency</b> or an <b class="c-adv">advocacy group</b> is behind an ask. How the comment is written does not move it. More signers, if anything, goes with slightly less.</p>
    <div class="hero-stats">
      <div class="hstat c-adv"><b data-count="${Math.round(ADV.pts)}">${sgn(Math.round(ADV.pts), 0)}</b><span><i>points</i>when an advocacy group is behind the ask</span></div>
      <div class="hstat c-state"><b data-count="${Math.round(STATE.pts)}">${sgn(Math.round(STATE.pts), 0)}</b><span><i>points</i>when a state agency is behind the ask</span></div>
      <div class="hstat quiet"><b>${pc(D.base_win)}</b><span><i>baseline</i>of all asks are adopted or partly adopted</span></div>
    </div>
    <figure class="field" id="field">
      <div class="field-lab"><div class="fl-won"><b>${fmt(won)}</b> adopted or partly adopted</div><div class="fl-lost"><b>${fmt(D.n_asks - won)}</b> declined</div></div>
      <canvas role="img" aria-label="${fmt(D.n_asks)} dots, one per ask. ${fmt(won)} were adopted or partly adopted. ${fmt(D.n_asks - won)} were declined."></canvas>
      <figcaption>One dot per ask. ${fmt(D.n_asks)} asks from ${RULES.map((r) => `${esc(r)} (${fmt(D.rules[r])})`).join(" and ")}, each with an EPA decision and named backers.</figcaption>
    </figure>
  </section>`;
}

function secBackers() {
  const rows = D.backers.map((b) => ({
    label: b.label.replace(/\s*\(.*\)$/, ""), color: COLOR[b.key], pts: b.pts, lo: b.lo, hi: b.hi,
    sub: b.n_with ? `behind ${fmt(b.n_with)} asks, ${pc(b.raw_with)} adopted` : "each time the signer count doubles",
  }));
  return `<section class="hs rv" id="backers">
    ${kicker("01", "Who is behind it")}
    <h2>A state agency or an advocacy group changes the odds.</h2>
    <p class="hp">An advocacy group behind an ask adds <b>${sgn(ADV.pts)} points</b> to the chance EPA adopts it. A state agency adds <b>${sgn(STATE.pts)}</b>. Water utilities and trade associations show no clear effect. More signers do not help. If anything, each doubling goes with <b>${sgn(SIGN.pts)}</b>.</p>
    <figure class="fig">${forest(rows)}
      <figcaption>Dot: the estimate, in percentage points of the chance EPA adopts. Bar: the 95% range. A bar that crosses zero means no clear effect. Each row compares asks on the same EPA response topic, with the other backer types and the signer count held fixed.</figcaption>
    </figure>
  </section>`;
}

function secTrap() {
  const w = D.writing.find((x) => /section/i.test(x.label)) || D.writing[0];
  const rest = D.writing.filter((x) => x !== w);
  const sc = SCALE;
  return `<section class="hs rv" id="trap">
    ${kicker("02", "The trap")}
    <h2>Citing a rule section looks like a winning move.</h2>
    <p class="hp">Pool every ask and the ones that cite a section of the rule win <b>${pc(w.raw_with)}</b> of the time. The rest win <b>${pc(w.raw_without)}</b>. Now compare only asks on the same topic.</p>
    <figure class="fig trap" id="trapfig" data-state="raw">
      ${rates([{ label: "Cites a rule section", v: w.raw_with, n: w.n_with, hot: true }, { label: "Does not", v: w.raw_without, n: w.n_without }])}
      <div class="trap-gap">
        <div class="trap-read">
          <div class="seg" role="group" aria-label="Comparison"><button type="button" data-s="raw">All asks pooled</button><button type="button" data-s="fe">Same topic only</button></div>
          <div class="trap-num"><b id="trapnum"></b><span>pts</span></div>
          <p id="trapcap"></p>
        </div>
        <div class="forest solo">
          <div class="fr"><div class="ft">${grid(sc)}<i class="ci" id="trapci"></i><i class="pt" id="trappt"></i></div></div>
          <div class="fr fax" aria-hidden="true"><div class="ft">${ticks(sc)}</div></div>
        </div>
      </div>
      <figcaption>Writing features are measured on the ${fmt(D.writing_n)} asks where EPA quoted an excerpt. Some topics draw more section citations and also more adoptions, and that inflates the pooled gap.</figcaption>
    </figure>
    <h3 class="h3">The other three writing habits show nothing.</h3>
    <figure class="fig">${forest(rest.map((x) => ({ label: x.label, sub: `${pc(x.raw_with)} adopted with, ${pc(x.raw_without)} without`, pts: x.pts, lo: x.lo, hi: x.hi })), SCALE, { header: false })}</figure>
  </section>`;
}

function secCoalition() {
  const c = D.coalition_raw, max = Math.ceil(Math.max(...c.map((x) => x.win)) * 10) / 10;
  const a = D.coalition_fe.alone, k = D.coalition_fe.controlled;
  return `<section class="hs rv" id="coalitions">
    ${kicker("03", "Coalitions?")}
    <h2>Broad coalitions win more. Breadth is not why.</h2>
    <p class="hp">The win rate climbs from <b>${pc(c[0].win)}</b> to <b>${pc(c[c.length - 1].win)}</b> as more kinds of stakeholder join an ask. That looks like a case for building a wide coalition.</p>
    <figure class="fig">
      <div class="cols" style="--basen:${(D.base_win / max).toFixed(3)}">
        <div class="cols-base"><span>all asks ${pc(D.base_win)}</span></div>
        ${c.map((x, i) => `<div class="col${i === c.length - 1 ? " hot" : ""}" style="--h:${((x.win / max) * 100).toFixed(1)}%;--d:${i * 110}ms"><div class="col-plot"><i><em>${pc(x.win)}</em></i></div><b>${esc(x.groups)}</b><span>${fmt(x.n)} asks</span></div>`).join("")}
      </div>
      <figcaption>Share adopted or partly adopted, by how many kinds of stakeholder group backed the ask. Dashed line: all asks, ${pc(D.base_win)}.</figcaption>
    </figure>
    <p class="hp">Then account for who is in the coalition. Once you know whether a state agency or an advocacy group is on board, backing from two or more kinds of group is worth <b>${sgn(k[0])} points</b>, range ${rng(k[1], k[2])}. It was who, not how many kinds.</p>
    <figure class="fig">${forest([
      { label: "Two or more kinds of group", sub: "before accounting for who", pts: a[0], lo: a[1], hi: a[2] },
      { label: "Two or more kinds of group", sub: "state and advocacy held fixed", pts: k[0], lo: k[1], hi: k[2] },
    ])}</figure>
  </section>`;
}

function secOpposition() {
  const o = D.opposition;
  return `<section class="hs rv" id="opposition">
    ${kicker("04", "Opposition")}
    <h2>Opposition is not fatal.</h2>
    <p class="hp">Asks that another commenter argued against win <b>${pc(o.raw_opposed)}</b> of the time. Unopposed asks win <b>${pc(o.raw_unopposed)}</b>. Within the same topic the difference is <b>${sgn(o.fe[0])} points</b>, with no clear effect either way.</p>
    <figure class="fig">
      ${rates([{ label: "Someone argued against it", v: o.raw_opposed, n: o.n_opposed, hot: true }, { label: "Nobody argued against it", v: o.raw_unopposed, n: o.n_unopposed }])}
      <div class="fig-rule"></div>
      ${forest([{ label: "Opposed vs unopposed", sub: "same topic", pts: o.fe[0], lo: o.fe[1], hi: o.fe[2] }], SCALE, { header: false })}
    </figure>
  </section>`;
}

function secRules() {
  const sc = { min: -15, max: 50, ticks: [0, 20, 40] };
  const order = [...RULES].sort((a, b) => D.rules[b] - D.rules[a]);
  const weak = [];
  const panels = order.map((r) => {
    const p = D.per_rule[r];
    const rows = [["has_adv", ADV], ["has_state", STATE]].map(([key, b]) => {
      if (!clear(p[key][1], p[key][2])) weak.push(`${r} ${b.label.toLowerCase()}`);
      return { label: b.label, color: COLOR[key], pts: p[key][0], lo: p[key][1], hi: p[key][2] };
    });
    return `<div class="panel"><div class="panel-h"><b>${esc(RULE_NAME[r] || r)}</b><span>${fmt(D.rules[r])} asks</span></div>${forest(rows, sc, { header: false })}</div>`;
  }).join("");
  const note = weak.length
    ? `The ${esc(weak.join(" and the "))} range crosses zero. With ${fmt(Math.min(...RULES.map((r) => D.rules[r])))} asks that estimate is too wide to call on its own.`
    : "All four ranges stay above zero.";
  return `<section class="hs rv" id="rules">
    ${kicker("05", "Holds in both rules")}
    <h2>The pattern shows up in both rules.</h2>
    <p class="hp">Split the data by rule and every estimate points the same way. ${note}</p>
    <figure class="fig panels">${panels}</figure>
  </section>`;
}

function secAction() {
  return `<section class="hs rv" id="you">
    ${kicker("06", "What this means for you")}
    <div class="cta">
      <div>
        <h2>Find a state agency or an advocacy group making the same ask.</h2>
        <p class="hp">Who stands behind an ask matters more than how many sign it or how it is worded. Before you file, look for one of those two making your point, and say so in your comment.</p>
        <div class="cta-btns"><a class="h-btn solid" href="/rule/LCRI?tab=coach">Check a draft</a><a class="h-btn" href="/">Commenter scorecards</a></div>
      </div>
      <ol class="cta-list">
        <li><b>Look first.</b> See which state agencies and advocacy groups already asked for what you want.</li>
        <li><b>Do not count heads.</b> More signers went with slightly lower odds here.</li>
        <li><b>Same topic, same question.</b> Every number here compares asks EPA answered together.</li>
      </ol>
    </div>
  </section>`;
}

function secNotes() {
  const method = [
    `One row per ask on ${RULES.map((r) => esc(RULE_NAME[r] || r)).join(" and ")} where EPA adopted, partly adopted or declined it, and the commenters who argued for it are named. That gives ${fmt(D.n_asks)} asks.`,
    "Outcome: adopted or partly adopted, versus declined.",
    `Each effect compares asks on the same EPA response topic. In statistics terms: topic fixed effects, ${fmt(D.n_topics)} topics, standard errors clustered by topic.`,
    "A backer type is compared with asks that lack it, holding the other backer types and the signer count fixed. Bars show 95% ranges, in percentage points of the chance EPA adopts.",
    "The Lead and Copper Rule Revisions (2021) are left out. EPA did not name commenters there.",
  ];
  const limits = [
    "This is correlation, not cause.",
    "Two rules, both about drinking water.",
    "Writing features are keyword patterns over the excerpts EPA chose to quote.",
    "What makes a state agency weigh more, such as expertise or having to implement the rule, is not separated here.",
  ];
  const list = (a) => `<ol class="plain">${a.map((t, i) => `<li><span>${String(i + 1).padStart(2, "0")}</span><p>${t}</p></li>`).join("")}</ol>`;
  return `<section class="hs rv notes" id="limits">
    <div><div class="hk"><span>Method</span>How this was measured</div>${list(method)}</div>
    <div><div class="hk"><span>Limits</span>What this cannot tell you</div>${list(limits)}</div>
  </section>`;
}

// ------------------------------------------------------------------ hero dot field
function dotField(fig) {
  const cv = $("canvas", fig), ctx = cv.getContext("2d"), labs = $(".field-lab", fig);
  const n = D.n_asks, won = Math.round(n * D.base_win);
  const css = getComputedStyle($("#main"));
  const C = { won: css.getPropertyValue("--yes").trim(), lost: css.getPropertyValue("--no").trim(), idle: css.getPropertyValue("--asked").trim() };
  let seed = 20261120;
  const rnd = () => (seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296;
  const perm = [...Array(n).keys()];
  for (let i = n - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [perm[i], perm[j]] = [perm[j], perm[i]]; }
  const lag = perm.map(() => rnd() * 0.35);
  let G = null, t = REDUCED ? 1 : 0;

  function layout() {
    const w = cv.clientWidth, dpr = Math.min(2, window.devicePixelRatio || 1);
    const p0 = w >= 900 ? 12.5 : w >= 560 ? 10 : 7.5;
    const rows = Math.ceil(n / Math.floor(w / p0));
    const gc = Math.ceil(won / rows), rc = Math.ceil((n - won) / rows), gap = p0 * 2.2;
    const pitch = (w - gap) / (gc + rc), h = Math.ceil(rows * pitch);
    cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr); cv.style.height = h + "px";
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const p1 = w / Math.ceil(n / rows);
    const a = new Float32Array(n * 4);
    for (let k = 0; k < n; k++) {
      const s = perm[k], kk = k < won ? k : k - won;
      a[k * 4] = Math.floor(s / rows) * p1 + p1 / 2; a[k * 4 + 1] = (s % rows) * pitch + pitch / 2;
      a[k * 4 + 2] = Math.floor(kk / rows) * pitch + pitch / 2 + (k < won ? 0 : gc * pitch + gap); a[k * 4 + 3] = (kk % rows) * pitch + pitch / 2;
    }
    G = { a, w, h, r: Math.max(1.6, pitch * 0.3) };
    $(".fl-won", labs).style.minWidth = Math.round(gc * pitch + gap) + "px";
  }
  function draw() {
    const { a, w, h, r } = G;
    ctx.clearRect(0, 0, w, h);
    const tint = Math.min(1, t / 0.22);
    for (const pass of [0, 1]) {
      ctx.beginPath();
      for (let k = pass ? won : 0, end = pass ? n : won; k < end; k++) {
        let m = Math.min(1, Math.max(0, (t - 0.25 - lag[k]) / 0.4));
        m = m < 0.5 ? 4 * m * m * m : 1 - Math.pow(-2 * m + 2, 3) / 2;
        const x = a[k * 4] + (a[k * 4 + 2] - a[k * 4]) * m, y = a[k * 4 + 1] + (a[k * 4 + 3] - a[k * 4 + 1]) * m;
        ctx.moveTo(x + r, y); ctx.arc(x, y, r, 0, 6.2832);
      }
      if (tint < 1) { ctx.globalAlpha = 1; ctx.fillStyle = C.idle; ctx.fill(); }
      ctx.globalAlpha = tint; ctx.fillStyle = pass ? C.lost : C.won; ctx.fill(); ctx.globalAlpha = 1;
    }
  }
  function play() {
    if (REDUCED) { fig.classList.add("done"); return; }
    const t0 = performance.now(), dur = 2300;
    const f = (now) => {
      t = Math.min(1, Math.max(0, (now - t0) / dur)); draw();
      if (t > 0.8) fig.classList.add("done");
      if (t < 1) requestAnimationFrame(f);
    };
    requestAnimationFrame(f);
  }
  layout(); draw();
  if (REDUCED) fig.classList.add("done");
  let rz = 0, lastW = cv.clientWidth;
  addEventListener("resize", () => { clearTimeout(rz); rz = setTimeout(() => { if (cv.clientWidth !== lastW) { lastW = cv.clientWidth; layout(); draw(); } }, 120); });
  setTimeout(play, 350);
}

// ------------------------------------------------------------------ the trap: pooled gap first, then within topic
function trap(fig) {
  const w = D.writing.find((x) => /section/i.test(x.label)) || D.writing[0];
  const gap = (w.raw_with - w.raw_without) * 100, sc = SCALE;
  const ci = $("#trapci"), pt = $("#trappt"), numEl = $("#trapnum"), cap = $("#trapcap");
  let cur = gap, raf = 0, touched = false;
  function set(s) {
    fig.dataset.state = s;
    $$(".seg button", fig).forEach((b) => b.classList.toggle("on", b.dataset.s === s));
    const raw = s === "raw", lo = raw ? 0 : w.lo, hi = raw ? gap : w.hi, to = raw ? gap : w.pts;
    ci.style.left = xpos(lo, sc).toFixed(2) + "%"; ci.style.width = (xpos(hi, sc) - xpos(lo, sc)).toFixed(2) + "%";
    pt.style.left = xpos(to, sc).toFixed(2) + "%";
    cap.innerHTML = raw
      ? `The pooled gap: ${pc1(w.raw_with)} against ${pc1(w.raw_without)}. It looks like citing works.`
      : `Same topic, same question. The range runs from ${num(w.lo)} to ${num(w.hi)} and crosses zero. <b>No clear effect.</b>`;
    cancelAnimationFrame(raf);
    if (REDUCED) { cur = to; numEl.textContent = sgn(to); return; }
    const from = cur, t0 = performance.now();
    numEl.textContent = sgn(cur);
    const f = (now) => {
      const p = Math.min(1, Math.max(0, (now - t0) / 900)), e = 1 - Math.pow(1 - p, 3);
      cur = from + (to - from) * e; numEl.textContent = sgn(cur);
      if (p < 1) raf = requestAnimationFrame(f);
    };
    raf = requestAnimationFrame(f);
  }
  $$(".seg button", fig).forEach((b) => b.addEventListener("click", () => { touched = true; set(b.dataset.s); }));
  set(REDUCED ? "fe" : "raw");
  return () => setTimeout(() => { if (!touched) set("fe"); }, 2200);
}

function countUp(el) {
  const to = +el.dataset.count;
  if (REDUCED || !to) return;
  const t0 = performance.now();
  const f = (now) => { const p = Math.min(1, Math.max(0, (now - t0) / 1100)), e = 1 - Math.pow(1 - p, 3); el.textContent = sgn(Math.round(to * e), 0); if (p < 1) requestAnimationFrame(f); };
  requestAnimationFrame(f);
}

// ------------------------------------------------------------------ boot
function render() {
  const main = $("#main");
  main.classList.add("heard");
  if (REDUCED) document.documentElement.classList.add("heard-static");
  document.title = "Who gets heard · Oversight";
  main.innerHTML = hero() + secBackers() + secTrap() + secCoalition() + secOpposition() + secRules() + secAction() + secNotes();

  dotField($("#field"));
  $$("[data-count]").forEach(countUp);
  const armTrap = trap($("#trapfig"));

  const seen = (el) => { if (el.classList.contains("in")) return; el.classList.add("in"); if (el.id === "trapfig") armTrap(); };
  const targets = $$(".rv, .fig");
  if (REDUCED || !("IntersectionObserver" in window)) { targets.forEach(seen); return; }
  document.documentElement.classList.add("rv-on");
  const io = new IntersectionObserver((es) => es.forEach((e) => { if (e.isIntersecting) { seen(e.target); io.unobserve(e.target); } }), { rootMargin: "0px 0px -10% 0px", threshold: 0.05 });
  targets.forEach((el) => io.observe(el));
  // anything already on screen at load is shown without waiting for the observer
  requestAnimationFrame(() => targets.forEach((el) => { const r = el.getBoundingClientRect(); if (r.top < innerHeight * 0.9 && r.bottom > 0) { seen(el); io.unobserve(el); } }));
}

siteHeader($("#top"));
render();
try {
  await initAuth();
  accountWidget($("#account"));
} catch { /* the page reads fine signed out */ }
initShared("heard");
