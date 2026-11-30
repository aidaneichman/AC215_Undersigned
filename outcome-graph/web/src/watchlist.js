// Watchlist: the rules, topics, agencies and organizations you follow. What you follow decides what
// lands on your desk.
import { $, $$, boot, api, esc, fmt, pct, demo, day, gate, statusBadge, copyRow, wireCopy, toast, STAGE } from "./ui.js";

let D = null, W = null;
const KIND = { rule: "Rule", topic: "Topic", agency: "Agency", org: "Organization" };

function next(r) {
  if (!r) return `<span class="dim">Not in the catalog</span>`;
  if (r.stage === "open") return `Comments close ${day(r.comments_close)} <span class="badge warn">${r.days_left} d</span>${demo(r.demo_close)}`;
  if (r.status === "ready") return `Final ${esc(r.final)}. Outcomes traced.`;
  if (r.stage === "final") return `Final ${day(r.final_on)}. Outcomes not traced.`;
  return `Comment period closed ${day(r.comments_close)}. Waiting for the final rule.`;
}
const rm = (w) => `<button type="button" class="linkish" data-rm="${esc(w.id)}">Remove</button>`;

function table(items, team) {
  const rules = items.filter((w) => w.kind === "rule"), topics = items.filter((w) => w.kind === "topic"), rest = items.filter((w) => w.kind === "agency" || w.kind === "org");
  if (!items.length) return `<div class="none">${team ? "Nothing on the team watchlist. Add a rule from its page with Add to team." : "Nothing followed yet. Add a rule, a topic or an agency above."}</div>`;
  return `<div class="tbl-wrap"><table class="tbl fixed"><colgroup><col style="width:37%"><col style="width:142px"><col><col style="width:80px"></colgroup><tbody>
    ${rules.length ? `<tr class="grp"><td colspan="4">Rules</td></tr>${rules.map((w) => `<tr><td><a href="${esc(w.rule?.href || "#")}"><b>${esc(w.label)}</b></a>${demo(w.demo)}<small><span class="mono">${esc(w.key)}</span>${team && w.by ? ` · added by ${esc(w.by)}` : ""}</small></td><td class="nowrap">${w.rule ? statusBadge(w.rule.status) : ""}</td><td>${next(w.rule)}</td><td class="n">${rm(w)}</td></tr>`).join("")}` : ""}
    ${topics.length ? `<tr class="grp"><td colspan="4">Topics</td></tr>${topics.map((w) => `<tr><td><b>"${esc(w.key)}"</b>${demo(w.demo)}<small>${team && w.by ? `added by ${esc(w.by)}` : "matched against rule titles and abstracts"}</small></td><td class="dim">${w.matches.length} rule${w.matches.length === 1 ? "" : "s"} now</td><td class="dim clip">${w.matches.slice(0, 3).map((m) => `<a href="${esc(m.href)}" title="${esc(m.title)}">${esc(m.title)}</a>`).join("") || "No rule in the catalog matches yet."}${w.matches.length > 3 ? `and ${w.matches.length - 3} more` : ""}</td><td class="n">${rm(w)}</td></tr>`).join("")}` : ""}
    ${rest.length ? `<tr class="grp"><td colspan="4">Agencies and organizations</td></tr>${rest.map((w) => `<tr><td>${w.org ? `<a href="/org/${esc(w.org.slug)}"><b>${esc(w.label)}</b></a>` : `<b>${esc(w.label)}</b>`}${demo(w.demo)}<small>${KIND[w.kind]}</small></td><td class="dim">${w.kind === "agency" ? `${w.matches_n} rules listed` : w.org ? `${fmt(w.org.asks)} asks` : ""}</td><td class="dim">${w.kind === "agency" ? "New proposed and final rules from this agency." : w.org ? `${w.org.share == null ? "No decided asks" : pct(w.org.share) + " of decided asks went their way"} on ${w.org.rules.join(", ")}.` : ""}</td><td class="n">${rm(w)}</td></tr>`).join("")}` : ""}
  </tbody></table></div>`;
}

function draw() {
  const open = D.mine.filter((w) => w.rule?.stage === "open").length;
  $("#main").innerHTML = `<div class="up-head"><div><div class="eyebrow">Watchlist</div><h1>What you follow</h1>
      <p>Follow rules, topics, agencies and organizations. Deadlines, new rules and final decisions for anything here show on your desk.</p></div>
      <div class="up-actions"><a class="btn" href="/explore">Browse the catalog</a></div></div>
    <div class="up-cols"><div class="up-stack">
      <section class="panel"><header><h2>Yours</h2><span class="sub">${D.mine.length} followed · ${open} open for comment</span></header>
        <form class="body form-row" id="add" style="border-bottom:1px solid var(--line)">
          <select class="sel" name="kind" aria-label="Kind"><option value="topic">Topic</option><option value="rule">Rule</option><option value="agency">Agency</option></select>
          <input class="inp grow" name="key" placeholder="A word or phrase, for example: perchlorate" autocomplete="off" list="rule-opts"><datalist id="rule-opts"></datalist>
          ${D.team ? `<select class="sel" name="scope" aria-label="Whose list"><option value="me">My list</option><option value="team">${esc(D.team.name)}</option></select>` : ""}
          <button class="btn primary">Follow</button></form>
        ${table(D.mine, false)}</section>
      ${D.team ? `<section class="panel"><header><h2>${esc(D.team.name)}: shared watchlist</h2><a class="more" href="/teams">Team workspace</a></header>${table(D.team.items, true)}</section>` : ""}
    </div>
    <aside class="up-stack">
      <section class="panel"><header><h2>What triggers an update</h2></header>
        <div class="tbl-wrap"><table class="tbl"><thead><tr><th>When</th><th>You see</th></tr></thead><tbody>
          <tr><td>A followed rule opens for comment</td><td class="dim">Deadline on your desk</td></tr>
          <tr><td>A proposed rule matches a topic</td><td class="dim">New rule on your desk</td></tr>
          <tr><td>A followed rule is finalized</td><td class="dim">Outcome for each ask you made</td></tr>
          <tr><td>A requested rule finishes processing</td><td class="dim">Request update</td></tr></tbody></table></div>
        <div class="foot">Updates show on <a href="/home">Home</a>. Email is not sent in this prototype.</div></section>
      <section class="panel"><header><h2>Calendar feed</h2></header><div class="body"><p class="note" style="margin:0 0 10px">Every comment deadline and final rule date as an iCalendar feed. Subscribe once in Apple or Google Calendar.</p>${copyRow(location.origin + D.calendar)}</div></section>
    </aside></div>`;
  wireCopy();
  const f = $("#add"), kind = f.kind, key = f.key;
  const hint = () => { key.placeholder = { topic: "A word or phrase, for example: perchlorate", rule: "Pick a rule or paste a docket ID", agency: "An agency, for example: EPA" }[kind.value]; $("#rule-opts").innerHTML = kind.value === "rule" ? (D._rules || []).map((r) => `<option value="${esc(r.docket)}">${esc(r.title)}</option>`).join("") : ""; };
  kind.addEventListener("change", hint); hint();
  f.addEventListener("submit", async (e) => {
    e.preventDefault();
    const r = await api("/api/watch", { json: { kind: kind.value, key: key.value.trim(), scope: f.scope?.value || "me" } });
    if (r._err) return toast(r._err);
    D = { ...r, _rules: D._rules }; draw(); toast("Following.", true);
  });
  $$("[data-rm]").forEach((b) => b.addEventListener("click", async () => {
    const r = await api(`/api/watch/${encodeURIComponent(b.dataset.rm)}`, { method: "DELETE" });
    if (r._err) return toast(r._err);
    D = { ...r, _rules: D._rules }; draw();
  }));
}

W = await boot("watchlist");
document.title = "Watchlist · Undersigned";
if (!W.me) {
  gate($("#main"), { title: "Watchlist", lede: "Follow the rules, topics and agencies you care about. Undersigned tells you when something moves.",
    rows: [["Rules", "The comment deadline, then the final rule."], ["Topics", "Any new proposed rule whose title or abstract matches."], ["Agencies", "New proposed and final rules."], ["Calendar", "A feed of every deadline, for Apple or Google Calendar."]] });
} else {
  const [d, cat] = await Promise.all([api("/api/watch"), api("/api/catalog")]);
  if (d._err) $("#main").innerHTML = `<div class="none">${esc(d._err)}</div>`;
  else { D = { ...d, _rules: cat.rules || [] }; draw(); }
}
