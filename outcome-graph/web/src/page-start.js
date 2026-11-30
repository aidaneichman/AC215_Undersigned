// "/": signed out, a plain way in (search plus the three rules with a full record). Signed in, the inbox.
import { mountChrome, esc, fmt, date, outcomeBar, ICON } from "./chrome.js";
import { devUser } from "./team-client.js";
import "./page-start.css";

if (devUser() && devUser() !== "out") location.replace("/inbox");
const ui = mountChrome({ active: "start", crumbs: [] });
ui.data.then((d) => { if (d.me) location.replace("/inbox"); });

ui.main.innerHTML = `<div class="st-wrap">
  <h1>What EPA did with each public comment ask</h1>
  <p class="st-sub">Every ask commenters made on a drinking-water rule, EPA's answer in its own words, and whether the rule text changed.</p>
  <button type="button" class="st-search">${ICON.search}<span>Search a docket ID, organization, § section or words from an ask</span><kbd>⌘K</kbd></button>
  <div class="st-h">Rules with a full record</div>
  <div class="st-rules"></div>
  <p class="st-foot muted"></p>
</div>`;
ui.main.querySelector(".st-search").addEventListener("click", () => ui.openPalette());

ui.data.then((d) => {
  const rs = d.rules || [];
  ui.main.querySelector(".st-rules").innerHTML = rs.map((r) => `<a class="st-rule" href="/rules/${esc(r.key)}">
      <div class="st-r1"><span class="st-key">${esc(r.key)}</span><span class="st-title">${esc(r.title)}</span><span class="st-docket mono">${esc(r.docket)}</span></div>
      <div class="st-r2">${outcomeBar(r.verdicts || {})}</div>
      <div class="st-r3"><span><b class="num">${fmt(r.changed)}</b> of <b class="num">${fmt(r.asks)}</b> asks changed the rule text</span><span class="muted">Final rule ${date(r.final_on)}</span></div>
    </a>`).join("");
  const asks = rs.reduce((s, x) => s + x.asks, 0), ch = rs.reduce((s, x) => s + x.changed, 0);
  ui.main.querySelector(".st-foot").textContent = `${fmt(asks)} asks across ${rs.length} final rules. ${fmt(ch)} changed the rule text. Read from EPA's response-to-comments documents and the proposed and final rule text.`;
});
