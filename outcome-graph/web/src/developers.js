// Developers: the ways into the record that are not this website.
import { $, boot, api, esc, fmt, copyRow, wireCopy } from "./ui.js";

const DOC = {
  "/api/dockets": "Every built rule with its title, dates and headline counts.",
  "/api/graph": "One rule's whole outcome graph: asks, topics, commenters, sections and the edges between them.",
  "/api/node/{nid}": "One node in full: an ask with EPA's sentence, a topic with its asks, a commenter's record.",
  "/api/search": "Text search over one rule's commenters, topics, sections and asks.",
  "/api/stakeholders": "Who got their way by stakeholder group.",
  "/api/catalog": "The rules catalog: ready, summary only and requested.",
  "/api/find": "Cross-rule search: organizations, rules, asks and topics.",
  "/api/methods": "Accuracy numbers behind the Methods page.",
  "/api/orgs": "Search organizations across every rule.",
  "/api/org/{slug}": "One organization's asks and outcomes across every rule.",
  "/api/org/{slug}/allies": "Who argued the same side as an organization, and who argued against.",
  "/api/prepare/{docket}": "For a proposed rule: the closest past asks and how EPA answered them.",
  "/api/rule/{key}": "One rule's overview: stage, dates, counts and which tabs are built.",
  "/api/rule/{key}/sections": "Rule sections with the number of comment passages and letters citing each.",
  "/api/rule/{key}/section-links": "Passages per section: the ones that name it and the ones the model linked.",
  "/api/rule/{key}/section-links/passages": "One section's passages, each with how it was linked and its score.",
  "/api/rule/{key}/section-links/edges": "Other sections the model linked to the same passages.",
  "/api/rule/{key}/passages": "Comment passages that cite one section.",
  "/api/rule/{key}/campaigns": "Form-letter groups with their representative letter.",
  "/api/rule/{key}/campaigns/{cid}": "One form-letter group: full representative text and member letters.",
  "/api/export/{key}/asks.csv": "CSV: asks and EPA's verdicts.",
  "/api/export/{key}/sections.csv": "CSV: sections and citation counts.",
  "/api/export/{key}/campaigns.csv": "CSV: form-letter groups.",
};
await boot("developers");
document.title = "Developers · Undersigned";
const d = await api("/api/developers");
if (d._err) $("#main").innerHTML = `<div class="none">${esc(d._err)}</div>`;
else {
  const base = location.origin;
  $("#main").innerHTML = `<div class="up-head"><div><div class="eyebrow">Developers</div><h1>Use the record from your own tools</h1>
      <p>Four ways in: a read-only JSON API, an MCP connector for Claude, a calendar feed, and CSV exports. No key needed for any of them.</p></div></div>
    <div class="up-cols"><div class="up-stack">
      <section class="panel"><header><h2>JSON API</h2><span class="sub">${d.endpoints.length} public read endpoints</span></header>
        <div class="body" style="border-bottom:1px solid var(--line)"><p class="note" style="margin:0 0 8px">Try it:</p>${copyRow(`curl "${base}/api/asks?docket=EPA-HQ-OW-2022-0801&verdict=adopted&limit=5"`)}</div>
        <div class="tbl-wrap"><table class="tbl"><thead><tr><th>Endpoint</th><th>Returns</th></tr></thead><tbody>
        ${d.endpoints.map((e) => `<tr><td class="nowrap"><code class="inl">${esc(e.method)} ${esc(e.path)}</code></td><td class="dim">${esc(DOC[e.path] || e.doc || "")}</td></tr>`).join("")}</tbody></table></div>
        <div class="foot">Rules are addressed by short name (LCRI) or docket ID. Node ids look like <code class="inl">ask:9.7:2</code>, <code class="inl">topic:9.7</code>, <code class="inl">sec:141.84</code>.</div></section>
      <section class="panel"><header><h2>CSV exports</h2><span class="sub">${d.exports.length} files</span></header>
        <div class="tbl-wrap"><table class="tbl"><thead><tr><th>Rule</th><th>File</th><th class="n">Rows</th><th></th></tr></thead><tbody>
        ${d.exports.map((x) => `<tr><td><b>${esc(x.rule)}</b></td><td>${esc(x.what)}</td><td class="n">${fmt(x.rows)}</td><td class="n"><a class="btn sm" href="${esc(x.href)}">Download</a></td></tr>`).join("")}</tbody></table></div></section>
    </div>
    <aside class="up-stack">
      <section class="panel"><header><h2>MCP connector</h2><a class="more" href="/connect">Setup guide</a></header><div class="body"><p class="note" style="margin:0 0 10px">Add this URL as a custom connector in Claude. Then ask about any ask, page or commenter in your own chat.</p>${copyRow(base + "/mcp/")}</div></section>
      <section class="panel"><header><h2>Calendar feed</h2></header><div class="body"><p class="note" style="margin:0 0 10px">Comment deadlines and final rule dates, ${d.calendar_events} rules. iCalendar format.</p>${copyRow(base + "/calendar.ics")}</div></section>
      <section class="panel"><header><h2>What is not here yet</h2></header><ul class="mini"><li>Write access. The API is read-only.</li><li>Webhooks for rule updates. Use the calendar feed or the watchlist.</li><li>API keys and rate tiers. Calls are open and unmetered in this prototype.</li></ul></section>
    </aside></div>`;
  wireCopy();
}
