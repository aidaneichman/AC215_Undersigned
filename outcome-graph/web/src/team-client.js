// Teams client: who am I, heartbeats ("what I'm doing now"), and team posts.
// In local dev, ?as=Aadil picks a pretend identity for this tab (sent as X-Dev-User; the server only
// honours it when DEV_TEAMS=1), so two windows can play two teammates without real sign-in.
import { authFetch, photo, onMe, signedIn } from "./auth.js";

const DEV = import.meta.env.DEV;
const KEY = "ov-dev-user";

export function devUser() {
  if (!DEV) return "";
  try {
    const q = new URLSearchParams(location.search).get("as");
    if (q === "out") sessionStorage.removeItem(KEY);  // ?as=out goes back to signed out
    else if (q) sessionStorage.setItem(KEY, q);
    return sessionStorage.getItem(KEY) || "";
  } catch { return ""; }
}

export function teamFetch(url, opts = {}) {
  const headers = { ...(opts.headers || {}) };
  const d = devUser();
  if (d) headers["X-Dev-User"] = d;
  if (opts.json !== undefined) { headers["content-type"] = "application/json"; opts = { ...opts, method: opts.method || "POST", body: JSON.stringify(opts.json) }; }
  return authFetch(url, { ...opts, headers });
}

let current = null;
let timer = null;
// signed out with no dev identity there is nobody to report, and the call would only 401
const send = () => current && (devUser() || signedIn()) && teamFetch("/api/team/beat", { json: { ...current, photo: photo() || undefined } }).catch(() => {});

/** Report what this person is doing. Pages call it on load and whenever focus changes. */
export function beat(status) {
  current = { href: location.pathname + location.search, ...status };
  send();
  if (!timer) timer = setInterval(() => { if (!document.hidden) send(); }, 10000);
}

/** Share something with the team feed: kind is stand | note | draft | find. */
export function teamPost(kind, label, { detail, href } = {}) {
  return teamFetch("/api/team/post", { json: { kind, label, detail, href: href || location.pathname + location.search } }).then((r) => r.ok);
}

/** True once a page has reported something more specific than its title. */
export const beaten = () => !!current;

export const team = () => teamFetch("/api/team").then((r) => (r.ok ? r.json() : null)).catch(() => null);
onMe(() => send());
