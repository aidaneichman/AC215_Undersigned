// Shared behaviour and content for the five MS4 wireframe candidates.
//
// Each candidate page is a set of <section class="screen" data-step="N" data-title="..."> elements,
// one per step of the flow. This script shows one step at a time (from the address, e.g. #6), adds the
// step bar at the bottom, and fills every element marked data-wf="..." with a shared piece: Iris, the
// verdict bar, the map ring, the chat, the sections table, the citing passages, the request tracker,
// the email and the team table. So all five candidates show the same data in their own layouts.
//
// Numbers are from the Oversight data for the lead and copper rule (EPA-HQ-OW-2022-0801) and the
// pipeline evidence in docs/evidence. "[n]" and "[Example]" mark what a wireframe cannot know yet.
//
// Opened inside an iframe (the index) or with ?static, nothing animates and the step bar is hidden,
// so screenshots show each step's finished state.

const STATIC = window !== window.top || new URLSearchParams(location.search).has("static");
if (STATIC) document.documentElement.classList.add("embedded");

// ---------- data

const VERDICTS = [
  { key: "adopted", label: "Adopted", color: "var(--adopted)" },
  { key: "partly", label: "Partly adopted", color: "var(--partly)" },
  { key: "already", label: "Already in the rule", color: "var(--already)" },
  { key: "clarified", label: "Explained, no change", color: "var(--clarified)" },
  { key: "declined", label: "Declined", color: "var(--declined)" },
];

// Verdict counts in VERDICTS order.
const RULES = {
  LCRI: { short: "LCRI", title: "Lead and Copper Rule Improvements", docket: "EPA-HQ-OW-2022-0801",
          proposed: "Dec 2023", final: "Oct 2024", asks: 832, changed: 139, v: [141, 41, 56, 152, 442] },
  LCRR: { short: "LCRR", title: "Lead and Copper Rule Revisions", docket: "EPA-HQ-OW-2017-0300",
          proposed: "Nov 2019", final: "Jan 2021", asks: 1362, changed: 290, v: [215, 108, 97, 341, 601] },
  PFAS: { short: "PFAS", title: "PFAS Drinking Water Standard", docket: "EPA-HQ-OW-2022-0114",
          proposed: "Mar 2023", final: "Apr 2024", asks: 526, changed: 107, v: [112, 29, 35, 94, 256] },
};

// Lead and copper response topics, grouped into chapters in document order:
// [chapter, adopted, partly, already, explained, declined, asks that changed the rule]
const CHAPTERS = [
  ["General and compliance dates", 6, 3, 4, 17, 18, 4], ["Statutory basis", 0, 0, 0, 2, 8, 0],
  ["Process and guidance", 0, 0, 1, 8, 2, 0], ["Definitions", 5, 0, 2, 5, 15, 6],
  ["Corrosion control treatment", 10, 3, 8, 12, 27, 12], ["Distribution system assessment", 3, 2, 1, 2, 4, 5],
  ["Service line inventory", 16, 0, 2, 6, 26, 13], ["Replacement plan", 7, 0, 0, 1, 5, 6],
  ["Service line replacement", 22, 12, 3, 21, 89, 25], ["Small system flexibility", 4, 0, 1, 1, 6, 2],
  ["Public education", 12, 9, 6, 13, 28, 16], ["Consumer confidence reports", 3, 0, 0, 3, 9, 2],
  ["Public notification", 0, 0, 3, 1, 8, 0], ["Multiple action level exceedances", 5, 1, 2, 2, 13, 4],
  ["Tap sampling", 12, 3, 1, 6, 43, 11], ["Water quality parameters", 2, 0, 1, 0, 12, 1],
  ["Source water", 0, 0, 0, 0, 1, 0], ["Schools and child care", 8, 0, 7, 11, 54, 5],
  ["System reporting", 7, 0, 2, 3, 13, 6], ["State implementation", 9, 2, 6, 17, 14, 8],
  ["Costs and benefits", 10, 6, 5, 15, 41, 13], ["Environmental justice", 0, 0, 1, 4, 2, 0],
  ["Out of scope", 0, 0, 0, 2, 4, 0],
];

// Sections of the proposal (88 FR 84878): FR page and rule passages from the running app, citing
// passages from the whole-docket passage stage (docs/evidence/argument-graph/pilot.md).
const SECTIONS = [
  ["§ 141.2", "Definitions", 85053, 7, 26],
  ["§ 141.80", "General requirements and action level", 85054, 10, 19],
  ["§ 141.81", "Applicability of corrosion control treatment", 85056, 25, 35],
  ["§ 141.84", "Service line inventory and replacement", 85062, 45, 107],
  ["§ 141.85", "Public education and supplemental monitoring", 85068, 41, 60],
  ["§ 141.86", "Monitoring for lead and copper in tap water", 85073, 38, 57],
  ["§ 141.90", "Reporting requirements", 85079, 31, 47],
  ["§ 141.92", "Monitoring for lead in schools and child care", 85083, 13, 58],
];

// Real passages from letters that cite § 141.84 (passage stage output).
const PASSAGES = [
  ["EPA-HQ-OW-2022-0801-1131", "§ 141.84(d)(4)",
   "The 10-year replacement timeline for all LSLs and GRRs as per the proposed §141.84(d)(4) is not feasible due to financial concerns…"],
  ["EPA-HQ-OW-2022-0801-0849", "§ 141.84(d)(3)(i)",
   "EPA should broaden § 141.84(d)(3)(i)-(ii) by revising references to ‘property owner consent’ to ‘property owner or tenant consent, as applicable.’"],
  ["EPA-HQ-OW-2022-0801-0972", "§ 141.84",
   "The regulatory language refers to paragraphs (b)(2)(i) through (iii) of §141.84 as not being applicable to the validation pool, but additional clarification is needed."],
];

// The ask opened on the map, and the asks Iris cites. Quotes are the agency's own words, checked
// word for word against its response document.
const ASKS = {
  "9.1": { title: "Keep mandatory replacement of all lead and GRR service lines regardless of 90th percentile lead levels.",
           verdict: 0, forN: 25, against: 9,
           quote: "After consideration of all the comments on this issue, the agency is requiring full replacement of lead and GRR service lines in the final rule.",
           change: "The final rule keeps the proposal's mandatory full replacement of lead and GRR service lines regardless of lead levels." },
  "9.10": { title: "Remove the deferral option based on 10,000 maximum annual replacements.", verdict: 0, forN: 7,
            quote: "For the final rule, the EPA has eliminated the deferral option based on a maximum number of annual replacements." },
  "9.4": { title: "Do not penalize water systems when property owners refuse access for full replacement.", verdict: 1, forN: 8,
           change: "Added a provision excusing systems from the cumulative average replacement rate once all lines under their control are replaced, all unknowns are identified, and no-access reasons are documented." },
};

const fmt = (n) => n.toLocaleString("en-US");

// ---------- pieces

let dropCount = 0;   // each drop needs its own gradient id: a gradient inside a hidden screen does not paint

function irisDrop(size = 40, mood = "") {
  const id = `dropfill${++dropCount}`;
  return `<span class="iris-drop ${mood}" style="--s:${size}px" aria-label="Iris">
    <svg viewBox="0 0 100 120" aria-hidden="true">
      <defs><radialGradient id="${id}" cx="38%" cy="40%" r="75%">
        <stop offset="0" stop-color="#e8f4ff"/><stop offset=".55" stop-color="#9cc8f5"/><stop offset="1" stop-color="#4f86c9"/></radialGradient></defs>
      <path d="M50 3 C50 3 10 54 10 79 A40 40 0 0 0 90 79 C90 54 50 3 50 3 Z" fill="url(#${id})"/>
      <ellipse cx="34" cy="48" rx="6" ry="11" fill="#fff" opacity=".55" transform="rotate(25 34 48)"/>
    </svg><i class="eye"><b></b></i></span>`;
}

function verdictBar(key = "LCRI") {
  const r = RULES[key];
  return `<div class="vbar" title="${VERDICTS.map((v, i) => `${v.label} ${r.v[i]}`).join(", ")}">` +
    r.v.map((n, i) => `<i style="flex:${n};background:${VERDICTS[i].color}"></i>`).join("") + "</div>";
}

function legend(key = "LCRI", withChanged = true) {
  const r = RULES[key];
  let html = `<div class="legend">` + VERDICTS.map((v, i) => `<span style="--c:${v.color}">${v.label} <b>${fmt(r.v[i])}</b></span>`).join("");
  if (withChanged) html += `<span class="ringed">Changed the final rule <b>${fmt(r.changed)}</b></span>`;
  return html + "</div>";
}

// The Oversight ring: one dot per ask, in columns per chapter, colored by verdict. A ringed dot
// changed the final rule. focus = a chapter name to highlight, as when the user has clicked it.
function ring(focus = "", labels = true) {
  const rows = 6, r0 = 52, step = 4.4, gap = 1.4;
  const cols = CHAPTERS.map((c) => Math.ceil(c.slice(1, 6).reduce((a, b) => a + b, 0) / rows));
  const slots = cols.reduce((a, b) => a + b, 0) + gap * CHAPTERS.length;
  const da = (Math.PI * 2) / slots;
  let slot = 0, dots = "", text = "";
  CHAPTERS.forEach((c, ci) => {
    const [name, ...counts] = c;
    const changed = counts[5];
    const order = [];
    counts.slice(0, 5).forEach((n, vi) => { for (let k = 0; k < n; k++) order.push(vi); });
    const dim = focus && name !== focus ? ' opacity=".22"' : "";
    order.forEach((vi, k) => {
      const a = -Math.PI / 2 + (slot + Math.floor(k / rows) + 0.5) * da;
      const r = r0 + (k % rows) * step;
      const x = (Math.cos(a) * r).toFixed(1), y = (Math.sin(a) * r).toFixed(1);
      const ringed = k < changed ? ' stroke="#e7ebf3" stroke-width=".6"' : "";
      dots += `<circle cx="${x}" cy="${y}" r="1.45" fill="${VERDICTS[vi].color}"${ringed}${dim}/>`;
    });
    const mid = -Math.PI / 2 + (slot + cols[ci] / 2) * da;
    const big = order.length >= 48 || name === focus;
    if (labels && big) {
      const lx = Math.cos(mid) * 84, ly = Math.sin(mid) * 84;
      const anchor = Math.abs(lx) < 12 ? "middle" : lx > 0 ? "start" : "end";
      const style = name === focus ? ' font-weight="700" style="fill:var(--ink)"' : "";
      text += `<text x="${lx.toFixed(1)}" y="${(ly + 2).toFixed(1)}" font-size="4.8" text-anchor="${anchor}"${style}>${name}</text>`;
    }
    slot += cols[ci] + gap;
  });
  const r = RULES.LCRI;
  const center = `<text x="0" y="-2" font-size="20" font-weight="700" text-anchor="middle" style="fill:var(--ink)">${r.asks}</text>
    <text x="0" y="8" font-size="5" text-anchor="middle">things commenters asked for</text>
    <text x="0" y="16" font-size="5" text-anchor="middle" style="fill:var(--ink)" font-weight="600">${r.changed} changed the final rule</text>`;
  return `<svg viewBox="-150 -100 300 200" role="img" aria-label="Outcome map of ${r.asks} asks">${dots}${text}${center}</svg>`;
}

function chatHead(sub = "Ask about this rule's record") {
  return `<div class="chat-head">${irisDrop(26)}<div><b>Iris</b><small>${sub}</small></div></div>`;
}

const QUESTION = "Which asks changed the final rule on service line replacement?";

function chat(mode) {
  const form = `<form class="chat-form" data-go="7" onsubmit="return false"><label class="field"><input placeholder="Ask Iris about this rule" aria-label="Ask Iris"></label>
    <button class="btn primary" aria-label="Send">↑</button></form>`;
  const foot = `<div class="chat-foot">5 questions left today · sign in for more</div>`;
  if (mode === "greet") {
    return `<div class="chat">${chatHead()}<div class="chat-log">
      <div class="chat-intro"><b>Ask the record</b>Every comment the agency answered on this rule: ${RULES.LCRI.asks} asks, the agency's verdict in its own words, and what changed in the final text.</div>
      <div class="chat-sugg">
        <a data-go="7">${QUESTION}</a>
        <a data-go="7">What did utilities win, and what did they lose?</a>
        <a data-go="7">Did anyone ask to lower the lead action level? What happened?</a>
        <a data-go="7">What changed in § 141.84 between proposal and final, and who asked for it?</a>
      </div></div>${form}${foot}</div>`;
  }
  const steps = `<div class="steps">
      <div>search("service line replacement", changed=true) · 25 of 147 asks</div>
      <div>get_node(ask 9.1) · adopted</div>
      <div>get_node(ask 9.10) · adopted</div>
      <div>get_node(ask 9.4) · partly adopted</div></div>`;
  if (mode === "error") {
    return `<div class="chat">${chatHead("Ask about this rule's record")}<div class="chat-log">
      <div class="msg-q">${QUESTION}</div>
      <div class="steps"><div>search("service line replacement", changed=true) · 25 of 147 asks</div></div>
      <div class="state err">${irisDrop(30, "sad")}<div class="t">Iris couldn't finish this answer</div>
        <div class="dim">The model didn't respond within 60 seconds. This question was not counted against your 5.</div>
        <div style="display:flex;gap:8px"><a class="btn primary sm" data-go="7">Retry</a><a class="btn sm">Copy question</a></div>
        <div class="muted" style="font-size:11.5px">The map, sections and lists still work. <span class="mono">POST /api/ask → 504</span></div>
      </div></div>${form}${foot}</div>`;
  }
  const a = ASKS;
  return `<div class="chat">${chatHead()}<div class="chat-log">
    <div class="msg-q">${QUESTION}</div>${steps}
    <div class="msg-a">
      <div><b>25 of the 147 asks</b> on service line replacement changed the final rule. Three of them:</div>
      <div>• Keep mandatory full replacement of every lead and GRR line, whatever the lead levels: <b>adopted</b>, ${a["9.1"].forN} for, ${a["9.1"].against} against. The agency: <q>…the agency is requiring full replacement of lead and GRR service lines in the final rule.</q><span class="cite">1</span></div>
      <div>• Drop the deferral option for systems with 10,000 annual replacements: <b>adopted</b>. <q>…eliminated the deferral option based on a maximum number of annual replacements.</q><span class="cite">2</span></div>
      <div>• Don't penalize systems when owners refuse access: <b>partly adopted</b>. The final rule excuses systems once no-access reasons are documented.<span class="cite">3</span></div>
      <div class="sources"><a data-go="6"><span class="cite">1</span>Full replacement · ask 9.1</a><a data-go="6"><span class="cite">2</span>Deferral option · ask 9.10</a><a data-go="6"><span class="cite">3</span>Owner refuses access · ask 9.4</a><a data-go="6">Show on map ›</a></div>
    </div></div>${form}${foot}</div>`;
}

function sectionsTable(selected = "§ 141.84") {
  return `<table class="sec-table"><thead><tr><th class="label">Section</th><th class="label r">FR page</th>
    <th class="label r">Rule passages</th><th class="label r">Citing passages</th></tr></thead><tbody>` +
    SECTIONS.map(([s, t, p, rp, cp]) => `<tr class="${s === selected ? "sel" : ""}" data-go="5"><td><b>${s}</b> ${t}</td>
      <td class="r">${p}</td><td class="r">${rp}</td><td class="r">${cp}</td></tr>`).join("") + "</tbody></table>";
}

function passages(n = 3) {
  return PASSAGES.slice(0, n).map(([id, ref, q]) => `<div class="passage"><div class="who"><a>${id}</a> cites ${ref} · opens on regulations.gov ↗</div><q>${q}</q></div>`).join("") +
    `<div class="passage model"><div class="who"><span class="tag">Linked by the model</span> +<span class="ph">[n]</span> passages that name no section</div>
      <span class="dim">The linker (fine-tuned bge-small, 65.5% top-1 on 490 held-out passages) adds passages that argue about § 141.84 without citing it.</span></div>`;
}

function inspect() {
  const a = ASKS["9.1"];
  return `<div class="label">Service line replacement · 147 asks · 25 changed the rule</div>
    <div style="font-size:15px;font-weight:650;line-height:1.3;color:var(--ink)">${a.title}</div>
    <div style="display:flex;gap:8px;align-items:center"><span class="badge ready">Adopted</span><span class="dim">${a.forN} commenters for · ${a.against} against</span></div>
    <div class="label">The agency's answer, in its own words</div>
    <div class="quote">“${a.quote}”</div>
    <div class="muted" style="font-size:11.5px">✓ Checked word for word against the response-to-comments document</div>
    <div class="label">What the final rule says</div>
    <div class="change">${a.change}</div>`;
}

function tracker() {
  return `<div class="tracker">
    <div class="done"><span class="dot">✓</span><span>Approved by the team<small>Requests are checked before any collecting starts</small></span><span class="muted ph">[date]</span></div>
    <div class="done"><span class="dot">✓</span><span>Rule text from the Federal Register<small>Proposed and final rule, split into passages</small></span><span class="muted ph">[date]</span></div>
    <div class="now"><span class="dot"></span><span>Comments from Regulations.gov<small class="keep"><span class="ph">[n]</span> of <span class="ph">[n]</span> records · about 1,000 an hour</small><div class="progress"><i style="width:45%"></i></div></span><span class="ph">about [n] h left</span></div>
    <div><span class="dot">4</span><span>Letters<small>Text and scanned attachments</small></span><span></span></div>
    <div><span class="dot">5</span><span>Campaigns<small>Form letters grouped</small></span><span></span></div>
    <div><span class="dot">6</span><span>Passages linked to sections<small>Citations, then the linker</small></span><span></span></div>
    <div><span class="dot">7</span><span>Agency responses<small>Response document or final rule preamble</small></span><span></span></div>
    <div><span class="dot">8</span><span>Outcomes<small>Asks and verdicts, every quote checked</small></span><span></span></div>
  </div>`;
}

function email() {
  const r = RULES.LCRI;
  return `<div class="email"><div class="bar"><span>From <b>Undersigned</b> · to you</span><span>Subject: <b>Ready: ${r.title}</b></span></div>
    <div class="body"><div>The rule you asked for is ready. Here is what the record shows:</div>
      <div class="k"><span><b>1,553</b>letters</span><span><b>48</b>campaigns</span><span><b>§ 141.84</b>most argued</span><span><b>${r.changed}</b>of ${r.asks} asks changed it</span></div>
      <a class="go" data-go="4">Open the rule</a></div></div>`;
}

function team() {
  return `<table class="assign"><thead><tr><th class="label">Section</th><th class="label">Owner</th><th class="label">Status</th><th class="label">Pinned asks</th></tr></thead><tbody>
    <tr><td>§ 141.84 Service line replacement</td><td><span class="who-dot">A</span><span class="ph">[Member A]</span></td><td><span class="st draft">Drafting</span></td><td>3</td></tr>
    <tr><td>§ 141.86 Tap sampling</td><td><span class="who-dot">B</span><span class="ph">[Member B]</span></td><td><span class="st">Reading</span></td><td>1</td></tr>
    <tr><td>§ 141.85 Public education</td><td><span class="who-dot">C</span><span class="ph">[Member C]</span></td><td><span class="st review">In review</span></td><td>2</td></tr>
    <tr><td>§ 141.92 Schools and child care</td><td class="muted">Unassigned</td><td><span class="st">Not started</span></td><td>0</td></tr>
  </tbody></table>`;
}

function memo() {
  return `<div class="dim" style="line-height:1.55">§ 141.84 drew the most citing passages (107). The agency kept mandatory full replacement
    (adopted, 25 for, 9 against) and added a no-access provision for owners who refuse (partly adopted).
    Of 147 asks on replacement, 25 changed the rule.</div>`;
}

function skeleton(kind = "row", n = 4) {
  if (kind === "card") return Array.from({ length: n }, () => `<div class="card pad" style="display:flex;flex-direction:column;gap:9px">
    <div class="skel" style="height:12px;width:40%"></div><div class="skel" style="height:16px;width:85%"></div>
    <div class="skel" style="height:6px;width:100%"></div><div class="skel" style="height:12px;width:60%"></div></div>`).join("");
  return Array.from({ length: n }, () => `<div class="card pad" style="display:flex;gap:14px;align-items:center">
    <div style="flex:1;display:flex;flex-direction:column;gap:8px"><div class="skel" style="height:14px;width:55%"></div>
    <div class="skel" style="height:6px;width:70%"></div><div class="skel" style="height:11px;width:35%"></div></div>
    <div class="skel" style="height:30px;width:110px"></div></div>`).join("");
}

function howItWorks() {
  return `<div class="how">
    <div><i>1</i><span><b>Search any federal rule</b>By name, agency or docket ID</span></div>
    <div><i>2</i><span><b>Open it, or request it</b>Ready rules open at once; others are mapped and you're emailed</span></div>
    <div><i>3</i><span><b>See the record</b>Sections argued, campaigns, and what the agency did</span></div>
    <div><i>4</i><span><b>Ask Iris</b>Answers cite the asks and quotes they rest on</span></div></div>`;
}

const PIECES = {
  how: () => howItWorks(),
  iris: (el) => irisDrop(+el.dataset.size || 40, el.dataset.mood || ""),
  vbar: (el) => verdictBar(el.dataset.rule || "LCRI"),
  legend: (el) => legend(el.dataset.rule || "LCRI", el.dataset.changed !== "no"),
  ring: (el) => ring(el.dataset.focus || "", el.dataset.labels !== "no"),
  chat: (el) => chat(el.dataset.mode || "greet"),
  sections: (el) => sectionsTable(el.dataset.selected || "§ 141.84"),
  passages: (el) => passages(+el.dataset.n || 3),
  inspect: () => inspect(),
  tracker: () => tracker(),
  email: () => email(),
  team: () => team(),
  memo: () => memo(),
  skeleton: (el) => skeleton(el.dataset.kind, +el.dataset.n || 4),
};

// Small line icons on the rule tabs, as in the app.
const TAB_ICON = {
  Overview: '<rect x="3.5" y="3.5" width="7" height="7" rx="1.6"/><rect x="13.5" y="3.5" width="7" height="7" rx="1.6"/><rect x="3.5" y="13.5" width="7" height="7" rx="1.6"/><rect x="13.5" y="13.5" width="7" height="7" rx="1.6"/>',
  Sections: '<path d="M14.5 5.5C13.6 4.5 12.4 4 11 4 9 4 7.5 5.2 7.5 6.9c0 3.8 9 3 9 7.2 0 1.6-1.4 2.7-3.3 2.9M9.5 7c-1.9.2-3.2 1.4-3.2 3 0 4.2 9 3.4 9 7.1 0 1.7-1.5 2.9-3.5 2.9-1.4 0-2.6-.5-3.5-1.5"/>',
  Campaigns: '<rect x="8.5" y="8.5" width="11.5" height="12" rx="2"/><path d="M15.5 8.5V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8.5a2 2 0 0 0 2 2h2.5"/>',
  Outcomes: '<circle cx="12" cy="12" r="8.5" stroke-dasharray="1.6 2.6"/><circle cx="12" cy="12" r="3.2"/>',
  Changes: '<path d="M12 4v16"/><path d="M4.5 9h4.5M6.75 6.75v4.5"/><path d="M15 15h4.5"/>',
  Team: '<circle cx="9" cy="8" r="3.2"/><path d="M3 20c0-3.3 2.7-5.5 6-5.5s6 2.2 6 5.5"/><path d="M16 4.8a3 3 0 0 1 0 6M18 14.8c1.9.7 3 2.6 3 5.2"/>',
};
document.querySelectorAll(".tabs a").forEach((a) => {
  const d = TAB_ICON[a.textContent.trim().split(" ")[0]];
  if (d) a.insertAdjacentHTML("afterbegin", `<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`);
});

document.querySelectorAll("[data-wf]").forEach((el) => {
  const make = PIECES[el.dataset.wf];
  if (make) el.innerHTML = make(el);
});

// ---------- steps

const screens = [...document.querySelectorAll(".screen")];
const bar = document.createElement("nav");
bar.className = "wf-bar";
bar.innerHTML = `<button data-move="-1" aria-label="Previous step">‹</button>` +
  screens.map((s) => `<button data-show="${s.dataset.step}" title="${s.dataset.title}">${s.dataset.step}</button>`).join("") +
  `<span class="t"></span><button data-move="1" aria-label="Next step">›</button>`;
document.body.appendChild(bar);

let current = 1;
let timer = null;

function show(step) {
  step = Math.min(Math.max(+step || 1, 1), screens.length);
  current = step;
  clearTimeout(timer);
  screens.forEach((s) => { s.hidden = +s.dataset.step !== step; });
  bar.querySelectorAll("[data-show]").forEach((b) => b.classList.toggle("on", +b.dataset.show === step));
  const s = screens[step - 1];
  bar.querySelector(".t").innerHTML = `${s.dataset.title} <span>· step ${step} of ${screens.length}</span>`;
  if (STATIC) return;
  if (s.dataset.auto) timer = setTimeout(() => go(s.dataset.auto), 1800);   // searching -> results
  s.querySelectorAll('[data-wf="chat"]').forEach((el) => { if (el.dataset.mode === "answer") stream(el); });
}

function go(step) { location.hash = step; }

// Iris's answer arrives as a stream: each lookup appears, then the answer block by block.
function stream(el) {
  el.innerHTML = chat("answer");
  const steps = [...el.querySelectorAll(".steps div")];
  const blocks = [...el.querySelectorAll(".msg-a > div")];
  const drop = el.querySelector(".iris-drop");
  [...steps, ...blocks].forEach((n) => { n.hidden = true; });
  drop.classList.add("thinking");
  let i = 0;
  const caret = document.createElement("span");
  caret.className = "caret";
  const tick = () => {
    if (i < steps.length) {
      steps[i].hidden = false;
      steps[i].classList.add("run");
      if (i > 0) steps[i - 1].classList.remove("run");
    } else if (i - steps.length < blocks.length) {
      steps[steps.length - 1].classList.remove("run");
      const b = blocks[i - steps.length];
      b.hidden = false;
      b.appendChild(caret);
    } else {
      caret.remove();
      drop.classList.remove("thinking");
      return;
    }
    i += 1;
    timer = setTimeout(tick, i <= steps.length ? 550 : 420);
  };
  tick();
}

document.addEventListener("click", (e) => {
  const sort = e.target.closest("[data-sort]");
  if (sort) { sortList(sort); return; }
  const move = e.target.closest("[data-move]");
  if (move) { go(current + +move.dataset.move); return; }
  const showBtn = e.target.closest("[data-show]");
  if (showBtn) { go(showBtn.dataset.show); return; }
  const link = e.target.closest("[data-go]");
  if (link && link.tagName !== "FORM") { e.preventDefault(); go(link.dataset.go); }
});
document.addEventListener("submit", (e) => {
  const form = e.target.closest("form[data-go]");
  if (form) { e.preventDefault(); go(form.dataset.go); }
});
document.addEventListener("keydown", (e) => {
  if (e.target.matches("input, textarea, select")) return;
  if (e.key === "ArrowRight") go(current + 1);
  if (e.key === "ArrowLeft") go(current - 1);
});

// Sort a results list by relevance (data-rank) or date (data-date). The buttons sit in a group
// marked data-sort-group, next to the list they sort (data-list = a selector for it).
function sortList(btn) {
  const group = btn.closest("[data-sort-group]");
  const list = document.querySelector(group.dataset.list);
  const key = btn.dataset.sort;
  [...list.children]
    .sort((a, b) => key === "date" ? b.dataset.date.localeCompare(a.dataset.date) : a.dataset.rank - b.dataset.rank)
    .forEach((item) => list.appendChild(item));
  group.querySelectorAll("[data-sort]").forEach((b) => b.classList.toggle("on", b === btn));
}

window.addEventListener("hashchange", () => show(location.hash.slice(1)));
show(location.hash.slice(1));
