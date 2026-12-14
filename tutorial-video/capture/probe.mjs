import { openTake, SITE } from "./lib.mjs";
const T = await openTake("probe");
const t0 = Date.now();
await T.page.goto(SITE + "/", { waitUntil: "networkidle2", timeout: 60000 });
console.log("gpu", await T.page.evaluate(() => { const g = document.createElement("canvas").getContext("webgl"); const e = g?.getExtension("WEBGL_debug_renderer_info"); return e ? g.getParameter(e.UNMASKED_RENDERER_WEBGL) : "none"; }));
for (let i = 0; i < 4; i++) { await T.settle(500); }
const t1 = Date.now();
await T.hold(3);
console.log("ms per frame", (Date.now() - t1) / T.n, "load", t1 - t0, "height", await T.page.evaluate(() => document.documentElement.scrollHeight));
await T.done();
