// A guided tour of the Oversight map, in the style of the tutorial video: numbered chapters, a card for
// each step, the part of the page it is about lit up, and the chapter rail along the bottom.
// It runs once on a first visit and again from "Take the tour" under the rule's name.
//
// The map page (main.js) exposes window.__og = { st, select, clearSelection, vp }; the tour uses it to
// open a real ask and to find where its dot is on screen. Nothing here changes what the map does.
import "./tour.css";

const SEEN = "ov-tour";
const REDUCED = matchMedia("(prefers-reduced-motion: reduce)").matches;
const $ = (s) => document.querySelector(s);
const wait = (ms) => new Promise((r) => setTimeout(r, REDUCED ? Math.min(ms, 120) : ms));
const clickTab = (name) => $(`#tabs [data-tab="${name}"]`)?.click();

// The ask the Inspect step opens: the most-backed ask that changed the rule.
function exampleAsk() {
  const nodes = Object.values(window.__og?.st?.nodes || {});
  const asks = nodes.filter((n) => n.kind === "ask" && n.changed && n.verdict === "adopted");
  return asks.sort((a, b) => (b.for || 0) - (a.for || 0))[0]?.id || null;
}

// Each step: its chapter, a title, the text (**bold** for the action), what to light up, and what to do first.
const STEPS = [
  { ch: "Read the map", title: "Every dot is one ask", text: "This ring holds everything commenters asked the agency for on this rule. **Each dot is one ask**, grouped in columns by topic, in the order the agency answered them.",
    target: null, before: () => { window.__og?.clearSelection?.(); clickTab("ask"); } },
  { ch: "Read the map", title: "The colors are the agency's answer", text: "**Green** adopted, **amber** partly adopted, **purple** already in the rule, **grey** explained with no change, **red** declined. A **ringed dot** changed the final rule's text.",
    target: "#legend .lg-row" },
  { ch: "Inspect", title: "Click a dot to inspect it", text: "**Click** any dot. Inspect shows the agency's answer **in its own words**, checked word for word against its response document, what the final rule says, and who argued for and against. Squares are commenters, diamonds are rule sections.",
    target: "#panel", dot: true,
    before: async () => { const id = exampleAsk(); if (id) { window.__og.select(id); await wait(750); } clickTab("inspect"); } },
  { ch: "Filter", title: "Filter by the agency's answer", text: "**Click a color** to keep only those asks. **Changed the final rule** keeps the ringed ones. **Argued by** narrows to one group, such as utilities or states. Then **See the list** opens every ask behind the filter.",
    target: "#legend", before: () => { window.__og?.clearSelection?.(); } },
  { ch: "Search", title: "Search anything on the map", text: "**Type** a commenter, a topic or a § section, or **press ⌘K** (Ctrl K). Pick a result to fly to it.",
    target: "#searchbox" },
  { ch: "Move around", title: "Zoom, pan and reset", text: "**Scroll** to zoom in on a topic, **drag** to move around, and **Reset view** brings the whole ring back. **Esc** clears a selection.",
    target: null },
  { ch: "Iris", title: "Ask Iris", text: "**Click Iris, or press /**, and ask in plain words. Watch the map **light up** as Iris reads, then check its answer: **every claim links** to the ask it rests on. The buttons up top read answers aloud, show your past conversations and start a new one.",
    target: "#panel", also: "#orb", needs: '#tabs [data-tab="ask"]', before: () => clickTab("ask") },
  { ch: "Coach", title: "Check a draft comment", text: "**Paste a draft**, or try the example. Coach compares each point with how the agency answered similar asks before, and suggests edits that tend to land.",
    target: "#panel", needs: '#tabs [data-tab="coach"]', before: () => clickTab("coach") },
  { ch: "Scores", title: "See who got their way", text: "Scores shows how often each kind of commenter got their way. **Click a group** to light up its asks on the map.",
    target: "#panel", needs: '#tabs [data-tab="score"]', before: () => clickTab("score") },
  { ch: "More", title: "The rest of this rule's record", text: "**Overview**, **Sections**, **Campaigns**, **Changes** and **Team** hold the rest: what was argued section by section, the form-letter campaigns, the text from proposal to final, and your team's work. Replay this tour any time from **Take the tour**.",
    target: "#rules", before: () => clickTab("ask") },
];

const bold = (s) => s.replace(/[&<>]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" })[c]).replace(/\*\*(.+?)\*\*/g, "<b>$1</b>");

let UI = null;
function build(steps) {
  const chapters = [...new Set(steps.map((s) => s.ch))];
  const el = document.createElement("div");
  el.className = "tour";
  el.innerHTML = `<div class="tour-block"></div><div class="tour-spot"></div><div class="tour-spot also" hidden></div><div class="tour-dot" hidden></div>
    <div class="tour-card" role="dialog" aria-live="polite"><div class="tour-ch"><span class="n"></span><span class="c"></span><button type="button" class="tour-x" aria-label="End the tour">×</button></div>
      <h3></h3><p></p><div class="tour-foot"><span class="tour-count"></span><button type="button" class="tour-back">Back</button><button type="button" class="tour-next">Next</button></div></div>
    <div class="tour-rail">${chapters.map((c) => `<div data-ch="${c}"><span>${c}</span><i><b></b></i></div>`).join("")}</div>`;
  document.body.appendChild(el);
  return { el, chapters };
}

function place(ui, step) {
  const card = ui.el.querySelector(".tour-card"), spot = ui.el.querySelector(".tour-spot:not(.also)"), also = ui.el.querySelector(".tour-spot.also");
  const target = step.target && $(step.target);
  const pad = 8;
  const box = (t, s) => {
    const r = t.getBoundingClientRect();
    Object.assign(s.style, { left: `${r.left - pad}px`, top: `${r.top - pad}px`, width: `${r.width + pad * 2}px`, height: `${r.height + pad * 2}px` });
    return r;
  };
  ui.el.classList.toggle("open", !target);  // no target: the whole page dims a little and the card sits in the middle
  spot.hidden = !target;
  const r = target ? box(target, spot) : null;
  const other = step.also && $(step.also);
  also.hidden = !other;
  if (other) box(other, also);
  // the inspected ask's dot, ringed on the map
  const dot = ui.el.querySelector(".tour-dot");
  const id = step.dot && window.__og?.st?.selected;
  const p = id && window.__og.vp?.(id);
  const graph = $("#graph")?.getBoundingClientRect();
  dot.hidden = !(p && graph);
  if (p && graph) Object.assign(dot.style, { left: `${graph.left + p.x}px`, top: `${graph.top + p.y}px` });
  // the card goes beside the lit part, on whichever side has room
  const W = innerWidth, H = innerHeight, cw = Math.min(360, W - 32), ch = card.offsetHeight || 220;
  let x = (W - cw) / 2, y = (H - ch) / 2 - 30;
  if (r && p && graph) {  // a dot is ringed on the map: keep the card in the other half of the screen
    x = r.left - cw - 24;
    y = graph.top + p.y < H / 2 ? H - ch - 90 : 90;
  } else if (r) {
    if (r.left - cw - 24 > 16) { x = r.left - cw - 24; y = r.top; }                       // left of it (the panel is on the right)
    else if (r.right + cw + 24 < W - 16) { x = r.right + 24; y = r.top; }                // right of it
    else if (r.bottom + ch + 24 < H - 70) { x = r.left; y = r.bottom + 24; }             // below it
    else { x = r.left; y = r.top - ch - 24; }                                            // above it
  }
  card.style.width = `${cw}px`;
  card.style.left = `${Math.max(16, Math.min(x, W - cw - 16))}px`;
  card.style.top = `${Math.max(16, Math.min(y, H - ch - 70))}px`;
}

async function show(ui, steps, i) {
  const step = steps[i];
  ui.i = i;
  await step.before?.();
  await wait(220);
  if (ui.i !== i) return;  // the person moved on while this step was getting ready
  const card = ui.el.querySelector(".tour-card");
  const chN = ui.chapters.indexOf(step.ch);
  card.querySelector(".n").textContent = chN + 1;
  card.querySelector(".c").textContent = step.ch;
  card.querySelector("h3").textContent = step.title;
  card.querySelector("p").innerHTML = bold(step.text);
  card.querySelector(".tour-count").textContent = `${i + 1} of ${steps.length}`;
  card.querySelector(".tour-back").disabled = i === 0;
  card.querySelector(".tour-next").textContent = i === steps.length - 1 ? "Done" : "Next";
  // the rail: chapters before this one are full, this one fills by its steps
  ui.el.querySelectorAll(".tour-rail > div").forEach((d, k) => {
    const mine = steps.map((s, j) => [s, j]).filter(([s]) => s.ch === ui.chapters[k]).map(([, j]) => j);
    const done = mine.filter((j) => j <= i).length / mine.length;
    d.classList.toggle("on", k === chN);
    d.querySelector("b").style.width = `${Math.round(done * 100)}%`;
  });
  place(ui, step);
  card.classList.remove("in"); void card.offsetWidth; card.classList.add("in");
  card.querySelector(".tour-next").focus({ preventScroll: true });
}

function end(ui) {
  try { localStorage.setItem(SEEN, "1"); localStorage.setItem("ov-hint", "1"); } catch { /* private mode */ }
  removeEventListener("keydown", ui.keys, true);
  removeEventListener("resize", ui.resize);
  ui.el.remove();
  UI = null;
  window.__og?.clearSelection?.();
  clickTab("ask");
}

export function startTour(first = 0) {
  if (UI) return;
  const steps = STEPS.filter((s) => !s.needs || $(s.needs));
  const ui = build(steps);
  UI = ui;
  ui.keys = (e) => {
    if (e.key === "Escape") end(ui);
    else if (e.key === "ArrowRight" || e.key === "Enter") { e.preventDefault(); next(); }
    else if (e.key === "ArrowLeft") { e.preventDefault(); back(); }
  };
  ui.resize = () => place(ui, steps[ui.i]);
  const next = () => (ui.i < steps.length - 1 ? show(ui, steps, ui.i + 1) : end(ui));
  const back = () => ui.i > 0 && show(ui, steps, ui.i - 1);
  ui.el.querySelector(".tour-next").addEventListener("click", next);
  ui.el.querySelector(".tour-back").addEventListener("click", back);
  ui.el.querySelector(".tour-x").addEventListener("click", () => end(ui));
  addEventListener("keydown", ui.keys, true);
  addEventListener("resize", ui.resize);
  show(ui, steps, Math.min(Math.max(first, 0), steps.length - 1));
}

/** Add "Take the tour" under the rule's name, and start the tour on a first visit. */
export function mountTour() {
  const sub = $("#brand .sub");
  if (sub && !$("#tour-open")) {
    sub.insertAdjacentHTML("beforeend", ` · <button type="button" id="tour-open">Take the tour</button>`);
    $("#tour-open").addEventListener("click", () => startTour());
  }
  let seen = true;
  try { seen = !!localStorage.getItem(SEEN); } catch { /* private mode: don't start it on every page load */ }
  // ?tour=1 starts it, ?tour=5 at the fifth step (links, screenshots). Automated browsers (the e2e tests)
  // are always on a first visit, so they only get it when asked.
  const asked = Number(new URLSearchParams(location.search).get("tour")) || 0;
  if (asked) startTour(asked - 1);
  else if (!seen && !navigator.webdriver) startTour();
}
