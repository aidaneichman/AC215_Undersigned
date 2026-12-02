// The storefront top nav, the same on every page: brand, the four places (Rules, Teams, Requests,
// Methods), a search box that opens the rules page, and slots for the search palette, the updates bell,
// the dev identity and the account. shared.js (siteHeader) and chrome.js (mountChrome) both draw it, and
// each wires the slots to its own palette and sign-in.
import "./store.css";

export const PLACES = [
  ["rules", "Rules", "/rules"],
  ["teams", "Teams", "/team"],
  ["requests", "Requests", "/requests"],
  ["methods", "Methods", "/methods"],
];

const escape = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);

/** Which place a page belongs to, from its address, so every page lights the right one. */
export function placeOf(path) {
  if (/^\/(rules|rule|explore|ask|prepare|rewrite)(\/|$)/.test(path)) return "rules";
  if (/^\/teams?(\/|$)/.test(path)) return "teams";
  if (/^\/requests(\/|$)/.test(path)) return "requests";
  if (/^\/methods(\/|$)/.test(path)) return "methods";
  return "";
}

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
      <span class="bell-slot"></span><span class="dev-id" hidden></span><div class="acct sf-acct" id="account"></div>
    </div>`;
  return el;
}
