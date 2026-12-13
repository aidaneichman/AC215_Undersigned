// Blog clips of the staff side on LCRI: the analysis view, the response queue, and the Copilot.
// Read-only: nothing is assigned, saved or generated. Pass the take names to run some of them.
import fs from "node:fs";
import path from "node:path";
import { openTake, SITE } from "./lib.mjs";

// "light" among the arguments records the light theme, as takes named <take>-light
const args = process.argv.slice(2), LIGHT = args.includes("light"), which = args.filter((a) => a !== "light");
const want = (n) => !which.length || which.includes(n);
// The Copilot take replays what the demo server returned for this issue on 12 Dec (its saved drafts), since a
// restart of the demo server clears them and nothing here may ask a model to write new ones.
const rec = (f) => fs.readFileSync(path.join(import.meta.dirname, "recorded", f), "utf8");
const REPLAY = { "staff-copilot": { json: {
  "/api/workspace/LCRI/issue/I004353": rec("staff-issue-I004353.json"),
  "/api/workspace/LCRI/issue/I004353/copilot": rec("staff-copilot-I004353.json") } } };
const take = async (n) => {
  const T = await openTake(LIGHT ? n + "-light" : n, { replays: LIGHT ? REPLAY[n] || {} : {} });
  if (LIGHT) await T.page.evaluateOnNewDocument(() => { try { localStorage.setItem("sf-theme", "light"); } catch {} });
  return T;
};

// Load a page and wait, on real time, until `ready` is on it, then let its animations finish.
async function go(T, path, ready) {
  await T.page.goto(SITE + path, { waitUntil: "networkidle2", timeout: 90000 });
  for (let i = 0; i < 120 && !(await T.page.$(ready)); i++) await T.settle(250);
  if (!(await T.page.$(ready))) throw new Error("never loaded: " + ready);
  await T.skip(1.5); await T.settle(300); await T.skip(.5);
}
const until = async (T, sel) => { for (let i = 0; i < 80 && !(await T.page.$(sel)); i++) await T.settle(150); };

if (want("staff-issues")) {
  const T = await take("staff-issues");
  await go(T, "/rule/LCRI/analysis?view=issues&as=Aadil", ".an-list a.an-row");
  T.cursor = { x: 980, y: 640 };
  await T.page.mouse.move(T.cursor.x, T.cursor.y);
  await T.mark("start", { cov: "#coverage", seg: ".an-seg", types: '.an-seg a[data-v="types"]', list: ".an-list", head: ".an-list .an-row.hd", r0: [".an-list a.an-row", 0], r3: [".an-list a.an-row", 3], sort: ".an-sort" });
  await T.hold(.6);
  await T.moveTo(".an-list .an-row.hd .n", .8); await T.hold(1.4);
  await T.moveTo('.an-seg a[data-v="types"]', .8); await T.hold(.2);
  await T.mark("click", { types: '.an-seg a[data-v="types"]' });
  await T.click({ settle: 400 });
  await until(T, ".an-hint");
  await T.hold(.4);
  await T.mark("types", { list: ".an-list", hint: ".an-hint", r0: [".an-list a.an-row", 0], r4: [".an-list a.an-row", 4] });
  await T.hold(2.2);
  await T.done();
}

if (want("staff-workspace")) {
  const T = await take("staff-workspace");
  await go(T, "/rule/LCRI/workspace?as=Aadil", ".ws-list .ws-row:not(.hd)");
  T.cursor = { x: 1000, y: 700 };
  await T.page.mouse.move(T.cursor.x, T.cursor.y);
  await T.mark("start", { plan: "#plan", tabs: ".ws-tabs", head: ".ws-list .ws-row.hd", r0: [".ws-list .ws-row:not(.hd)", 0], r5: [".ws-list .ws-row:not(.hd)", 5],
    st0: [".ws-list .ws-row:not(.hd) .ws-st", 0], st5: [".ws-list .ws-row:not(.hd) .ws-st", 5], who5: [".ws-list .ws-row:not(.hd) > span:last-child", 5], who0: [".ws-list .ws-row:not(.hd) > span:last-child", 0] });
  await T.hold(.6);
  await T.moveTo(".ws-list .ws-row:not(.hd) > span:last-child", .8, [.4, .5], 5); await T.hold(1.0);
  await T.moveTo(".ws-list .ws-row:not(.hd) .ws-t a", .9, [.3, .5], 0); await T.hold(.3);
  await T.mark("click", { a: [".ws-list .ws-row:not(.hd) .ws-t a", 0] });
  // the link is a full page load: record the press, then wait for the issue page off the clock
  T.meta.clicks.push({ f: T.n, x: T.cursor.x, y: T.cursor.y });
  await T.page.mouse.down(); await T.frame(); await T.frame(); await T.page.mouse.up();
  await T.page.waitForNavigation({ waitUntil: "networkidle2", timeout: 90000 }).catch(() => {});
  await until(T, ".ws-quote"); await until(T, "#copilot .cp-opt");
  await T.skip(1); await T.settle(300); await T.skip(.3);
  await T.page.mouse.move(T.cursor.x, T.cursor.y);
  await T.mark("issue", { title: ".ws-title", lede: ".ws-head .ws-lede", work: "#work", ev: "#evidence", q0: [".ws-quote", 0], q2: [".ws-quote", 2], resp: "#response", cp: "#copilot" });
  await T.hold(.5);
  await T.moveTo(".ws-quote", .9, [.6, .4], 0); await T.hold(.6);
  await T.moveTo(".ws-quote", .7, [.6, .4], 2); await T.hold(1.6);
  await T.done();
}

if (want("staff-copilot")) {
  const T = await take("staff-copilot");
  await go(T, "/rule/LCRI/workspace/issue/I004353?as=Aadil", "#copilot .cp-opt");
  T.cursor = { x: 1080, y: 520 };
  await T.page.mouse.move(T.cursor.x, T.cursor.y);
  await T.mark("start", { cp: "#copilot", tabs: "#copilot .cp-tabs", o0: ["#copilot .cp-opt", 0], o3: ["#copilot .cp-opt", 3], resp: "#response", options: "#options",
    draftTab: '#copilot [data-cp="draft"]', evTab: '#copilot [data-cp="evidence"]' });
  await T.hold(.5);
  await T.moveTo("#copilot .cp-opt", .8, [.3, .5], 0); await T.hold(.3);
  await T.moveTo("#copilot .cp-opt", .9, [.3, .5], 3); await T.hold(.5);
  await T.moveTo('#copilot [data-cp="draft"]', .7); await T.hold(.2);
  await T.mark("click", { b: '#copilot [data-cp="draft"]' });
  await T.click({ settle: 300 });
  await until(T, "#copilot .cp-draft");
  await T.hold(.3);
  await T.mark("draft", { cp: "#copilot", pick: "#copilot .cp-pick", was: "#copilot .cp-was", text: "#copilot .cp-draft", body: "#copilot .cp-body" });
  await T.moveTo("#copilot .cp-draft", .7, [.5, .3]); await T.hold(.4);
  await T.scrollIn("#copilot .cp-body", 260, 1.4); await T.hold(1.2);
  await T.done();
}
