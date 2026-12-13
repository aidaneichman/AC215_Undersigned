import { openTake, SITE } from "./lib.mjs";
const T = await openTake("survey-blog3");
const { page } = T;
const go = async (p) => { await page.goto(SITE + p, { waitUntil: "networkidle2", timeout: 60000 }); for (let i = 0; i < 3; i++) await T.settle(500); await T.skip(3); await T.settle(300); };
await go("/rule/LCRI/overview");
console.log(await page.evaluate(() => {
  const out = [];
  for (const h of document.querySelectorAll("h1,h2,h3,.sf-h2,[class*=sec-h]")) { const p = h.closest("section,.sf-card,div"); const b = p.getBoundingClientRect(); out.push(h.tagName + "." + h.className + " '" + h.textContent.trim().slice(0, 40) + "' parent " + p.tagName + "." + p.className + " " + [b.left, b.top, b.width, b.height].map(Math.round)); }
  const f = document.querySelector("#follow").getBoundingClientRect(); out.push("follow " + [f.left, f.top, f.width, f.height].map(Math.round));
  const side = [...document.querySelectorAll("*")].find((e) => e.children.length < 3 && /^Your work on this rule/.test(e.textContent.trim())); if (side) { const b = side.parentElement.getBoundingClientRect(); out.push("side " + side.parentElement.className + " " + [b.left, b.top, b.width, b.height].map(Math.round)); }
  return out.join("\n");
}));
await page.click(".sf-k"); await T.settle(400); await T.skip(.5);
await page.keyboard.type("AWWA"); await T.settle(1500); await T.skip(.6); await T.settle(800); await T.skip(.3);
console.log(await page.evaluate(() => [...document.querySelectorAll(".pal-row")].map((e) => e.getAttribute("href") + " | " + e.textContent.trim().replace(/\s+/g, " ").slice(0, 90)).join("\n")));
const b = await page.evaluate(() => { const e = document.querySelector(".pal-box"); const r = e.getBoundingClientRect(); return [r.left, r.top, r.width, r.height]; }); console.log("palbox", b);
await page.keyboard.press("Escape");
await go("/rules/LCRI");
console.log(await page.evaluate(() => [".lg-k", ".gp-bar, .gp-sum", "select", "input.inp", "table, .grid, .gr-list", "a.gr"].map((s) => { const e = document.querySelector(s); if (!e) return s + " none"; const b = e.getBoundingClientRect(); return s + " " + e.tagName + "." + e.className + " " + [b.left, b.top, b.width, b.height].map(Math.round); }).join("\n")));
await go("/org/american-water-works-association");
console.log(await page.evaluate(() => [".ot-r", "table", "h1"].map((s) => { const e = document.querySelector(s); if (!e) return s + " none"; const b = e.getBoundingClientRect(); return s + " " + e.tagName + "." + e.className + " " + [b.left, b.top, b.width, b.height].map(Math.round); }).join("\n")));
await go("/org/american-water-works-association/rule/LCRI");
console.log(await page.evaluate(() => [".st", "h1", ".or-t", ".st:nth-child(3)"].map((s) => { const e = document.querySelector(s); if (!e) return s + " none"; const p = e.parentElement; const b = e.getBoundingClientRect(), c = p.getBoundingClientRect(); return s + " " + e.tagName + "." + e.className + " " + [b.left, b.top, b.width, b.height].map(Math.round) + " parent ." + p.className + " " + [c.left, c.top, c.width, c.height].map(Math.round); }).join("\n")));
await T.done();
