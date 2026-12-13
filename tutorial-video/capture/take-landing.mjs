import { openTake, SITE, W, H } from "./lib.mjs";
const T = await openTake("landing");
const { page } = T;
await page.goto(SITE + "/", { waitUntil: "networkidle2", timeout: 60000 });
await T.settle(800);
await T.mark("open", { stats: ".stats", h1: ".hero h1", iris: "#hero-stage" });
await T.hold(3.4);
await T.mark("stats", { stats: ".stats", s1: [".stats > div", 0], s2: [".stats > div", 1], s3: [".stats > div", 2] });
await T.hold(2.2);
// find your organization
await T.moveTo("#finder", .8, [.3, .5]);
await T.mark("finder", { finder: ".finder-in" });
await T.click();
await T.type("AWWA", 3);
await T.hold(.3); await T.settle(900); await T.hold(.2); await T.settle(500);
await T.mark("finderList", { list: "#finder-list", first: ".finder-list .fr", pct: ".finder-list .fr .fr-p" });
await T.moveTo(".finder-list .fr", .5, [.6, .5]);
await T.hold(1.6);
await page.keyboard.press("Escape");
await page.evaluate(() => { const f = document.querySelector("#finder"); f.value = ""; f.dispatchEvent(new Event("input")); });
await T.hold(.3);
// roles
await T.moveTo("#roles button", .6);
await T.click();
await T.mark("roles", { chips: ".roles-chips", go: ".roles-go" });
await T.hold(1.8);
await T.moveTo("#roles button", .1); await T.click();
// cards
const yOf = (sel) => page.evaluate((s) => document.querySelector(s).getBoundingClientRect().top + scrollY, sel);
await T.scrollTo((await yOf("#rules-sec")) - 150, 1.5);
await T.hold(1.1);
await T.mark("cards", { c0: ["#ready .card", 0], c1: ["#ready .card", 1], c2: ["#ready .card", 2], bar: ["#ready .card .c-bar", 0], stats: ["#ready .card .c-stats", 0], s0: ["#ready .card .c-stats > span", 0], s1: ["#ready .card .c-stats > span", 1], s2: ["#ready .card .c-stats > span", 2] });
await T.moveTo("#ready .card", .8, [.2, .35], 0);
await T.moveTo("#ready .card", 2.2, [.85, .6], 0);
await T.hold(1.6);
await T.mark("card1");
await T.moveTo("#ready .card", .6, [.3, .5], 1); await T.moveTo("#ready .card", .7, [.8, .5], 1);
await T.moveTo("#ready .card", .6, [.3, .5], 2); await T.moveTo("#ready .card", .7, [.8, .5], 2);
// scorecards
await T.scrollTo((await yOf("#scores")) - 170, 1.4);
await T.hold(1);
await T.mark("scores", { grid: "#scores", s0: ["#scores .sc", 0], s1: ["#scores .sc", 1], s2: ["#scores .sc", 2], s3: ["#scores .sc", 3], pct: ["#scores .sc-p", 0], bar: ["#scores .c-bar", 0] });
await T.moveTo("#scores .sc", .7, [.5, .6], 0); await T.hold(1.3);
for (const i of [1, 2, 3]) { await T.moveTo("#scores .sc", .4, [.5, .5], i); await T.hold(.15); }
// watch list
await T.scrollTo((await yOf("#watch")) - 200, 1.3);
await T.hold(.8);
await T.mark("watch", { list: "#watch", r0: ["#watch .wrow", 0], chip: ["#watch .wrow .chip", 0] });
for (const i of [0, 1, 2, 3]) await T.moveTo("#watch .wrow", .45, [.4, .5], i);
await T.hold(.5);
await T.mark("back");
// back up to the button
await T.scrollTo(0, 1.6);
await T.moveTo(".cta.primary", .7);
await T.mark("cta", { cta: ".cta.primary" });
await T.hold(.8);
T.meta.clicks.push({ f: T.n, x: T.cursor.x, y: T.cursor.y });
await T.hold(.5);
await T.done();
