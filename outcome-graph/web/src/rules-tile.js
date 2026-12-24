// One card on the shelf at /rules. Kept apart from explore.js so Vitest can import it without running
// the page. The storefront home has its own, simpler card in catalog-tile.js.
import { esc, fmt, day, pipeline, requestButtonLabel, STAGE } from "./ui.js";
import { vbar, badge } from "./store.js";

const PIPE = ["waiting", "collect", "split", "link", "ready"];
const LABEL = { waiting: "Waiting for approval", collect: "Collecting comments", split: "Splitting into passages", link: "Linking passages to sections", ready: "Ready", rejected: "Rejected", failed: "Couldn't build" };

export const when = (r) => (r.status === "ready" ? `Final ${esc(r.final)}` : r.stage === "final" ? `Final ${day(r.final_on)}`
  : r.stage === "open" ? `Comments close ${day(r.comments_close)}` : `Proposed ${day(r.proposed_on)}`);

/** `w` is whoami(): signed out, the request buttons ask for a sign-in first. */
export function tile(r, w) {
  let body = "", acts = "";
  if (r.status === "ready") {
    body = `${vbar(r.verdicts)}<span class="f"><b>${fmt(r.asks)}</b> asks · <b style="color:var(--sf-em)">${fmt(r.changed)}</b> changed the rule text</span>`;
    acts = `<a class="sf-btn sm" href="${esc(r.href)}">Open rule</a>`;
  } else if (r.status === "requested") {
    body = `${pipeline(r.request.state, PIPE, LABEL)}<span class="f">${esc(r.request.label)} · ${r.request.n} ${r.request.n === 1 ? "person" : "people"} asked</span>`;
    acts = r.request.mine ? `<a class="sf-btn sm" href="/requests?d=${encodeURIComponent(r.docket)}">You asked · track it</a>`
      : `<button type="button" class="sf-btn sm" data-req="${esc(r.docket)}">${requestButtonLabel(w, "Add my request")}</button>`;
  } else {
    body = `<p class="abs">${esc(r.abstract || (r.source === "docket" ? "No abstract yet. This rule was listed from the DOCKET dataset." : "No abstract in the Federal Register entry."))}</p><span class="f">${r.stage === "open" && r.days_left != null ? `<b>${r.days_left}</b> days left to comment` : esc(STAGE[r.stage] || "")}</span>`;
    acts = `<button type="button" class="sf-btn sm" data-req="${esc(r.docket)}">${requestButtonLabel(w, "Request this rule")}</button><a class="sf-btn sm ghost" href="${esc(r.href)}">Summary</a>`;
  }
  return `<div class="sf-tile ${esc(r.status)}"><span class="m">${badge(r.status)}<span>${esc(r.agency)} · ${when(r)}</span></span>
    <h3><a href="${esc(r.href)}">${esc(r.title)}</a></h3><span class="sf-mono sf-muted">${esc(r.docket)}</span>${body}<div class="acts">${acts}</div></div>`;
}
