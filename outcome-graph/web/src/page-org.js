// The org outcome report, /org/<slug>/rule/<docket>: every ask the org backed on one final rule, EPA's answer,
// the outcome, who else backed it, and the petition window. /org/<slug> lists the org's rules.
import { mountChrome, api, esc, fmt, date, chip, toast, ICON, OUTCOME, TYPES, outcomeBar, demo, textTag } from "./chrome.js";
import "./page-org.css";

const seg = location.pathname.split("/").filter(Boolean).map(decodeURIComponent);
const SLUG = seg[1] || "";
const KEY = seg[2] === "rule" ? seg[3] : null;
const ORDER = ["clarified", "declined", "partly_adopted", "adopted", "already_required"];
const GROUP_NOTE = {
  clarified: "No decision on the ask. Most relevant for a petition.",
  declined: "EPA said no.",
  partly_adopted: "EPA took part of the ask.",
  adopted: "EPA did what was asked.",
  already_required: "EPA said the rule already does this.",
};
const ui = mountChrome({ active: "", crumbs: [{ label: "Organization" }] });

const short = (o) => o.acronym || o.name;
const label = (name) => { const m = String(name).match(/\(([A-Z][A-Za-z&.-]{1,9})\)\s*$/); return m ? m[1] : name; };  // "American Water Works Association (AWWA)" -> AWWA
const shareBtn = `<button type="button" class="b" data-act="share">${ICON.share}Share</button>`;

function petitionBox(p) {
  if (!p) return `<div class="pet"><div class="pet-k">Petition window</div><div class="pet-v muted">No final rule yet</div></div>`;
  const range = `${date(p.opens)} to ${date(p.closes)}`;
  return p.open
    ? `<div class="pet open"><div class="pet-k">Petition window open</div><div class="pet-v"><b class="num">${fmt(p.days_left)}</b> day${p.days_left === 1 ? "" : "s"} left</div>
        <div class="pet-s">Closes ${date(p.closes)}. ${esc(p.basis)}.</div></div>`
    : `<div class="pet"><div class="pet-k">Petition window closed</div><div class="pet-v">${range}</div>
        <div class="pet-s">${fmt(p.days)} days from the final rule, under SDWA section 1448(a). Closed ${fmt(p.closed_days_ago)} days ago.</div></div>`;
}

function cob(a) {
  if (!a.cobackers_n) return `<span class="dim">None</span>`;
  const names = a.cobackers.slice(0, 3).map((c) => `<a href="/org/${esc(c.slug)}/rule/${esc(KEY)}" title="${esc(c.name)}">${esc(label(c.name))}</a>`);
  const more = a.cobackers_n - Math.min(3, a.cobackers.length);
  return names.join("") + (more > 0 ? `<span class="more muted">+${fmt(more)} more</span>` : "");
}

function askRow(a) {
  return `<div class="or">
    <div class="or-o">${chip(a.verdict)}${textTag(a.tstate, true)}</div>
    <div class="or-m"><a class="or-t" href="/ask/${esc(a.id)}">${esc(a.text)}</a>
      ${a.quote ? `<div class="or-q" title="${esc(a.quote_full || a.quote)}"><span class="qk">EPA</span><span class="q-s">${esc(a.quote)}</span><span class="q-f">${esc(a.quote_full || a.quote)}</span></div>` : `<div class="or-q muted">No EPA quote recorded.</div>`}
      <div class="or-meta">${a.sec ? `<a href="/rules/${esc(KEY)}?sec=${encodeURIComponent(a.sec)}">§ ${esc(a.sec)}</a> <span class="muted">${esc(a.sec_title || "")}</span>` : `<span class="muted">No section linked</span>`}</div></div>
    <div class="or-c">${cob(a)}</div></div>`;
}

// ------------------------------------------------------------------ one org on one rule
async function report() {
  const R = await api(`/api/report/${encodeURIComponent(SLUG)}/rule/${encodeURIComponent(KEY)}`);
  const d = await ui.data;
  const o = R.org, r = R.rule, c = R.counts;
  const mine = d.claim && d.claim.slug === o.slug;
  if (mine) ui.setActive("org");
  ui.setRule({ key: r.key, docket: r.docket });
  ui.setCrumbs([{ label: short(o), href: `/org/${o.slug}` }, { label: `${r.key} outcome report` }]);
  document.title = `${short(o)} on ${r.key} · Undersigned`;
  const groups = ORDER.filter((v) => R.asks.some((a) => a.verdict === v));
  const stat = (v, label) => `<a class="st" href="#g-${v}" ${c[v] ? "" : 'aria-disabled="true"'}><span class="st-k"><i style="background:${OUTCOME[v].color}"></i>${label}</span><b class="num">${fmt(c[v])}</b></a>`;
  const today = new Date().toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });

  ui.main.innerHTML = `<div class="op"><div class="op-wrap">
    <header class="op-head">
      <div class="op-t"><div class="print-only memo-k">Outcome memo · prepared ${esc(today)} · Undersigned</div>
        <h1>${esc(short(o))} on ${esc(r.title)}</h1>
        <div class="op-meta">${o.acronym ? `<span>${esc(o.name)}</span><i>·</i>` : ""}<span>${esc(TYPES[o.group] || o.group_label)}</span><i>·</i>
          <a class="mono" href="https://www.regulations.gov/docket/${esc(r.docket)}" target="_blank" rel="noopener">${esc(r.docket)}</a><i>·</i>
          ${r.fr_url ? `<a href="${esc(r.fr_url)}" target="_blank" rel="noopener">Final ${date(r.final_on)} ${ICON.ext}</a>` : `<span>Final ${date(r.final_on)}</span>`}
          ${mine ? `<i>·</i><span class="mine">Your organization${d.claim.demo ? " " + demo : ""}</span>` : ""}</div></div>
      <div class="op-acts">${shareBtn}
        <a class="b" href="/api/report/${esc(o.slug)}/rule/${esc(r.key)}/csv" download>Export CSV</a>
        <button type="button" class="b" data-act="print">Export PDF memo</button></div>
    </header>
    <section class="op-sum">
      <div class="op-stats">
        <div class="st st-all"><span class="st-k">Asked</span><b class="num">${fmt(c.asked)}</b></div>
        ${stat("adopted", "Adopted")}${stat("partly_adopted", "Partly")}${stat("declined", "Declined")}${stat("clarified", "Explained")}${stat("already_required", "Already in rule")}
        <div class="op-bar">${outcomeBar(c)}<span class="muted"><b class="num">${fmt(c.changed)}</b> of ${fmt(c.asked)} changed the rule text${c.edited ? ` · <span title="EPA edited the text but did not adopt these asks">${fmt(c.edited)} edited, not as asked</span>` : ""}</span></div>
      </div>
      ${petitionBox(R.petition)}
    </section>
    <div class="op-grid">
      <div class="op-list">
        ${c.asked ? groups.map((v) => {
          const rows = R.asks.filter((a) => a.verdict === v);
          return `<section class="og" id="g-${v}"><div class="og-h"><span class="og-n"><b>${esc(OUTCOME[v].label)}</b><b class="num og-k">${fmt(rows.length)}</b></span><span class="muted">${esc(GROUP_NOTE[v])}</span><span class="og-c">Co-backers</span></div>${rows.map(askRow).join("")}</section>`;
        }).join("") : `<div class="op-empty">${esc(o.name)} is not recorded as backing any ask on ${esc(r.key)}.${R.has_backers ? "" : ` EPA's response document for ${esc(r.key)} does not name commenters per ask.`}</div>`}
        ${R.opposed.length ? `<section class="og" id="g-opposed"><div class="og-h"><span class="og-n"><b>Asks ${esc(short(o))} opposed</b><b class="num og-k">${fmt(R.opposed.length)}</b></span><span class="muted">The chip is EPA's answer to the ask. Adopted here went against ${esc(short(o))}.</span><span class="og-c">Backers</span></div>${R.opposed.map(askRow).join("")}</section>` : ""}
      </div>
      <aside class="op-side">
        <div class="sd"><div class="sd-h">Backed the same asks</div>
          ${R.peers.length ? R.peers.slice(0, 6).map((p) => `<a class="pe" href="/org/${esc(p.slug)}/rule/${esc(r.key)}"><span class="pe-n" title="${esc(p.name)}">${esc(p.name)}<small>${esc(TYPES[p.type] || "")}</small></span><b class="num" title="Asks backed by both">${fmt(p.shared)}</b></a>`).join("")
            : `<div class="muted sd-e">No other named organization backed these asks.</div>`}
          <div class="sd-f">Count of ${esc(short(o))}'s asks each one also backed. Candidates to co-sign a petition or the next letter.</div></div>
        ${R.other_rules.length ? `<div class="sd"><div class="sd-h">Other rules</div>${R.other_rules.map((k) => `<a class="pe" href="/org/${esc(o.slug)}/rule/${esc(k)}"><span class="pe-n">${esc(short(o))} on ${esc(k)}</span></a>`).join("")}</div>` : ""}
        <div class="sd sd-note">Links between asks, responses and sections are machine-made. Open an ask to confirm or flag it.</div>
      </aside>
    </div>
  </div></div>`;
  wire(`${short(o)} on ${r.key}`);
}

// ------------------------------------------------------------------ the org's rules
async function index() {
  const R = await api(`/api/report/${encodeURIComponent(SLUG)}`);
  const d = await ui.data;
  const o = R.org;
  if (d.claim && d.claim.slug === o.slug) ui.setActive("org");
  ui.setCrumbs([{ label: short(o) }]);
  document.title = `${short(o)} · Undersigned`;
  const other = o.names.filter((n) => n.replace(/\s*\([^)]*\)\s*$/, "") !== o.name).slice(0, 3);
  ui.main.innerHTML = `<div class="op"><div class="op-wrap">
    <header class="op-head"><div class="op-t"><h1>${esc(o.name)}${o.acronym ? ` <span class="muted">${esc(o.acronym)}</span>` : ""}</h1>
      <div class="op-meta"><span>${esc(TYPES[o.group] || o.group_label)}</span><i>·</i><span>${fmt(R.rules.length)} rule${R.rules.length === 1 ? "" : "s"} with an outcome record</span>
        ${R.claimed ? `<i>·</i><span class="mine">Your organization${R.claim_demo ? " " + demo : ""}</span>` : ""}
        ${other.length ? `<i>·</i><span class="muted" title="${esc(o.names.join("; "))}">Also filed as ${esc(other.join("; "))}</span>` : ""}</div></div>
      <div class="op-acts">${d.me && !R.claimed ? `<button type="button" class="b" data-act="claim">${ICON.org}This is my organization</button>` : ""}${shareBtn}</div></header>
    <div class="ot">
      <div class="ot-r ot-head"><span>Rule</span><span>Final</span><span class="r">Asked</span><span>Outcome</span><span class="r">Adopted</span><span class="r">Declined</span><span class="r" title="EPA explained its position and did not adopt the ask">Explained</span><span>Petition window</span><span>Most shared with</span></div>
      ${R.rules.map((x) => `<a class="ot-r" href="/org/${esc(o.slug)}/rule/${esc(x.key)}">
        <span class="ot-t"><b>${esc(x.key)}</b><span class="muted">${esc(x.title)}</span></span><span>${date(x.final_on)}</span>
        <span class="r num">${fmt(x.counts.asked)}</span><span>${outcomeBar(x.counts)}</span>
        <span class="r num">${fmt(x.counts.adopted)}${x.counts.partly_adopted ? `<span class="muted"> +${fmt(x.counts.partly_adopted)}</span>` : ""}</span>
        <span class="r num">${fmt(x.counts.declined)}</span><span class="r num">${fmt(x.counts.clarified)}</span>
        <span>${x.petition ? (x.petition.open ? `<span class="tchg">${fmt(x.petition.days_left)} days left</span>` : `<span class="muted">Closed ${date(x.petition.closes)}</span>`) : `<span class="muted">No final rule</span>`}</span>
        <span class="ot-p muted" title="${esc(x.peers.map((p) => `${p.name} (${p.shared})`).join(", "))}">${x.peers[0] ? esc(x.peers[0].name) : ""}</span></a>`).join("")}
      ${R.rules.length ? "" : `<div class="op-empty">No rule with an outcome record has asks from ${esc(o.name)}.</div>`}
    </div>
    <p class="muted ot-f">"Adopted" counts asks ${esc(short(o))} backed that EPA adopted, with partly adopted after the plus. Opposed asks are listed inside each report.</p>
  </div></div>`;
  wire(o.name);
  ui.main.querySelector('[data-act="claim"]')?.addEventListener("click", async () => {
    try { await api("/api/org-claim", { json: { slug: o.slug } }); await ui.refresh(); toast(`${short(o)} is now your organization`); index(); } catch (e) { toast(e.detail || "Could not claim it"); }
  });
}

function wire(what) {
  ui.main.querySelector('[data-act="share"]')?.addEventListener("click", async () => {
    const u = new URL(location.href);
    u.searchParams.delete("as");
    try { await navigator.clipboard.writeText(u.toString()); toast(`Link to ${what} copied`); } catch { toast(u.toString()); }
  });
  ui.main.querySelector('[data-act="print"]')?.addEventListener("click", () => window.print());
}

(KEY ? report() : index()).catch((e) => {
  if (!e.status) console.error(e);
  ui.main.innerHTML = `<div class="op-miss"><h1>${esc(e.status === 404 ? "Not in the record" : "Could not load this page")}</h1>
    <p class="muted">${esc(e.detail || "")}. Search for an organization with <kbd>⌘K</kbd>.</p></div>`;
});
