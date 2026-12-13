// Coach: example draft, check it, read the rewrite. The reply is the recorded one, sped up.
import { openTake, openRule, paced } from "./lib.mjs";
const T = await openTake("coach", { replays: { coach: paced("coach", 650, 60) } });
const { page } = T;
await openRule(T);
await T.moveTo('#tabs [data-tab="coach"]', .8); await T.mark("tab", { tab: '#tabs [data-tab="coach"]' }); await T.click(); await T.hold(.5);
await T.mark("coach", { panel: "#panel", box: "#coach-box", ex: "#coach-example" });
await T.moveTo("#coach-example", .6); await T.hold(.2); await T.click(); await T.hold(1.1);
await T.mark("draft", { box: "#coach-box", go: "#coach-go" });
await T.moveTo("#coach-go", .6); await T.hold(.2); await T.click({ settle: 1200 });
await T.mark("sent", { panel: "#panel", graph: "#graph" });
for (let i = 0; i < 330; i++) { await T.frame(); if (i % 10 === 0 && await page.evaluate(() => !!document.querySelector("#coach-out .ccard"))) break; }
await T.hold(.5);
const sc = await page.evaluate(() => { let e = document.querySelector("#coach-out"); while (e && !(e.scrollHeight > e.clientHeight + 4 && /auto|scroll/.test(getComputedStyle(e).overflowY))) e = e.parentElement; return e ? "#" + e.id : null; });
console.log("scroller", sc);
const by = await page.evaluate((s) => { const b = document.querySelector(".cbest"), e = document.querySelector(s); return b.getBoundingClientRect().top - e.getBoundingClientRect().top - 14; }, sc);
await T.scrollIn(sc, by, 1.1); await T.hold(.3);
await T.mark("result", { best: ".cbest", body: "#cb-body", diff: "#cb-diff", copy: "#cb-copy", panel: "#panel" });
await T.hold(1.6);
await T.moveTo("#cb-diff", .7); await T.mark("diff", { b: "#cb-diff" }); await T.click(); await T.hold(2);
const cy = await page.evaluate((s) => { const b = document.querySelector(".cpts-h"), e = document.querySelector(s); return b.getBoundingClientRect().top - e.getBoundingClientRect().top - 14; }, sc);
await T.scrollIn(sc, cy, 1.2); await T.hold(.3);
await T.mark("points", { head: ".cpts-h", c0: [".ccard", 0], c1: [".ccard", 1], panel: "#panel", graph: "#graph" });
await T.moveTo(".crow", .6, [.4, .5], 0); await T.hold(.5); await T.moveTo(".crow", .5, [.4, .5], 1); await T.hold(.4);
await T.click(); await T.hold(.4);
await T.mark("open", { c1: [".ccard", 1] }); await T.hold(2.2);
await T.done();
