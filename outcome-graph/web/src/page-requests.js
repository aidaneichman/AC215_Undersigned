// /requests: the rules you asked for, and where each one is (docs/wireframes/storefront.html, steps 10
// and 11). Each request moves through the pipeline's stages; its history says who moved it and when.
// Admins also see a link to the approval queue.
import { $, $$, boot, api, esc, ago, requestDialog, gate } from "./ui.js";
import { badge } from "./store.js";

const STAGES = [
  ["waiting", "Approved by the team", "Each request is checked before any collecting starts"],
  ["collect", "Comments from Regulations.gov", "About 1,000 records an hour"],
  ["split", "Letters split into passages", "Text and scanned attachments"],
  ["link", "Passages linked to sections", "Citations first, then the linker model"],
  ["ready", "Ready", "You get an update in the bell, and by email where it is set up"],
];
const ORDER = STAGES.map(([k]) => k);
const st = { w: null, rows: [], sel: new URLSearchParams(location.search).get("d") };

function tracker(q) {
  const at = ORDER.indexOf(q.state);
  const bad = q.state === "rejected" || q.state === "failed";
  return `<div class="sf-tracker">${STAGES.map(([k, label, note], i) => {
    // "waiting" is the first stage's own state: it is done once the request moves on, and "now" while it waits.
    const cls = bad ? (i === 0 ? "bad" : "") : i < at || q.state === "ready" ? "done" : i === at ? "now" : "";
    const mark = cls === "done" ? "✓" : cls === "bad" ? "×" : cls === "now" ? "" : i + 1;
    return `<div class="${cls}"><span class="dot">${mark}</span><span>${label}<small>${note}</small></span><span class="sf-muted" style="font-size:11.5px">${cls === "now" ? esc(q.label) : ""}</span></div>`;
  }).join("")}</div>`;
}

function detail(q) {
  if (!q) return `<div class="sf-state"><div class="t">No request yet</div><div>Find a rule on the rules page and press Request this rule, or request one by docket ID.</div><a class="sf-btn sm primary" href="/rules">Find a rule</a></div>`;
  const status = q.state === "ready" ? "ready" : q.state === "rejected" || q.state === "failed" ? q.state : "requested";
  return `<div class="sf-sec-h" style="margin-bottom:4px"><span class="sf-h2">${esc(q.title)}</span>${badge(status)}</div>
    <div class="sf-muted sf-mono" style="margin-bottom:10px">${esc(q.docket)}</div>
    ${q.state === "rejected" ? `<div class="sf-state err" style="margin-bottom:10px"><div class="t">The team didn't approve this request</div><div>See the note below. You can ask again from the rule's page.</div></div>` : ""}
    ${q.state === "failed" ? `<div class="sf-state err" style="margin-bottom:10px"><div class="t">This rule couldn't be built</div><div>The team has been told. The note below says which stage stopped.</div></div>` : ""}
    ${tracker(q)}
    <div class="sf-row" style="margin:12px 0 6px;justify-content:flex-start;gap:8px">${q.href ? `<a class="sf-btn sm ${q.state === "ready" ? "primary" : ""}" href="${esc(q.href)}">${q.state === "ready" ? "Open the rule" : "Rule summary"}</a>` : ""}
      <span class="sf-muted" style="font-size:12px">${q.requesters.length} ${q.requesters.length === 1 ? "person" : "people"} asked</span></div>
    <div class="sf-h2" style="font-size:13px;margin-top:10px">History</div>
    <ul class="sf-hist">${[...q.history].reverse().map((h) => `<li>${esc(LABELS[h.state] || h.state)}${h.note ? `: ${esc(h.note)}` : ""}<small>${esc(h.by || "")} · ${ago(h.at)}</small></li>`).join("")}</ul>`;
}

let LABELS = {};

function draw() {
  const q = st.rows.find((r) => r.docket === st.sel) || st.rows[0];
  $("#list").innerHTML = st.rows.map((r) => `<a class="sf-req ${r === q ? "on" : ""}" data-d="${esc(r.docket)}"><b>${esc(r.title)}</b>
      <span>${badge(r.state === "ready" ? "ready" : r.state === "rejected" || r.state === "failed" ? r.state : "requested")} <span class="sf-muted" style="font-size:12px">${esc(r.label)}</span></span>
      <small>Updated ${ago(r.updated_at || r.created_at)}</small></a>`).join("")
    || `<div class="sf-muted">You haven't requested a rule yet.</div>`;
  $$("#list .sf-req").forEach((a) => a.addEventListener("click", () => {
    st.sel = a.dataset.d;
    history.replaceState(null, "", `/requests?d=${encodeURIComponent(st.sel)}`);
    draw();
  }));
  $("#detail").innerHTML = detail(q);
}

async function load() {
  const d = await api("/api/requests");
  if (d._err) {
    $("#detail").innerHTML = `<div class="sf-state err"><div class="t">Your requests didn't load</div><div>${esc(d._err)}</div><button type="button" class="sf-btn sm" id="retry">Try again</button></div>`;
    $("#retry").addEventListener("click", load);
    return;
  }
  LABELS = d.labels;
  st.rows = d.requests.sort((a, b) => String(b.updated_at || "").localeCompare(String(a.updated_at || "")));
  draw();
}

st.w = await boot("requests");
document.title = "Requests · Undersigned";
const main = $("#main");
main.className = "sf-page";
if (!st.w.me) {
  gate(main, { title: "Your rule requests", lede: "Sign in to request rules that aren't built yet, and follow each one until it's ready.",
    rows: [["Request any rule", "From any agency, by search or docket ID."], ["Follow it", "See each stage: approval, comments, passages, linking."], ["Get told", "An update in the bell, and an email, when it's ready."]] });
} else {
  main.innerHTML = `<div class="sf-row"><h1 class="sf-h1">Your requests</h1><div class="sf-row" style="gap:8px">${st.w.admin ? `<a class="sf-btn sm" href="/admin">Approval queue</a>` : ""}<a class="sf-btn sm" href="/rules">Find a rule</a></div></div>
    <div class="sf-three sf-sec">
      <div style="display:flex;flex-direction:column;gap:8px" id="list"><div class="sf-skel" style="height:64px"></div><div class="sf-skel" style="height:64px"></div></div>
      <section class="sf-card sf-pad" id="detail"><div class="sf-skel" style="height:240px"></div></section>
      <aside style="display:flex;flex-direction:column;gap:12px">
        <form class="sf-card sf-pad" id="by-docket" style="display:flex;flex-direction:column;gap:8px"><div class="sf-h2">Request a rule by docket ID</div>
          <div class="sf-muted" style="font-size:12px">Any agency. If it isn't in the catalog, we look it up on the Federal Register first. Up to 3 open requests per account.</div>
          <input class="sf-input" name="docket" placeholder="e.g. EPA-HQ-OAR-2023-0234" aria-label="Docket ID"><button class="sf-btn primary">Continue</button></form>
        <div class="sf-card sf-pad"><div class="sf-h2" style="margin-bottom:6px">When it's ready</div>
          <div class="sf-dim" style="font-size:12.5px">You get an update in the bell at the top of every page, with a link to the rule. Where the server has email set up, the same update arrives by email. If a stage fails, the team is told.</div></div>
      </aside></div>`;
  $("#by-docket").addEventListener("submit", (e) => {
    e.preventDefault();
    const docket = new FormData(e.target).get("docket").trim().toUpperCase();
    if (!docket) return;
    requestDialog({ title: docket, docket }, st.w, () => { st.sel = docket; load(); });
  });
  await load();
}
