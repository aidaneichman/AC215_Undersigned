// Shared by the platform pages: boot, API calls that carry the identity, and small render helpers.
import "./pages.css";
import "./account.css";
import "./platform.css";
import { initAuth, accountWidget, signIn, toast } from "./auth.js";
import { esc, fmt, pct, siteHeader, initShared, whoami, VERDICT, OUTCOME } from "./shared.js";
import { teamFetch, devUser } from "./team-client.js";

export { esc, fmt, pct, toast, VERDICT, OUTCOME, whoami };
export const $ = (s, el = document) => el.querySelector(s);
export const $$ = (s, el = document) => [...el.querySelectorAll(s)];
export const DEV = import.meta.env.DEV;

/** Header, sign-in, shared keys. Resolves with whoami(): { me, admin, team, claim, dev }. */
export async function boot(page, active = page) {
  siteHeader($("#top"), { active });
  try { await initAuth(); accountWidget($("#account")); } catch { /* dev identities work without sign-in */ }
  initShared(page);
  return whoami();
}

/** JSON in, JSON out, with the dev identity or the sign-in token. Errors come back as { _err, _status }. */
export async function api(url, { method, json } = {}) {
  let r;
  try { r = await teamFetch(url, json === undefined ? { method: method || "GET" } : { method: method || "POST", json }); }
  catch { return { _err: "Can't reach the server.", _status: 0 }; }
  if (!r.ok) {
    let msg = "";
    try { msg = (await r.json()).detail || ""; } catch { /* no body */ }
    return { _err: typeof msg === "string" && msg ? msg : msg?.message || "That didn't work. Try again.", _status: r.status, _detail: msg };
  }
  return r.json();
}

export const demo = (on) => (on ? ` <span class="demo-tag" title="Seeded for the demo. Not real activity.">demo</span>` : "");
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
/** "2026-12-06" -> "Dec 6, 2026". Anything else passes through. */
export function day(iso) {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso || "");
  return m ? `${MONTHS[+m[2] - 1]} ${+m[3]}, ${m[1]}` : iso || "";
}
export function ago(iso) {
  const d = (Date.now() - new Date(iso)) / 1000;
  if (!isFinite(d)) return "";
  return d < 3600 ? `${Math.max(1, Math.round(d / 60))} min ago` : d < 86400 ? `${Math.round(d / 3600)} h ago` : `${Math.round(d / 86400)} d ago`;
}
export const av = (name) => `<span class="av">${esc((name || "?")[0].toUpperCase())}</span>`;
export const who = (name) => (name ? `<span class="who-cell">${av(name)}${esc(name)}</span>` : `<span class="dim">Unassigned</span>`);

export const STATUS = { ready: ["Ready", "ok"], summary: ["Summary only", ""], requested: ["Requested", "warn"] };
export const STAGE = { open: "Open for comment", closed: "Comment period closed", final: "Final rule published" };
export const statusBadge = (s) => `<span class="badge ${STATUS[s]?.[1] || ""}">${STATUS[s]?.[0] || esc(s)}</span>`;

/** One line of dates for a catalog row. */
export function ruleWhen(r) {
  if (r.status === "ready") return `Final ${esc(r.final)}`;
  if (r.stage === "final") return `Final ${day(r.final_on)}`;
  if (r.stage === "open") return `Closes ${day(r.comments_close)}`;
  return `Proposed ${day(r.proposed_on)}`;
}

export function pipeline(state, order, labels) {
  if (state === "rejected") return `<div class="pipe-line"><span class="rej">Rejected</span></div>`;
  if (state === "failed") return `<div class="pipe-line"><span class="rej">Couldn't build</span></div>`;
  const at = order.indexOf(state);
  const short = { waiting: "asked", collect: "collect", split: "split", link: "link", ready: "ready" };
  return `<div class="pipe-line" title="${esc(labels[state])}">${order.map((s, i) => `${i ? "<i></i>" : ""}<span class="${i < at ? "done" : i === at ? (s === "ready" ? "ready" : "now") : ""}">${short[s]}</span>`).join("")}</div>`;
}

export function verdictBar(v) {
  const order = ["adopted", "partly_adopted", "already_required", "clarified", "declined"];
  return `<div class="vbar">${order.map((k) => (v?.[k] ? `<div style="flex:${v[k]};background:${VERDICT[k].c}" title="${VERDICT[k].l}: ${v[k]}"></div>` : "")).join("")}</div>
    <div class="vkey">${order.map((k) => `<span><i class="dot" style="--c:${VERDICT[k].c}"></i>${VERDICT[k].l} <b>${fmt(v?.[k] || 0)}</b></span>`).join("")}</div>`;
}
export function outcomeBar(o) {
  const order = ["won", "partly", "lost", "no_change"];
  return `<div class="vbar">${order.map((k) => (o?.[k] ? `<div style="flex:${o[k]};background:${OUTCOME[k][1]}" title="${OUTCOME[k][0]}: ${o[k]}"></div>` : "")).join("")}</div>`;
}

/** What a signed-out visitor sees on a page that is about their own work. */
export function gate(main, { title, lede, rows }) {
  main.innerHTML = `<section class="panel gate"><div class="eyebrow">Undersigned</div><h1>${esc(title)}</h1><p>${esc(lede)}</p>
    <table class="tbl"><tbody>${rows.map(([a, b]) => `<tr><td class="nowrap"><b>${esc(a)}</b></td><td class="dim">${esc(b)}</td></tr>`).join("")}</tbody></table>
    <div class="row-btns">${DEV ? `<a class="btn primary" href="?as=Aidan">Continue as Aidan (dev)</a><a class="btn" href="?as=Aadil">as Aadil</a>` : `<button type="button" class="btn primary" id="gate-in">Sign in</button>`}<a class="btn" href="/rules">Browse rules without an account</a></div>
    ${DEV ? `<p class="note" style="margin:14px 0 0">Local dev: identities are pretend. Add <code class="inl">?as=Name</code> to any URL, or use the switcher in the header.</p>` : ""}</section>`;
  $("#gate-in")?.addEventListener("click", () => signIn());
}

/** A small dialog. `html` is its body, `onClose` runs once when it goes away. Returns { el, close }. */
export function modal(html, onClose) {
  const el = document.createElement("div");
  el.className = "up-modal";
  el.innerHTML = `<div class="box" role="dialog">${html}</div>`;
  document.body.appendChild(el);
  const close = () => { if (el.isConnected) { el.remove(); onClose?.(); } };
  el.addEventListener("click", (e) => { if (e.target === el || e.target.closest("[data-close]")) close(); });
  addEventListener("keydown", function esc_(e) { if (e.key === "Escape") { close(); removeEventListener("keydown", esc_); } });
  return { el, close };
}

export async function copy(text, btn) {
  try { await navigator.clipboard.writeText(text); } catch { /* clipboard blocked: the text is on screen */ }
  if (btn) { const t = btn.textContent; btn.textContent = "Copied"; setTimeout(() => { btn.textContent = t; }, 1300); }
}
export const copyRow = (text) => `<div class="copyrow"><code>${esc(text)}</code><button type="button" class="btn sm" data-copy="${esc(text)}">Copy</button></div>`;
export function wireCopy(root = document) { $$("[data-copy]", root).forEach((b) => b.addEventListener("click", () => copy(b.dataset.copy, b))); }
export const identity = () => devUser();

const PENDING_REQUEST = "ov-pending-request";

/** Remember a request across the sign-in redirect. The emulator always leaves the page. */
function rememberRequest(docket) {
  try {
    sessionStorage.setItem(PENDING_REQUEST, JSON.stringify({ action: "request", docket: docket || "", page: location.pathname }));
  } catch { /* private mode: sign-in still proceeds, the dialog just does not reopen */ }
}

function forgetRequest() {
  try { sessionStorage.removeItem(PENDING_REQUEST); } catch { /* private mode: nothing was stored */ }
}

/** The pending request for this page, once someone is signed in. Left in place while signed out. */
export function takePendingRequest(w) {
  if (!w?.me) return null;
  let pending = null;
  try { pending = JSON.parse(sessionStorage.getItem(PENDING_REQUEST) || "null"); } catch { pending = null; }
  if (!pending || pending.action !== "request" || pending.page !== location.pathname) return null;
  forgetRequest();
  return pending;
}

const SLOTS_FULL = "No requests left. A rejected or finished request frees a slot.";

function slotsLeft(w) {
  const q = w?.requests;
  if (!w?.me || !q || typeof q.max !== "number") return null;
  return Math.max(0, q.max - q.open);
}

/** True when a signed-in account is at the cap. Shows the same sentence as the page notice. */
export function slotsFull(w) {
  if (slotsLeft(w) !== 0) return false;
  toast(SLOTS_FULL);
  return true;
}

/** Request button text: signed-out users go through sign-in before a request is sent. */
export function requestButtonLabel(w, label) {
  return w?.me ? label : "Sign in to request";
}

/** "N of 3 requests left" for a signed-in account. Empty when signed out. At zero, a warning notice. */
export function slotsNote(w) {
  const left = slotsLeft(w);
  if (left == null) return "";
  if (left === 0) return `<p class="sf-slots sf-slots-warn">${SLOTS_FULL}</p>`;
  return `<p class="sf-muted sf-slots">${left} of ${w.requests.max} requests left</p>`;
}

/** The request-a-rule dialog, used by the catalog and a rule's overview. */
export async function requestDialog(rule, w, done) {
  if (!w?.me) {
    rememberRequest(rule?.docket);
    const user = await signIn();
    // Nobody signed in (the popup was closed): forget the request, so a later sign-in does not open it.
    if (!user) forgetRequest();
    return;
  }
  if (slotsFull(w)) return;
  const m = modal(`<h3>Request this rule</h3><p><b>${esc(rule.title)}</b><br><span class="mono">${esc(rule.docket)}</span></p>
    <p>An admin approves the request. Then the pipeline runs: collect the comments, split them into passages, link passages to rule sections. Outcomes also needs the agency's response document.</p>
    <label class="fld">Why do you need it?<textarea class="ta" rows="3" maxlength="400" placeholder="We are drafting a comment and want to see what was argued section by section."></textarea></label>
    <label class="fld">Organization<input class="inp" maxlength="80" value="${esc(w.team?.org || "")}"></label>
    ${slotsNote(w)}
    <div class="row-btns"><button type="button" class="btn" data-close>Cancel</button><button type="button" class="btn primary" id="rq-go">Send request</button></div>`);
  $("#rq-go", m.el).addEventListener("click", async () => {
    const r = await api("/api/requests", { json: { docket: rule.docket, why: $("textarea", m.el).value, org: $("input", m.el).value } });
    if (r._err) return toast(r._err);
    m.close(); toast("Requested. It is in the admin queue.", true); done?.(r.rule);
  });
}
