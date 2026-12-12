// The storefront top nav, the same on every page: brand, the five places (Rules, Your comment, Teams,
// Requests, Methods), a search box that opens the rules page, and slots for the search palette, the
// updates bell, the dev identity and the account. shared.js (siteHeader) and chrome.js (mountChrome) both draw it, and
// each wires the slots to its own palette and sign-in.
import "./store.css";

export const PLACES = [
  ["rules", "Rules", "/rules"],
  ["mycomment", "Your comment", "/my-comment"],
  ["teams", "Teams", "/team"],
  ["requests", "Requests", "/requests"],
  ["methods", "Methods", "/methods"],
];

const escape = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);

/** Which place a page belongs to, from its address, so every page lights the right one. */
export function placeOf(path) {
  if (/^\/(rules|rule|explore|ask|prepare|rewrite)(\/|$)/.test(path)) return "rules";
  if (/^\/my-comment(\/|$)/.test(path)) return "mycomment";
  if (/^\/teams?(\/|$)/.test(path)) return "teams";
  if (/^\/requests(\/|$)/.test(path)) return "requests";
  if (/^\/methods(\/|$)/.test(path)) return "methods";
  return "";
}

// Light and dark: pages that support both carry <html data-themable>, and a script in their <head>
// applies the saved choice (or the system's) before the first paint. Everything else stays dark.
const THEMABLE = typeof document !== "undefined" && document.documentElement.hasAttribute("data-themable");
const SAVED = "sf-theme";
function setTheme(t, save) {
  document.documentElement.dataset.theme = t;
  if (save) try { localStorage.setItem(SAVED, t); } catch { /* private mode: the choice lasts this page */ }
}
if (THEMABLE) {
  const system = matchMedia("(prefers-color-scheme: light)");
  let saved = null;
  try { saved = localStorage.getItem(SAVED); } catch { /* no storage */ }
  const asked = new URLSearchParams(location.search).get("theme");  // ?theme=light or dark: this view only, not saved
  setTheme(/^(light|dark)$/.test(asked || "") ? asked : saved || (system.matches ? "light" : "dark"), false);
  system.addEventListener?.("change", (e) => {  // follow the system until the person picks one
    let picked = null;
    try { picked = localStorage.getItem(SAVED); } catch { /* no storage */ }
    if (!picked) setTheme(e.matches ? "light" : "dark", false);
  });
}
const SUN = `<svg class="sun" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/></svg>`;
const MOON = `<svg class="moon" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5z"/></svg>`;

/** Fill `el` with the nav. `active` is one of the PLACES keys. Returns `el`. */
export function storeNav(el, { active = "", q = "" } = {}) {
  el.classList.add("sf-top");
  el.innerHTML = `<a class="sf-brand" href="/"><span class="sf-ring"></span>Undersigned</a>
    <nav class="sf-places">${PLACES.map(([k, label, href]) => `<a href="${href}" data-k="${k}" class="${active === k ? "on" : ""}">${label}</a>`).join("")}</nav>
    <div class="sf-right">
      <form class="sf-search" action="/rules" role="search">
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg>
        <input name="q" value="${escape(q)}" placeholder="Search rules, docket IDs, agencies" autocomplete="off" spellcheck="false" aria-label="Search rules">
        <button type="button" class="sf-k" data-palette title="Jump to an organization, section or ask"><kbd>⌘K</kbd></button>
      </form>
      ${THEMABLE ? `<button type="button" class="sf-theme" title="Light or dark" aria-label="Switch between light and dark">${MOON}${SUN}</button>` : ""}
      <span class="bell-slot"></span><span class="dev-id" hidden></span><div class="acct sf-acct" id="account"></div>
    </div>`;
  el.querySelector(".sf-theme")?.addEventListener("click", () => setTheme(document.documentElement.dataset.theme === "light" ? "dark" : "light", true));
  return el;
}
