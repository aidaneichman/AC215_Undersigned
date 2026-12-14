// Short clips of everything else: search palette, a scorecard, the lab pages, Methods, Use in Claude.
// Usage: node take-more.mjs NAME
import { openTake, SITE, W, H } from "./lib.mjs";
const name = process.argv[2];
const T = await openTake("more-" + name);
const { page } = T;
const open = async (p, skip = 0) => { await page.goto(SITE + p, { waitUntil: "networkidle2", timeout: 60000 }); await T.settle(700); if (skip) { await T.skip(skip); await T.settle(300); } };
const clips = {
  palette: async () => {
    await open("/", 4);
    await T.moveTo("[data-palette]", .8); await T.mark("btn", { b: "[data-palette]" }); await T.click(); await T.settle(500); await T.hold(.4);
    await T.type("compliance", 3); await T.settle(800); await T.hold(.5);
    await T.mark("pal", { box: ".pal-box" });
    for (let i = 0; i < 3; i++) { await page.keyboard.press("ArrowDown"); await T.hold(.35); }
    await T.hold(.8);
  },
  org: async () => {
    await open("/org/american-water-works-association");
    await T.hold(2.2); await T.mark("org", { ring: "svg", h1: "h1" });
    await T.scrollTo(520, 1.5); await T.hold(.6);
    const c = await page.evaluate(() => [...document.querySelectorAll("button")].findIndex((b) => /Got their way/.test(b.textContent)));
    if (c >= 0) { await T.moveTo("button", .7, [.5, .5], c); await T.mark("chip", { b: ["button", c] }); await T.click(); await T.hold(1.4); }
  },
  odds: async () => {
    await open("/odds", 2.5);
    await T.mark("odds", { dial: "#drop", bench: "#bench", dock: "#dock" });
    const d = await T.box("#dock");
    for (const i of [0, 0]) {
      const b = await page.evaluate((k) => { const e = document.querySelectorAll("#bench .slots > *")[k]; const r = e.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; }, i);
      await T.move(b.x, b.y, .6); await T.drag(d.x + d.w * .5 - b.x, d.y + d.h * .5 - b.y, .9); await T.hold(1.1);
    }
    await T.hold(.8);
  },
  rematch: async () => {
    await open("/rematch", 3);
    await T.mark("rematch", { chart: "#chart" });
    const p = await page.evaluate(() => [...document.querySelectorAll("#chart .hit")].slice(0, 60).map((e) => { const L = e.getTotalLength(), q = e.getPointAtLength(L * .3), m = e.getScreenCTM(); return { x: q.x * m.a + m.e, y: q.y * m.d + m.f, id: e.dataset.id }; }));
    console.log("ribbons", p.length);
    for (const k of [0, 4, 9]) if (p[k]) { await T.move(p[k].x, p[k].y, .6); await T.hold(.5); }
    await T.click({ settle: 600 }); await T.hold(1.8);
  },
  rewrite: async () => {
    await open("/rewrite", 6);   // past the autoplay
    await T.mark("rewrite", { play: "#play", doc: "#doc" });
    await T.moveTo("#play", .6); await T.click(); await T.hold(2.9); await T.click(); await T.hold(2.8);
  },
  alliances: async () => {   // Tug of war cannot be clicked on the live site, so this uses the rule switch and an organization
    await open("/alliances", 4);
    await T.mark("alliances", { graph: "#al-graph", seg: "#seg" });
    await T.moveTo("#seg button", .7, [.5, .5], 1); await T.click(); await T.hold(1.3);
    await T.moveTo("#side .al-row", .7); await T.hold(.4); await T.click(); await T.hold(2);
  },
  verdict: async () => {
    await open("/verdict", 3);
    await T.mark("verdict", { card: "#card", ctl: "#ctl" });
    await T.moveTo("#ctl button", .8, [.5, .5], 2); await T.hold(.3); await T.moveTo("#ctl button", .5, [.5, .5], 0); await T.click({ settle: 400 }); await T.hold(2.6);
  },
  heard: async () => { await open("/heard"); await T.hold(2.4); await T.scrollTo(900, 1.6); await T.hold(1.6); },
  methods: async () => { await open("/methods"); await T.hold(2); await T.scrollTo(380, 1.2); await T.hold(1.2); },
  connect: async () => { await open("/connect"); await T.hold(4.2); await T.scrollTo(420, 1.2); await T.hold(1); },
};
await clips[name]();
await T.done();
