// The comment analysis for a team: /rule/<KEY>/analysis with five views of what the letters raise and
// the coverage meter, and /rule/<KEY>/analysis/<kind>/<id> for one item and its graph.
import { $, $$, boot, api, esc, fmt, toast, gate } from "./ui.js";
import { onMe } from "./auth.js";
import { beat } from "./team-client.js";
import { VERDICT } from "./shared.js";
import { drawGraph, capFor, itemHref, KIND, backers } from "./analysis-graph.js";
import { docketCredit } from "./credit.js";
import "./analysis.css";

const [, , KEY, , KIND_, ...REST] = location.pathname.split("/").map(decodeURIComponent);
const ID = REST.join("/");
const BASE = `/rule/${encodeURIComponent(KEY)}/analysis`;
const API = `/api/analysis/${encodeURIComponent(KEY)}`;
const VIEWS = [["sections", "Rule sections"], ["themes", "Themes"], ["organizations", "Organizations"], ["types", "Commenter types"], ["issues", "Issues"]];
const PAGE = 50;
const main = $("#main");
main.className = "sf-page";
let O = null;
const qs = () => new URLSearchParams(location.search);
const plural = (n, one, many = `${one}s`) => `${fmt(n)} ${n === 1 ? one : many}`;
const sender = (x) => x.organization || x.org || { individual: "An individual", unknown: "Anonymous" }[x.commenter_type] || x.type_label || x.commenter_type;
const regs = (id) => `https://www.regulations.gov/comment/${encodeURIComponent(id)}`;

const head = (title, kind = "") => `<div class="an-head"><div>
    <div class="crumb"><a href="/rules">Rules</a> / <a href="/rule/${esc(KEY)}/overview">${esc(O.rule.key)}</a> / ${kind ? `<a href="${esc(BASE)}">Comment analysis</a>` : "Comment analysis"}</div>
    ${kind ? `<div class="an-kind">${esc(kind)}</div><h1 class="an-title">${esc(title)}</h1>` : `<h1 class="sf-h1">${esc(title)}</h1>`}</div>
  <a class="sf-btn sm" href="/rule/${esc(KEY)}/raised">Public version</a></div>`;

// ------------------------------------------------------------------ rows
const num = (n, label) => `<span class="n">${fmt(n)} <small>${label}</small></span>`;
const row = (href, title, sub, nums, cls = "") => `<a class="an-row" style="--n:${nums.length}" href="${esc(href)}"><span><span class="t ${cls}">${esc(title)}</span>${sub ? `<div class="s">${sub}</div>` : ""}</span>${nums.map(([n, l]) => num(n, l)).join("")}</a>`;
const header = (first, cols) => `<div class="an-row hd" style="--n:${cols.length}"><span>${first}</span>${cols.map((c) => `<span class="n">${c}</span>`).join("")}</div>`;
const list = (hd, rows, none) => `<div class="an-list">${rows.length ? hd + rows.join("") : `<div class="an-empty">${esc(none)}</div>`}</div>`;
const issueRow = (i) => row(itemHref(KEY, "issue", i.issue_id), i.label, `${esc(i.section)}${i.n_campaigns ? `, ${plural(i.n_campaigns, "campaign")}` : ""}${i.significant ? ", brings data, law or an alternative" : ""}`,
  [[i.backers, i.backers === 1 ? "backer" : "backers"], [i.opponents, "against"], [i.n_letters_incl_copies, "letters with copies"]], "lb");
const ISSUE_HEAD = header("Issue", ["Backers", "Against", "With copies"]);

/** A ranked, searchable issue list for `filter`, used by the Issues view and under every graph. */
async function issueList(el, filter, { title = "", q = "" } = {}) {
  let sort = "independent", items = [];
  const load = async (more) => {
    const p = new URLSearchParams({ ...filter, q, sort, limit: PAGE, offset: more ? items.length : 0 });
    const r = await api(`${API}/issues?${p}`);
    if (r._err) { el.innerHTML = `<div class="an-empty">${esc(r._err)}</div>`; return; }
    items = more ? items.concat(r.items) : r.items;
    el.innerHTML = `<div class="sf-sec-h"><h2 class="sf-h2">${title ? `${esc(title)} ` : ""}<span class="sf-muted">${plural(r.total, "issue")}</span></h2>
        <select class="an-sort" aria-label="Sort issues"><option value="independent">Most independent backers</option><option value="opponents">Most opposed</option><option value="copies">Most letters, copies included</option></select></div>
      ${list(ISSUE_HEAD, items.map(issueRow), q ? `No issue mentions "${q}".` : "No issues here.")}
      ${items.length < r.total ? `<div class="an-more"><button type="button" class="sf-btn">Show ${fmt(Math.min(PAGE, r.total - items.length))} more</button></div>` : ""}`;
    $("select", el).value = sort;
    $("select", el).addEventListener("change", (e) => { sort = e.target.value; load(); });
    $(".an-more button", el)?.addEventListener("click", () => load(true));
  };
  await load();
}

// ------------------------------------------------------------------ the five views
const RENDER = {
  async sections(el, q) {
    const r = await api(`${API}/sections?q=${encodeURIComponent(q)}`);
    el.innerHTML = list(header("Section", ["Issues", "Backers", "Letters"]), r.map((s) => row(itemHref(KEY, "section", s.section_ref), `${s.label} ${s.title}`, "", [[s.n_issues, "issues"], [s.independent, "backers"], [s.n_letters, "letters"]])), "No section matches.");
  },
  async themes(el) {
    const r = await api(`${API}/themes`);
    el.innerHTML = `<p class="an-hint">Themes group issues that are about the same thing. They come from the letters, not from EPA's response topics.</p>
      <div class="an-grid">${r.map((t) => `<a class="sf-card an-theme" href="${esc(itemHref(KEY, "theme", t.theme_id))}">${t.svg}<span class="t">${esc(t.name)}</span><span class="s">${plural(t.n_issues, "issue")}<br>${backers(t.independent)}</span></a>`).join("")}</div>`;
  },
  async organizations(el, q) {
    const r = await api(`${API}/organizations?q=${encodeURIComponent(q)}`);
    el.innerHTML = list(header("Organization", ["Issues", "Letters"]), r.map((o) => row(itemHref(KEY, "organization", o.org_key), o.name, esc(o.type_label), [[o.n_issues, "issues"], [o.n_letters, "letters"]])), "No organization matches.");
  },
  async types(el) {
    const r = await api(`${API}/types`);
    el.innerHTML = `<p class="an-hint">Read from the sender's name on Regulations.gov. Letters do not state an organization's size, so small systems are not listed apart.</p>
      ${list(header("Commenter type", ["Issues", "Organizations", "Letters"]), r.map((t) => (t.n_letters ? row(itemHref(KEY, "type", t.type), t.label, "", [[t.n_issues, "issues"], [t.n_organizations, "organizations"], [t.n_letters, "letters"]])
        : `<div class="an-row" style="--n:3"><span class="sf-muted">${esc(t.label)}</span>${num(0, "issues")}${num(0, "organizations")}${num(0, "letters")}</div>`)), "")}`;
  },
  issues: (el, q) => issueList(el, {}, { q }),
};

function meter(c) {
  const seg = (k, n) => (n ? `<i class="${k}" style="flex:${n}"></i>` : "");
  const key = (c_, n, l) => `<span style="--c:var(${c_})"><b>${fmt(n)}</b> ${l}</span>`;
  return `<section class="sf-card an-cov" id="coverage"><div><b>${fmt(c.outside)} of ${fmt(c.letters)} letters belong to no issue</b>
      <p>Campaign copies are placed with their campaign${c.via_campaign ? `, ${fmt(c.via_campaign)} letters this way` : ""}.${c.manual ? ` Your team placed ${plural(c.manual, "letter")} by hand.` : ""}</p></div>
    <a class="sf-btn sm" href="${BASE}?view=unplaced">Place letters by hand</a>
    <div class="an-meter" role="img" aria-label="${fmt(c.in_issue)} letters in an issue, ${fmt(c.no_specific_issue)} with no specific issue, ${fmt(c.unread)} not read">${seg("in", c.in_issue)}${seg("no", c.no_specific_issue)}${seg("un", c.unread)}</div>
    <div class="an-key">${key("--sf-em", c.in_issue, "in an issue")}${key("--sf-partly", c.no_specific_issue, "no specific issue")}${key("--sf-declined", c.unread, "not read yet")}</div></section>`;
}

function landing() {
  const view = VIEWS.some(([k]) => k === qs().get("view")) ? qs().get("view") : "sections";
  const find = { sections: "Search sections", organizations: "Search organizations", issues: "Search issues" }[view];
  main.innerHTML = `${head("What the letters raise")}
    <p class="an-lede">${fmt(O.counts.letters)} letters on the ${esc(O.rule.title)}, read into ${fmt(O.counts.issues)} issues. A backer is one letter, and a campaign counts as one backer however many copies it sent.</p>
    ${meter(O.coverage)}
    <div class="an-bar"><nav class="an-seg" aria-label="Views">${VIEWS.map(([k, l]) => `<a href="${BASE}?view=${k}" data-v="${k}" class="${k === view ? "on" : ""}" ${k === view ? 'aria-current="page"' : ""}>${l}</a>`).join("")}</nav>
      ${find ? `<div class="an-tools"><input class="sf-input" type="search" placeholder="${find}" aria-label="${find}" value="${esc(qs().get("q") || "")}"></div>` : ""}</div>
    <div id="view"></div>${docketCredit(O.rule)}`;
  $(".an-seg .on").scrollIntoView({ block: "nearest", inline: "center" });
  let seq = 0;
  const draw = async (q) => {
    const el = document.createElement("div"), mine = ++seq;
    await RENDER[view](el, q);
    if (mine === seq) $("#view").replaceChildren(el);
  };
  draw(qs().get("q") || "");
  $$(".an-seg a").forEach((a) => a.addEventListener("click", (e) => { if (e.metaKey || e.ctrlKey) return; e.preventDefault(); history.pushState(null, "", a.href); landing(); }));
  let t;
  $(".an-tools input")?.addEventListener("input", (e) => { clearTimeout(t); t = setTimeout(() => { const q = e.target.value.trim(); history.replaceState(null, "", `${BASE}?view=${view}${q ? `&q=${encodeURIComponent(q)}` : ""}`); draw(q); }, 200); });
}

// ------------------------------------------------------------------ one item
async function item() {
  const phone = innerWidth < 760;
  const r = await api(`${API}/item/${encodeURIComponent(KIND_)}/${encodeURIComponent(ID)}?cap=${capFor(innerWidth)}`);
  if (r._err) { main.innerHTML = `${head("Not found", KIND[KIND_] || "Item")}<p class="an-lede">${esc(r._err)} Theme links change when the analysis is rebuilt. <a href="${BASE}" style="color:var(--sf-em)">Back to the analysis</a></p>`; return; }
  const c = r.graph.center, x = r.issue;
  document.title = `${c.label.slice(0, 70)} · Undersigned`;
  main.innerHTML = `${head(c.kind === "section" ? `${c.label} ${c.title || ""}` : c.label, KIND[c.kind])}<div id="graph"></div><div id="under" class="sf-sec"></div>${docketCredit(O.rule)}`;
  const under = $("#under"), showList = () => ($("#behind") || under).scrollIntoView({ behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
  const draw = () => drawGraph($("#graph"), KEY, r.graph, { onMore: showList });
  draw();
  if (!phone) new ResizeObserver(() => { if ($("#graph").clientWidth !== draw.w) { draw.w = $("#graph").clientWidth; draw(); } }).observe($("#graph"));
  if (x) return issueBody(under, x, r.graph);
  return issueList(under, { [{ section: "section", theme: "theme", organization: "org", type: "type" }[c.kind]]: c.id });
}

const ANSWER = {
  same: "EPA answered this request in its response document.",
  opposite: "EPA answered the opposite request. Read its verdict the other way round.",
  unchecked: "The nearest EPA ask by wording. Nobody has checked that it is the same point.",
};
const verdict = (a) => `<span class="an-ans" style="--c:${VERDICT[a.verdict]?.c || "var(--sf-ink3)"}">${esc(VERDICT[a.verdict]?.l || a.verdict)}</span>`;

/** Every organization, group and campaign behind an issue, the ones the graph folded included. */
function behind(g) {
  const all = g.spokes.concat(g.more?.items || []).filter((n) => !["section", "ask"].includes(n.kind));
  const what = (n) => (n.kind === "campaign" ? "One campaign" : n.kind === "organization" ? n.type_label : n.weight === 1 ? "One letter" : `${fmt(n.weight)} letters, each its own`);
  return all.map((n) => { const cells = `<span><span class="t lb">${esc(n.label)}</span><div class="s">${esc(what(n))}</div></span><span class="n">${n.side === "against" ? "against" : "backs it"}</span>`;
    return n.kind === "campaign" ? `<div class="an-row" style="--n:1">${cells}</div>` : `<a class="an-row" style="--n:1" href="${esc(itemHref(KEY, n.kind, n.id))}">${cells}</a>`; }).join("");
}

async function issueBody(el, x, g) {
  el.innerHTML = `<div class="an-cols"><section><h2 class="sf-h2">In commenters' words</h2>
      <div class="an-list">${x.quotes.map((q) => `<blockquote class="an-quote"><p>${esc(q.quote)}</p><footer>${esc(sender(q))}${q.side === "against" ? ", arguing against" : ""} · <a href="${regs(q.letter_id)}" target="_blank" rel="noopener">${esc(q.letter_id)}</a></footer></blockquote>`).join("")}</div>
      <h2 class="sf-h2" id="behind" style="margin-top:24px">Who is behind it</h2><div class="an-list">${behind(g)}</div></section>
    <aside class="an-side"><div class="sf-card sf-pad"><h2 class="sf-h2">Backing</h2><p>${backers(x.backers)}, ${fmt(x.opponents)} against. ${plural(x.n_letters_incl_copies, "letter")} counting every campaign copy.</p>
        ${x.theme ? `<p>Theme: <a href="${esc(itemHref(KEY, "theme", x.theme.theme_id))}" style="color:var(--sf-em)">${esc(x.theme.name)}</a></p>` : ""}</div>
      <div class="sf-card sf-pad"><h2 class="sf-h2">EPA's answer on this rule</h2>${x.ask ? `<p>${verdict(x.ask)}</p><p><a href="/ask/${esc(O.rule.key)}-${esc(x.ask.ask_id.replace(/^ask:/, "").replace(":", "-"))}" style="color:inherit">${esc(x.ask.label)}</a></p>${x.ask.quote ? `<blockquote class="an-said">${esc(x.ask.quote)}</blockquote>` : ""}<p class="sf-muted">${ANSWER[x.ask.match]}</p>` : "<p>No EPA ask is close enough to this issue to show.</p>"}</div>
      <div class="sf-card sf-pad"><h2 class="sf-h2" id="lh">Letters</h2><div class="an-letters" id="letters"></div></div></aside></div>`;
  const r = await api(`${API}/issue-letters/${encodeURIComponent(x.issue_id)}`);
  if (r._err) return;
  $("#lh").innerHTML = `Letters <span class="sf-muted">${fmt(r.letters)}</span>`;
  $("#letters").innerHTML = r.items.map((l) => `<div><a href="${regs(l.letter_id)}" target="_blank" rel="noopener">${esc(l.letter_id)}</a><span>${esc(sender(l))}${l.campaign_id ? `, campaign of ${fmt(l.campaign_size)}` : ""}${l.how === "manual" ? ", placed by your team" : ""}</span></div>`).join("");
}

// ------------------------------------------------------------------ placing letters by hand
async function unplaced() {
  const r = await api(`${API}/unplaced?limit=100`);
  if (r._err) return fail(r);
  main.innerHTML = `${head("Letters in no issue", "Coverage")}
    <p class="an-lede">${plural(r.total, "letter")} make no specific claim we could find, or were never read. Read one and place it in an issue, or leave it here. Placing a campaign copy places its whole campaign.</p>
    ${r.placed.length ? `<section class="sf-sec"><h2 class="sf-h2" style="margin-bottom:10px">Placed by your team</h2><div class="an-list" id="placed">${r.placed.map((p) => `<div class="an-row" style="--n:1"><span><a class="t lb" style="color:inherit" href="${esc(itemHref(KEY, "issue", p.issue_id))}">${esc(p.label)}</a><div class="s">${esc(p.letter_id)}, placed by ${esc(p.by)}</div></span><button type="button" class="sf-btn sm" data-undo="${esc(p.letter_id)}">Take back</button></div>`).join("")}</div></section>` : ""}
    <section class="sf-sec"><h2 class="sf-h2" style="margin-bottom:10px">Not placed</h2><div class="an-list" id="unplaced">${r.items.map((l) => `<article class="an-letter" data-l="${esc(l.letter_id)}">
      <b>${esc(sender(l))}</b> <span class="sf-muted">· <a href="${regs(l.letter_id)}" target="_blank" rel="noopener" style="color:var(--sf-em);text-decoration:none">${esc(l.letter_id)}</a>${l.campaign_id ? ` · campaign of ${fmt(l.campaign_size)}` : ""}${l.status === "unread" ? " · not read" : ""}</span>
      <p class="tx">${esc(l.text.trim() || "No text. The letter may be an attachment we could not read.")}</p>
      <div class="an-place"><input class="sf-input" type="search" placeholder="Find the issue it raises" aria-label="Find the issue ${esc(l.letter_id)} raises" autocomplete="off"><div class="an-hits" hidden></div></div></article>`).join("") || `<div class="an-empty">Every letter belongs to an issue.</div>`}</div>
      ${r.total > r.items.length ? `<p class="an-hint" style="margin-top:10px">Showing the first ${fmt(r.items.length)} of ${fmt(r.total)}. Place some to see the rest.</p>` : ""}</section>${docketCredit(O.rule)}`;
  const move = async (letter_id, issue_id) => {
    const m = await api(`${API}/moves`, { json: { letter_id, issue_id } });
    if (m._err) return toast(m._err);
    toast(issue_id ? `Placed. ${fmt(m.coverage.outside)} letters left in no issue.` : "Taken back.", true);
    await unplaced();
  };
  $$("[data-undo]").forEach((b) => b.addEventListener("click", () => move(b.dataset.undo, null)));
  $$(".an-letter .tx").forEach((p) => p.addEventListener("click", () => p.classList.toggle("open")));
  $$(".an-place input").forEach((inp) => {
    const hits = inp.nextElementSibling, lid = inp.closest("[data-l]").dataset.l;
    let t;
    inp.addEventListener("input", () => { clearTimeout(t); t = setTimeout(async () => {
      const q = inp.value.trim();
      if (q.length < 3) { hits.hidden = true; return; }
      const f = await api(`${API}/issues?limit=6&q=${encodeURIComponent(q)}`);
      if (inp.value.trim() !== q) return;
      hits.hidden = false;
      hits.innerHTML = f._err || !f.items.length ? `<button type="button" disabled>No issue mentions that.</button>` : f.items.map((i) => `<button type="button" data-i="${esc(i.issue_id)}">${esc(i.label)} <small>${esc(i.section)}, ${backers(i.backers)}</small></button>`).join("");
      $$("[data-i]", hits).forEach((b) => b.addEventListener("click", () => move(lid, b.dataset.i)));
    }, 200); });
  });
}

// ------------------------------------------------------------------ start
function fail(r) {
  if (r._status === 401) return gate(main, { title: "Comment analysis is for teams", lede: "Sign in to work through what the letters raise. Anyone can read the public version.", rows: [["Five views", "Sections, themes, organizations, commenter types and issues"], ["Coverage", "Which letters belong to no issue, so none is missed"], ["Public version", "What was raised and how the agency answered"]] });
  if (r._status === 403) { main.innerHTML = `<section class="panel gate"><div class="eyebrow">Undersigned</div><h1>Join a team first</h1><p>The comment analysis is shared by a team, so the letters you place by hand reach your colleagues.</p><div class="row-btns"><a class="btn primary" href="/team">Start or join a team</a><a class="btn" href="/rule/${esc(KEY)}/raised">Read the public version</a></div></section>`; return; }
  main.innerHTML = `<h1 class="sf-h1">Nothing to show</h1><p class="an-lede">${esc(r._err)}</p>`;
}

async function start() {
  O = await api(API);
  if (O._err) return fail(O);
  beat({ page: "analysis", label: "Comment analysis", detail: O.rule.key, docket: O.rule.key });
  if (KIND_) return item();
  if (qs().get("view") === "unplaced") return unplaced();
  landing();
}
await boot("analysis", "rules");
await start();
onMe(() => { if (O?._err) start(); });
addEventListener("popstate", () => { if (!O?._err) start(); });
