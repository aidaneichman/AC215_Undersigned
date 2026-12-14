// Loading screen, the map, hovering, and Inspect.
import { openTake, SITE, W, H } from "./lib.mjs";
const T = await openTake("map", { replays: { graphDelay: 2300 } });
const { page } = T;
await page.goto(SITE + "/rule/PFAS", { waitUntil: "domcontentloaded", timeout: 60000 });
await T.settle(500);
await T.mark("loading", { stage: ".ld-stage" });
for (let i = 0; i < 80; i++) { await T.frame(); await new Promise((r) => setTimeout(r, 25)); }   // real time for the network too
for (let i = 0; i < 200 && !(await page.evaluate(() => !!window.__og)); i++) { await T.frame(); await new Promise((r) => setTimeout(r, 50)); }
await T.mark("intro", { graph: "#graph", legend: "#legend", brand: "#brand", panel: "#panel", stat: "#stat-line" });
await T.hold(4.2);
if (await T.box("#hint-card button")) { await T.mark("hint", { card: "#hint-card" }); await T.moveTo("#hint-card button", .8); await T.hold(.8); await T.click(); }
await T.hold(.4);
// hover a few dots
const ids = await page.evaluate(() => { const { st } = window.__og; return Object.values(st.nodes).filter((n) => n.kind === "ask" && n.changed && n.verdict === "adopted").map((n) => n.id); });
console.log("adopted+changed", ids.length, "12.1:0", await page.evaluate(() => JSON.stringify(window.__og.st.nodes["ask:12.1:0"])));
for (const id of ["ask:5.2.1:0", "ask:8.1.1:9", "ask:12.1:0"]) {
  await T.toNode(id, .8);
  if (id === "ask:12.1:0") await T.mark("hover", { tip: "#tip" });
  else if (id === "ask:5.2.1:0") await T.mark("hover1", { tip: "#tip" });
  await T.hold(1);
}
// click the dot: Inspect
await T.mark("preclick");
await T.click({ settle: 900 });
await T.hold(.3); await T.settle(500);
await T.mark("inspect", { panel: "#panel", title: "#inspect .ins-title", pill: "#inspect .pill", quote: "#inspect .quote", verified: "#inspect .verified", cite: "#inspect .cite", change: "#inspect .change", metrics: "#inspect .metrics", graph: "#graph" });
await T.hold(4);
await T.moveTo("#inspect .quote", .8); await T.hold(1.2);
if (await T.box("#c-ctx")) { await T.moveTo("#c-ctx", .5); await T.mark("ctxbtn", { b: "#c-ctx" }); await T.click(); await T.hold(1.4); }
await T.mark("inspect2", { ctx: "#c-ctx-body" });
const sh = await page.evaluate(() => { const e = document.querySelector("#inspect"); return [e.scrollHeight, e.clientHeight, getComputedStyle(e).overflowY, document.querySelector("#tab-inspect").scrollHeight, document.querySelector("#tab-inspect").clientHeight].join(" "); });
console.log("inspect scroll", sh);
await T.scrollIn("#inspect", 420, 1.1); await T.hold(.3);
const fold = await page.evaluate(() => [...document.querySelectorAll("#inspect details.fold summary")].map((e) => e.textContent.trim().slice(0, 40)));
console.log("folds", JSON.stringify(fold));
if (fold.length) { await T.moveTo("#inspect details.fold summary", .5, [.3, .5]); await T.click(); await T.hold(.9); await T.mark("for", { fold: "#inspect details.fold" }); await T.hold(.6);
  if (await T.box("#inspect details.fold .chip")) { await T.moveTo("#inspect details.fold .chip", .5); await T.hold(.2); await T.click({ settle: 900 }); await T.hold(.2); await T.settle(400); await T.mark("org", { title: "#inspect .ins-title", rec: "#inspect .recbar", panel: "#panel", graph: "#graph" }); await T.hold(3); } }
await page.keyboard.press("Escape"); await T.hold(.8);
await T.done();
