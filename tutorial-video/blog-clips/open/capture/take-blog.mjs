// Short takes for the blog GIFs. Usage: node take-blog.mjs tour|mycomment|everyask|follow
import { openTake, SITE } from "./lib.mjs";
const name = process.argv[2];
const T = await openTake("blog-" + name);
const { page } = T;

const load = async (skip) => {
  for (let i = 0; i < 3; i++) await T.settle(500);
  await T.skip(skip); await T.settle(300); await T.skip(.1);
};
const open = async (p, skip = 1.5) => { await page.goto(SITE + p, { waitUntil: "networkidle2", timeout: 60000 }); await load(skip); };
// a click that leaves the page: the frames stop while the next page loads, so it plays as a cut
const clickNav = async (skip = .6) => {
  T.meta.clicks.push({ f: T.n, x: T.cursor.x, y: T.cursor.y });
  await page.mouse.down(); await T.frame(); await T.frame();
  const nav = page.waitForNavigation({ waitUntil: "networkidle2", timeout: 60000 });
  await page.mouse.up(); await nav; await load(skip);
  T.meta.urls = [...(T.meta.urls ?? []), [T.n, page.url().replace(/^https:\/\//, "")]];
};
// the box of the closest block around a heading, found by its text
const blockOf = (text, up = 1) => page.evaluate((t, u) => {
  const h = [...document.querySelectorAll("body *")].find((e) => e.children.length < 3 && e.textContent.trim().startsWith(t));
  if (!h) return null;
  let e = h; for (let i = 0; i < u; i++) e = e.parentElement;
  const b = e.getBoundingClientRect(); return { x: b.left, y: b.top, w: b.width, h: b.height };
}, text, up);
const textBox = (text) => page.evaluate((t) => {
  const e = [...document.querySelectorAll("body *")].find((x) => x.children.length === 0 && x.textContent.trim() === t);
  if (!e) return null; const b = e.getBoundingClientRect(); return { x: b.left, y: b.top, w: b.width, h: b.height };
}, text);

const clips = {
  // home -> search "lead" -> results -> open the rule -> overview, sections most argued
  tour: async () => {
    await open("/", 2.5);
    T.meta.urls = [[0, "undersigned.me"]];
    await T.mark("home", { input: ".sf-hero .sf-input", btn: ".sf-hero .sf-btn.primary", form: ".sf-hero form" });
    await T.hold(.4);
    await T.moveTo(".sf-hero .sf-input", .6, [.18, .5]); await T.click();
    await T.type("lead", 3); await T.hold(.15);
    await T.moveTo(".sf-hero .sf-btn.primary", .45);
    await clickNav();
    await T.mark("results", { best: ["a.sf-btn.primary[href='/rule/LCRI/overview']", 0], card: ".sf-best, section", open: "a.sf-btn.primary[href='/rule/LCRI/overview']" });
    await T.hold(.35);
    await T.moveTo("a.sf-btn.primary[href='/rule/LCRI/overview']", .6); await T.hold(.1);
    await clickNav(.3);
    await T.mark("overview", { sec: await blockOf("Sections most argued", 2), head: await blockOf("Sections most argued", 1), stats: await blockOf("letters read", 3), title: "h1" });
    await T.hold(.6);
    await T.moveTo("a[href='/rule/LCRI/sections?ref=141.84']", .8, [.4, .5]);
    await T.hold(2.2);
  },
  // rule page -> search AWWA -> its scorecard -> its LCRI report: every ask and EPA's verdict
  mycomment: async () => {
    await open("/rule/LCRI/overview", 2);
    T.meta.urls = [[0, "undersigned.me/rule/LCRI/overview"]];
    await T.hold(.3);
    await T.moveTo(".sf-k", .6);
    await T.mark("search", { input: "header input", k: ".sf-k" });
    await T.click({ settle: 400 }); await T.hold(.2);
    await T.type("AWWA", 3); await T.settle(1500); await T.skip(.3); await T.settle(800); await T.skip(.2);
    await T.hold(.4);
    await T.mark("pal", { box: ".pal-box", row: [".pal-row", 0] });
    await T.moveTo(".pal-row", .5, [.3, .5], 0); await T.hold(.15);
    await clickNav(.4);
    await T.mark("org", { row: "a.ot-r", h1: "h1" });
    await T.hold(.3);
    await T.moveTo("a.ot-r", .5, [.2, .5]); await T.hold(.1);
    await clickNav(.4);
    await T.mark("report", { stats: ".op-stats", h1: "h1", first: [".or-t", 0] });
    await T.hold(1.2);
    await T.moveTo(".or-t", .7, [.5, .5], 0);
    await T.mark("rows", { first: [".or-t", 0] });
    await T.hold(1.6);
  },
  // every ask on LCRI -> filter to Adopted -> narrow to service lines
  everyask: async () => {
    await open("/rules/LCRI", 1.5);
    T.meta.urls = [[0, "undersigned.me/rules/LCRI"]];
    const filter = "input.inp[placeholder^='Filter']";
    await T.mark("grid", { adopted: [".lg-k", 0], legend: await page.evaluate(() => { const b = document.querySelector(".lg-k").parentElement.getBoundingClientRect(); return { x: b.left, y: b.top, w: b.width, h: b.height }; }), filter, outcome: ["select.sel", 0], row0: ["a.gr", 0] });
    await T.hold(.5);
    await T.moveTo(".lg-k", .7, [.4, .5], 0);
    await T.click({ settle: 400 });
    await T.hold(.7);
    await T.mark("adopted", { outcome: ["select.sel", 0], row0: ["a.gr", 0] });
    await T.moveTo(filter, .6, [.3, .5]); await T.click();
    await T.type("service line", 2); await T.settle(500);
    await T.hold(.3);
    await T.mark("typed", { filter, row0: ["a.gr", 0], row5: ["a.gr", 5] });
    await T.hold(1.6);
  },
  // the Follow button on a rule page; signed out, it says to sign in
  follow: async () => {
    await open("/rule/LCRI/overview", 2);
    T.meta.urls = [[0, "undersigned.me/rule/LCRI/overview"]];
    await T.mark("open", { follow: "#follow", title: "h1", side: await blockOf("Your work on this rule", 1) });
    await T.hold(.5);
    await T.moveTo("#follow", .8);
    await T.hold(.2);
    await T.click({ settle: 300 });
    await T.hold(.3);
    await T.mark("toast", { toast: await textBox("Sign in to follow rules."), follow: "#follow", side: await blockOf("Your work on this rule", 1), note: await blockOf("Sign in to follow this rule", 0) });
    await T.hold(2.4);
  },
  // LOCAL DEMO (SITE=http://127.0.0.1:5177). The rule page's "Find my comment" -> type an organization -> pick it -> the agency's answers
  mycomment2: async () => {
    await open("/rule/LCRI/overview?as=out", 2);
    T.meta.urls = [[0, "undersigned.me/rule/LCRI/overview"]];
    const btn = "a.sf-btn.primary[href='/my-comment']";
    await T.mark("ov", { btn, h1: "h1" });
    await T.hold(.4);
    await T.moveTo(btn, .6, [.4, .5]); await T.hold(.1);
    await clickNav(.3);
    T.meta.urls[T.meta.urls.length - 1][1] = "undersigned.me/my-comment";
    await T.mark("mc", { q: "#q", find: "button.sf-btn.primary, #go" });
    await T.hold(.2);
    await T.moveTo("#q", .5, [.3, .5]); await T.click();
    await T.type("AWWA", 2);
    await T.hold(.1);
    T.meta.clicks.push({ f: T.n, x: T.cursor.x, y: T.cursor.y });
    await page.keyboard.press("Enter");
    for (let i = 0; i < 40 && !(await page.$(".mc-choice")); i++) await T.settle(150);
    await T.skip(.2); await T.settle(200);
    await T.hold(.3);
    await T.mark("choose", { c0: [".mc-choice", 0], list: ".mc-choices" });
    await T.moveTo(".mc-choice", .5, [.25, .5], 0); await T.hold(.1);
    await T.click({ settle: 300 });
    for (let i = 0; i < 60 && !(await page.$(".mc-g")); i++) await T.settle(150);
    await T.skip(.2); await T.settle(200);
    T.meta.urls.push([T.n, "undersigned.me/my-comment?org=american-water-works-association"]);
    await T.mark("found", { who: ".mc-who", g0: [".mc-g", 0], chip0: [".mc-g .mc-chip", 0], sum: ".mc-sum" });
    await T.hold(.8);
    await T.scrollTo(470, 1.0);
    await T.mark("scrolled", { g3: [".mc-g", 3], chip1: [".mc-g .mc-chip", 1], chip2: [".mc-g .mc-chip", 2], g4: [".mc-g", 4] });
    await T.hold(1.8);
  },
  // LOCAL DEMO, signed in as a pretend teammate: Follow on LCRI, then the watchlist it lands on. The follow is removed afterwards.
  follow2: async () => {
    try { await follow2(); } finally {
      const gone = await page.evaluate(async () => { const h = { "X-Dev-User": "Aadil" }; const w = await (await fetch("/api/watch", { headers: h })).json(); const out = [];
        for (const x of w.mine) out.push((await fetch("/api/watch/" + encodeURIComponent(x.id), { method: "DELETE", headers: h })).status); return out; });
      console.log("removed the follow again:", gone);
    }
  },
  // DEMO VIDEO (SITE=https://k8s.undersigned.me): the Find my comment flow, paced about 1.6x slower for a voice-over, ending on a 2.5 s hold
  "demo-mycomment": async () => {
    await open("/rule/LCRI/overview", 2);
    T.meta.urls = [[0, "k8s.undersigned.me/rule/LCRI/overview"]];
    const btn = (await page.$("a.sf-btn.primary[href='/my-comment']")) ? "a.sf-btn.primary[href='/my-comment']" : "a[href='/my-comment']";   // k8s has no button on the rule page yet: use the nav's Your comment
    await T.mark("ov", { btn, h1: "h1" });
    await T.hold(.8);
    await T.moveTo(btn, 1.0, [.4, .5]); await T.hold(.3);
    await clickNav(.3);
    T.meta.urls[T.meta.urls.length - 1][1] = "k8s.undersigned.me/my-comment";
    await T.mark("mc", { q: "#q" });
    await T.hold(.5);
    await T.moveTo("#q", .8, [.3, .5]); await T.click();
    await T.type("AWWA", 4);
    await T.hold(.3);
    T.meta.clicks.push({ f: T.n, x: T.cursor.x, y: T.cursor.y });
    await page.keyboard.press("Enter");
    for (let i = 0; i < 40 && !(await page.$(".mc-choice")); i++) await T.settle(150);
    await T.skip(.2); await T.settle(200);
    await T.hold(.8);
    await T.mark("choose", { c0: [".mc-choice", 0], list: ".mc-choices" });
    await T.moveTo(".mc-choice", .8, [.25, .5], 0); await T.hold(.3);
    await T.click({ settle: 300 });
    for (let i = 0; i < 60 && !(await page.$(".mc-g")); i++) await T.settle(150);
    await T.skip(.2); await T.settle(200);
    T.meta.urls.push([T.n, "k8s.undersigned.me/my-comment?org=american-water-works-association"]);
    await T.mark("found", { who: ".mc-who", g0: [".mc-g", 0], chip0: [".mc-g .mc-chip", 0], sum: ".mc-sum" });
    await T.hold(1.6);
    await T.mark("scroll");
    await T.scrollTo(470, 1.8);
    await T.mark("scrolled", { g3: [".mc-g", 3], chip1: [".mc-g .mc-chip", 1], chip2: [".mc-g .mc-chip", 2], g4: [".mc-g", 4] });
    await T.hold(2.0);
    await T.mark("last");
    await T.hold(2.5);
  },
};
async function follow2() {
    await open("/rule/LCRI/overview?as=Aadil", 2);
    T.meta.urls = [[0, "undersigned.me/rule/LCRI/overview"]];
    await T.mark("open", { follow: "#follow", h1: "h1", team: "#team-follow" });
    await T.hold(.5);
    await T.moveTo("#follow", .7); await T.hold(.15);
    await T.click({ settle: 600 });
    await T.hold(.3);
    await T.mark("toast", { toast: await textBox("Following. Deadlines and the final rule show on your desk."), follow: "#follow" });
    await T.hold(1.4);
    await open("/watchlist", 1.2);
    T.meta.urls.push([T.n, "undersigned.me/watchlist"]);
    await T.mark("watch", { h1: "h1", yours: await blockOf("Yours", 2), row: await blockOf("Lead and Copper Rule", 2), trig: await blockOf("What triggers an update", 1) });
    await T.hold(2.6);
}
await clips[name]();
await T.done();
