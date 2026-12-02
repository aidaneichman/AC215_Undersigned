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

/** A ring of the verdict mix with a number in the middle, as a preview of the Oversight map. */
export function donut(v = {}, { center = "", sub = "" } = {}) {
  const total = VERDICT_ORDER.reduce((s, k) => s + (v[k] || 0), 0) || 1;
  const r = 40, c = 2 * Math.PI * r;
  let at = 0;
  const arcs = VERDICT_ORDER.filter((k) => v[k]).map((k) => {
    const len = (c * v[k]) / total;
    const arc = `<circle r="${r}" cx="50" cy="50" fill="none" stroke="${VERDICT[k].c}" stroke-width="11" stroke-dasharray="${len.toFixed(2)} ${c.toFixed(2)}" stroke-dashoffset="${(-at).toFixed(2)}"/>`;
    at += len;
    return arc;
  }).join("");
  return `<svg class="sf-donut" viewBox="0 0 100 100" role="img" aria-label="${esc(center)} ${esc(sub)}"><g transform="rotate(-90 50 50)">${arcs}</g>
    <text x="50" y="${sub ? 50 : 55}" text-anchor="middle" font-size="15" font-weight="700" fill="#e7ebf3">${esc(center)}</text>
    ${sub ? `<text x="50" y="62" text-anchor="middle" font-size="6.5" fill="#6f7a90">${esc(sub)}</text>` : ""}</svg>`;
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

// Iris writes [[ask:9.1:0]], [[org:14]] or [[sec:141.84]] where it cites the record.
function withCites(text, ruleKey) {
  return esc(text).replace(/\[\[(ask:[0-9A-Za-z.]+:\d+|org:\d+|sec:[0-9.]+)\]\]/g, (_, id) => {
    const m = id.match(/^ask:(.+):(\d+)$/);
    if (m && ruleKey) return `<a class="cite" href="/ask/${esc(ruleKey)}-${esc(m[1])}-${esc(m[2])}">${esc(ruleKey)} ${esc(m[1])}</a>`;
    const s = id.match(/^sec:(.+)$/);
    if (s && ruleKey) return `<a class="cite" href="/rule/${esc(ruleKey)}/sections?ref=${esc(s[1])}">§ ${esc(s[1])}</a>`;
    return `<span class="cite">${esc(id)}</span>`;
  });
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
      const r = await teamFetch("/api/ask", { json: { question: context ? `${context}\n\n${q}` : q, docket, history } });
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
            a.innerHTML = withCites(text, ruleKey) + `<span class="sf-caret"></span>`;
          } else if (ev.type === "error") throw new Error(ev.message || "Iris couldn't answer.");
        }
        log.scrollTop = log.scrollHeight;
      }
      a.innerHTML = withCites(text, ruleKey);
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
