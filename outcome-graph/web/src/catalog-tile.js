// One catalog card on the storefront home (/). Kept apart from page-start.js so Vitest can import it
// without running the page boot logic.
import { esc, fmt, day } from "./ui.js";
import { vbar, badge } from "./store.js";

export function tile(r) {
  const when = r.status === "ready" ? `Final ${esc(r.final)}` : r.stage === "open" && r.days_left != null ? `${r.days_left} days left to comment` : r.final_on ? `Final ${day(r.final_on)}` : `Proposed ${day(r.proposed_on)}`;
  let body = "";
  if (r.status === "ready") body = `${vbar(r.verdicts)}<span class="f"><b>${fmt(r.asks)}</b> asks · <b style="color:var(--sf-em)">${fmt(r.changed)}</b> changed the rule text</span>`;
  else if (r.status === "requested") body = `<span class="f">${esc(r.request.label)} · ${r.request.n} ${r.request.n === 1 ? "person" : "people"} asked</span>`;
  else body = `<p class="abs">${esc(r.abstract || "")}</p>`;
  return `<a class="sf-tile ${esc(r.status)}" href="${esc(r.href)}"><span class="m">${badge(r.status)}<span>${esc(r.agency)} · ${when}</span></span>
    <h3>${esc(r.title)}</h3>${body}</a>`;
}