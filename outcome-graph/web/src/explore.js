// /rules (and the old /explore): find a rule (docs/wireframes/storefront.html, steps 2, 3 and 9).
// The catalog is searched and sorted on the server; ready rules open at once. The best match is featured,
// the rest sit on a shelf, and rules found only on the Federal Register follow with a Request button.
// Nothing found shows what to try and a request by docket ID.
import { $, $$, boot, api, esc, fmt, day, pipeline, requestDialog, takePendingRequest, slotsNote, slotsFull, requestButtonLabel, modal, STAGE } from "./ui.js";
import { onMe } from "./auth.js";
import { vbar, ringPreview, badge, skeletonTiles } from "./store.js";

const URLQ = new URLSearchParams(location.search);
const st = { rows: [], fr: [], frSeq: 0, seq: 0, q: URLQ.get("q") || "", sort: URLQ.get("sort") === "date" ? "date" : "relevance",
  status: URLQ.get("status") || "all", stage: "", w: null, timer: null };
const PIPE = ["waiting", "collect", "split", "link", "ready"];
const LABEL = { waiting: "Waiting for approval", collect: "Collecting comments", split: "Splitting into passages", link: "Linking passages to sections", ready: "Ready", rejected: "Rejected", failed: "Couldn't build" };
// A Federal Register result's status, mapped to the catalog's stages.
const FR_STAGE = { awaiting_rtc: "final", open_for_comment: "open", proposed: "closed" };

const when = (r) => (r.status === "ready" ? `Final ${esc(r.final)}` : r.stage === "final" ? `Final ${day(r.final_on)}`
  : r.stage === "open" ? `Comments close ${day(r.comments_close)}` : `Proposed ${day(r.proposed_on)}`);
const afterRequest = (docket) => () => { location.href = `/requests?d=${encodeURIComponent(docket)}`; };
function best(r) {
  return `<div class="sf-best"><a class="art" data-ring="${esc(r.key)}" aria-label="Open the outcome map for ${esc(r.title)}"></a>
    <div>${badge("ready")}<h2><a href="${esc(r.href)}" style="color:inherit;text-decoration:none">${esc(r.title)}</a></h2>
      <div class="sf-muted">${esc(r.agency)} · ${esc(r.proposed ? `Proposed ${r.proposed} · ` : "")}${when(r)} · <span class="sf-mono">${esc(r.docket)}</span></div>
      <div style="margin:10px 0 6px">${vbar(r.verdicts)}</div>
      <div class="sf-dim"><b style="color:var(--sf-ink)">${fmt(r.asks)}</b> asks · <b style="color:var(--sf-em)">${fmt(r.changed)}</b> changed the rule text${r.comments ? ` · ${fmt(r.comments)} comment excerpts` : ""}</div></div>
    <div class="acts"><a class="sf-btn primary" href="${esc(r.href)}">Open rule</a><a class="sf-btn" href="/rule/${esc(r.key)}">Open the Oversight map</a></div></div>`;
}

function tile(r) {
  let body = "", acts = "";
  if (r.status === "ready") {
    body = `${vbar(r.verdicts)}<span class="f"><b>${fmt(r.asks)}</b> asks · <b style="color:var(--sf-em)">${fmt(r.changed)}</b> changed the rule text</span>`;
    acts = `<a class="sf-btn sm" href="${esc(r.href)}">Open rule</a>`;
  } else if (r.status === "requested") {
    body = `${pipeline(r.request.state, PIPE, LABEL)}<span class="f">${esc(r.request.label)} · ${r.request.n} ${r.request.n === 1 ? "person" : "people"} asked</span>`;
    acts = r.request.mine ? `<a class="sf-btn sm" href="/requests?d=${encodeURIComponent(r.docket)}">You asked · track it</a>`
      : `<button type="button" class="sf-btn sm" data-req="${esc(r.docket)}">${requestButtonLabel(st.w, "Add my request")}</button>`;
  } else {
    body = `<p class="abs">${esc(r.abstract || "No abstract in the Federal Register entry.")}</p><span class="f">${r.stage === "open" && r.days_left != null ? `<b>${r.days_left}</b> days left to comment` : esc(STAGE[r.stage] || "")}</span>`;
    acts = `<button type="button" class="sf-btn sm" data-req="${esc(r.docket)}">${requestButtonLabel(st.w, "Request this rule")}</button><a class="sf-btn sm ghost" href="${esc(r.href)}">Summary</a>`;
  }
  return `<div class="sf-tile ${esc(r.status)}"><span class="m">${badge(r.status)}<span>${esc(r.agency)} · ${when(r)}</span></span>
    <h3><a href="${esc(r.href)}">${esc(r.title)}</a></h3><span class="sf-mono sf-muted">${esc(r.docket)}</span>${body}<div class="acts">${acts}</div></div>`;
}

function frTile(r) {
  const n = r.comments ? `<b>${fmt(r.comments)}</b> comments on Regulations.gov` : "Found on the Federal Register";  // a final rule's own document reports 0
  return `<div class="sf-tile fr"><span class="m">${badge("fr")}<span>${esc(r.agency || "")} · ${when({ ...r, stage: FR_STAGE[r.status] })}</span></span>
    <h3>${esc(r.title)}</h3><span class="sf-mono sf-muted">${esc(r.docket)}</span><p class="abs">${esc(r.abstract || "No abstract in the Federal Register entry.")}</p>
    <span class="f">${n}</span>
    <div class="acts"><button type="button" class="sf-btn sm" data-fr="${esc(r.docket)}">${requestButtonLabel(st.w, "Request this rule")}</button>${r.fr_url ? `<a class="sf-btn sm ghost" href="${esc(r.fr_url)}" target="_blank" rel="noopener">Federal Register ↗</a>` : ""}</div></div>`;
}

function emptyState() {
  return `<div class="sf-state"><div class="t">No rule matches “${esc(st.q)}”</div>
    <div>We searched our catalog${st.q ? ", the Federal Register" : ""} and found nothing${st.status !== "all" || st.stage ? " with these filters" : ""}.</div>
    <ul><li>Try fewer words, or the agency's name.</li>${st.status !== "all" || st.stage ? "<li>Clear the filters.</li>" : ""}<li>If you know the docket ID, request the rule directly.</li></ul>
    <form class="sf-row" style="justify-content:flex-start;gap:8px" id="by-docket"><input class="sf-input" name="docket" placeholder="Docket ID, e.g. EPA-HQ-OW-2022-0801" style="width:300px" aria-label="Docket ID">
      <button class="sf-btn primary">${requestButtonLabel(st.w, "Find and request")}</button></form></div>`;
}

function syncUrl() {
  const u = new URL(location.href);
  for (const [k, v, d] of [["q", st.q, ""], ["sort", st.sort, "relevance"], ["status", st.status, "all"]]) v && v !== d ? u.searchParams.set(k, v) : u.searchParams.delete(k);
  history.replaceState(null, "", u.pathname + (u.searchParams.toString() ? `?${u.searchParams}` : ""));
  document.title = st.q ? `“${st.q}” · Rules · Undersigned` : "Rules · Undersigned";
  const nav = document.querySelector(".sf-search input");
  if (nav && document.activeElement !== nav) nav.value = st.q;
}

function wireRequests(root) {
  $$("[data-req]", root).forEach((b) => b.addEventListener("click", () => {
    const r = st.rows.find((x) => x.docket === b.dataset.req);
    requestDialog(r, st.w, afterRequest(r.docket));
  }));
  $$("[data-fr]", root).forEach((b) => b.addEventListener("click", () => {
    const r = st.fr.find((x) => x.docket === b.dataset.fr);
    requestDialog(r, st.w, afterRequest(r.docket));
  }));
}

function draw() {
  const rows = st.rows.filter((r) => (st.status === "all" || r.status === st.status) && (!st.stage || r.stage === st.stage));
  $$("#pills button").forEach((b) => b.classList.toggle("on", b.dataset.s === st.status));
  $$("#sort button").forEach((b) => b.classList.toggle("on", b.dataset.sort === st.sort));
  $("#title").innerHTML = st.q ? `Results for “${esc(st.q)}” <span class="sf-muted" style="font-size:14px;font-weight:500">${rows.length} in the catalog</span>` : "All rules";
  const top = st.q && st.sort === "relevance" && rows[0]?.status === "ready" ? rows[0] : null;
  $("#best").innerHTML = top ? `<div class="sf-sec-h" style="margin:0 0 8px"><span class="sf-muted" style="font:600 11px Inter;letter-spacing:.07em;text-transform:uppercase">Best match</span></div>${best(top)}` : "";
  $$("#best [data-ring]").forEach((a) => ringPreview(a, a.dataset.ring, { labels: 0 }));
  const rest = top ? rows.slice(1) : rows;
  $("#more-h").textContent = top ? "More results" : st.q ? "In the catalog" : "The catalog";
  $("#more").innerHTML = rest.map(tile).join("");
  $("#more-sec").hidden = !rest.length;
  $("#empty").innerHTML = !rows.length && (!st.q || st.fr.length === 0) && st.frDone ? emptyState() : "";
  $("#by-docket")?.addEventListener("submit", (e) => {
    e.preventDefault();
    const docket = new FormData(e.target).get("docket").trim().toUpperCase();
    if (!docket) return;
    requestDialog({ title: docket, docket }, st.w, afterRequest(docket));
  });
  wireRequests($("#more"));
}

async function loadFr() {
  const seq = ++st.frSeq;  // a slower, older search must not overwrite a newer one
  st.fr = []; st.frDone = false;
  if (!st.q) { $("#fr-sec").hidden = true; st.frDone = true; draw(); return; }
  $("#fr-sec").hidden = false;
  $("#fr").innerHTML = skeletonTiles(3);
  $("#fr-note").innerHTML = `<span class="sf-spin"></span> Searching the Federal Register…`;
  const d = await api(`/api/catalog/federal-register?q=${encodeURIComponent(st.q)}&sort=${st.sort}`);
  if (seq !== st.frSeq) return;
  st.frDone = true;
  $("#src-fr")?.classList.add("done");
  if (d._err) {
    $("#fr-note").textContent = "";
    $("#fr").innerHTML = `<div class="sf-state err" style="grid-column:1/-1"><div class="t">The Federal Register search didn't answer</div><div>${esc(d._err)} Rules already in the catalog are listed above.</div>
      <button type="button" class="sf-btn sm" id="fr-retry">Try again</button></div>`;
    $("#fr-retry").addEventListener("click", loadFr);
    draw();  // the catalog's own empty state still applies
    return;
  }
  st.fr = d.rules;
  $("#fr-note").textContent = `${d.rules.length} rule${d.rules.length === 1 ? "" : "s"} from any agency, not built yet. Request one and we'll build its record.`;
  $("#fr").innerHTML = d.rules.map(frTile).join("");
  $("#fr-sec").hidden = !d.rules.length;
  wireRequests($("#fr"));
  draw();
}

async function load() {
  const seq = ++st.seq;
  syncUrl();
  $("#loading").hidden = false;
  const d = await api(`/api/catalog?q=${encodeURIComponent(st.q)}&sort=${st.sort}`);
  if (seq !== st.seq) return;
  $("#loading").hidden = true;
  if (d._err) {
    $("#empty").innerHTML = `<div class="sf-state err"><div class="t">The catalog didn't load</div><div>${esc(d._err)}</div><button type="button" class="sf-btn sm" id="retry">Try again</button></div>`;
    $("#retry").addEventListener("click", load);
    return;
  }
  st.rows = d.rules;
  const c = d.counts;
  $("#pills").innerHTML = [["all", "All", c.ready + c.summary + c.requested], ["ready", "Ready", c.ready], ["requested", "Being built", c.requested], ["summary", "Not built yet", c.summary]]
    .map(([k, l, n]) => `<button type="button" data-s="${k}">${l} <span class="sf-muted">${n}</span></button>`).join("");
  $$("#pills button").forEach((b) => b.addEventListener("click", () => { st.status = b.dataset.s; syncUrl(); draw(); }));
  $("#scope").textContent = `${d.scope}. Source: ${d.source}.`;
  draw();
  loadFr();
}

st.w = await boot("explore");
const main = $("#main");
main.className = "sf-page";
main.innerHTML = `
  <div class="sf-row"><h1 class="sf-h1" id="title">All rules</h1><span class="sf-ask"><button type="button" class="sf-btn sm" id="req-any">${requestButtonLabel(st.w, "Request a rule by docket ID")}</button><span id="req-left">${slotsNote(st.w)}</span></span></div>
  <div class="sf-row" style="margin-top:12px">
    <input class="sf-input" id="q" value="${esc(st.q)}" placeholder="Search by rule name, docket ID or topic" style="flex:1;max-width:520px;height:40px" autocomplete="off" spellcheck="false" aria-label="Search rules">
    <div class="sf-row" style="gap:8px"><div class="sf-seg" id="pills"></div>
      <select class="sf-input" id="stage" aria-label="Stage" style="height:30px"><option value="">Any stage</option><option value="open">Open for comment</option><option value="closed">Comment period closed</option><option value="final">Final rule published</option></select>
      <div class="sf-seg" id="sort"><button type="button" data-sort="relevance">Relevance</button><button type="button" data-sort="date">Newest</button></div></div></div>
  <div id="loading" class="sf-sec"><div class="sf-sources"><span class="done">Our catalog</span><span id="src-fr">Federal Register</span></div>
    <div class="sf-best" style="margin-top:12px"><div class="sf-skel" style="height:140px;width:140px;border-radius:50%;margin:auto"></div><div style="display:flex;flex-direction:column;gap:10px"><div class="sf-skel" style="height:12px;width:30%"></div><div class="sf-skel" style="height:22px;width:70%"></div><div class="sf-skel" style="height:6px;width:90%"></div></div><div class="sf-skel" style="height:80px"></div></div>
    <div class="sf-shelf" style="margin-top:14px">${skeletonTiles(3)}</div></div>
  <div class="sf-sec" id="best"></div>
  <div id="empty" class="sf-sec"></div>
  <section class="sf-sec" id="more-sec"><div class="sf-sec-h"><span class="sf-h2" id="more-h">The catalog</span></div><div class="sf-shelf" id="more"></div></section>
  <section class="sf-sec" id="fr-sec" hidden><div class="sf-sec-h"><span class="sf-h2">From the Federal Register</span><span class="sf-muted" id="fr-note"></span></div><div class="sf-shelf" id="fr"></div></section>
  <p class="sf-muted sf-sec" style="font-size:12px"><span id="scope"></span> Ready means the outcome record is built: every ask, the agency's verdict, and who argued each side. Being built means someone requested it and the pipeline is running.</p>`;
$("#q").addEventListener("input", (e) => {
  st.q = e.target.value.trim();
  clearTimeout(st.timer);
  st.timer = setTimeout(load, 250);  // search on the server once typing pauses
});
$("#stage").addEventListener("change", (e) => { st.stage = e.target.value; draw(); });
$$("#sort button").forEach((b) => b.addEventListener("click", () => { st.sort = b.dataset.sort; load(); }));
function openAny() {
  const m = modal(`<h3>Request a rule by docket ID</h3><p>Any agency's rule. If it isn't in the catalog yet, we look it up on the Federal Register first.</p>
    <label class="fld">Docket ID<input class="inp" id="dk" placeholder="e.g. EPA-HQ-OW-2022-0801"></label>
    <div class="row-btns"><button type="button" class="btn" data-close>Cancel</button><button type="button" class="btn primary" id="dk-go">Continue</button></div>`);
  $("#dk", m.el).focus();
  $("#dk-go", m.el).addEventListener("click", () => {
    const docket = $("#dk", m.el).value.trim().toUpperCase();
    if (!docket) return;
    m.close();
    requestDialog({ title: docket, docket }, st.w, afterRequest(docket));
  });
}
function resumeRequest() {
  const pending = takePendingRequest(st.w);
  if (!pending) return;
  if (!pending.docket) { openAny(); return; }
  const r = st.rows.find((x) => x.docket === pending.docket) || st.fr.find((x) => x.docket === pending.docket)
    || { title: pending.docket, docket: pending.docket };
  requestDialog(r, st.w, afterRequest(pending.docket));
}
$("#req-any").addEventListener("click", () => {
  if (!st.w?.me) { requestDialog({ title: "", docket: "" }, st.w); return; }
  if (slotsFull(st.w)) return;
  openAny();
});
await load();
resumeRequest();
// Someone signed in or out after the page was drawn: redraw everything that depends on who it is.
onMe(async () => {
  const fresh = await api("/api/platform/me");
  if (fresh._err) return;
  st.w = fresh;
  $("#req-any").textContent = requestButtonLabel(st.w, "Request a rule by docket ID");
  $("#req-left").innerHTML = slotsNote(st.w);
  draw();
  // draw() leaves the Federal Register tiles alone, so redraw them for their button labels.
  if (st.fr.length) {
    $("#fr").innerHTML = st.fr.map(frTile).join("");
    wireRequests($("#fr"));
  }
  resumeRequest();
});
