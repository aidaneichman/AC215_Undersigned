// Film the MS3 deck's "near" slide (the SEC drawing, then the map and the Hooker Street pipe) frame by
// frame on a fake clock, as tutorial-video/capture/lib.mjs does, so the drawing plays smoothly.
// Usage: PUP=<puppeteer-core> CHROME=<chrome> node capture.cjs <deck.html> <frames folder> [width height fps]
const puppeteer = require(process.env.PUP);
const fs = require("fs");
const path = require("path");
function shim() {
  const start = Date.now();
  let now = 0, seq = 1; const timers = new Map(), rafs = new Map(), anims = new Map();
  const RealDate = Date;
  class FakeDate extends RealDate { constructor(...a) { a.length ? super(...a) : super(start + now); } static now() { return start + now; } }
  window.Date = FakeDate;
  performance.now = () => now;
  window.requestAnimationFrame = (f) => { const id = seq++; rafs.set(id, f); return id; };
  window.cancelAnimationFrame = (id) => rafs.delete(id);
  window.setTimeout = (f, ms = 0, ...a) => { const id = seq++; timers.set(id, { at: now + Math.max(0, +ms || 0), f, a }); return id; };
  window.setInterval = (f, ms = 0, ...a) => { const id = seq++; timers.set(id, { at: now + Math.max(4, +ms || 0), f, a, every: Math.max(4, +ms || 0) }); return id; };
  window.clearTimeout = window.clearInterval = (id) => { timers.delete(id); };
  const stepAnims = (dt) => {
    for (const a of document.getAnimations()) {
      let t = anims.get(a);
      if (t === undefined) { a.pause(); t = 0; anims.set(a, 0); a.currentTime = 0; }
      t += dt; anims.set(a, t);
      const end = a.effect?.getComputedTiming().endTime ?? Infinity;
      try { if (t >= end && Number.isFinite(end)) a.finish(); else a.currentTime = t; } catch {}
    }
  };
  window.__tick = async (dt) => {
    const goal = now + dt;
    for (let guard = 0; guard < 5000; guard++) {
      let next = null, id = null;
      for (const [k, t] of timers) if (t.at <= goal && (!next || t.at < next.at)) { next = t; id = k; }
      if (!next) break;
      now = Math.max(now, next.at);
      if (next.every) next.at += next.every; else timers.delete(id);
      try { typeof next.f === "function" ? next.f(...next.a) : 0; } catch (e) {}
      await Promise.resolve();
    }
    now = goal;
    stepAnims(dt);
    const due = [...rafs.values()]; rafs.clear();
    for (const f of due) { try { f(now); } catch (e) {} }
    stepAnims(0);
  };
}
(async () => {
  const [deck, dir, w = 1920, h = 1080, fps = 30] = process.argv.slice(2);
  const DT = 1000 / fps;
  const b = await puppeteer.launch({ executablePath: process.env.CHROME, args: ["--no-sandbox", "--enable-unsafe-swiftshader", "--use-angle=swiftshader", "--allow-file-access-from-files"], headless: true, protocolTimeout: 120000 });
  const p = await b.newPage();
  await p.setViewport({ width: +w, height: +h });
  await p.evaluateOnNewDocument(shim);
  await p.goto("file://" + path.resolve(deck) + "#c2", { waitUntil: "load", timeout: 60000 });
  await p.addStyleTag({ content: fs.readFileSync(path.join(__dirname, "light.css"), "utf8") });
  await p.evaluate(() => {  // plainer labels for readers without the talk's context
    for (const e of document.querySelectorAll('[data-id="near"] .nr-cl')) {
      const t = e.textContent.trim();
      if (t === "City side: non-lead") e.textContent = "Public side: replaced";
      if (t === "Under the lawn: lead") e.textContent = "Private side: still lead";
    }
  });
  const total = Math.round(8.4 * fps), click = Math.round(3.8 * fps);
  for (let i = 0; i < total; i++) {
    if (i === click) await p.keyboard.press("ArrowRight");
    await p.evaluate((dt) => window.__tick(dt), DT);
    await p.screenshot({ path: `${dir}/f${String(i).padStart(4, "0")}.png` });
  }
  console.log(total, "frames");
  await b.close();
})();
