// One rule, as tabs: Overview, Sections, Campaigns, Outcomes, Changes, Team.
// Outcomes is the existing map page and Changes the existing rewrite page. This file draws the rest,
// and an honest "not built yet" for any tab the rule has no data for.
import { $, $$, boot, api, esc, fmt, demo, day, ago, who, pipeline, requestDialog, takePendingRequest, slotsNote, requestButtonLabel, gate, STAGE, toast } from "./ui.js";
import { onMe } from "./auth.js";
import { docketCredit } from "./credit.js";
import { ringPreview, loadRing, legend, badge, irisFab } from "./store.js";

const [, , KEY, TAB = "overview"] = location.pathname.split("/").map(decodeURIComponent);
const Q = new URLSearchParams(location.search);
const PIPE = ["waiting", "collect", "split", "link", "ready"];
const LABEL = { waiting: "Waiting for approval", collect: "Collecting comments", split: "Splitting into passages", link: "Linking passages to sections", ready: "Ready", rejected: "Rejected" };
const WHAT = {
  sections: ["Sections", "Which comment passages cite which section of the rule."],
  raised: ["Raised", "What commenters raised, and how the agency answered."],
  campaigns: ["Campaigns", "Form letters grouped, so one letter stands for its copies."],
  outcomes: ["Outcomes", "Every ask, the agency's verdict on it, and who argued each side."],
  changes: ["Changes", "The rule text from proposal to final, word by word."],
  team: ["Team", "Your team's assignments, drafts and finds on this rule."],
};
let D = null, W = null, IRIS = null;

// Small line icons for the tabs, drawn like the sidebar's (15 px, 1.8 stroke).
const svg = (d) => `<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
const TAB_ICON = {
  overview: svg('<rect x="3.5" y="3.5" width="7" height="7" rx="1.6"/><rect x="13.5" y="3.5" width="7" height="7" rx="1.6"/><rect x="3.5" y="13.5" width="7" height="7" rx="1.6"/><rect x="13.5" y="13.5" width="7" height="7" rx="1.6"/>'),
  sections: svg('<path d="M14.5 5.5C13.6 4.5 12.4 4 11 4 9 4 7.5 5.2 7.5 6.9c0 3.8 9 3 9 7.2 0 1.6-1.4 2.7-3.3 2.9M9.5 7c-1.9.2-3.2 1.4-3.2 3 0 4.2 9 3.4 9 7.1 0 1.7-1.5 2.9-3.5 2.9-1.4 0-2.6-.5-3.5-1.5"/>'),
  raised: svg('<path d="M20 4H4a1.5 1.5 0 0 0-1.5 1.5V16A1.5 1.5 0 0 0 4 17.500h3V21l4.500-3.500H20a1.500 1.500 0 0 0 1.500-1.500V5.500A1.500 1.500 0 0 0 20 4z"/><path d="M7 9h10M7 12.500h6"/>'),
  campaigns: svg('<rect x="8.5" y="8.5" width="11.5" height="12" rx="2"/><path d="M15.5 8.5V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8.5a2 2 0 0 0 2 2h2.5"/>'),
  outcomes: svg('<circle cx="12" cy="12" r="8.5" stroke-dasharray="1.6 2.6"/><circle cx="12" cy="12" r="3.2"/>'),
  changes: svg('<path d="M12 4v16"/><path d="M4.5 9h4.5M6.75 6.75v4.5"/><path d="M15 15h4.5"/>'),
  team: svg('<circle cx="9" cy="8" r="3.2"/><path d="M3 20c0-3.3 2.7-5.5 6-5.5s6 2.2 6 5.5"/><path d="M16 4.8a3 3 0 0 1 0 6M18 14.8c1.9.7 3 2.6 3 5.2"/>'),
};

export function tabHref(r, k) {
  if (k === "outcomes" && r.has.outcomes) return `/rule/${r.key}`;
  if (k === "changes" && r.has.changes) return `/rewrite?rule=${r.key}`;
  return `/rule/${r.key}/${k}`;
}

function head() {
  const r = D.rule, me = D.me;
  const dates = r.status === "ready" ? `Proposed ${esc(r.proposed)} → Final ${esc(r.final)}` : [r.proposed_on && `Proposed ${day(r.proposed_on)}`, r.final_on && `Final ${day(r.final_on)}`].filter(Boolean).join(" → ");
  return `<div class="sf-head"><div><div class="crumb"><a href="/rules">Rules</a> / <span class="sf-mono">${esc(r.docket)}</span></div>
      <h1 class="sf-h1" style="margin-top:4px">${esc(r.title)}</h1>
      <div class="meta">${badge(r.status)}<span>${esc(r.agency)} · ${dates} · ${esc(STAGE[r.stage])}${r.days_left != null ? `, ${r.days_left} days left` : ""}</span>${demo(r.demo_close)}</div></div>
    <div class="sf-row" style="gap:8px"><button type="button" class="sf-btn sm ${me?.watching ? "on" : ""}" id="follow">${me?.watching ? "Following" : "Follow"}</button>
      ${me?.team ? `<button type="button" class="sf-btn sm" id="team-follow" ${me.team.watching ? "disabled" : ""}>${me.team.watching ? "On team watchlist" : "Add to team"}</button>` : ""}</div></div>
    <nav class="sf-tabs">${[["overview", "Overview"], ...Object.entries(WHAT).map(([k, v]) => [k, v[0]])].map(([k, l]) => {
      const has = k === "overview" || k === "team" || r.has[k];
      return `<a href="${esc(tabHref(r, k))}" class="${k === TAB ? "on" : ""} ${has ? "" : "off"}">${TAB_ICON[k]}${k === "outcomes" ? "Outcomes · Oversight map" : l}${has ? "" : "<em>not built</em>"}</a>`;
    }).join("")}</nav>`;
}

function wireHead() {
  $("#follow")?.addEventListener("click", async () => {
    if (!W.me) return toast("Sign in to follow rules.");
    const r = D.rule, on = !D.me.watching;
    const res = await api(on ? "/api/watch" : `/api/watch/${encodeURIComponent(`user:${W.me.id}:rule:${r.docket.toLowerCase()}`)}`, on ? { json: { kind: "rule", key: r.docket } } : { method: "DELETE" });
    if (res._err) return toast(res._err);
    toast(on ? "Following. Deadlines and the final rule show on your desk." : "Unfollowed.", true); load();
  });
  $("#team-follow")?.addEventListener("click", async () => {
    const res = await api("/api/watch", { json: { kind: "rule", key: D.rule.docket, scope: "team" } });
    if (res._err) return toast(res._err);
    toast(`Added to ${D.me.team.name}'s watchlist.`, true); load();
  });
}

// ------------------------------------------------------------------ overview
function stages(r) {
  const today = new Date().toISOString().slice(0, 10);
  const steps = [["Proposed", r.proposed_on], ["Comments close", r.comments_close], ["Final rule", r.final_on], ["Outcomes traced", r.status === "ready" ? "done" : null]];
  const done = steps.map(([, d]) => !!d && (d === "done" || d <= today));
  const now = done.lastIndexOf(true);
  return `<div class="stages">${steps.map(([l, d], i) => `<div class="${done[i] ? "done" : ""} ${i === now + 1 ? "now" : ""}"><b>${l}</b><span>${d === "done" ? `${fmt(r.asks)} asks` : d ? day(d) + (l === "Comments close" && r.demo_close ? " (demo date)" : "") : i === 3 ? "needs the response document" : "not yet"}</span></div>`).join("")}</div>`;
}

// The storefront product page: a preview of the map, the numbers, what was argued, and an action box.
function overview() {
  const r = D.rule, s = D.stats, me = D.me;
  const mine = me?.comments || [];
  const work = me ? `<div class="sf-list">
      <div><span>${me.watching ? "You follow this rule" : "Not on your watchlist"}</span><span><a href="/watchlist" style="color:var(--sf-em)">Watchlist</a></span></div>
      ${mine.map((c) => `<div><a href="/comments?c=${esc(c.id)}" style="color:var(--sf-ink2)">${esc(c.title)}</a><span>${c.status === "submitted" ? "Submitted" : "Draft"}</span></div>`).join("")}
      <div><span>${me.team ? `${esc(me.team.name)}: ${me.team.assignments} assignment${me.team.assignments === 1 ? "" : "s"}` : "No team yet"}</span><span><a href="${me.team ? esc(tabHref(r, "team")) : "/team"}" style="color:var(--sf-em)">${me.team ? "Team tab" : "Teams"}</a></span></div></div>`
    : `<div class="sf-muted" style="font-size:12px">Sign in to follow this rule, request rules, and work on it with a team.</div>`;
  const sources = `<div class="sf-list"><div><a href="https://www.regulations.gov/docket/${esc(r.docket)}" target="_blank" rel="noopener" style="color:var(--sf-ink2)">Docket on Regulations.gov ↗</a><span></span></div>
    ${r.fr_url ? `<div><a href="${esc(r.fr_url)}" target="_blank" rel="noopener" style="color:var(--sf-ink2)">Federal Register ↗</a><span>${esc(r.fr_cite || "")}</span></div>` : ""}
    ${r.short ? `<div><a href="/rtc/${esc(r.short)}.pdf" target="_blank" rel="noopener" style="color:var(--sf-ink2)">Response to comments ↗</a><span>PDF</span></div>` : ""}</div>`;

  if (r.status !== "ready") {
    const req = r.request;
    return `<div class="sf-product">
      <div class="sf-card sf-gallery"><div class="sf-grey">${req ? `Being built<br>${esc(req.label)}` : "Not built yet<br>Only the Federal Register entry is here"}</div></div>
      <div style="display:flex;flex-direction:column;gap:14px">
        <section class="sf-card sf-pad"><div class="sf-h2" style="margin-bottom:8px">Where this rule is</div>${stages(r)}</section>
        <section class="sf-card sf-pad"><div class="sf-sec-h" style="margin-bottom:6px"><span class="sf-h2">Summary</span>${r.fr_url ? `<a href="${esc(r.fr_url)}" target="_blank" rel="noopener">Federal Register ↗</a>` : ""}</div>
          <p class="sf-dim" style="margin:0">${esc(r.abstract || (r.source === "docket" ? "No abstract yet. This rule was listed from the DOCKET dataset." : "No abstract in the Federal Register entry."))}</p></section>
        <section><div class="sf-h2" style="margin-bottom:8px">What you get once it is built</div>
          <div class="sf-how"><div><span><b>Comments</b>Every letter read, with who sent it</span></div><div><span><b>Campaigns</b>Form letters grouped and counted</span></div>
            <div><span><b>Sections</b>Passages linked to the part of the rule they argue</span></div><div><span><b>Outcomes</b>Each ask and the agency's answer, once it responds</span></div></div></section>
      </div>
      <aside class="sf-card sf-box">${badge(r.status)}
        ${req ? `${pipeline(req.state, PIPE, LABEL)}<div class="sf-dim" style="font-size:12.5px">${esc(req.label)}. ${req.n} ${req.n === 1 ? "person" : "people"} asked for this rule.${demo(req.demo)}</div>
            ${req.mine ? `<a class="sf-btn primary" href="/requests?d=${encodeURIComponent(r.docket)}">Track your request</a>` : `<button type="button" class="sf-btn primary" id="req">${requestButtonLabel(W, "Add my request")}</button>${slotsNote(W)}`}`
          : `<div class="sf-dim" style="font-size:12.5px">Request it to get its comments collected, split into passages and linked to sections. The team approves each request.</div><button type="button" class="sf-btn primary" id="req">${requestButtonLabel(W, "Request this rule")}</button>${slotsNote(W)}`}
        <hr><div class="sf-h2" style="font-size:13px">Your work on this rule</div>${work}<hr>${sources}</aside></div>`;
  }

  const kpis = [
    D.sections ? [fmt(D.sections.letters), "letters read"] : [fmt(s.commenters), "commenters named"],
    D.campaigns ? [fmt(D.campaigns.groups), `campaigns, ${fmt(D.campaigns.letters_grouped)} letters`] : [fmt(s.topics), "response topics"],
    [fmt(s.asks), "asks the agency answered"],
    [fmt(s.changed), "changed the rule text, as asked", true],
  ];
  return `<div class="sf-product">
    <div class="sf-card sf-gallery"><a class="art" data-ring="${esc(r.key)}" aria-label="Open the Oversight map"></a>
      <span class="sf-muted" style="font-size:12px">The agency's answer to every ask, by verdict</span><a href="/rule/${esc(r.key)}">Open the Oversight map ›</a></div>
    <div style="display:flex;flex-direction:column;gap:14px;min-width:0">
      <div class="sf-kpis">${kpis.map(([n, l, em]) => `<div><b${em ? ' style="color:var(--sf-em)"' : ""}>${n}</b><span>${l}</span></div>`).join("")}</div>
      ${legend(s.verdicts, s.changed, "Rule text changed as asked")}
      <div class="sf-muted" id="changed-note" style="font-size:12px;margin-top:-6px"></div>
      <div class="sf-two">
        <section><div class="sf-sec-h"><span class="sf-h2">${r.has.sections ? "Sections most argued" : "Topics with most asks"}</span>${r.has.sections ? `<a href="/rule/${esc(r.key)}/sections">All sections ›</a>` : `<a href="/rule/${esc(r.key)}">On the map ›</a>`}</div>
          <div class="sf-bars" id="top-sections">${r.has.sections ? `<div class="sf-skel" style="height:90px"></div>` : topicBars(s.chapters)}</div></section>
        <section><div class="sf-sec-h"><span class="sf-h2">${r.has.campaigns ? "Campaigns" : "Topics that changed the rule"}</span>${r.has.campaigns ? `<a href="/rule/${esc(r.key)}/campaigns">All campaigns ›</a>` : ""}</div>
          <div class="sf-list" id="top-campaigns">${r.has.campaigns ? `<div class="sf-skel" style="height:90px"></div>` : [...s.chapters].sort((a, b) => b.changed - a.changed).slice(0, 5).map((c) => `<div><span>${esc(c.label)}</span><span>${c.changed} of ${c.asks} asks</span></div>`).join("")}</div></section>
      </div>
      <section class="sf-card"><div class="sf-pad sf-sec-h" style="margin:0;padding-bottom:0"><span class="sf-h2">Topic areas</span><span class="sf-muted">${s.topics} response topics · ${r.comments ? `${fmt(r.comments)} comment excerpts from ${fmt(s.commenters)} named commenters` : "the agency summarized comments without naming commenters"}</span></div>
        <div class="tbl-wrap"><table class="tbl"><thead><tr><th>Topic area</th><th class="n">Asks</th><th class="n">Adopted or partly</th><th class="n">Changed the rule</th></tr></thead><tbody>
        ${s.chapters.slice(0, 6).map((c) => `<tr><td>${esc(c.label)}</td><td class="n">${c.asks}</td><td class="n">${c.moved}</td><td class="n">${c.changed}</td></tr>`).join("")}</tbody></table></div></section>
      <section class="sf-card sf-pad"><div class="sf-h2" style="margin-bottom:8px">Where this rule is</div>${stages(r)}</section>
    </div>
    <aside class="sf-card sf-box">${badge("ready")}<div class="sf-dim" style="font-size:12.5px">${r.has.sections && r.has.campaigns
        ? "Built from every letter and the agency's response to comments."
        : "Built from the agency's response to comments. Sections and campaigns are not built for this rule yet."} Every quote is checked against the response document.</div>
      <a class="sf-btn primary" href="/rule/${esc(r.key)}">Open the Oversight map</a>
      <a class="sf-btn" href="/rules/${esc(r.key)}">See every ask</a>
      <button type="button" class="sf-btn" id="ask-iris">Ask Iris about this rule</button>
      <a class="sf-btn ghost" href="/api/export/${esc(r.key)}/asks.csv">Download the asks (CSV)</a>
      <hr><div class="sf-h2" style="font-size:13px">Your work on this rule</div>${work}<hr>${sources}</aside></div>`;
}

const topicBars = (chapters) => {
  const top = chapters.slice(0, 5), max = Math.max(1, ...top.map((c) => c.asks));
  return top.map((c) => `<div><span class="t">${esc(c.label)}</span><span class="track"><i style="width:${(100 * c.asks) / max}%"></i></span><span class="v">${c.asks}</span></div>`).join("");
};

// The two lists on the overview that need their own calls: sections by citing passages, campaigns by size.
async function fillOverview() {
  const r = D.rule;
  if (r.status !== "ready") return;
  $$("[data-ring]").forEach((a) => ringPreview(a, a.dataset.ring, { labels: 0 }));
  // The map counts every ask whose text changed in some way; this page counts the ones changed as asked.
  loadRing(r.key).then((d) => {
    if (d && d.changed !== D.stats.changed) {
      $("#changed-note").textContent = `${fmt(D.stats.changed)} asks changed the rule text the way commenters asked. The Oversight map shows ${fmt(d.changed)}: it also counts asks whose text changed in some other way.`;
    }
  });
  if (r.has.sections) {
    const d = await api(`/api/rule/${encodeURIComponent(KEY)}/sections`);
    const top = d._err ? [] : [...d.sections].sort((a, b) => b.passages - a.passages).slice(0, 5);
    const max = Math.max(1, ...top.map((x) => x.passages));
    $("#top-sections").innerHTML = top.map((x) => `<a href="/rule/${esc(r.key)}/sections?ref=${encodeURIComponent(x.num)}" style="display:grid;grid-template-columns:1fr 56px 34px;gap:8px;align-items:center;padding:4px 0;color:var(--sf-ink2);text-decoration:none">
      <span class="t">${esc(x.label)} ${esc(x.title)}</span><span class="track"><i style="width:${(100 * x.passages) / max}%"></i></span><span class="v">${x.passages}</span></a>`).join("")
      || `<div class="sf-muted">${esc(d._err || "No section is cited yet.")}</div>`;
  }
  if (r.has.campaigns) {
    const d = await api(`/api/rule/${encodeURIComponent(KEY)}/campaigns`);
    $("#top-campaigns").innerHTML = d._err ? `<div class="sf-muted">${esc(d._err)}</div>`
      : d.campaigns.slice(0, 5).map((c) => `<div><a href="/rule/${esc(r.key)}/campaigns" style="color:var(--sf-ink2);text-decoration:none">${esc(c.excerpt.slice(0, 64))}${c.excerpt.length > 64 ? "…" : ""}</a><span>${c.n_letters} letters</span></div>`).join("");
  }
}

// ------------------------------------------------------------------ sections
// A passage reaches a section in one of two ways: it names the section, or the linker tied it there
// (/section-links, src/section_links.py). Rules the linker has not read in full show only the first kind.
const SEC = { data: null, model: null, ref: null, kind: "all", items: [], total: 0 };
const pct = (x) => `${Math.round(100 * x)}%`;
async function sections() {
  const url = `/api/rule/${encodeURIComponent(KEY)}`;
  const [d, m] = await Promise.all([api(`${url}/sections`), api(`${url}/section-links`)]);
  if (d._err) return unbuilt("sections");
  SEC.data = d; SEC.model = m._err ? null : m;
  const M = SEC.model, by = Object.fromEntries((M?.sections || []).map((x) => [x.ref, x]));
  for (const s of d.sections) Object.assign(s, { named: s.passages, linked: by[s.ref]?.model || 0, all: by[s.ref]?.passages || s.passages, allLetters: by[s.ref]?.letters || s.letters });
  const max = Math.max(...d.sections.map((s) => s.all));
  const want = Q.get("ref");
  SEC.ref = (d.sections.find((s) => s.num === want) || [...d.sections].sort((a, b) => b.all - a.all)[0]).ref;
  const sm = d.summary;
  let part = "";
  const stat = (n, label) => `<div class="stat"><b>${n}</b><span>${label}</span></div>`;
  const th = (label, title) => `<th class="n" title="${title}">${label}</th>`;
  $("#tab").innerHTML = `<div class="stats4">${stat(fmt(sm.letters_read), "letters read")}${stat(fmt(sm.passages), "passages")}
      ${M ? stat(fmt(M.passages.named), "passages name a section") + stat(fmt(M.passages.any - M.passages.named), "more linked by the model")
        : stat(fmt(sm.links_resolved), "citations linked to a section") + stat(`${sm.sections_cited} of ${sm.rule_sections_known}`, "proposed sections cited")}</div>
    <div class="up-cols wide-right">
      <section class="panel"><header><h2>Sections of the rule</h2><span class="sub">${d.fr_cite ? `Proposed rule, ${esc(d.fr_cite)}` : ""}</span></header>
        <div class="tbl-wrap"><table class="tbl" id="sec-table"><thead><tr><th>Section</th>
          ${M ? th("Passages", "Named in the text and linked by the model, together") + th("Named", "The passage names the section") + th("Model", "The model linked the passage, which does not name the section") : `<th class="n">Citing passages</th>`}
          <th class="n">Letters</th>${th("Changed", "Paragraphs that differ between the proposed and final text")}</tr></thead><tbody>
        ${d.sections.map((s) => {
          const head = s.part !== part ? `<tr class="grp"><td colspan="${M ? 6 : 4}">${esc((part = s.part))}</td></tr>` : "";
          return `${head}<tr class="click" data-ref="${esc(s.ref)}"><td><b>${esc(s.label)}</b> ${esc(s.title)}</td>
          <td class="n nowrap">${M ? "" : `<span class="share-bar"><i style="width:${(100 * s.all) / max}%"></i></span>`}${fmt(s.all)}</td>${M ? `<td class="n dim">${fmt(s.named)}</td><td class="n dim">${fmt(s.linked)}</td>` : ""}
          <td class="n">${fmt(s.allLetters)}</td><td class="n dim nowrap">${s.paragraphs ? `${s.changed} of ${s.paragraphs}` : ""}</td></tr>`;
        }).join("")}
        </tbody></table></div>
        <div class="foot">${M ? `Passages counts both kinds of link. Named: the passage names the section, for example "40 CFR 141.84(b)". Model: our section linker tied the passage to the section from what it argues. We checked it on ${fmt(M.held_out.first.n)} passages it was not trained on, whose authors named a section. Its first choice was a section they named ${pct(M.held_out.first.cited)} of the time. A further section it added was one ${pct(M.held_out.added.cited)} of the time.`
          : `Linked by explicit citation: a passage counts when it names the section, for example "40 CFR 141.84(b)".`} ${d.unresolved} citations name a section the proposal does not contain. Changed counts paragraphs that differ between proposal and final. <a href="/api/export/${esc(KEY)}/sections.csv">CSV${M ? " of citations" : ""}</a></div></section>
      <section class="panel sec-detail" id="sec-detail"></section></div>`;
  $$("#sec-table tr.click").forEach((tr) => tr.addEventListener("click", () => pick(tr.dataset.ref)));
  pick(SEC.ref);
}

// How one passage came to this section, and the other sections it is linked to.
function how(x) {
  if (x.how === "named") return `<span class="badge">Named in the text</span><span>${esc(x.cites.join(", "))}</span>`;
  const notes = [`score ${x.score.toFixed(2)}`, x.primary ? "" : "further section", x.close_call ? "close call" : ""].filter(Boolean);
  return `<span class="badge info">Linked by the model</span><span>${notes.join(", ")}</span>`;
}
function alsoAbout(x) {
  if (!x.also?.length) return "";
  const one = (o) => `<button type="button" data-go="${esc(o.ref)}">${esc(o.label)}</button> ${o.how === "named" ? "named" : `model, ${o.score.toFixed(2)}`}`;
  return `<div class="also">Also about ${x.also.map(one).join(" · ")}</div>`;
}

async function pick(ref, more = false, kind = "all") {
  if (more) kind = SEC.kind;
  else { SEC.ref = ref; SEC.items = []; SEC.kind = kind; }
  $$("#sec-table tr.click").forEach((tr) => tr.classList.toggle("is-sel", tr.dataset.ref === ref));
  const s = SEC.data.sections.find((x) => x.ref === ref), M = SEC.model;
  const path = M ? "section-links/passages" : "passages";
  const p = await api(`/api/rule/${encodeURIComponent(KEY)}/${path}?ref=${encodeURIComponent(ref)}&offset=${SEC.items.length}${M ? `&kind=${kind}` : ""}`);
  if (p._err || SEC.ref !== ref || SEC.kind !== kind) return;
  SEC.items.push(...p.items); SEC.total = p.total;
  const r = D.rule;
  const tabs = [["all", "All", s.all], ["named", "Named in the text", s.named], ["model", "Linked by the model", s.linked]];
  $("#sec-detail").innerHTML = `<header><div><div class="mono">${esc(s.part)}</div><h2 style="font-size:16px;margin-top:2px">${esc(s.label)} ${esc(s.title)}</h2></div></header>
    <dl class="kv">${M ? `<dt>Passages</dt><dd>${fmt(s.all)}: ${fmt(s.named)} name it, ${fmt(s.linked)} linked by the model</dd><dt>Letters</dt><dd>${fmt(s.allLetters)}</dd>`
      : `<dt>Citing passages</dt><dd>${s.passages}</dd><dt>Citing letters</dt><dd>${s.letters}</dd>`}
      <dt>Paragraphs changed</dt><dd>${s.paragraphs ? `${s.changed} of ${s.paragraphs}, proposal to final` : "no text comparison"}</dd>
      <dt>EPA response topics</dt><dd>${s.topics ? `${s.topics} cite this section` : "none cite it"}${r.has.outcomes ? ` · <a href="/rule/${esc(r.key)}?n=${encodeURIComponent("sec:" + s.num)}">on the map</a>` : ""}</dd>
      ${r.has.changes ? `<dt>Text</dt><dd><a href="/rewrite?rule=${esc(r.key)}">proposal to final</a></dd>` : ""}</dl>
    ${M ? `<div class="sec-kinds" role="group" aria-label="Kind of link">${tabs.map(([k, l, n]) => `<button type="button" data-kind="${k}" aria-pressed="${k === kind}">${l} <span>${fmt(n)}</span></button>`).join("")}</div>` : ""}
    <div class="scroll">${M ? "" : `<div class="eyebrow" style="color:var(--ink-3)">Comment passages that cite this section</div>`}
      ${SEC.items.map((x) => `<div class="psg"><div class="top"><a href="${esc(x.url)}" target="_blank" rel="noopener">${esc(x.letter_id)}</a>${M ? how(x) : `<span>cites ${esc(x.cites.join(", "))}</span>`}</div><p>${esc(x.text)}</p>${alsoAbout(x)}</div>`).join("") || `<div class="none">No passage of this kind.</div>`}
      <div class="form-row" style="justify-content:space-between"><span class="note">Showing ${SEC.items.length} of ${fmt(SEC.total)}</span>${SEC.items.length < SEC.total ? `<button type="button" class="btn sm" id="more">Show more</button>` : ""}</div>
      <p class="note" style="margin:0">Each ID opens the letter on Regulations.gov.${M ? " A score is how close the passage is to the section's text, with 1 the closest. It is not a probability." : ""}</p></div>`;
  $("#more")?.addEventListener("click", () => pick(ref, true));
  $$("#sec-detail [data-kind]").forEach((b) => b.addEventListener("click", () => pick(ref, false, b.dataset.kind)));
  $$("#sec-detail [data-go]").forEach((b) => b.addEventListener("click", () => pick(b.dataset.go)));
}

// ------------------------------------------------------------------ campaigns
async function campaigns() {
  const d = await api(`/api/rule/${encodeURIComponent(KEY)}/campaigns`);
  if (d._err) return unbuilt("campaigns");
  const s = d.summary, max = d.campaigns[0]?.n_letters || 1;
  $("#tab").innerHTML = `<div class="stats4">
      <div class="stat"><b>${fmt(s.letters)}</b><span>letters with text</span></div><div class="stat"><b>${fmt(s.groups)}</b><span>form-letter groups</span></div>
      <div class="stat"><b>${fmt(s.letters_grouped)}</b><span>letters inside a group</span></div><div class="stat"><b>${fmt(s.individual)}</b><span>letters on their own</span></div></div>
    <section class="panel"><header><h2>Form-letter groups</h2><span class="sub">Largest first. Select one to read the representative letter.</span></header>
      <div class="tbl-wrap"><table class="tbl" id="camp"><thead><tr><th>Representative letter</th><th class="n">Letters</th><th>Received</th><th class="n" title="Mean text overlap of member letters with the representative">Overlap</th><th>Sections cited</th><th>Opening</th></tr></thead><tbody>
      ${d.campaigns.map((c) => `<tr class="click" data-id="${esc(c.id)}"><td class="nowrap"><span class="mono" style="color:var(--ink-2)">${esc(c.rep.replace(d.docket + "-", "…-"))}</span></td>
        <td class="n"><span class="share-bar"><i style="width:${(100 * c.n_letters) / max}%"></i></span>${c.n_letters}</td>
        <td class="nowrap dim">${c.first === c.last ? day(c.first) : `${day(c.first).replace(/, \d{4}$/, "")} to ${day(c.last)}`}</td><td class="n dim">${c.similarity == null ? "" : c.similarity.toFixed(2)}</td>
        <td class="dim">${c.sections.map((x) => esc(x.label)).join(", ") || "none"}</td><td class="dim" style="min-width:260px">${esc(c.excerpt.slice(0, 120))}${c.excerpt.length > 120 ? "…" : ""}</td></tr>`).join("")}
      </tbody></table></div>
      <div class="foot">Grouped by text overlap (${esc(s.method)}, threshold ${s.threshold}, letters of ${s.min_words} words or more). Built ${day(s.built_at)}. Overlap is the mean share of a member letter's text found in the representative. <a href="/api/export/${esc(KEY)}/campaigns.csv">CSV</a></div></section>`;
  $$("#camp tr.click").forEach((tr) => tr.addEventListener("click", async () => {
    const open = tr.nextElementSibling?.classList.contains("detail");
    $$("#camp tr.detail").forEach((x) => x.remove()); $$("#camp tr.is-sel").forEach((x) => x.classList.remove("is-sel"));
    if (open) return;
    const c = await api(`/api/rule/${encodeURIComponent(KEY)}/campaigns/${encodeURIComponent(tr.dataset.id)}`);
    if (c._err) return toast(c._err);
    tr.classList.add("is-sel");
    tr.insertAdjacentHTML("afterend", `<tr class="detail"><td colspan="6"><div class="form-row" style="justify-content:space-between;margin-bottom:8px"><b>Representative letter, ${c.words} words</b><a class="btn sm" href="${esc(c.url)}" target="_blank" rel="noopener">Open on Regulations.gov</a></div>
      <pre class="camp-text">${esc(c.text)}${c.truncated ? "\n[cut at 6,000 characters]" : ""}</pre>
      <div class="note" style="margin-bottom:6px">${c.letters.length} letters in this group, most similar first</div><div class="idlist">${c.letters.map((l) => `<a href="${esc(l.url)}" target="_blank" rel="noopener" title="overlap ${l.similarity ?? "n/a"}">${esc(l.id.replace(d.docket + "-", ""))}</a>`).join("")}</div></td></tr>`);
  }));
}

// ------------------------------------------------------------------ team tab
async function team() {
  if (!W.me) return gate($("#tab"), { title: "Team work on this rule", lede: "Sign in to see what your team is doing on this rule.", rows: [["Assignments", "Who reads which section."], ["Drafts", "Comments teammates are writing on this rule."], ["Finds", "Asks and passages teammates shared."]] });
  const d = await api(`/api/team/workspace?docket=${encodeURIComponent(D.rule.docket)}`);
  if (d._err) { $("#tab").innerHTML = `<div class="none">${esc(d._err)}</div>`; return; }
  if (!d.team) { $("#tab").innerHTML = `<section class="panel unbuilt"><h2>You are not on a team</h2><p>A team splits a rule's sections, shares a watchlist and writes one memo.</p><div class="up-actions"><a class="btn primary" href="/team">Start or join a team</a></div></section>`; return; }
  $("#tab").innerHTML = `<div class="up-cols">
    <div class="up-stack">
      <section class="panel"><header><h2>${esc(d.team.name)}: assignments on this rule</h2><a class="more" href="/teams">Team workspace</a></header>
        ${d.assignments.length ? `<div class="tbl-wrap"><table class="tbl"><thead><tr><th>Section</th><th>Owner</th><th>Status</th><th class="n">Passages</th><th>Due</th></tr></thead><tbody>
          ${d.assignments.map((a) => `<tr><td><a href="${esc(a.href || "#")}"><b>${esc(a.section)}</b> ${esc(a.title)}</a>${demo(a.demo)}</td><td>${who(a.owner)}</td><td><span class="badge ${a.status === "Done" ? "ok" : a.status === "Not started" ? "" : "info"}">${esc(a.status)}</span></td><td class="n">${a.passages ?? ""}</td><td class="nowrap dim">${day(a.due)}</td></tr>`).join("")}</tbody></table></div>`
          : `<div class="none">No sections assigned on this rule. Assign them from the <a href="/teams">team workspace</a>.</div>`}</section>
      <section class="panel"><header><h2>Drafts on this rule</h2></header>
        ${d.drafts.length ? `<ul class="mini">${d.drafts.map((c) => `<li><div class="row"><span><b>${esc(c.by)}</b>: ${esc(c.title)}${demo(c.demo)}</span><span class="dim">${c.points.total ? `${c.points.done} of ${c.points.total} points` : ""}</span></div></li>`).join("")}</ul>` : `<div class="none">Nobody on the team has a draft on this rule.</div>`}</section>
    </div>
    <aside class="up-stack">
      <section class="panel"><header><h2>Shared on this rule</h2></header>
        ${d.feed.length ? `<ul class="mini">${d.feed.map((f) => `<li><b>${esc(f.name)}</b>: ${f.item?.href ? `<a href="${esc(f.item.href)}">${esc(f.item.label)}</a>` : esc(f.item?.label || "")}${demo(f.item?.demo)}<small>${ago(f.at)}</small></li>`).join("")}</ul>` : `<div class="none">Nothing shared on this rule yet. On the map, open an ask and share it with the team.</div>`}</section>
      <section class="panel"><header><h2>Members</h2><a class="more" href="/team">Team room</a></header><ul class="mini">${d.members.map((m) => `<li>${who(m.name)}</li>`).join("")}</ul></section>
    </aside></div>`;
}

function unbuilt(k) {
  const r = D.rule, [name, what] = WHAT[k];
  const lcri = k === "sections" || k === "campaigns";
  $("#tab").innerHTML = `<section class="panel unbuilt"><h2>${name} is not built for this rule yet</h2>
    <p>${esc(what)} ${r.status === "ready" ? (k === "changes" ? "The text comparison exists for LCRI and PFAS." : "The passage linker and the campaign builder have only been run on the Lead and Copper Rule Improvements.") : "This rule has only its Federal Register entry."}</p>
    <div class="up-actions">${lcri ? `<a class="btn" href="/rule/LCRI/${k}">See ${name} on LCRI</a>` : ""}${r.status === "summary" ? `<button type="button" class="btn primary" id="req">${requestButtonLabel(W, "Request this rule")}</button>${slotsNote(W)}` : ""}${r.status === "requested" ? `<a class="btn" href="/rule/${esc(r.key)}/overview">See the request</a>` : ""}${r.has.outcomes ? `<a class="btn" href="/rule/${esc(r.key)}">Open Outcomes</a>` : ""}</div></section>`;
}

async function load() {
  D = await api(`/api/rule/${encodeURIComponent(KEY)}`);
  if (D._err) { $("#main").innerHTML = `<section class="panel unbuilt" style="margin-top:30px"><h2>No rule by that name</h2><p>${esc(D._err)}</p><div class="up-actions"><a class="btn primary" href="/rules">All rules</a></div></section>`; return; }
  document.title = `${D.rule.short || D.rule.title} · Undersigned`;
  $("#main").className = "sf-page";
  $("#main").innerHTML = head() + `<div id="tab"></div>` + docketCredit(D.rule);
  wireHead();
  if (D.rule.status === "ready" && !IRIS) {
    IRIS = irisFab({ scope: D.rule.short || D.rule.title, docket: D.rule.docket, ruleKey: D.rule.short || "", bubble: "Ask Iris about this rule",
      suggestions: ["Which asks changed the final rule?", "What did utilities win, and what did they lose?", "Which sections drew the most comments, and what happened to them?"] });
  }
  if (TAB === "overview") { $("#tab").innerHTML = overview(); $("#ask-iris")?.addEventListener("click", () => IRIS?.open()); fillOverview(); }
  else if (TAB === "sections") await sections();
  else if (TAB === "campaigns") await campaigns();
  else if (TAB === "team") await team();
  else unbuilt(TAB in WHAT ? TAB : "outcomes");
  $("#req")?.addEventListener("click", () => requestDialog(D.rule, W, load));
  const pending = takePendingRequest(W);
  if (pending && D?.rule && (!pending.docket || pending.docket === D.rule.docket)) requestDialog(D.rule, W, load);
}

W = await boot("rulehub", "explore");
await load();
// Someone signed in or out after the page was drawn: draw it again for whoever it is now.
onMe(async () => {
  const fresh = await api("/api/platform/me");
  if (fresh._err) return;
  W = fresh;
  await load();
});
