// The capped graph on an item page: the item in the middle, its issues on the right, and the groups
// behind them on the left. The server orders the spokes by independent backers and folds the rest
// into one "+N more" node. Cards have a fixed size, so every label keeps the same readable type.
import { esc, fmt } from "./ui.js";

const CARD_H = 50, GAP = 12, TOP = 44;
export const KIND = { section: "Rule section", theme: "Theme", organization: "Organization", type: "Commenter type", issue: "Issue", campaign: "Campaign", ask: "Closest EPA ask" };
export const backers = (n) => `${fmt(n)} ${n === 1 ? "backer" : "backers"}`;
const VERDICT = { adopted: "Adopted", partly_adopted: "Partly adopted", already_required: "Already required", clarified: "Clarified", declined: "Declined" };

/** How many spokes fit on one side at full label size. */
export const capFor = (width) => (width < 760 ? 6 : 8);

export function itemHref(key, kind, id) {
  const slug = kind === "section" ? String(id).split("§").pop().trim() : id;
  return `/rule/${encodeURIComponent(key)}/analysis/${kind}/${encodeURIComponent(slug)}`;
}

function sub(n) {
  if (n.kind === "section" && n.how === "model") return `Linked by the model, score ${n.score.toFixed(2)}`;
  if (n.kind === "section") return esc(n.title || "Rule section");
  if (n.kind === "ask") return `${VERDICT[n.verdict] || esc(n.verdict || "")} ${n.match === "same" ? "by EPA" : n.match === "opposite" ? "by EPA, opposite request" : "by EPA, match not checked"}`;
  if (n.kind === "campaign") return `${n.side === "against" ? `<span class="ag">Against</span>, ` : ""}counted once`;
  const against = n.side === "against" ? `<span class="ag">Against</span>, ` : "";
  if (n.kind === "type") return n.side === "against" ? `<span class="ag">${fmt(n.weight)} against</span>` : backers(n.weight);
  if (n.kind === "organization") return n.side ? against + esc(n.type_label || "") : `${fmt(n.weight)} of these issues`;
  return "";
}

function card(key, n, x, y, w) {
  const at = `left:${x}px;top:${y}px;--w:${w}px`;
  const ref = `data-n="${esc(`${n.kind}:${n.id}`)}"`;
  if (n.kind === "issue") return `<a class="an-node issue" ${ref} style="${at}" href="${esc(itemHref(key, "issue", n.id))}" title="${esc(n.label)}"><span class="l">${n.side === "against" ? `<span class="ag">Argues against:</span> ` : ""}${esc(n.label)}</span><span class="c"><b>${fmt(n.weight)}</b>${n.weight === 1 ? "backer" : "backers"}</span></a>`;
  const link = ["section", "organization", "type"].includes(n.kind);
  const tag = link ? "a" : "div";
  return `<${tag} class="an-node" ${ref} style="${at}" ${link ? `href="${esc(itemHref(key, n.kind, n.id))}"` : ""} title="${esc(n.label)}"><span class="l one">${n.kind === "ask" ? "EPA ask: " : ""}${esc(n.label)}</span><span class="c">${sub(n)}</span></${tag}>`;
}

const SIDES = {
  section: ["Who is behind them", "Issues with the most backers"],
  theme: ["Sections they concern", "Issues with the most backers"],
  organization: ["Sections they concern", "Issues it raises"],
  type: ["Sections they concern", "Issues they raise most"],
  issue: ["Section, EPA's ask and opponents", "Who backs it"],
};

export function drawGraph(el, key, g, { onMore } = {}) {
  const isIssue = g.center.kind === "issue";
  const left = isIssue ? g.spokes.filter((n) => ["section", "ask"].includes(n.kind) || n.side === "against") : g.groups;
  const right = isIssue ? g.spokes.filter((n) => !left.includes(n)) : g.spokes;
  const rows = Math.max(left.length, right.length + (g.more ? 1 : 0), 3);
  const H = TOP + rows * (CARD_H + GAP) + 14;
  const W = el.clientWidth || 1100;
  const wR = Math.min(390, W * 0.34), wL = Math.min(270, W * 0.25), wC = Math.min(220, W * 0.2);
  // the middle cards sit further out than the top and bottom ones, so the spokes fan around the centre
  const place = (n, side) => Array.from({ length: n }, (_, i) => {
    const y = TOP + (H - TOP - 14) / 2 + (i - (n - 1) / 2) * (CARD_H + GAP);
    const t = n > 1 ? Math.abs(i - (n - 1) / 2) / ((n - 1) / 2) : 0;
    const w = side > 0 ? wR : wL;
    const inset = 18 + 26 * t * t;
    return [side > 0 ? W - inset - w / 2 : inset + w / 2, y, w];
  });
  const cy = TOP + (H - TOP - 14) / 2;
  // the centre sits midway between the two columns' inner edges
  const cx = (18 + wL + (W - 18 - wR)) / 2;
  const L = place(left.length, -1), R = place(right.length + (g.more ? 1 : 0), 1);
  const max = Math.max(20, ...left.concat(right).map((n) => n.weight || 0));
  const line = (n, [x, y, w], side) => {
    const x0 = cx + side * wC / 2, x1 = x - side * w / 2, mx = (x0 + x1) / 2;
    return `<path data-n="${esc(`${n.kind}:${n.id}`)}" class="${n.side === "against" ? "against" : n.how === "model" ? "model" : ""}" stroke-width="${(1 + 4 * Math.sqrt((n.weight || 0) / max)).toFixed(1)}" d="M${x0} ${cy} C${mx} ${cy} ${mx} ${y} ${x1} ${y}"/>`;
  };
  const moreN = { kind: "more", id: "", weight: 0 };
  el.className = "an-graph";
  el.style.setProperty("--h", `${H}px`);
  el.innerHTML = `<svg class="sp" viewBox="0 0 ${W} ${H}" aria-hidden="true">${left.map((n, i) => line(n, L[i], -1)).join("")}${right.map((n, i) => line(n, R[i], 1)).join("")}${g.more ? line(moreN, R.at(-1), 1) : ""}</svg>
    <div class="an-node center" style="left:${cx}px;top:${cy}px;--w:${wC}px"><span class="l">${esc(g.center.label)}</span>${g.center.title ? `<span class="c" style="white-space:normal">${esc(g.center.title)}</span>` : ""}</div>
    ${left.length ? `<div class="an-cap" style="left:18px">${SIDES[g.center.kind][0]}</div>` : ""}${left.map((n, i) => card(key, n, ...L[i])).join("")}
    <div class="an-cap" style="right:18px;width:${wR}px">${SIDES[g.center.kind][1]}</div>${right.map((n, i) => card(key, n, ...R[i])).join("")}
    ${g.more ? `<button type="button" class="an-node rest" style="left:${R.at(-1)[0]}px;top:${R.at(-1)[1]}px;--w:${R.at(-1)[2]}px">+${fmt(g.more.n)} more</button>` : ""}`;
  el.querySelector(".rest")?.addEventListener("click", () => onMore?.());

  // pointing at a group shows which of the issues it is behind, and the other way round
  const near = {};
  for (const { source, target } of g.links || []) { const a = `issue:${source}`; (near[a] ||= new Set()).add(target); (near[target] ||= new Set()).add(a); }
  el.querySelectorAll(".an-node[data-n]").forEach((c) => {
    const on = () => { const hot = new Set([c.dataset.n, ...(near[c.dataset.n] || [])]); el.classList.add("focus"); el.querySelectorAll("[data-n]").forEach((x) => x.classList.toggle("hot", hot.has(x.dataset.n))); };
    const off = () => el.classList.remove("focus");
    c.addEventListener("pointerenter", on); c.addEventListener("pointerleave", off); c.addEventListener("focus", on); c.addEventListener("blur", off);
  });
}
