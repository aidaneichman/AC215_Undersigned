// /my-comment: type a Regulations.gov comment ID or an organization's name and see what EPA said back.
// EPA's response document is organized by topic, so one commenter's answers are spread over hundreds of
// pages. GET /api/my-comment (src/mycomment.py) collects them, one group per distinct EPA response.
import { $, $$, boot, api, esc, fmt, VERDICT } from "./ui.js";
import { docketCredit } from "./credit.js";
import "./page-mycomment.css";

const FIRST = 12;  // groups shown before "Show the rest"
const params = new URLSearchParams(location.search);
const st = { q: params.get("q") || "", rule: params.get("rule") || "", org: params.get("org") || "", rules: [], all: false };

const chip = (v) => { const x = VERDICT[v]; return x ? `<span class="mc-chip" style="--c:${x.c}">${esc(x.l)}</span>` : ""; };
const plural = (n, one, many = one + "s") => `${fmt(n)} ${n === 1 ? one : many}`;
const regs = (c) => `<a href="${esc(c.url)}" target="_blank" rel="noopener">Check it on Regulations.gov</a>`;
const pdf = (rule, page) => (rule.pdf ? `/rtc/${encodeURIComponent(rule.key)}.pdf${page ? `#page=${page}` : ""}` : "");

function answer(g, rule) {
  const asks = g.asks.map((a) => {
    const at = pdf(rule, a.pdf_page);
    return `<div class="mc-ask">${chip(a.verdict)}<div><a href="/ask/${esc(a.id)}">${esc(a.text)}</a>${a.side === "against" ? ` <span class="sf-muted">(you opposed this)</span>` : ""}
      ${a.quote ? `<p class="mc-say">${esc(a.quote)}${at ? ` <a class="mc-p" href="${at}" target="_blank" rel="noopener" title="Open EPA's document at this answer">PDF p. ${a.pdf_page}</a>` : ""}</p>` : ""}</div></div>`;
  }).join("");
  if (!g.pointer && g.response) return `<p class="mc-say">${esc(g.response)}${g.cut ? " …" : ""}</p>${asks}`;
  if (asks) return asks;
  if (g.pointer) return `<p class="mc-say sf-dim">EPA answered this in its general response to topic ${esc(g.code)}${g.topic ? `, ${esc(g.topic)}` : ""}. It is in the same section of EPA's document.</p>`;
  return `<p class="mc-say sf-dim">EPA's document quotes this comment here without a response of its own.</p>`;
}

function quotes(g) {
  const one = (x) => `<blockquote class="mc-q">${esc(x.excerpt)}${x.cut ? " …" : ""}<small>${[x.organization, x.record_id, x.page && `p. ${x.page}`].filter(Boolean).map(esc).join(" · ")}</small></blockquote>`;
  return `<details class="mc-quotes"><summary>What EPA quoted${g.count > 1 ? ` (${fmt(g.count)})` : ""}</summary>${g.entries.map(one).join("")}</details>`;
}

function group(g, rule) {
  const pages = g.pages.length ? ` on p. ${g.pages.slice(0, 3).join(", ")}${g.pages.length > 3 ? " …" : ""}` : "";
  const where = g.count > 1 ? `${fmt(g.count)} quotes${pages}` : pages ? `Quoted${pages}` : "";
  return `<section class="sf-card mc-g">
    <div class="mc-gh"><span>${g.code ? `<b>Topic ${esc(g.code)}</b>` : ""}${g.topic ? ` ${esc(g.topic)}` : ""}</span>
      <span class="sf-muted">${esc(where)}</span></div>
    ${answer(g, rule)}${quotes(g)}</section>`;
}

function ruleBlock(r, many) {
  const shown = st.all ? r.groups : r.groups.slice(0, FIRST);
  const doc = pdf(r.rule);
  return `<div class="mc-rule">
    ${many ? `<h2 class="sf-h2">${esc(r.rule.title)}</h2>` : ""}
    <p class="sf-muted mc-sum">${plural(r.entries, "quote")} in ${plural(r.responses, "EPA response")}${doc ? ` · <a href="${doc}" target="_blank" rel="noopener">EPA's document (PDF)</a>` : ""}</p>
    ${shown.map((g) => group(g, r.rule)).join("")}
    ${shown.length < r.groups.length ? `<button type="button" class="sf-btn" data-more>Show the other ${fmt(r.groups.length - shown.length)} responses</button>` : ""}</div>`;
}

function state(title, body) {
  return `<div class="sf-state"><div class="t">${title}</div><div>${body}</div></div>`;
}

function render(d) {
  const out = $("#out");
  const ruleName = (r) => esc(r.title);
  if (d.status === "empty") { out.innerHTML = ""; return; }
  if (d.status === "choose") {
    out.innerHTML = `<p class="sf-dim">More than one commenter matches "${esc(d.query)}". Pick one.</p>
      <div class="mc-choices">${d.choices.map((c) => `<button type="button" class="mc-choice" data-org="${esc(c.key)}" data-name="${esc(c.name)}"><b>${esc(c.name)}</b><span class="sf-muted">${plural(c.entries, "quote")} · ${esc(c.rules.join(", "))}</span></button>`).join("")}</div>
      ${d.more ? `<p class="sf-muted">${fmt(d.more)} more match. Type more of the name to narrow it.</p>` : ""}`;
    $$(".mc-choice", out).forEach((b) => b.addEventListener("click", () => { $("#q").value = b.dataset.name; go(b.dataset.name, b.dataset.org); }));
    return;
  }
  if (d.status === "choose_rule") {
    out.innerHTML = `<p class="sf-dim">Comment number ${esc(d.query)} exists on more than one rule. Pick yours.</p>
      <div class="mc-choices">${d.ids.map((x) => `<button type="button" class="mc-choice" data-id="${esc(x.id)}"><b class="sf-mono">${esc(x.id)}</b><span class="sf-muted">${esc(x.rule.title)}</span></button>`).join("")}</div>`;
    $$(".mc-choice", out).forEach((b) => b.addEventListener("click", () => { $("#q").value = b.dataset.id; go(b.dataset.id); }));
    return;
  }
  if (d.status === "found") {
    const who = d.kind === "comment"
      ? `Comment <span class="sf-mono">${esc(d.comment.id)}</span>${d.comment.names.length ? ` from ${esc(d.comment.names.join(", "))}` : ""}`
      : esc(d.org.name);
    out.innerHTML = `<div class="mc-head"><div class="mc-who">${who}</div>${d.kind === "comment" ? `<a class="sf-muted" href="${esc(d.comment.url)}" target="_blank" rel="noopener">Open on Regulations.gov</a>` : ""}</div>
      ${d.results.map((r) => ruleBlock(r, d.results.length > 1)).join("")}
      <p class="sf-muted mc-foot">Each box is one answer in EPA's response-to-comments document. Links to asks and verdicts are made by Oversight from that document. Open an ask to see how.</p>${docketCredit(d.results.map((r) => r.rule).find((r) => r.docket_letters))}`;
    $$("[data-more]", out).forEach((b) => b.addEventListener("click", () => { st.all = true; render(d); }));
    return;
  }
  const c = d.comment;
  if (d.status === "not_cited") {
    out.innerHTML = state(`EPA did not respond to this comment individually`,
      `Comment <span class="sf-mono">${esc(c.id)}</span> is in the ${ruleName(d.rule)} docket, but EPA's response document never quotes it. ${regs(c)}.`);
  } else if (d.status === "no_names") {
    out.innerHTML = state(`We can't look up single comments on this rule`,
      `EPA's response document for ${ruleName(d.rule)} does not list commenters by comment ID.`);
  } else if (d.status === "unknown_rule") {
    out.innerHTML = state(`We don't have a record for docket ${esc(d.docket)}`,
      `This page covers ${d.rules.map((r) => esc(r.title)).join(" and ")}. ${regs(c)}.`);
  } else if (d.kind === "comment") {
    out.innerHTML = state(`No match for ${c ? `<span class="sf-mono">${esc(c.id)}</span>` : `comment number ${esc(d.query)}`}`,
      `EPA's response document for ${d.checked.map(ruleName).join(" or ")} does not quote this comment${d.docket_listed ? ", and it is not among the comments we hold for the docket" : ""}. `
      + (c ? `The ID may be mistyped. ${regs(c)}.` : `Pick the rule you commented on, or type the full ID from Regulations.gov.`));
  } else {
    out.innerHTML = state(`No commenter matches "${esc(d.query)}"`,
      `EPA's response document lists commenters as they signed. Try a shorter part of the name, or your comment ID.`);
  }
}

async function go(q, org = "") {
  st.q = q.trim(); st.org = org; st.all = false;
  const u = new URLSearchParams();
  if (st.q) u.set("q", st.q);
  if (st.rule) u.set("rule", st.rule);
  if (st.org) u.set("org", st.org);
  history.replaceState(null, "", `/my-comment${u.toString() ? "?" + u : ""}`);
  if (!st.q) { $("#out").innerHTML = ""; return; }
  $("#out").innerHTML = `<div class="sf-skel" style="height:120px"></div>`;
  const d = await api(`/api/my-comment?${u}`);
  if (d._err) { $("#out").innerHTML = `<div class="sf-state err"><div class="t">The search didn't run</div><div>${esc(d._err)}</div></div>`; return; }
  render(d);
}

await boot("mycomment", "");
document.title = "Find EPA's response to your comment · Undersigned";
const main = $("#main");
main.className = "sf-page mc";
main.innerHTML = `<h1 class="sf-h1">What did EPA say to your comment?</h1>
  <p class="sf-dim mc-lede">EPA answers public comments by topic, not by commenter. Type your comment ID or your organization's name to see every answer that quotes you.</p>
  <form id="find" class="mc-form" role="search">
    <select class="sf-input" id="rule" aria-label="Rule"><option value="">Any rule</option></select>
    <input class="sf-input" id="q" name="q" placeholder="EPA-HQ-OW-2022-0801-0716, 716, or an organization" aria-label="Comment ID or organization" autocomplete="off" spellcheck="false">
    <button class="sf-btn primary">Find</button>
  </form>
  <p class="sf-muted mc-hint">The comment ID is on your comment's page on Regulations.gov. With a rule picked, the last number is enough.</p>
  <div id="out"></div>`;
$("#q").value = st.q;
$("#find").addEventListener("submit", (e) => { e.preventDefault(); go($("#q").value); });
$("#rule").addEventListener("change", (e) => { st.rule = e.target.value; if (st.q) go(st.q, st.org); });

const first = await api(`/api/my-comment`);
st.rules = first.rules || [];
$("#rule").innerHTML = `<option value="">Any rule</option>` + st.rules.map((r) => `<option value="${esc(r.key)}">${esc(r.key)}: ${esc(r.title)}</option>`).join("");
$("#rule").value = st.rule;
if (st.q) go(st.q, st.org);
