// The draft workspace, /rule/<docket>/draft: asks pinned to sections of a proposed rule, co-signers per ask,
// the prior record for the selected ask, and a joint letter export. State is shared on the server (src/draft_api.py).
// URL flags for walkthroughs: ?seed=demo | ?seed=empty (dev only), ?sel=<section>, ?export=1, ?invite=<token>.
import { mountChrome, api, esc, fmt, date, chip, toast, ICON, demo } from "./chrome.js";
import "./page-draft.css";

const keyIn = decodeURIComponent(location.pathname.split("/")[2] || "LCRI");
const qs = new URLSearchParams(location.search);
const ui = mountChrome({ active: "", crumbs: [{ label: "Draft" }] });

const S = { d: null, sel: null, rec: null, recFor: "", saving: 0, invites: {}, inviteInfo: null };
const PCT = (r) => (r.n ? `${r.pct}%` : "n/a");
const NOUN = { utility: "Utilities", trade: "Trade groups", state: "State agencies", local: "Local governments", advocacy: "Advocacy groups",
  industry: "Industry", academic: "Academics", labor: "Labor groups", federal: "Federal agencies", other: "Other organizations" };
const IC = {
  note: `<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M6 3h9l4 4v14H6z"/><path d="M9 12h7M9 16h5"/></svg>`,
  plus: `<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M12 5v14M5 12h14"/></svg>`,
  dot: `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><circle cx="12" cy="12" r="7.5"/></svg>`,
  dl: `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 4v11M7 10l5 5 5-5M5 20h14"/></svg>`,
  print: `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"><path d="M7 9V3h10v6M7 17H4v-7h16v7h-3"/><path d="M7 14h10v7H7z"/></svg>`,
};

// ------------------------------------------------------------------ avatars
const AV = ["#2c3e63", "#3b3160", "#22463c", "#4b3b24", "#4a2c3e", "#25414f", "#3f3f2a"];
const hue = (s) => [...String(s)].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7) % AV.length;
const av = (p, cls = "") => `<span class="av ${cls}" style="background:${AV[hue(p.id || p.name)]}" title="${esc(p.name)}${p.role === "author" ? " (author)" : ""}">${esc((p.name || "?").slice(0, 1).toUpperCase())}</span>`;

// ------------------------------------------------------------------ frame
ui.main.innerHTML = `<div class="dw">
  <header class="dw-head"></header>
  <div class="dw-body">
    <nav class="dw-out" aria-label="Proposed rule sections"></nav>
    <section class="dw-cards"></section>
    <aside class="dw-rec"></aside>
  </div>
  <footer class="dw-foot"></footer>
</div>
<div class="lt" hidden><div class="lt-back"></div><div class="lt-box" role="dialog" aria-label="Joint letter"></div></div>`;
const $ = (s) => ui.main.querySelector(s);
const head = $(".dw-head"), out = $(".dw-out"), cards = $(".dw-cards"), rec = $(".dw-rec"), foot = $(".dw-foot");

function dropParam(...names) {
  const u = new URL(location.href);
  names.forEach((n) => u.searchParams.delete(n));
  history.replaceState(null, "", u.pathname + (u.search || ""));
}

async function boot() {
  const seed = qs.get("seed");
  if (seed) {
    await api(`/api/draft/${encodeURIComponent(keyIn)}/demo?mode=${seed === "empty" ? "empty" : "full"}`, { method: "POST" }).catch(() => {});
    dropParam("seed");
  }
  try {
    S.d = await api(`/api/draft/${encodeURIComponent(keyIn)}`);
  } catch (e) {
    ui.main.innerHTML = `<div class="dw-none"><h1>No proposal outline for ${esc(keyIn)}</h1><p class="muted">We do not have this proposal split into sections yet. You can practice on a closed proposal instead.</p>
      <p><a class="b" href="/rule/LCRI/draft">Practice on the LCRI proposal</a></p></div>`;
    return;
  }
  const r = S.d.rule;
  ui.setRule({ key: r.key, docket: r.docket });
  ui.setCrumbs([{ label: r.key, href: `/rules/${r.key}` }, { label: "Draft" }]);
  document.title = `Draft against the ${r.key} proposal · Undersigned`;
  const want = qs.get("sel");
  S.sel = (want && S.d.asks.find((a) => a.sec === want)?.id) || S.d.asks[0]?.id || null;
  dropParam("sel");
  const tok = qs.get("invite");
  if (tok) S.inviteInfo = await api(`/api/draft/invite/${encodeURIComponent(tok)}`).then((x) => ({ ...x, token: tok })).catch((e) => ({ error: e.detail || "This invite link is not valid." }));
  if (S.inviteInfo && S.inviteInfo.ask) S.sel = S.inviteInfo.ask;
  renderAll();
  if (qs.get("export")) { dropParam("export"); openLetter(); }
  setInterval(poll, 4000);
}

function renderAll() {
  renderHead();
  renderOutline();
  renderCards();
  renderFoot();
  loadRecord();
}

// ------------------------------------------------------------------ header
function renderHead() {
  const r = S.d.rule;
  head.innerHTML = `<div class="dw-title"><h1>Draft against the ${esc(r.key)} proposal <span class="demo" title="Practice on a real proposal whose comment period has closed. The prior record includes how this rule ended.">practice</span></h1>
    <div class="dw-meta"><span>${esc(r.title)}</span><i>·</i><span class="mono">${esc(r.docket)}</span><i>·</i><span>Proposed ${date(r.proposed_on)}</span><i>·</i>
    <span>Comment period closed ${date(r.comments_close)}</span></div></div>`;
}

// ------------------------------------------------------------------ left: the proposed outline
function renderOutline() {
  const pinned = new Map(S.d.asks.map((a) => [a.sec, a]));
  const selSec = S.d.asks.find((a) => a.id === S.sel)?.sec;
  out.innerHTML = `<div class="col-h"><span>Proposed rule</span><em>${S.d.outline.length} sections</em></div>
    <p class="out-hint">Click a section to pin an ask to it. The number is asks on record for that section across the three rules.</p>
    <ol class="out-list">${S.d.outline.map((s) => {
      const a = pinned.get(s.num);
      return `<li><button type="button" class="sec ${a ? "pinned" : ""} ${selSec === s.num ? "on" : ""}" data-sec="${esc(s.num)}" title="${a ? "Open the ask on" : "Pin an ask to"} § ${esc(s.num)}">
        <span class="sec-n mono">§ ${esc(s.num)}</span><span class="sec-t">${esc(s.title)}</span>
        <span class="sec-r">${a ? `<span class="pin" title="Ask pinned">${ICON.check}</span>` : `<span class="num" title="Asks on record for this section">${s.prior ? fmt(s.prior) : ""}</span>`}</span></button></li>`;
    }).join("")}</ol>`;
}

out.addEventListener("click", async (ev) => {
  const b = ev.target.closest(".sec");
  if (!b) return;
  const existing = S.d.asks.find((a) => a.sec === b.dataset.sec);
  if (existing) return select(existing.id, true);
  if (!S.d.me) return toast("Pick a dev identity or sign in to draft.");
  try {
    const r = await api(`/api/draft/${S.d.rule.key}/asks`, { json: { sec: b.dataset.sec } });
    S.d = r; S.sel = r.id;
    renderAll();
    setTimeout(() => cards.querySelector(`.card[data-id="${r.id}"] textarea`)?.focus(), 0);
  } catch (e) { toast(e.detail || "Could not pin the ask."); }
});

function select(id, scroll = false) {
  if (S.sel === id) return;
  S.sel = id;
  cards.querySelectorAll(".card").forEach((c) => c.classList.toggle("on", c.dataset.id === id));
  renderOutline();
  loadRecord();
  if (scroll) cards.querySelector(`.card[data-id="${id}"]`)?.scrollIntoView({ block: "nearest", behavior: "smooth" });
}

// ------------------------------------------------------------------ center: draft asks
function inviteBanner() {
  const v = S.inviteInfo;
  if (!v) return "";
  if (v.error) return `<div class="banner warn">${esc(v.error)}</div>`;
  const a = S.d.asks.find((x) => x.id === v.ask);
  const signed = a && S.d.me && a.signers.some((s) => s.id === S.d.me.id);
  if (signed) return `<div class="banner ok">${ICON.check}<span>You co-signed the ask on <b>§ ${esc(v.sec)}</b>. ${esc(v.by)} sees your name on it.</span><button class="lnk x" data-act="banner-x" aria-label="Dismiss">${ICON.x}</button></div>`;
  if (!S.d.me) return `<div class="banner"><span><b>${esc(v.by)}</b> invited you to co-sign the ask on <b>§ ${esc(v.sec)}</b>. Sign in to co-sign.</span></div>`;
  return `<div class="banner"><span><b>${esc(v.by)}</b> invited you to co-sign the ask on <b>§ ${esc(v.sec)}</b>.</span><button class="b primary" data-act="join">Co-sign as ${esc(S.d.me.name)}</button></div>`;
}

function card(a) {
  const me = S.d.me;
  const author = a.signers[0];
  const isAuthor = me && author && author.id === me.id;
  const ev = a.evidence.map((e) => `<li>${e.url ? ICON.share : IC.note}<span class="ev-t">${e.url ? `<a href="${esc(e.url)}" target="_blank" rel="noopener">${esc(e.text)}</a>` : esc(e.text)}</span>
      <span class="ev-by">${esc(e.by)}</span><button class="icon" data-act="ev-del" data-eid="${esc(e.id)}" aria-label="Remove evidence">${ICON.x}</button></li>`).join("");
  const inv = S.invites[a.id];
  const names = a.signers.map((s) => esc(s.name)).join(", ");
  return `<article class="card ${a.id === S.sel ? "on" : ""}" data-id="${esc(a.id)}">
    <div class="card-h"><span class="mono sec-n">§ ${esc(a.sec)}</span><span class="card-st">${esc(a.title)}</span>${a.demo ? demo : ""}
      ${isAuthor ? `<button class="icon" data-act="del" aria-label="Remove this ask" title="Remove this ask">${ICON.x}</button>` : ""}</div>
    <textarea class="card-t" rows="2" placeholder="State the ask in one or two sentences: the paragraph and the change you want." ${me ? "" : "readonly"}>${esc(a.text)}</textarea>
    <div class="ev"><div class="ev-h">Evidence${a.evidence.length ? ` <em>${a.evidence.length}</em>` : ""}</div>
      ${ev ? `<ul class="ev-list">${ev}</ul>` : ""}
      ${me ? `<form class="ev-add" data-act="ev-add"><input class="inp" name="t" placeholder="Add a note, a figure, or paste a link" maxlength="600" autocomplete="off"><button class="b" type="submit">Add</button></form>` : ""}</div>
    <div class="card-f"><div class="signers"><span class="avs">${a.signers.map((s) => av(s)).join("")}</span><span class="sn">${names}</span></div>
      ${me ? `<button class="b" data-act="invite">${ICON.team}Invite co-signer</button>` : ""}</div>
    ${inv ? `<div class="inv"><input class="inp mono" readonly value="${esc(location.origin + inv.path)}"><button class="b" data-act="copy">Copy</button>
      ${S.d.dev ? `<span class="inv-hint">Dev: add <span class="mono">&amp;as=Livia</span> to join as someone else.</span>` : ""}</div>` : ""}
  </article>`;
}

function renderCards() {
  const asks = S.d.asks;
  const empty = `<div class="empty"><h2>No asks yet</h2><p>Pick a section of the proposed rule on the left. Each section gets one ask card. Write the ask, attach your evidence and invite co-signers.</p>
    <p class="muted">The right panel shows how asks on the same section fared in the record, and what to add before you send.</p></div>`;
  cards.innerHTML = `${inviteBanner()}<div class="col-h"><span>Draft asks</span><em>${asks.length ? `${asks.length} of ${S.d.outline.length} sections` : ""}</em></div>
    ${asks.length ? asks.map(card).join("") : empty}`;
  cards.querySelectorAll("textarea").forEach(autosize);
}

function autosize(t) { t.style.height = "auto"; t.style.height = t.scrollHeight + 2 + "px"; }

const saveT = {};
cards.addEventListener("input", (ev) => {
  const t = ev.target.closest("textarea.card-t");
  if (!t) return;
  autosize(t);
  const id = t.closest(".card").dataset.id;
  const a = S.d.asks.find((x) => x.id === id);
  if (a) a.text = t.value;
  clearTimeout(saveT[id]);
  S.saving++; S.edited = true; renderFoot();
  saveT[id] = setTimeout(async () => {
    try {
      const r = await api(`/api/draft/${S.d.rule.key}/asks/${id}`, { method: "PATCH", json: { text: t.value } });
      S.d.rev = r.rev;
    } catch (e) { toast(e.detail || "Could not save."); }
    S.saving = Math.max(0, S.saving - 1); renderFoot();
    if (id === S.sel) loadRecord(true);
  }, 700);
});

cards.addEventListener("focusin", (ev) => { const c = ev.target.closest(".card"); if (c) select(c.dataset.id); });
cards.addEventListener("click", async (ev) => {
  const c = ev.target.closest(".card");
  const btn = ev.target.closest("[data-act]");
  if (c && !btn) select(c.dataset.id);
  if (!btn) return;
  const act = btn.dataset.act, id = c?.dataset.id, base = `/api/draft/${S.d.rule.key}`;
  try {
    if (act === "join") {
      const r = await api(`${base}/join`, { json: { token: S.inviteInfo.token } });
      S.d = r; S.sel = r.id; dropParam("invite");
      renderAll();
      toast(`You co-signed § ${S.inviteInfo.sec}`);
    } else if (act === "banner-x") {
      S.inviteInfo = null; dropParam("invite"); renderCards();
    } else if (act === "del") {
      if (!confirm("Remove this ask and its co-signers?")) return;
      S.d = await api(`${base}/asks/${id}`, { method: "DELETE" });
      if (S.sel === id) S.sel = S.d.asks[0]?.id || null;
      renderAll();
    } else if (act === "ev-del") {
      S.d = await api(`${base}/asks/${id}/evidence/${btn.dataset.eid}`, { method: "DELETE" });
      renderCards(); renderFoot(); loadRecord(true);
    } else if (act === "invite") {
      S.invites[id] = await api(`${base}/asks/${id}/invite`, { method: "POST" });
      renderCards();
      copy(location.origin + S.invites[id].path);
    } else if (act === "copy") {
      copy(c.querySelector(".inv input").value);
    }
  } catch (e) { toast(e.detail || "That did not work."); }
});

cards.addEventListener("submit", async (ev) => {
  const f = ev.target.closest("form.ev-add");
  if (!f) return;
  ev.preventDefault();
  const t = f.t.value.trim();
  if (!t) return;
  const id = f.closest(".card").dataset.id;
  try {
    S.d = await api(`/api/draft/${S.d.rule.key}/asks/${id}/evidence`, { json: { text: t } });
    renderCards(); renderFoot(); loadRecord(true);
    cards.querySelector(`.card[data-id="${id}"] .ev-add input`)?.focus();
  } catch (e) { toast(e.detail || "Could not add it."); }
});

function copy(text) {
  (navigator.clipboard?.writeText(text) || Promise.reject()).then(() => toast("Invite link copied"), () => toast("Copy the link from the box"));
}

// ------------------------------------------------------------------ right: prior record and the coach
async function loadRecord(force = false) {
  const a = S.d.asks.find((x) => x.id === S.sel);
  if (!a) {
    S.rec = null; S.recFor = "";
    rec.innerHTML = `<div class="col-h"><span>Prior record</span></div><p class="rec-empty">Select an ask to see how asks on the same section fared, and what to add before you send.</p>`;
    return;
  }
  const sig = `${a.id}|${a.text}|${a.evidence.length}|${a.signers.length}`;
  if (!force && sig === S.recFor && S.rec) return;
  S.recFor = sig;
  if (!S.rec || S.rec.sec !== a.sec) rec.innerHTML = `<div class="col-h"><span>Prior record</span><em>§ ${esc(a.sec)}</em></div><p class="rec-empty">Loading</p>`;
  try {
    const r = await api(`/api/draft/${S.d.rule.key}/asks/${a.id}/record`);
    if (S.recFor !== sig) return;
    S.rec = r;
    renderRecord(a, r);
  } catch (e) { rec.innerHTML = `<p class="rec-empty">${esc(e.detail || "Could not load the record.")}</p>`; }
}

function bar(label, r, max) {
  return `<div class="cb"><span class="cb-l">${label}</span><span class="cb-t"><i style="width:${r.n ? Math.max(2, (100 * r.pct) / max) : 0}%"></i></span>
    <span class="cb-n num">${fmt(r.a)} of ${fmt(r.n)}</span><span class="cb-p num">${PCT(r)}</span></div>`;
}

function renderRecord(a, r) {
  const c = r.coach;
  const rules = c.rules.join(" and ");
  const max = Math.max(1, c.big.pct || 0, c.small.pct || 0, c.overall.big.pct || 0, c.overall.small.pct || 0);
  const scopeNote = c.scope === "section"
    ? `${fmt(c.pool)} asks on § ${esc(a.sec)} with backer records (${esc(rules)}). Adopted in full or in part.`
    : `Too few asks on § ${esc(a.sec)} have backer records, so these are all asks in ${esc(rules)}. Adopted in full or in part.`;
  let read;
  if (c.scope === "section" && c.lift) read = `Asks on this section did better with 3+ backers.`;
  else if (c.scope === "section") read = `On this section, more backers did not mean more adoption. Across ${esc(c.overall.rules.join(" and "))} it did: ${fmt(c.overall.big.a)} of ${fmt(c.overall.big.n)} (${PCT(c.overall.big)}) with 3+, ${fmt(c.overall.small.a)} of ${fmt(c.overall.small.n)} (${PCT(c.overall.small)}) with fewer.`;
  else read = c.lift ? `Across these rules, asks with 3+ backers did better.` : `Across these rules, backer count alone did not track adoption.`;
  const types = c.types.length ? `<div class="co-row"><span class="co-k">By lead backer</span><span class="co-v ty">${c.types.map((t) => `<span>${esc(NOUN[t.type] || t.type)} <b class="num">${t.a} of ${t.n}</b></span>`).join("")}</span></div>` : "";
  const non = c.non_answer.n ? `<div class="co-row"><span class="co-k">Non-answers</span><span class="co-v"><b class="num">${fmt(c.non_answer.k)} of ${fmt(c.non_answer.n)}</b> asks on § ${esc(a.sec)} got "Explained" or "Already in rule". Quote the proposed paragraph so EPA cannot answer that way.</span></div>` : "";
  const nums = c.num_lift ? `<div class="co-row"><span class="co-k">Figures</span><span class="co-v">Asks that state a number: <b class="num">${c.numbers.a} of ${c.numbers.n}</b> (${PCT(c.numbers)}), against ${c.plain.a} of ${c.plain.n} (${PCT(c.plain)}) without.</span></div>` : "";
  const todo = c.todo.map((t) => `<li class="${t.done ? "done" : ""}"><span class="td-i">${t.done ? ICON.check : IC.dot}</span><span><b>${{ backers: "Backers", specificity: "Specificity", data: "Data" }[t.what]}</b> ${esc(t.say)}</span></li>`).join("");
  const sims = r.similar.map((s) => `<a class="sim" href="/ask/${esc(s.id)}"><div class="sim-h">${chip(s.verdict)}<span class="mono muted">${esc(s.key)}${s.sec ? ` · § ${esc(s.sec)}` : ""}</span>
      <span class="sim-b num" title="Backers on record">${s.key === "LCRR" ? `<span class="muted">no backer data</span>` : `${s.backers} ${s.backers === 1 ? "backer" : "backers"}`}</span></div>
      <div class="sim-t">${esc(s.text)}</div>${s.top.length ? `<div class="sim-o muted">${esc(s.top[0])}</div>` : ""}</a>`).join("");
  rec.innerHTML = `<div class="col-h"><span>Prior record</span><em>§ ${esc(a.sec)}</em></div>
    <section class="coach">
      <div class="co-h">${ICON.coach}<span>Coach</span><em>from ${esc(rules)} outcomes</em></div>
      <div class="cbars">${bar("3+ backers", c.big, max)}${bar("Fewer", c.small, max)}</div>
      <p class="co-note">${scopeNote}</p>
      <p class="co-read">${read}</p>
      ${types}${non}${nums}
      <div class="co-h2">What to add</div>
      <ul class="todo">${todo}</ul>
      <p class="co-foot">The coach does not edit your wording.</p>
    </section>
    <div class="col-h sub"><span>Similar asks</span><em>${r.similar.length}</em></div>
    ${sims ? `<div class="sims">${sims}</div>` : `<p class="rec-empty">No asks on record for this section.</p>`}
    ${S.d.rule.key === "LCRI" ? `<p class="rec-foot">Practice mode: the LCRI rows are how this comment period ended. LCRR is the prior docket on the same sections.</p>` : ""}`;
}

// ------------------------------------------------------------------ footer
function renderFoot() {
  const n = S.d.asks.length;
  const filled = S.d.asks.filter((a) => a.text.trim()).length;
  const people = new Map(S.d.asks.flatMap((a) => a.signers.map((s) => [s.id, s])));
  foot.innerHTML = `<div class="ft-l"><span class="avs">${[...people.values()].slice(0, 8).map((p) => av(p, "sm")).join("")}</span>
    <span><b class="num">${n}</b> ${n === 1 ? "ask" : "asks"}<i>·</i><b class="num">${people.size}</b> ${people.size === 1 ? "signer" : "signers"}${n && filled < n ? `<i>·</i>${n - filled} without text` : ""}</span>
    <span class="saved">${S.saving ? "Saving" : S.edited ? "Saved" : ""}</span></div>
    <button class="b primary" data-act="export" ${n ? "" : "disabled"}>${IC.dl}Export joint letter</button>`;
}
foot.addEventListener("click", (ev) => { if (ev.target.closest('[data-act="export"]')) openLetter(); });

// ------------------------------------------------------------------ export: preview, download, print
const lt = ui.main.querySelector(".lt");
let letterData = null;

function mdToHtml(md) {
  const inline = (s) => esc(s).replace(/\*\*(.+?)\*\*/g, "<b>$1</b>");
  const lines = md.split("\n"), outH = [];
  let list = false;
  for (const l of lines) {
    if (l.startsWith("- ")) { if (!list) { outH.push("<ul>"); list = true; } outH.push(`<li>${inline(l.slice(2))}</li>`); continue; }
    if (list) { outH.push("</ul>"); list = false; }
    if (l.startsWith("# ")) outH.push(`<h1>${inline(l.slice(2))}</h1>`);
    else if (l.startsWith("## ")) outH.push(`<h2>${inline(l.slice(3))}</h2>`);
    else if (l.trim()) outH.push(`<p>${inline(l)}</p>`);
  }
  if (list) outH.push("</ul>");
  return outH.join("");
}

async function openLetter() {
  try { letterData = await api(`/api/draft/${S.d.rule.key}/letter`); } catch (e) { return toast(e.detail || "Could not build the letter."); }
  const box = lt.querySelector(".lt-box");
  box.innerHTML = `<div class="lt-top"><div><b>Joint letter</b><span class="muted">${letterData.asks} ${letterData.asks === 1 ? "request" : "requests"} · ${letterData.signers} signatories</span></div>
    <div class="lt-acts"><button class="b" data-fmt="md">${IC.dl}.md</button><button class="b" data-fmt="txt">${IC.dl}.txt</button><button class="b" data-act="print">${IC.print}Print</button>
    <button class="icon" data-act="close" aria-label="Close">${ICON.x}</button></div></div>
    <div class="lt-scroll"><article class="lt-paper">${mdToHtml(letterData.md)}</article></div>`;
  lt.hidden = false;
  document.body.classList.add("lt-open");
}
function closeLetter() { lt.hidden = true; document.body.classList.remove("lt-open"); }
lt.addEventListener("click", (ev) => {
  if (ev.target.classList.contains("lt-back") || ev.target.closest('[data-act="close"]')) return closeLetter();
  if (ev.target.closest('[data-act="print"]')) return window.print();
  const f = ev.target.closest("[data-fmt]")?.dataset.fmt;
  if (f && letterData) {
    const blob = new Blob([letterData[f]], { type: f === "md" ? "text/markdown" : "text/plain" });
    const a = Object.assign(document.createElement("a"), { href: URL.createObjectURL(blob), download: `${letterData.filename}.${f}` });
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }
});
document.addEventListener("keydown", (ev) => { if (ev.key === "Escape" && !lt.hidden) closeLetter(); });

// ------------------------------------------------------------------ multiplayer: poll for co-signers and edits
async function poll() {
  if (document.hidden || !S.d) return;
  let d;
  try { d = await api(`/api/draft/${S.d.rule.key}`); } catch { return; }
  if (d.rev === S.d.rev) return;
  const busy = cards.contains(document.activeElement) && /^(TEXTAREA|INPUT)$/.test(document.activeElement.tagName);
  if (busy || S.saving) return;  // never clobber what someone is typing; the next tick catches up
  const before = new Set(S.d.asks.flatMap((a) => a.signers.map((s) => `${a.id}:${s.id}`)));
  S.d = d;
  if (!d.asks.some((a) => a.id === S.sel)) S.sel = d.asks[0]?.id || null;
  const joined = d.asks.flatMap((a) => a.signers.filter((s) => !before.has(`${a.id}:${s.id}`) && s.id !== d.me?.id).map((s) => `${s.name} co-signed § ${a.sec}`));
  renderOutline(); renderCards(); renderFoot(); loadRecord();
  if (joined.length) toast(joined[0]);
}

boot();
