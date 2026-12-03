// Explore: the rules catalog. Ready rules open at once. Every other rule is listed from the Federal
// Register with its abstract, and can be requested.
import { $, $$, boot, api, esc, fmt, demo, day, statusBadge, ruleWhen, pipeline, requestDialog, STAGE, toast } from "./ui.js";

const st = { rows: [], fr: [], frSeq: 0, q: "", sort: "relevance", status: new URLSearchParams(location.search).get("status") || "all", stage: "", meta: null, w: null, timer: null };
const PIPE = ["waiting", "collect", "split", "link", "ready"];
const LABEL = { waiting: "Waiting for approval", collect: "Collecting comments", split: "Splitting into passages", link: "Linking passages to sections", ready: "Ready", rejected: "Rejected", failed: "Couldn't build" };
const TABS = [["sections", "Sections"], ["campaigns", "Campaigns"], ["outcomes", "Outcomes"], ["changes", "Changes"]];

function card(r) {
  const open = `<a class="btn primary grow" href="${esc(r.href)}">Open rule</a>`;
  let facts = "", acts = "";
  if (r.status === "ready") {
    facts = `<span><b>${fmt(r.asks)}</b> asks traced</span><span><b>${fmt(r.changed)}</b> changed the rule</span>`;
    acts = open;
  } else if (r.status === "requested") {
    facts = `<span><b>${r.request.n}</b> ${r.request.n === 1 ? "person" : "people"} asked${demo(r.request.demo)}</span><span>${esc(r.request.label)}</span>`;
    acts = `<a class="btn grow" href="${esc(r.href)}">Open summary</a>${r.request.mine ? `<span class="btn" style="cursor:default">You asked</span>` : `<button type="button" class="btn" data-req="${esc(r.docket)}">Add my request</button>`}`;
  } else {
    facts = `<span>${r.stage === "open" ? `<b>${r.days_left}</b> days left to comment` : esc(STAGE[r.stage])}</span>`;
    acts = `<button type="button" class="btn grow" data-req="${esc(r.docket)}">Request this rule</button><a class="btn" href="${esc(r.href)}">Summary</a>`;
  }
  return `<article class="rc ${r.status}">
    <div class="rc-top">${statusBadge(r.status)}<span>${esc(r.agency)} · ${ruleWhen(r)}${demo(r.demo_close)}</span></div>
    <h3><a href="${esc(r.href)}">${esc(r.title)}</a></h3><div class="mono">${esc(r.docket)}</div>
    <p class="abs">${esc(r.abstract || "No abstract in the Federal Register entry.")}</p>
    <div class="facts">${facts}</div>
    ${r.status === "requested" ? pipeline(r.request.state, PIPE, LABEL) : `<div class="has">${TABS.map(([k, l]) => `<span class="${r.has[k] ? "" : "no"}" title="${r.has[k] ? "Built" : "Not built yet"}">${l}</span>`).join("")}</div>`}
    <div class="acts">${acts}</div></article>`;
}

// A Federal Register result that is not in the catalog yet. Its status comes from the Federal Register
// (awaiting_rtc, open_for_comment, proposed); it becomes a catalog row once someone requests it.
const FR_STAGE = { awaiting_rtc: "final", open_for_comment: "open", proposed: "closed" };

function frCard(r) {
  const when = ruleWhen({ ...r, stage: FR_STAGE[r.status] });
  // A search only sees the documents it matched; a final rule's own document reports 0 comments
  // (they attach to the proposal), so show the count only when there is one.
  const n = r.comments ? `<span><b>${fmt(r.comments)}</b> comments on Regulations.gov</span>` : "";
  const link = r.fr_url ? `<a class="btn" href="${esc(r.fr_url)}" target="_blank" rel="noopener">Federal Register</a>` : "";
  return `<article class="rc">
    <div class="rc-top"><span class="badge">Not in the catalog</span><span>${esc(r.agency || "")} · ${when}</span></div>
    <h3>${esc(r.title)}</h3><div class="mono">${esc(r.docket)}</div>
    <p class="abs">${esc(r.abstract || "No abstract in the Federal Register entry.")}</p>
    <div class="facts"><span>${esc(STAGE[FR_STAGE[r.status]] || "")}</span>${n}</div>
    <div class="acts"><button type="button" class="btn grow" data-fr="${esc(r.docket)}">Request this rule</button>${link}</div></article>`;
}

async function loadFr() {
  const seq = ++st.frSeq;  // a slower, older search must not overwrite a newer one
  if (!st.q) { $("#fr").innerHTML = ""; return; }
  $("#fr").innerHTML = `<div class="cat-meta"><span>Searching the Federal Register…</span></div>`;
  const d = await api(`/api/catalog/federal-register?q=${encodeURIComponent(st.q)}&sort=${st.sort}`);
  if (seq !== st.frSeq) return;
  if (d._err) { $("#fr").innerHTML = `<div class="none">${esc(d._err)}</div>`; return; }
  st.fr = d.rules;
  const n = d.rules.length;
  $("#fr").innerHTML = `<div class="cat-meta" style="margin-top:24px"><span><b>From the Federal Register</b>: ${n} rule${n === 1 ? "" : "s"} not in the catalog yet, from any agency</span></div>
    <div class="cat">${d.rules.map(frCard).join("") || `<div class="none">No other rule on the Federal Register matches.</div>`}</div>`;
  $$("[data-fr]").forEach((b) => b.addEventListener("click", () => requestDialog(st.fr.find((r) => r.docket === b.dataset.fr), st.w, load)));
}

function draw() {
  // The server has already searched and sorted (q, sort); status and stage filter here.
  const rows = st.rows.filter((r) => (st.status === "all" || r.status === st.status) && (!st.stage || r.stage === st.stage));
  $$(".pills button").forEach((b) => b.classList.toggle("on", b.dataset.s === st.status));
  $("#count").textContent = `${rows.length} rule${rows.length === 1 ? "" : "s"}`;
  $("#cat").innerHTML = rows.map(card).join("") || `<div class="none">No rule matches. Clear the search, or pick another filter.</div>`;
  $$("[data-req]").forEach((b) => b.addEventListener("click", () => requestDialog(st.rows.find((r) => r.docket === b.dataset.req), st.w, load)));
}

async function load() {
  const d = await api(`/api/catalog?q=${encodeURIComponent(st.q)}&sort=${st.sort}`);
  if (d._err) { $("#main").innerHTML = `<div class="none">${esc(d._err)}</div>`; return; }
  st.rows = d.rules; st.meta = d;
  const c = d.counts;
  const all = c.ready + c.summary + c.requested;  // counts are over the whole catalog, not just the search
  if (!$("#cat")) {
    $("#main").innerHTML = `
      <div class="up-head"><div><div class="eyebrow">Explore</div><h1>Find a rule</h1>
        <p>Ready rules open straight away. Every other rule is listed from the Federal Register with its abstract, and you can request it.</p></div>
        <div class="up-actions"><a class="btn" href="/methods">How rules are built</a><button type="button" class="btn primary" id="req-any">Request a rule</button></div></div>
      <div class="cat-bar"><input class="inp" id="q" placeholder="Search by rule name, docket ID or topic" autocomplete="off" spellcheck="false">
        <div class="pills"><button type="button" data-s="all">All <span>${all}</span></button><button type="button" data-s="ready">Ready <span>${c.ready}</span></button><button type="button" data-s="summary">Summary only <span>${c.summary}</span></button><button type="button" data-s="requested">Requested <span>${c.requested}</span></button></div>
        <select class="sel" id="stage" aria-label="Stage"><option value="">Any stage</option><option value="open">Open for comment</option><option value="closed">Comment period closed</option><option value="final">Final rule published</option></select>
        <select class="sel" id="sort" aria-label="Sort"><option value="relevance">Most relevant</option><option value="date">Newest first</option></select></div>
      <div class="cat-meta"><span id="count"></span><span>${esc(d.scope)}. Source: ${esc(d.source)}.</span></div>
      <div class="cat" id="cat"></div>
      <div id="fr"></div>
      <p class="note" style="margin-top:16px">Ready means the outcome record is built: every ask, the agency's verdict, and who argued each side. Summary only means the Federal Register entry and nothing else. Requested rules are in the pipeline: collect, split, link.</p>`;
    $("#q").addEventListener("input", (e) => {
      st.q = e.target.value.trim();
      clearTimeout(st.timer);
      st.timer = setTimeout(load, 250);  // search on the server once typing pauses
    });
    $("#sort").addEventListener("change", (e) => { st.sort = e.target.value; load(); });
    $("#stage").addEventListener("change", (e) => { st.stage = e.target.value; draw(); });
    $$(".pills button").forEach((b) => b.addEventListener("click", () => { st.status = b.dataset.s; draw(); }));
    $("#req-any").addEventListener("click", () => {
      const open = st.rows.filter((r) => r.status === "summary");
      if (!st.w.me) return toast("Sign in to request a rule.");
      if (!open.length) return toast("Every listed rule is ready or already requested.");
      st.status = "summary"; draw(); $("#cat").scrollIntoView({ behavior: "smooth", block: "start" });
      toast("Pick a rule below and press Request this rule.", true);
    });
  } else {
    $$(".pills button").forEach((b) => { b.querySelector("span").textContent = b.dataset.s === "all" ? all : c[b.dataset.s]; });
  }
  draw();
  loadFr();
}

st.w = await boot("explore");
document.title = "Explore rules · Undersigned";
await load();
