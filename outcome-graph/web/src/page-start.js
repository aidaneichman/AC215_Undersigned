// "/": the storefront home (docs/wireframes/storefront.html, step 1). A search box, what the catalog holds,
// shelves of rules (ready, being built, open for comment), how it works, and Iris in the corner.
import { $, boot, api, esc, fmt, day } from "./ui.js";
import { vbar, ringHero, irisFab, skeletonTiles, badge } from "./store.js";

const w = await boot("start");
document.title = "Undersigned";

const main = $("#main");
main.className = "sf-page";
main.innerHTML = `
  <section class="sf-hero">
    <div>
      <div class="sf-eyebrow">Public comments on federal rules</div>
      <h1>See what the public asked for,<br><span>and what the agency did.</span></h1>
      <nav class="sf-doors" aria-label="What brings you here?">
        <a href="/my-comment"><b>I sent a comment</b><span>What did the agency say back?</span></a>
        <a href="/rules" data-org-door><b>I speak for a group</b><span>What did we win and lose?</span></a>
        <a href="/rule/LCRI/workspace"><b>I answer comments</b><span>Sort the letters and draft responses.</span></a>
      </nav>
    </div>
    <div class="sf-art" id="art"></div>
  </section>
  ${w.me ? `<div class="sf-sec sf-row" style="justify-content:flex-start;gap:8px"><span class="sf-muted">Welcome back${w.me.name ? `, ${esc(w.me.name.split(" ")[0])}` : ""}.</span>
    <a class="sf-btn sm" href="/inbox">Your inbox</a><a class="sf-btn sm" href="/requests">Your requests</a><a class="sf-btn sm" href="/rule/LCRI/workspace">Response queue</a></div>` : ""}
  <section class="sf-sec"><div class="sf-sec-h"><span class="sf-h2">Browse a rule</span><a href="/rules">All rules ›</a></div><div class="sf-shelf" id="ready">${skeletonTiles(3)}</div></section>
  <section class="sf-sec" id="building-sec" hidden><div class="sf-sec-h"><span class="sf-h2">Being built</span><a href="/requests">Requests ›</a></div><div class="sf-shelf" id="building"></div></section>
  <section class="sf-sec" id="open-sec" hidden><div class="sf-sec-h"><span class="sf-h2">Open for comment</span><a href="/rules?status=summary">More ›</a></div><div class="sf-shelf" id="open"></div></section>
`;

// The organization search is the palette every page already has.
$("[data-org-door]").addEventListener("click", (e) => { const p = document.querySelector("[data-palette]"); if (p) { e.preventDefault(); p.click(); } });

export function tile(r) {
  const when = r.status === "ready" ? `Final ${esc(r.final)}` : r.stage === "open" && r.days_left != null ? `${r.days_left} days left to comment` : r.final_on ? `Final ${day(r.final_on)}` : `Proposed ${day(r.proposed_on)}`;
  let body = "";
  if (r.status === "ready") body = `${vbar(r.verdicts)}<span class="f"><b>${fmt(r.asks)}</b> asks · <b style="color:var(--sf-em)">${fmt(r.changed)}</b> changed the rule text</span>`;
  else if (r.status === "requested") body = `<span class="f">${esc(r.request.label)} · ${r.request.n} ${r.request.n === 1 ? "person" : "people"} asked</span>`;
  else body = `<p class="abs">${esc(r.abstract || "")}</p>`;
  return `<a class="sf-tile ${esc(r.status)}" href="${esc(r.href)}"><span class="m">${badge(r.status)}<span>${esc(r.agency)} · ${when}</span></span>
    <h3>${esc(r.title)}</h3>${body}</a>`;
}

const d = await api("/api/catalog");
if (d._err) {
  $("#ready").innerHTML = `<div class="sf-state err"><div class="t">The catalog didn't load</div><div>${esc(d._err)}</div><a class="sf-btn sm" href="/">Try again</a></div>`;
} else {
  const ready = d.rules.filter((r) => r.status === "ready");
  const building = d.rules.filter((r) => r.status === "requested");
  const open = d.rules.filter((r) => r.status === "summary" && r.stage === "open").slice(0, 4);
  ringHero($("#art"), ready);
  $("#ready").innerHTML = ready.map(tile).join("");
  if (building.length) { $("#building").innerHTML = building.slice(0, 4).map(tile).join(""); $("#building-sec").hidden = false; }
  if (open.length) { $("#open").innerHTML = open.map(tile).join(""); $("#open-sec").hidden = false; }
}

// Iris answers from one rule's record; on the home page that is the lead and copper rule, and it says so.
irisFab({ scope: "the Lead and Copper Rule Improvements", docket: "EPA-HQ-OW-2022-0801", ruleKey: "LCRI", bubble: "Ask Iris about a rule's record",
  suggestions: ["Which asks changed the final rule on service line replacement?", "What did utilities win, and what did they lose?",
    "Did anyone ask to lower the lead action level? What happened?"] });
