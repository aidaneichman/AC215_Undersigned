// Scores: who got their way, then one group's list.
import { openTake, openRule } from "./lib.mjs";
const T = await openTake("scores");
const { page } = T;
await openRule(T);
await T.moveTo('#tabs [data-tab="score"]', .8); await T.mark("tab", { tab: '#tabs [data-tab="score"]' }); await T.click(); await T.hold(.6);
await T.mark("score", { panel: "#panel", hero: ".sb-hero", answer: ".sb-answer", r0: [".sb-row", 0], r1: [".sb-row", 1], r2: [".sb-row", 2], rl: ".sb-row:last-of-type" });
await T.hold(1.6);
for (const i of [0, 1, 2]) { await T.moveTo(".sb-row", .5, [.5, .5], i); await T.hold(.4); }
await T.mark("rowclick"); await T.moveTo(".sb-row", .4, [.5, .5], 0); await T.click({ settle: 900 }); await T.hold(.3); await T.settle(400);
await T.mark("group", { graph: "#graph", title: "#inspect .ins-title", head: "#inspect .list-head", panel: "#panel" });
await T.hold(2);
await T.done();
