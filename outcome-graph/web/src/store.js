// Storefront pieces shared by the home, rules, rule and requests pages (docs/wireframes/storefront.html):
// the verdict bar, ring and legend, the Iris drop, Iris's slide-over chat, the "how it works" strip and
// loading tiles. Pages import what they draw; the top nav itself is nav.js.
import "./store.css";
import { esc, fmt, VERDICT } from "./shared.js";
import { config } from "./auth.js";
import { teamFetch } from "./team-client.js";

// The order the verdicts are drawn in, everywhere: adopted first, declined last.
export const VERDICT_ORDER = ["adopted", "partly_adopted", "already_required", "clarified", "declined"];

/** A thin stacked bar of a rule's verdict counts: { adopted: 141, declined: 442, ... }. */
export function vbar(v = {}) {
  return `<div class="sf-vbar" title="${VERDICT_ORDER.map((k) => `${VERDICT[k].l} ${fmt(v[k] || 0)}`).join(", ")}">`
    + VERDICT_ORDER.filter((k) => v[k]).map((k) => `<i style="flex:${v[k]};background:${VERDICT[k].c}"></i>`).join("") + "</div>";
}

/** The verdict counts as labelled chips, and "changed the final rule" when given. */
export function legend(v = {}, changed = null, changedLabel = "Changed the final rule") {
  return `<div class="sf-legend">${VERDICT_ORDER.map((k) => `<span style="--c:${VERDICT[k].c}">${VERDICT[k].l} <b>${fmt(v[k] || 0)}</b></span>`).join("")}`
    + (changed == null ? "" : `<span class="ringed">${esc(changedLabel)} <b>${fmt(changed)}</b></span>`) + "</div>";
}

// ------------------------------------------------------------------ the outcome ring: a small copy of the Oversight map
// Every ask sits where it sits on the map (GET /api/rule/<KEY>/ring), colored by the agency's answer,
// ringed when the rule text changed. Coordinates are scaled by 100 so the SVG's text sizes are ordinary.
const RINGS = {};
export const loadRing = (key) => (RINGS[key] ||= fetch(`/api/rule/${encodeURIComponent(key)}/ring`).then((r) => (r.ok ? r.json() : null)).catch(() => null));
const REDUCED = typeof matchMedia !== "undefined" && matchMedia("(prefers-reduced-motion: reduce)").matches;

// Where a point is around the ring, from the top going clockwise, as 0 to 1: the order the dots appear in.
const turn = (x, y) => ((Math.atan2(x, y) / (2 * Math.PI)) + 1) % 1;

function ringSvg(d, { labels = 0, num = "", cap = "", cap2 = "" } = {}) {
  const dots = d.dots.map(([x, y, v, c]) =>
    `<circle class="d v${v}${c ? " ch" : ""}" cx="${(x * 100).toFixed(1)}" cy="${(-y * 100).toFixed(1)}" r="1.1" style="--t:${(turn(x, y) * 0.9).toFixed(3)}s"/>`).join("");
  const top = [...d.chapters].sort((a, b) => b.asks - a.asks).slice(0, labels);
  const words = top.map((c, i) => {
    const X = c.x * 118, Y = -c.y * 118, anchor = Math.abs(X) < 14 ? "middle" : X > 0 ? "start" : "end";
    const label = c.label.length > 28 ? `${c.label.slice(0, 27)}…` : c.label;
    return `<text class="lbl${i < 3 ? " big" : ""}" x="${X.toFixed(1)}" y="${(Y + 2).toFixed(1)}" text-anchor="${anchor}">${esc(label)}</text>`;
  }).join("");
  const box = labels ? "-170 -128 340 256" : "-108 -108 216 216";
  return `<svg viewBox="${box}" role="img" aria-label="${esc(d.title)}: ${fmt(d.asks)} asks, colored by the agency's answer">
    <g class="face"><circle class="halo" r="80"/><g class="spin">${dots}</g>${words}
    ${num ? `<text class="num" x="0" y="${cap2 ? 2 : 7}" text-anchor="middle">${esc(num)}</text>` : ""}
    ${cap ? `<text class="cap" x="0" y="${cap2 ? 14 : 19}" text-anchor="middle">${esc(cap)}</text>` : ""}
    ${cap2 ? `<text class="cap2" x="0" y="24" text-anchor="middle">${esc(cap2)}</text>` : ""}</g></svg>`;
}

/** A still preview of one rule's map, with its largest topic areas named. It ripples once as it loads
 * and again on hover. `el` becomes a link to the map. */
export async function ringPreview(el, key, { href = `/rule/${key}`, labels = 6 } = {}) {
  el.classList.add("sf-orbit");
  el.innerHTML = `<div class="sf-skel" style="width:70%;aspect-ratio:1;border-radius:50%;margin:auto"></div>`;
  const d = await loadRing(key);
  if (!d) { el.innerHTML = `<div class="sf-muted" style="text-align:center;padding-top:40%">No map yet</div>`; return; }
  if (el.tagName === "A") el.href = href;
  el.innerHTML = ringSvg(d, { labels, num: fmt(d.asks), cap: "asks, by the agency's answer" });
  if (REDUCED) return;
  const ripple = () => { el.classList.remove("ripple"); void el.offsetWidth; el.classList.add("ripple"); };
  el.classList.add("enter");  // the dots fade in around the ring, then one ripple follows them
  setTimeout(() => { el.classList.remove("enter"); ripple(); }, 1000);
  el.addEventListener("mouseenter", ripple);
}

/** The home page's large ring: one ready rule at a time, turning slowly, cross-fading to the next
 * rule every 12 seconds. Hovering pauses it; so does scrolling it out of view. */
export async function ringHero(el, rules) {
  el.innerHTML = `<a class="sf-orbit rotate" aria-label="Open the outcome map"></a><div class="sf-art-cap"></div>`;
  const ring = el.querySelector(".sf-orbit"), cap = el.querySelector(".sf-art-cap");
  const data = (await Promise.all(rules.map((r) => loadRing(r.key)))).map((d, i) => d && { d, r: rules[i] }).filter(Boolean);
  if (!data.length) { ring.innerHTML = ""; return; }
  let i = 0, timer = null, hover = false, away = false;
  const draw = (fade) => {
    const { d, r } = data[i];
    const paint = () => {
      ring.href = `/rule/${r.key}`;
      ring.innerHTML = ringSvg(d, { num: fmt(d.asks), cap: "things commenters asked for", cap2: `${fmt(r.changed)} changed the rule text, as asked` });
      if (!REDUCED) { ring.classList.add("enter"); setTimeout(() => ring.classList.remove("enter"), 1900); }
      cap.innerHTML = `<a href="${esc(r.href)}">${esc(r.title)}</a><br>Each dot is one ask, colored by the agency's answer
        ${data.length > 1 ? `<div class="sf-art-dots">${data.map((_, k) => `<button type="button" aria-label="Show ${esc(data[k].r.title)}" class="${k === i ? "on" : ""}" data-k="${k}"></button>`).join("")}</div>` : ""}`;
      cap.querySelectorAll("[data-k]").forEach((b) => b.addEventListener("click", () => { i = +b.dataset.k; draw(true); schedule(); }));
    };
    const face = ring.querySelector(".face");
    if (fade && face && !REDUCED) { face.classList.add("out"); setTimeout(paint, 600); } else paint();
  };
  const schedule = () => {
    clearTimeout(timer);
    if (REDUCED || data.length < 2) return;
    timer = setTimeout(() => { if (!hover && !away) { i = (i + 1) % data.length; draw(true); } schedule(); }, 12000);
  };
  ring.addEventListener("mouseenter", () => { hover = true; });
  ring.addEventListener("mouseleave", () => { hover = false; });
  if ("IntersectionObserver" in window) new IntersectionObserver(([e]) => { away = !e.isIntersecting; ring.classList.toggle("away", away); }).observe(ring);
  draw(false);
  schedule();
}

// ------------------------------------------------------------------ Iris, the drop with one eye
let drops = 0;  // each drop needs its own gradient id, or a hidden one stops the others painting
export function irisDrop(size = 40) {
  const id = `sfdrop${++drops}`;
  return `<span class="sf-drop" style="--s:${size}px" aria-hidden="true">
    <svg viewBox="0 0 100 120"><defs><radialGradient id="${id}" cx="38%" cy="40%" r="75%">
      <stop offset="0" stop-color="#e8f4ff"/><stop offset=".55" stop-color="#9cc8f5"/><stop offset="1" stop-color="#4f86c9"/></radialGradient></defs>
      <path d="M50 3 C50 3 10 54 10 79 A40 40 0 0 0 90 79 C90 54 50 3 50 3 Z" fill="url(#${id})"/>
      <ellipse cx="34" cy="48" rx="6" ry="11" fill="#fff" opacity=".55" transform="rotate(25 34 48)"/></svg><i class="eye"><b></b></i></span>`;
}

// Iris cites the record as [[ask:9.1:0]], [[sec:141.84]], [[org:14]] or [[topic:9.7]]. Asks and sections
// link to their pages. A commenter or a topic links to it on the map, and shows a plain word until
// nameCites() puts its name in.
const PLAIN = { org: "a commenter", topic: "a topic" };

function cite(id, ruleKey) {
  const ask = id.match(/^ask:(.+):(\d+)$/);
  if (ask && ruleKey) return `<a class="cite" href="/ask/${esc(ruleKey)}-${esc(ask[1])}-${esc(ask[2])}">${esc(ruleKey)} ${esc(ask[1])}</a>`;
  const sec = id.match(/^sec:(.+)$/);
  if (sec && ruleKey) return `<a class="cite" href="/rule/${esc(ruleKey)}/sections?ref=${esc(sec[1])}">§ ${esc(sec[1])}</a>`;
  const word = PLAIN[id.split(":")[0]] || "the record";
  if (ruleKey) return `<a class="cite" data-node="${esc(id)}" href="/rule/${esc(ruleKey)}?n=${encodeURIComponent(id)}">${word}</a>`;
  return `<span class="cite" data-node="${esc(id)}">${word}</span>`;
}

// One line of the answer: citations, **bold** and *italics*.
function inline(line, ruleKey) {
  return esc(line)
    .replace(/\[\[([a-z]+:[0-9A-Za-z.:]+)\]\]/g, (_, id) => cite(id, ruleKey))
    .replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>")
    .replace(/(^|[^*])\*([^*\s][^*]*)\*/g, "$1<em>$2</em>");
}

// The answer as paragraphs and lists. Iris writes a little markdown: short paragraphs, "- " bullets,
// "1. " numbered points, and now and then a "### " heading, shown here as a bold line.
function answerHtml(text, ruleKey) {
  let html = "", list = "";
  for (const line of text.split("\n")) {
    const bullet = line.match(/^\s*[-*•]\s+(.*)/), numbered = line.match(/^\s*\d+[.)]\s+(.*)/);
    const kind = bullet ? "ul" : numbered ? "ol" : "";
    if (list && kind !== list) { html += `</${list}>`; list = ""; }
    if (kind) {
      if (!list) { html += `<${kind}>`; list = kind; }
      html += `<li>${inline((bullet || numbered)[1], ruleKey)}</li>`;
    } else if (line.trim()) {
      const heading = line.match(/^#{1,4}\s+(.*)/);
      html += heading ? `<p><strong>${inline(heading[1], ruleKey)}</strong></p>` : `<p>${inline(line, ruleKey)}</p>`;
    }
  }
  return list ? `${html}</${list}>` : html;
}

// Fill in the names of the commenters and topics an answer cites. Each id is looked up once per page.
const NAMES = new Map();
async function nameCites(el, docket) {
  for (const c of el.querySelectorAll("[data-node]")) {
    const id = c.dataset.node;
    if (!NAMES.has(id)) {
      const url = `/api/node/${encodeURIComponent(id)}${docket ? `?docket=${encodeURIComponent(docket)}` : ""}`;
      NAMES.set(id, fetch(url).then((r) => (r.ok ? r.json() : null)).then((d) => d?.node?.label || null).catch(() => null));
    }
    const name = await NAMES.get(id);
    if (name) c.textContent = name;
  }
}

const TOOL_LABEL = { search: "search", get_node: "read", neighbors: "neighbors", search_comments: "search comments", search_rule_text: "search rule text",
  find_similar_asks: "similar asks", overview: "overview", org_record: "organization", compare_stakeholders: "compare", show_on_graph: "show on map" };

/**
 * The floating Iris drop and its slide-over chat, scoped to one rule (docket and ruleKey) or to the
 * whole site (no docket). Answers stream from POST /api/ask: each lookup appears as it runs, then the
 * text, with citations that open the asks. Returns { open(question?) }.
 */
export function irisFab({ scope = "any rule", docket = null, ruleKey = "", context = "", suggestions = [], bubble = "Ask Iris about this rule" } = {}) {
  const fab = document.createElement("button");
  fab.type = "button";
  fab.className = "sf-fab";
  fab.setAttribute("aria-label", "Ask Iris");
  fab.innerHTML = `${bubble ? `<span class="bubble">${esc(bubble)}</span>` : ""}${irisDrop(44)}`;
  const scrim = document.createElement("div");
  scrim.className = "sf-scrim";
  scrim.hidden = true;
  const over = document.createElement("aside");
  over.className = "sf-over";
  over.setAttribute("aria-label", "Iris");
  over.innerHTML = `<div class="sf-over-head">${irisDrop(26)}<div><b>Iris</b><small>Ask about ${esc(scope)}'s record</small></div><button type="button" aria-label="Close Iris">×</button></div>
    <div class="sf-log"></div>
    <form class="sf-chat-form"><input class="sf-input" placeholder="Ask Iris about ${esc(scope)}" autocomplete="off" aria-label="Ask Iris"><button class="sf-btn primary" type="submit" aria-label="Send">↑</button></form>
    <div class="sf-chat-foot">Answers cite the asks and quotes they rest on.</div>`;
  document.body.append(fab, scrim, over);
  const log = over.querySelector(".sf-log"), form = over.querySelector("form"), input = form.querySelector("input");
  const history = [];

  const intro = () => {
    const on = config()?.agent;
    log.innerHTML = `<div class="sf-intro"><b>Ask the record</b>${docket
      ? "Every comment the agency answered on this rule: what commenters asked for, the agency's verdict in its own words, and what changed in the final text."
      : "Ask about any rule with a full record. Open a rule to ask about it alone."}</div>`
      + (on ? "" : `<div class="sf-state"><div class="t">Iris is off on this server</div><div>No model is connected here, so questions can't be answered yet. Everything else on the page works.</div></div>`)
      + (suggestions.length ? `<div class="sf-sugg">${suggestions.map((s) => `<button type="button">${esc(s)}</button>`).join("")}</div>` : "");
    log.querySelectorAll(".sf-sugg button").forEach((b) => b.addEventListener("click", () => { input.value = b.textContent; form.requestSubmit(); }));
  };
  const open = (q) => {
    scrim.hidden = false;
    requestAnimationFrame(() => { scrim.classList.add("on"); over.classList.add("on"); });
    if (!log.innerHTML) intro();
    if (q) { input.value = q; form.requestSubmit(); } else input.focus();
  };
  const close = () => { scrim.classList.remove("on"); over.classList.remove("on"); setTimeout(() => { scrim.hidden = true; }, 200); };
  fab.addEventListener("click", () => open());
  scrim.addEventListener("click", close);
  over.querySelector(".sf-over-head button").addEventListener("click", close);
  addEventListener("keydown", (e) => { if (e.key === "Escape" && over.classList.contains("on")) close(); });

  async function ask(q) {
    log.querySelector(".sf-sugg")?.remove();
    log.insertAdjacentHTML("beforeend", `<div class="sf-q">${esc(q)}</div>`);
    const steps = document.createElement("div");
    steps.className = "sf-steps";
    const a = document.createElement("div");
    a.className = "sf-a";
    a.innerHTML = `<span class="sf-caret"></span>`;
    log.append(steps, a);
    const drop = over.querySelector(".sf-drop");
    if (!config()?.agent) {
      a.outerHTML = `<div class="sf-state"><div class="t">Iris is off on this server</div><div>This question was not sent and not counted.</div></div>`;
      return;
    }
    drop.classList.add("thinking");
    let text = "";
    try {
      const r = await teamFetch("/api/ask", { json: { question: context ? `${context}\n\n${q}` : q, docket, history, graph: false } });
      if (!r.ok) throw new Error((await r.json().catch(() => ({}))).detail?.message || `Iris couldn't answer (${r.status}).`);
      const rd = r.body.getReader(), dec = new TextDecoder();
      let buf = "";
      for (;;) {
        const { value, done } = await rd.read();
        if (done) break;
        buf += dec.decode(value, { stream: true });
        let i;
        while ((i = buf.indexOf("\n\n")) >= 0) {
          const line = buf.slice(0, i);
          buf = buf.slice(i + 2);
          if (!line.startsWith("data: ")) continue;
          const ev = JSON.parse(line.slice(6));
          if (ev.type === "tool") {
            steps.querySelectorAll(".run").forEach((s) => s.classList.remove("run"));
            const arg = ev.input?.query || ev.input?.id || ev.input?.ids?.join?.(", ") || "";
            steps.insertAdjacentHTML("beforeend", `<div class="run">${esc(TOOL_LABEL[ev.name] || ev.name)}${arg ? `(${esc(String(arg).slice(0, 60))})` : ""}</div>`);
          } else if (ev.type === "text") {
            steps.querySelectorAll(".run").forEach((s) => s.classList.remove("run"));
            text += ev.delta;
            a.innerHTML = answerHtml(text, ruleKey) + `<span class="sf-caret"></span>`;
          } else if (ev.type === "error") throw new Error(ev.message || "Iris couldn't answer.");
        }
        log.scrollTop = log.scrollHeight;
      }
      a.innerHTML = answerHtml(text, ruleKey);
      nameCites(a, docket);
      history.push({ role: "user", content: q }, { role: "assistant", content: text });
    } catch (err) {
      a.outerHTML = `<div class="sf-state err"><div class="t">Iris couldn't finish this answer</div><div>${esc(err.message)}</div>
        <button type="button" class="sf-btn sm primary" data-retry="${esc(q)}">Retry</button><div class="sf-muted" style="font-size:11.5px">The map, sections and lists still work.</div></div>`;
      log.querySelector(`[data-retry="${CSS.escape(q)}"]`)?.addEventListener("click", () => ask(q));
    } finally {
      steps.querySelectorAll(".run").forEach((s) => s.classList.remove("run"));
      drop.classList.remove("thinking");
      log.scrollTop = log.scrollHeight;
    }
  }
  form.addEventListener("submit", (e) => {
    e.preventDefault();
    const q = input.value.trim();
    if (!q) return;
    input.value = "";
    ask(q);
  });
  const want = new URLSearchParams(location.search).get("iris");  // ?iris=1 opens it, ?iris=<question> asks
  if (want) open(want === "1" ? "" : want);
  return { open };
}

// ------------------------------------------------------------------ small pieces
export function howItWorks() {
  return `<div class="sf-how">
    <div><i>1</i><span><b>Search any federal rule</b>By name, agency or docket ID</span></div>
    <div><i>2</i><span><b>Open it, or request it</b>Ready rules open at once; others are built and you're notified</span></div>
    <div><i>3</i><span><b>See the record</b>Sections argued, form-letter campaigns, what the agency did</span></div>
    <div><i>4</i><span><b>Ask Iris</b>Answers cite the asks and quotes they rest on</span></div></div>`;
}

export function skeletonTiles(n = 3) {
  return Array.from({ length: n }, () => `<div class="sf-tile" style="border-top-color:var(--sf-line2)"><div class="sf-skel" style="height:11px;width:45%"></div>
    <div class="sf-skel" style="height:15px;width:85%"></div><div class="sf-skel" style="height:6px;width:100%"></div><div class="sf-skel" style="height:11px;width:60%"></div></div>`).join("");
}

export const STATUS_LABEL = { ready: "Ready", requested: "Being built", summary: "Not built yet", fr: "Not in the catalog" };
export const badge = (status) => `<span class="sf-badge ${esc(status)}">${esc(STATUS_LABEL[status] || status)}</span>`;
