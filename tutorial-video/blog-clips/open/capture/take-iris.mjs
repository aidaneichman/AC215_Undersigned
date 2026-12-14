// Iris: pick a suggested question. The reply is the recorded one, sped up.
import { openTake, openRule, paced } from "./lib.mjs";
const T = await openTake("iris", { replays: { ask: paced("ask", 900, 55) } });
const { page } = T;
await openRule(T);
await T.mark("start", { panel: "#panel", suggest: ".suggest", orb: "#orb", form: "#ask-form" });
await T.hold(.5);
await T.moveTo("#orb", .8); await T.hold(.5); await T.click();
await T.mark("orb", { orb: "#orb" });
await T.moveTo(".suggest button", .6, [.5, .5], 0); await T.moveTo(".suggest button", .7, [.5, .5], 4);
await T.mark("pick", { q: [".suggest button", 4] }); await T.hold(.4);
await T.click();
await T.mark("sent", { panel: "#panel", graph: "#graph" });
let done = null;
for (let i = 0; i < 300; i++) { await T.frame(); if (i % 10 === 0) { const b = await page.evaluate(() => !!document.querySelector(".msg.bot .cost") || (!document.querySelector(".msg.bot .b.cursor") && !!document.querySelector(".msg.bot .b")?.textContent)); if (b) { done = i; break; } } }
console.log("reply after frames", done);
await T.settle(500); await T.hold(1.2);
await T.mark("answer", { b: ".msg.bot .b", chip: ".msg.bot .b .chip", trace: ".msg.bot .trace", graph: "#graph" });
await T.hold(2.4);
await T.moveTo(".msg.bot .b .chip", .8); await T.hold(.3); await T.click({ settle: 900 }); await T.hold(.2); await T.settle(400);
await T.mark("chip", { title: "#inspect .ins-title", panel: "#panel", graph: "#graph" });
await T.hold(2);
await T.done();
