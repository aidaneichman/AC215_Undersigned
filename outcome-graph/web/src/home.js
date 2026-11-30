// Home: your desk. A feed computed from your own work: deadlines on drafts, outcomes on submitted
// comments, new rules in followed topics, assignments, requests.
import { $, boot, api, esc, fmt, pct, demo, day, ago, gate, outcomeBar } from "./ui.js";

const KIND = { deadline: ["Deadline", "#f5c451"], outcome: ["Outcome", "#3ddc97"], new_rule: ["New rule", "#8fb6ff"], assignment: ["Assigned", "#a98bff"],
  draft: ["Draft", "#8b9bb4"], waiting: ["Waiting", "#8b9bb4"], request: ["Request", "#8b9bb4"] };
const VERB = { stand: "stood with", note: "noted", draft: "shared a draft", find: "found", joined: "" };

function render(d) {
  const r = d.record, n = d.counts;
  const outcomes = d.feed.filter((f) => f.kind === "outcome").length;
  const first = d.deadlines.find((x) => x.followed) || d.deadlines[0];
  document.title = "Your desk · Undersigned";
  $("#main").innerHTML = `
    <div class="up-head"><div><div class="eyebrow">Home</div><h1>${esc(d.me.name)}'s desk</h1>
      <div class="who">${d.team ? `<a href="/teams">${esc(d.team.name)}</a> · ${esc(d.team.org || "")}` : `<a href="/teams">No team yet</a>`}${d.claim ? ` · commenting as <a href="/org/${esc(d.claim.slug)}">${esc(d.claim.name)}</a>${demo(d.claim.demo)}` : ` · <a href="/org">claim your organization</a>`}</div></div>
      <div class="up-actions"><a class="btn" href="/explore">Find a rule</a><a class="btn primary" href="/comments?new=1">Start a draft</a></div></div>
    <nav class="loop" aria-label="The loop">
      <a href="/watchlist"><span class="k">1 Follow</span><b>${fmt(n.watch)}</b><span class="d">rules, topics, agencies</span></a>
      <a href="/explore"><span class="k">2 Research</span><b>${first ? esc(first.days_left + " d") : "Explore"}</b><span class="d">${first ? "to the next deadline" : "what was argued"}</span></a>
      <a href="/comments"><span class="k">3 Draft</span><b>${fmt(r.drafts)}</b><span class="d">open draft${r.drafts === 1 ? "" : "s"}</span></a>
      <a href="/teams"><span class="k">4 Coordinate</span><b>${fmt(n.assignments)}</b><span class="d">section${n.assignments === 1 ? "" : "s"} assigned to you</span></a>
      <a href="/comments"><span class="k">5 Submit</span><b>${fmt(r.submitted)}</b><span class="d">comment${r.submitted === 1 ? "" : "s"} submitted</span></a>
      <a href="/comments"><span class="k">6 Outcome</span><b>${r.share == null ? "none yet" : pct(r.share)}</b><span class="d">${r.share == null ? "no final rules yet" : `of ${r.decided} decided asks`}</span></a>
    </nav>
    <div class="up-cols">
      <div class="up-stack">
        <section class="panel"><header><h2>What changed for you</h2><span class="sub">${d.feed.length} item${d.feed.length === 1 ? "" : "s"}</span></header>
          ${d.feed.length ? `<ol class="feed">${d.feed.map((f) => { const [l, c] = KIND[f.kind] || [f.kind, "#8b9bb4"]; return `<li><span class="kind"><i class="dot" style="--c:${c}"></i>${l}</span>
            <div><a class="t" href="${esc(f.href)}">${esc(f.title)}</a><p>${esc(f.body)}${demo(f.demo)}</p></div><time>${esc(day(f.when))}</time></li>`; }).join("")}</ol>`
            : `<div class="none">Nothing yet. Follow a rule or a topic on the <a href="/watchlist">watchlist</a>, or <a href="/comments?new=1">start a draft</a>. Deadlines, new rules and outcomes land here.</div>`}
        </section>
        <section class="panel"><header><h2>Track record</h2><a class="more" href="/comments">All comments</a></header>
          ${r.with_outcome ? `<div class="body">${outcomeBar(r)}<div class="vkey"><span><i class="dot" style="--c:#3ddc97"></i>Went your way <b>${r.won}</b></span><span><i class="dot" style="--c:#f5c451"></i>Partly <b>${r.partly}</b></span><span><i class="dot" style="--c:#ff6b6b"></i>Did not <b>${r.lost}</b></span><span><i class="dot" style="--c:#5b6579"></i>No decision <b>${r.no_change}</b></span></div>
            <p class="note" style="margin:10px 0 0">${r.total} asks across ${r.with_outcome} submitted comment${r.with_outcome === 1 ? "" : "s"} with a final rule. ${r.changed} changed the final rule text. Went your way means EPA adopted what you asked for or declined what you argued against.</p></div>`
            : `<div class="none">No outcomes yet. When a rule you commented on is finalized, each ask you made shows up here with the agency's verdict.</div>`}
        </section>
      </div>
      <aside class="up-stack">
        <section class="panel"><header><h2>Deadlines</h2><a class="more" href="/calendar.ics">Calendar feed</a></header>
          ${d.deadlines.length ? `<ul class="mini">${d.deadlines.map((x) => `<li><div class="row"><a href="${esc(x.href)}">${esc(x.title)}</a><span class="badge warn">${x.days_left} d</span></div><small>Comments close ${day(x.date)}${demo(x.demo)}</small></li>`).join("")}</ul>` : `<div class="none">No followed rule is open for comment.</div>`}
        </section>
        <section class="panel"><header><h2>Drafts</h2><a class="more" href="/comments">My comments</a></header>
          ${d.drafts.length ? `<ul class="mini">${d.drafts.map((c) => `<li><a href="/comments?c=${esc(c.id)}">${esc(c.title)}</a>${demo(c.demo)}<small>${c.points.total ? `${c.points.done} of ${c.points.total} points written` : `${c.words} words`} · edited ${ago(c.updated_at)}</small>${c.points.total ? `<div class="bar"><i style="width:${(100 * c.points.done) / c.points.total}%"></i></div>` : ""}</li>`).join("")}</ul>` : `<div class="none">No drafts. <a href="/comments?new=1">Start one</a>.</div>`}
        </section>
        <section class="panel"><header><h2>Team</h2><a class="more" href="/teams">${d.team ? "Workspace" : "Start a team"}</a></header>
          ${d.team_feed.length ? `<ul class="mini">${d.team_feed.map((f) => { const it = f.item || {}; const label = it.href ? `<a href="${esc(it.href)}">${esc(it.label || "")}</a>` : esc(it.label || ""); return `<li><b>${esc(f.name)}</b> ${VERB[f.kind] ?? ""}${VERB[f.kind] ? ": " : ""}${label}${demo(it.demo)}<small>${ago(f.at)}</small></li>`; }).join("")}</ul>` : `<div class="none">${d.team ? "Nothing shared yet." : "A team shares a watchlist, section assignments and one memo."}</div>`}
        </section>
      </aside>
    </div>`;
}

const w = await boot("home");
if (!w.me) {
  gate($("#main"), { title: "Your desk", lede: "Undersigned keeps track of your own work on federal rules, from the day you follow a rule to the day the agency answers your comment.",
    rows: [["Deadlines", "When comments close on a rule you follow, and how far along your draft is."], ["Outcomes", "When a final rule is out: what the agency did with each ask you made."], ["New rules", "A proposed rule that matches a topic or agency you follow."], ["Team", "Sections assigned to you, and what teammates found."]] });
} else {
  const d = await api("/api/home");
  if (d._err) $("#main").innerHTML = `<div class="none">${esc(d._err)}</div>`; else render(d);
}
