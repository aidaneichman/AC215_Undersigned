// Placeholder for the org outcome report (/org/<slug>/rule/<docket>) and the draft workspace (/rule/<docket>/draft).
import { mountChrome, esc } from "./chrome.js";
import "./page-soon.css";

const seg = location.pathname.split("/").filter(Boolean);
const isOrg = seg[0] === "org";
const docket = isOrg ? seg[3] : seg[1];
const ui = mountChrome({ active: isOrg ? "org" : "", crumbs: [{ label: isOrg ? "Outcome report" : "Draft" }] });
const title = isOrg ? "Outcome report" : "Draft workspace";
const what = isOrg ? "Every ask this organization made on the rule, what EPA said, and whether the text changed."
  : "Draft asks pinned to sections of an open proposal, with co-signers per ask.";
ui.main.innerHTML = `<div class="soon"><h1>${title}</h1><p class="muted">Not built yet. ${esc(what)}</p>
  <p class="mono muted">${esc(docket || "")}</p><div class="soon-links"></div></div>`;
ui.data.then((d) => {
  const r = (d.rules || []).find((x) => x.docket === docket || x.key === docket);
  if (r) ui.main.querySelector(".soon-links").innerHTML = `<a class="b" href="/rules/${esc(r.key)}">Open the ${esc(r.key)} asks</a>`;
});
