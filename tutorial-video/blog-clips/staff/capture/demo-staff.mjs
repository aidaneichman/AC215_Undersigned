// Demo-video takes of the staff side on k8s.undersigned.me, signed in as the demo account (a copied Chrome
// data folder). About 1.6x slower than the blog takes. Pass "issues" and/or "copilot".
// The copilot take makes ONE real model call (Draft this, Adopt). Nothing else is written.
import { openTake } from "./lib.mjs";

const K8S = "https://k8s.undersigned.me";
const PROFILE = { userDataDir: "C:\\Users\\aadil\\undersigned-capture-fresh" };
const which = process.argv.slice(2);
const want = (n) => !which.length || which.includes(n);

async function go(T, path, ready) {
  await T.page.goto(K8S + path, { waitUntil: "networkidle2", timeout: 90000 });
  for (let i = 0; i < 160 && !(await T.page.$(ready)); i++) { await T.skip(.1); await T.settle(250); }
  if (!(await T.page.$(ready))) throw new Error("never loaded: " + ready);
  await T.skip(1.5); await T.settle(400); await T.skip(.5);
}
const until = async (T, sel, n = 120) => { for (let i = 0; i < n && !(await T.page.$(sel)); i++) await T.settle(200); };

if (want("issues")) {
  const T = await openTake("demo-staff-issues", PROFILE);
  // no row hover on the issues table: the drawn cursor stays still while the table scrolls under it, and the
  // hover highlight would jump from row to row
  await T.page.evaluateOnNewDocument(() => {
    const add = () => { const s = document.createElement("style"); s.textContent = ".an-list, .an-list * { pointer-events: none !important; }"; document.documentElement.appendChild(s); };
    document.documentElement ? add() : addEventListener("DOMContentLoaded", add);
  });
  await go(T, "/rule/LCRI/analysis?view=issues", ".an-list a.an-row");
  T.cursor = { x: 980, y: 640 };
  await T.page.mouse.move(T.cursor.x, T.cursor.y);
  await T.mark("start", { cov: "#coverage", meter: "#coverage .an-meter", seg: ".an-seg", list: ".an-list", head: ".an-list .an-row.hd", r0: [".an-list a.an-row", 0], r3: [".an-list a.an-row", 3] });
  await T.hold(1.0);
  await T.moveTo("#coverage .an-meter", 1.3, [.55, .5]); await T.hold(2.0);
  await T.mark("backers", { head: ".an-list .an-row.hd .n" });
  await T.moveTo(".an-list .an-row.hd .n", 1.3); await T.hold(2.6);
  await T.moveTo(".an-list a.an-row", 1.0, [.45, .5], 1);
  await T.scrollTo(330, 2.6);
  await T.mark("scrolled", { list: ".an-list", r0: [".an-list a.an-row", 0], r6: [".an-list a.an-row", 6] });
  await T.hold(2.5);
  await T.done();
}

if (want("copilot")) {
  const T = await openTake("demo-staff-copilot", PROFILE);
  await go(T, "/rule/LCRI/workspace", ".ws-list .ws-row:not(.hd)");
  T.cursor = { x: 1000, y: 700 };
  await T.page.mouse.move(T.cursor.x, T.cursor.y);
  await T.mark("start", { plan: "#plan", head: ".ws-list .ws-row.hd", r0: [".ws-list .ws-row:not(.hd)", 0], a0: [".ws-list .ws-row:not(.hd) .ws-t a", 0] });
  await T.hold(1.0);
  await T.moveTo(".ws-list .ws-row:not(.hd) .ws-t a", 1.4, [.3, .5], 0); await T.hold(.5);
  await T.mark("click", {});
  T.meta.clicks.push({ f: T.n, x: T.cursor.x, y: T.cursor.y });
  await T.page.mouse.down(); await T.frame(); await T.frame(); await T.page.mouse.up();
  await T.page.waitForNavigation({ waitUntil: "networkidle2", timeout: 90000 }).catch(() => {});
  await until(T, '#copilot [data-cp="options"]', 300); await until(T, "#copilot .cp-item", 200);
  await T.skip(1); await T.settle(400); await T.skip(.3);
  await T.page.mouse.move(T.cursor.x, T.cursor.y);
  await T.mark("issue", { title: ".ws-title", work: "#work", ev: "#evidence", resp: "#response", cp: "#copilot", tabs: "#copilot .cp-tabs", body: "#copilot .cp-body" });
  await T.hold(1.6);
  await T.moveTo('#copilot [data-cp="options"]', 1.1); await T.hold(.3);
  await T.click({ settle: 400 });
  await until(T, '#copilot [data-draft="adopt"]');
  await T.hold(.3);
  await T.mark("options", { cp: "#copilot", body: "#copilot .cp-body", o0: ["#copilot .cp-opt", 0], o3: ["#copilot .cp-opt", 3], adopt: '#copilot [data-draft="adopt"]' });
  const off = await T.page.evaluate(() => document.querySelector('#copilot [data-draft="adopt"]')?.disabled);
  if (off) throw new Error("the model is off here: not drafting");
  await T.moveTo("#copilot .cp-opt", 1.0, [.3, .5], 0); await T.hold(.6);
  await T.moveTo("#copilot .cp-opt", 1.2, [.3, .5], 3); await T.hold(.8);
  await T.moveTo('#copilot [data-draft="adopt"]', 1.1); await T.hold(.5);
  await T.mark("draftClick", { b: '#copilot [data-draft="adopt"]' });
  await T.click({ settle: 300 });   // the one real model call
  const t0 = Date.now();
  let end = "timeout";
  for (let i = 0; i < 2400; i++) {
    await T.frame();
    if (i % 5 === 0) {
      const s = await T.page.evaluate(() => (document.querySelector("#copilot [data-insert]") ? "done" : document.querySelector('#copilot .cp-msg[role="alert"]')?.textContent || ""));
      if (s) { end = s; break; }
    }
  }
  console.log("draft:", end.slice(0, 120), "after", Math.round((Date.now() - t0) / 1000), "s real,", T.n, "frames so far");
  await T.mark("drafted", { cp: "#copilot", body: "#copilot .cp-body", text: "#copilot .cp-draft", pick: "#copilot .cp-pick" });
  await T.hold(1.2);
  await T.moveTo("#copilot .cp-draft", 1.0, [.5, .4]); await T.hold(.4);
  const by = await T.page.evaluate(() => { const b = document.querySelector("#copilot .cp-body"); return b.scrollHeight - b.clientHeight - b.scrollTop; });
  await T.scrollIn("#copilot .cp-body", Math.max(0, by), 3.2);
  await T.mark("end", { cp: "#copilot", body: "#copilot .cp-body" });
  await T.hold(2.5);
  await T.done();
}
