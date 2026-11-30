// One rule, as tabs: Overview, Sections, Campaigns, Outcomes, Changes, Team.
// Outcomes is the existing map page and Changes the existing rewrite page. This file draws the rest,
// and an honest "not built yet" for any tab the rule has no data for.
import { $, $$, boot, api, esc, fmt, demo, day, ago, who, statusBadge, pipeline, verdictBar, requestDialog, gate, STAGE, toast } from "./ui.js";

const [, , KEY, TAB = "overview"] = location.pathname.split("/").map(decodeURIComponent);
const Q = new URLSearchParams(location.search);
const PIPE = ["waiting", "collect", "split", "link", "ready"];
const LABEL = { waiting: "Waiting for approval", collect: "Collecting comments", split: "Splitting into passages", link: "Linking passages to sections", ready: "Ready", rejected: "Rejected" };
const WHAT = {
  sections: ["Sections", "Which comment passages cite which section of the rule."],
  campaigns: ["Campaigns", "Form letters grouped, so one letter stands for its copies."],
  outcomes: ["Outcomes", "Every ask, the agency's verdict on it, and who argued each side."],
  changes: ["Changes", "The rule text from proposal to final, word by word."],
  team: ["Team", "Your team's assignments, drafts and finds on this rule."],
};
let D = null, W = null;

export function tabHref(r, k) {
  if (k === "outcomes" && r.has.outcomes) return `/rule/${r.key}`;
  if (k === "changes" && r.has.changes) return `/rewrite?rule=${r.key}`;
  return `/rule/${r.key}/${k}`;
}
// The rule's stage decides what comes first: sections and campaigns while people can still comment,
// outcomes and changes once the final rule is out.
const startTab = (r) => (r.stage === "final" ? (r.has.outcomes ? "outcomes" : null) : r.has.sections ? "sections" : null);

function head() {
  const r = D.rule, me = D.me;
  const dates = r.status === "ready" ? `proposed ${esc(r.proposed)} → final ${esc(r.final)}` : [r.proposed_on && `proposed ${day(r.proposed_on)}`, r.final_on && `final ${day(r.final_on)}`].filter(Boolean).join(" → ");
  const first = startTab(r);
  return `<div class="up-head"><div><div class="crumb"><a href="/explore">Explore</a> / <span class="mono">${esc(r.docket)}</span></div>
      <h1>${esc(r.title)}</h1><div class="who">${statusBadge(r.status)}<span>${esc(r.agency)} · ${dates} · ${esc(STAGE[r.stage])}${r.days_left != null ? `, ${r.days_left} days left` : ""}</span>${demo(r.demo_close)}</div></div>
    <div class="up-actions"><button type="button" class="btn ${me?.watching ? "on" : ""}" id="follow">${me?.watching ? "Following" : "Follow"}</button>
      ${me?.team ? `<button type="button" class="btn ${me.team.watching ? "on" : ""}" id="team-follow" ${me.team.watching ? "disabled" : ""}>${me.team.watching ? "On team watchlist" : "Add to team"}</button>` : ""}
      ${r.status === "ready" ? `<a class="btn" href="/api/export/${esc(r.key)}/asks.csv">Export CSV</a>` : ""}</div></div>
    <nav class="rtabs">${[["overview", "Overview"], ...Object.entries(WHAT).map(([k, v]) => [k, v[0]])].map(([k, l]) => {
      const has = k === "overview" || k === "team" || r.has[k];
      return `<a href="${esc(tabHref(r, k))}" class="${k === TAB ? "on" : ""} ${has ? "" : "off"} ${k === first && TAB === "overview" ? "first" : ""}">${l}${has ? "" : "<em>not built</em>"}</a>`;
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

function overview() {
  const r = D.rule, s = D.stats, me = D.me, first = startTab(r);
  const order = r.stage === "final" ? ["outcomes", "changes", "sections", "campaigns", "team"] : ["sections", "campaigns", "team", "outcomes", "changes"];
  const numbers = {
    sections: D.sections ? `${fmt(D.sections.links)} citations to ${D.sections.sections} sections, in ${fmt(D.sections.letters)} letters read` : null,
    campaigns: D.campaigns ? `${fmt(D.campaigns.letters_grouped)} of ${fmt(D.campaigns.letters)} letters fall in ${D.campaigns.groups} form-letter groups` : null,
    outcomes: s ? `${fmt(s.asks)} asks, ${fmt(s.changed)} changed the final rule` : null,
    changes: r.has.changes ? "Proposal and final text, compared paragraph by paragraph" : null,
    team: me?.team ? `${me.team.assignments} section${me.team.assignments === 1 ? "" : "s"} assigned in ${me.team.name}` : "For teams",
  };
  const mine = me?.comments || [];
  return `<div class="up-cols">
    <div class="up-stack">
      <section class="panel"><header><h2>Where this rule is</h2><span class="sub">${esc(STAGE[r.stage])}</span></header>${stages(r)}
        ${r.demo_close ? `<div class="foot">Demo date. The real comment window closed ${day(r.comments_close_real)}. It is reopened here to show the open-for-comment state.</div>` : ""}</section>
      <section class="panel"><header><h2>What you can open</h2><span class="sub">${r.stage === "final" ? "Final rule: outcomes and changes first" : "Before the final rule: sections and campaigns first"}</span></header>
        <div class="tbl-wrap"><table class="tbl"><thead><tr><th>Tab</th><th>What it shows</th><th>For this rule</th></tr></thead><tbody>
        ${r.stage === "final" ? "" : `<tr><td class="nowrap"><a href="${mine[0] ? `/comments?c=${esc(mine[0].id)}` : `/comments?new=${esc(r.docket)}`}"><b>Draft and coach</b></a></td><td class="dim">Write your comment, then check each point against how EPA answered similar asks before.</td><td>${mine[0] ? "Your draft is open" : "Start a draft"}</td></tr>`}
        ${order.map((k) => { const has = k === "team" || r.has[k]; return `<tr><td class="nowrap"><a href="${esc(tabHref(r, k))}"><b>${WHAT[k][0]}</b></a>${k === first ? ` <span class="badge info">start here</span>` : ""}</td><td class="dim">${WHAT[k][1]}</td><td>${has ? esc(numbers[k] || "Built") : `<span class="dim">Not built yet</span>`}</td></tr>`; }).join("")}
        </tbody></table></div></section>
      ${s ? `<section class="panel"><header><h2>EPA's answer to each ask</h2><a class="more" href="/rule/${esc(r.key)}">Open the map</a></header><div class="body">${verdictBar(s.verdicts)}
          <p class="note" style="margin:10px 0 0">${fmt(s.asks)} asks under ${s.topics} response topics. ${r.comments ? `${fmt(r.comments)} comment excerpts from ${fmt(s.commenters)} named commenters.` : "EPA summarized comments for this rule without naming commenters."}</p></div>
        <div class="tbl-wrap"><table class="tbl"><thead><tr><th>Topic area</th><th class="n">Asks</th><th class="n">Adopted or partly</th><th class="n">Changed the rule</th></tr></thead><tbody>
        ${s.chapters.slice(0, 8).map((c) => `<tr><td>${esc(c.label)}</td><td class="n">${c.asks}</td><td class="n">${c.moved}</td><td class="n">${c.changed}</td></tr>`).join("")}</tbody></table></div>
        ${s.chapters.length > 8 ? `<div class="foot">${s.chapters.length - 8} more topic areas on the <a href="/rule/${esc(r.key)}">map</a>.</div>` : ""}</section>` : ""}
      <section class="panel"><header><h2>Summary</h2>${r.fr_url ? `<a class="more" href="${esc(r.fr_url)}" target="_blank" rel="noopener">Federal Register</a>` : ""}</header>
        <div class="body"><p class="memo">${esc(r.abstract || "No abstract in the Federal Register entry.")}</p></div><div class="foot">From the Federal Register abstract, word for word.</div></section>
    </div>
    <aside class="up-stack">
      <section class="panel"><header><h2>Your work on this rule</h2></header>
        ${me ? `<ul class="mini">
          <li><div class="row"><span>${me.watching ? "You follow this rule" : "Not on your watchlist"}</span><a href="/watchlist">Watchlist</a></div></li>
          ${mine.map((c) => `<li><div class="row"><a href="/comments?c=${esc(c.id)}">${esc(c.title)}</a><span class="badge ${c.status === "submitted" ? "ok" : "info"}">${c.status === "submitted" ? "Submitted" : "Draft"}</span></div><small>${c.status === "submitted" ? (c.outcome?.total ? `${c.outcome.won} of ${c.outcome.total} asks went your way` : `submitted ${day(c.submitted_on)}`) : c.points.total ? `${c.points.done} of ${c.points.total} points written` : `${c.words} words`}${demo(c.demo)}</small></li>`).join("") || `<li><div class="row"><span>No comment yet</span><a href="/comments?new=${esc(r.docket)}">Start a draft</a></div></li>`}
          <li><div class="row"><span>${me.team ? `${esc(me.team.name)}: ${me.team.assignments} assignment${me.team.assignments === 1 ? "" : "s"}` : "No team"}</span><a href="${me.team ? esc(tabHref(r, "team")) : "/teams"}">${me.team ? "Team tab" : "Teams"}</a></div></li></ul>`
          : `<div class="none">Sign in to follow this rule, draft a comment on it, and see what the agency did with your asks.</div>`}
      </section>
      ${r.status !== "ready" ? `<section class="panel"><header><h2>${r.request ? "Rule request" : "Not built yet"}</h2></header><div class="body">
        ${r.request ? `${pipeline(r.request.state, PIPE, LABEL)}<p class="note" style="margin:10px 0 0">${esc(r.request.label)}. ${r.request.n} ${r.request.n === 1 ? "person" : "people"} asked for this rule.${demo(r.request.demo)}</p>${r.request.mine ? "" : `<div class="row-btns" style="margin-top:12px"><button type="button" class="btn" id="req">Add my request</button></div>`}`
          : `<p class="note" style="margin:0 0 12px">Only the Federal Register entry is here. Request the rule to get its comments collected, split into passages and linked to sections.</p><button type="button" class="btn primary" id="req">Request this rule</button>`}</div></section>` : ""}
      ${D.documents ? `<section class="panel"><header><h2>Federal Register documents</h2></header><ul class="mini">${D.documents.map((d) => `<li><a href="${esc(d.html_url)}" target="_blank" rel="noopener">${esc(d.citation || d.type)}</a> <span class="dim">${esc(d.type)}</span><small>${day(d.publication_date)} · ${esc((d.action || "").replace(/\.$/, ""))}</small></li>`).join("")}</ul></section>` : ""}
      <section class="panel"><header><h2>Sources</h2></header><ul class="mini"><li><a href="https://www.regulations.gov/docket/${esc(r.docket)}" target="_blank" rel="noopener">Docket on Regulations.gov</a><small class="mono">${esc(r.docket)}</small></li>${r.short ? `<li><a href="/rtc/${esc(r.short)}.pdf" target="_blank" rel="noopener">EPA's response-to-comments document</a><small>PDF</small></li>` : ""}</ul></section>
    </aside></div>`;
}

// ------------------------------------------------------------------ sections
const SEC = { data: null, ref: null, items: [], total: 0 };
async function sections() {
  const d = await api(`/api/rule/${encodeURIComponent(KEY)}/sections`);
  if (d._err) return unbuilt("sections");
  SEC.data = d;
  const max = Math.max(...d.sections.map((s) => s.passages));
  const want = Q.get("ref");
  SEC.ref = (d.sections.find((s) => s.num === want) || [...d.sections].sort((a, b) => b.passages - a.passages)[0]).ref;
  const sm = d.summary;
  let part = "";
  $("#tab").innerHTML = `<div class="stats4">
      <div class="stat"><b>${fmt(sm.letters_read)}</b><span>letters read</span></div><div class="stat"><b>${fmt(sm.passages)}</b><span>passages</span></div>
      <div class="stat"><b>${fmt(sm.links_resolved)}</b><span>citations linked to a section</span></div><div class="stat"><b>${sm.sections_cited} of ${sm.rule_sections_known}</b><span>proposed sections cited</span></div></div>
    <div class="up-cols wide-right">
      <section class="panel"><header><h2>Sections of the rule</h2><span class="sub">${d.fr_cite ? `Proposed rule, ${esc(d.fr_cite)}` : ""}</span></header>
        <div class="tbl-wrap"><table class="tbl" id="sec-table"><thead><tr><th>Section</th><th class="n">Citing passages</th><th class="n">Letters</th><th class="n" title="Paragraphs that differ between the proposed and final text">Changed</th></tr></thead><tbody>
        ${d.sections.map((s) => { const g = s.part !== part ? `<tr class="grp"><td colspan="4">${esc((part = s.part))}</td></tr>` : ""; return `${g}<tr class="click" data-ref="${esc(s.ref)}"><td><b>${esc(s.label)}</b> ${esc(s.title)}</td>
          <td class="n"><span class="share-bar"><i style="width:${(100 * s.passages) / max}%"></i></span>${s.passages}</td><td class="n">${s.letters}</td><td class="n dim">${s.paragraphs ? `${s.changed} of ${s.paragraphs}` : ""}</td></tr>`; }).join("")}
        </tbody></table></div>
        <div class="foot">Linked by explicit citation: a passage counts when it names the section, for example "40 CFR 141.84(b)". ${d.unresolved} citations name a section the proposal does not contain. Changed counts paragraphs that differ between proposal and final. <a href="/api/export/${esc(KEY)}/sections.csv">CSV</a></div></section>
      <section class="panel sec-detail" id="sec-detail"></section></div>`;
  $$("#sec-table tr.click").forEach((tr) => tr.addEventListener("click", () => pick(tr.dataset.ref)));
  pick(SEC.ref);
}
async function pick(ref, more = false) {
  if (!more) { SEC.ref = ref; SEC.items = []; }
  $$("#sec-table tr.click").forEach((tr) => tr.classList.toggle("is-sel", tr.dataset.ref === ref));
  const s = SEC.data.sections.find((x) => x.ref === ref);
  const p = await api(`/api/rule/${encodeURIComponent(KEY)}/passages?ref=${encodeURIComponent(ref)}&offset=${SEC.items.length}`);
  if (p._err || SEC.ref !== ref) return;
  SEC.items.push(...p.items); SEC.total = p.total;
  const r = D.rule;
  $("#sec-detail").innerHTML = `<header><div><div class="mono">${esc(s.part)}</div><h2 style="font-size:16px;margin-top:2px">${esc(s.label)} ${esc(s.title)}</h2></div></header>
    <dl class="kv"><dt>Citing passages</dt><dd>${s.passages}</dd><dt>Citing letters</dt><dd>${s.letters}</dd>
      <dt>Paragraphs changed</dt><dd>${s.paragraphs ? `${s.changed} of ${s.paragraphs}, proposal to final` : "no text comparison"}</dd>
      <dt>EPA response topics</dt><dd>${s.topics ? `${s.topics} cite this section` : "none cite it"}${r.has.outcomes ? ` · <a href="/rule/${esc(r.key)}?n=${encodeURIComponent("sec:" + s.num)}">on the map</a>` : ""}</dd>
      ${r.has.changes ? `<dt>Text</dt><dd><a href="/rewrite?rule=${esc(r.key)}">proposal to final</a></dd>` : ""}</dl>
    <div class="scroll"><div class="eyebrow" style="color:var(--ink-3)">Comment passages that cite this section</div>
      ${SEC.items.map((x) => `<div class="psg"><div class="top"><a href="${esc(x.url)}" target="_blank" rel="noopener">${esc(x.letter_id)}</a><span>cites ${esc(x.cites.join(", "))}</span></div><p>${esc(x.text)}</p></div>`).join("")}
      <div class="form-row" style="justify-content:space-between"><span class="note">Showing ${SEC.items.length} of ${SEC.total}</span>${SEC.items.length < SEC.total ? `<button type="button" class="btn sm" id="more">Show more</button>` : ""}</div>
      <p class="note" style="margin:0">Each ID opens the letter on Regulations.gov.</p></div>`;
  $("#more")?.addEventListener("click", () => pick(ref, true));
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
    <div class="up-actions">${lcri ? `<a class="btn" href="/rule/LCRI/${k}">See ${name} on LCRI</a>` : ""}${r.status === "summary" ? `<button type="button" class="btn primary" id="req">Request this rule</button>` : ""}${r.status === "requested" ? `<a class="btn" href="/rule/${esc(r.key)}/overview">See the request</a>` : ""}${r.has.outcomes ? `<a class="btn" href="/rule/${esc(r.key)}">Open Outcomes</a>` : ""}</div></section>`;
}

async function load() {
  D = await api(`/api/rule/${encodeURIComponent(KEY)}`);
  if (D._err) { $("#main").innerHTML = `<section class="panel unbuilt" style="margin-top:30px"><h2>No rule by that name</h2><p>${esc(D._err)}</p><div class="up-actions"><a class="btn primary" href="/explore">All rules</a></div></section>`; return; }
  document.title = `${D.rule.short || D.rule.title} · Undersigned`;
  $("#main").innerHTML = head() + `<div id="tab"></div>`;
  wireHead();
  if (TAB === "overview") $("#tab").innerHTML = overview();
  else if (TAB === "sections") await sections();
  else if (TAB === "campaigns") await campaigns();
  else if (TAB === "team") await team();
  else unbuilt(TAB in WHAT ? TAB : "outcomes");
  $("#req")?.addEventListener("click", () => requestDialog(D.rule, W, load));
}

W = await boot("rulehub", "explore");
await load();
