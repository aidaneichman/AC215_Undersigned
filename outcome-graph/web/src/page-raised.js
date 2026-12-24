// What commenters raised on a rule and how the agency answered: /rule/<KEY>/raised. The public,
// read-only version of the team's comment analysis. An answer shows only where a check found that
// EPA's response covers the same request, or its opposite.
import { $, $$, boot, api, esc, fmt } from "./ui.js";
import { VERDICT } from "./shared.js";
import { docketCredit } from "./credit.js";
import "./analysis.css";

const KEY = decodeURIComponent(location.pathname.split("/")[2]);
const API = `/api/raised/${encodeURIComponent(KEY)}`;
const main = $("#main");
main.className = "sf-page";
const plural = (n, one) => `${fmt(n)} ${one}${n === 1 ? "" : "s"}`;
const askHref = (id) => `/ask/${D.rule.key}-${id.replace(/^ask:/, "").replace(":", "-")}`;  // the ask's own page
let D = null;

function answer(i) {
  const a = i.answer;
  if (!a) return `<span class="sf-muted">Not matched to an answer in EPA's response document</span>`;
  return `<span class="an-ans" style="--c:${VERDICT[a.verdict]?.c || "var(--sf-ink3)"}">${esc(VERDICT[a.verdict]?.l || a.verdict)}</span>${a.match === "opposite" ? " <span class=\"sf-muted\">the opposite request</span>" : ""}
    <div class="s">EPA on: <a href="${esc(askHref(a.ask_id))}">${esc(a.label)}</a></div>${a.quote ? `<blockquote class="an-said">${esc(a.quote)}</blockquote>` : ""}`;
}

async function show(f) {
  const el = $("#issues");
  let items = [];
  const pick = f.section ? D.sections.find((s) => s.label.endsWith(f.section)) : f.theme ? D.themes.find((t) => t.theme_id === f.theme) : null;
  const title = f.q ? `Issues that mention "${f.q}"` : pick ? (pick.name || `${pick.label} ${pick.title}`) : "Raised by the most commenters";
  const load = async () => {
    const r = await api(`${API}/issues?${new URLSearchParams({ ...f, limit: 20, offset: items.length })}`);
    if (r._err) { el.innerHTML = `<div class="an-empty">${esc(r._err)}</div>`; return; }
    items = items.concat(r.items);
    el.innerHTML = `<div class="sf-sec-h"><h2 class="sf-h2">${esc(title)} <span class="sf-muted">${plural(r.total, "issue")}</span></h2></div>
      <div class="an-list">${items.length ? `<div class="an-raised hd"><span>What was raised</span><span>How EPA answered</span></div>${items.map((i) => `<div class="an-raised"><div>${esc(i.label)}<div class="s">${esc(i.section)} · ${plural(i.backers, "independent backer")}${i.opponents ? `, ${fmt(i.opponents)} against` : ""}${i.n_letters_incl_copies > i.independent ? ` · ${plural(i.n_letters_incl_copies, "letter")} with copies` : ""}</div></div><div>${answer(i)}</div></div>`).join("")}` : `<div class="an-empty">No issue matches.</div>`}</div>
      ${items.length < r.total ? `<div class="an-more"><button type="button" class="sf-btn">Show more</button></div>` : ""}`;
    $(".an-more button", el)?.addEventListener("click", load);
  };
  await load();
}

function filters() {
  const p = new URLSearchParams(location.search), f = {};
  for (const k of ["section", "theme", "q"]) if (p.get(k)) f[k] = p.get(k);
  return f;
}
function go(f) {
  history.pushState(null, "", `${location.pathname}${Object.keys(f).length ? `?${new URLSearchParams(f)}` : ""}`);
  mark(); show(f);
}
function mark() {
  const f = filters();
  $$(".an-nav a").forEach((a) => a.classList.toggle("on", (a.dataset.k && f[a.dataset.k] === a.dataset.v) || (!a.dataset.k && !Object.keys(f).length)));
}

const W = await boot("raised", "rules");
D = await api(API);
if (D._err) main.innerHTML = `<h1 class="sf-h1">Nothing to show</h1><p class="an-lede">${esc(D._err)}</p>`;
else {
  const link = (k, v, l, n) => `<a href="?${k ? new URLSearchParams({ [k]: v }) : ""}" data-k="${k}" data-v="${esc(v)}"><span>${esc(l)}</span><span>${n}</span></a>`;
  main.innerHTML = `<div class="an-head"><div><div class="crumb"><a href="/rules">Rules</a> / <a href="/rule/${esc(D.rule.key)}/overview">${esc(D.rule.key)}</a> / Raised</div>
      <h1 class="sf-h1">What commenters raised</h1></div>${W?.team ? `<a class="sf-btn sm" href="/rule/${esc(D.rule.key)}/analysis">Open your team's analysis</a>` : ""}</div>
    <p class="an-lede">${fmt(D.counts.letters)} letters on the ${esc(D.rule.title)}, read into ${fmt(D.counts.issues)} issues. ${fmt(D.counts.issues_answered)} of them are matched to an answer in EPA's response document. A campaign counts as one backer however many copies it sent.</p>
    <div class="an-pub"><nav class="an-nav sf-card sf-pad" aria-label="Browse"><form style="margin-bottom:10px"><input class="sf-input" type="search" style="width:100%" placeholder="Search issues" aria-label="Search issues"></form>
        ${link("", "", "Most raised", "")}
        <details ${matchMedia("(min-width: 1001px)").matches ? "open" : ""}><summary class="an-hint" style="margin:10px;cursor:pointer">Rule sections</summary>${D.sections.map((s) => link("section", s.label.replace("§ ", ""), `${s.label} ${s.title}`, fmt(s.n_issues))).join("")}</details>
        <details><summary class="an-hint" style="margin:10px;cursor:pointer">Themes</summary>${D.themes.map((t) => link("theme", t.theme_id, t.name, fmt(t.n_issues))).join("")}</details></nav>
      <section id="issues"></section></div>${docketCredit(D.rule)}`;
  $$(".an-nav a").forEach((a) => a.addEventListener("click", (e) => { if (e.metaKey || e.ctrlKey) return; e.preventDefault(); go(a.dataset.k ? { [a.dataset.k]: a.dataset.v } : {}); }));
  $(".an-nav form").addEventListener("submit", (e) => { e.preventDefault(); const q = $(".an-nav input").value.trim(); go(q ? { q } : {}); });
  addEventListener("popstate", () => { mark(); show(filters()); });
  mark();
  await show(filters());
}
