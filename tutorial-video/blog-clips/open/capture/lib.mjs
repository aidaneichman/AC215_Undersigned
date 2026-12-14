// Frame-by-frame capture of the Oversight app.
//
// The page runs on a fake clock. Each call to frame() moves that clock on by 1/30 s, runs the timers and
// animation callbacks that are due, moves CSS animations to the same time, then takes one screenshot.
// So every animation in the app is captured smoothly, however slow the screenshots are.
//
// Next to the frames it writes meta.json: for every frame the cursor position, and for named moments
// ("marks") the frame number and the on-screen boxes of elements, so Remotion can zoom to them.
import fs from "node:fs";
import path from "node:path";
// Windows Node does not follow the WSL symlink to node_modules, so load puppeteer from the original project by path.
import { createRequire } from "node:module";
const puppeteer = createRequire(import.meta.url)(path.join(import.meta.dirname, "..", "..", "..", "ac215_Undersigned", "tutorial-video", "capture", "node_modules", "puppeteer-core"));

export const SITE = process.env.SITE || "https://undersigned.me";   // SITE=http://127.0.0.1:5177 for the local demo app (dev mode, so ?as= picks a pretend teammate)
export const FPS = 30;
export const W = 1600, H = 900, SCALE = 1.6;   // 2560 x 1440 frames
const here = import.meta.dirname;

function shim(replays) {
  const start = Date.now();
  let now = 0, seq = 1, timers = new Map(), rafs = new Map();
  const real = { raf: window.requestAnimationFrame.bind(window), setTimeout: window.setTimeout.bind(window) };
  const RealDate = Date;
  class FakeDate extends RealDate { constructor(...a) { a.length ? super(...a) : super(start + now); } static now() { return start + now; } }
  window.Date = FakeDate;
  performance.now = () => now;
  window.requestAnimationFrame = (f) => { const id = seq++; rafs.set(id, f); return id; };
  window.cancelAnimationFrame = (id) => rafs.delete(id);
  window.setTimeout = (f, ms = 0, ...a) => { const id = seq++; timers.set(id, { at: now + Math.max(0, +ms || 0), f, a }); return id; };
  window.setInterval = (f, ms = 0, ...a) => { const id = seq++; timers.set(id, { at: now + Math.max(4, +ms || 0), f, a, every: Math.max(4, +ms || 0) }); return id; };
  window.clearTimeout = window.clearInterval = (id) => { timers.delete(id); };
  // the same "random" numbers on every take
  let s = 12345; Math.random = () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
  navigator.sendBeacon = () => true;   // no analytics from captures
  try { Object.defineProperty(document, "hidden", { get: () => false }); } catch {}
  const anims = new Map();
  const stepAnims = (dt) => {
    for (const a of document.getAnimations()) {
      let t = anims.get(a);
      if (t === undefined) { a.pause(); t = 0; anims.set(a, 0); a.currentTime = 0; }
      t += dt; anims.set(a, t);
      const end = a.effect?.getComputedTiming().endTime ?? Infinity;
      try { if (t >= end && Number.isFinite(end)) a.finish(); else a.currentTime = t; } catch {}
    }
  };
  // recorded streamed replies, played back on the fake clock
  const realFetch = window.fetch.bind(window);
  window.fetch = (u, o) => {
    const url = typeof u === "string" ? u : u.url;
    const m = url.match(/\/api\/(ask|coach)$/);
    if (url.includes("/api/e") && /\/api\/e($|\?)/.test(url)) return Promise.resolve(new Response("{}"));
    if (m && replays[m[1]]) {
      const { chunks, speed } = replays[m[1]];
      const enc = new TextEncoder();
      const body = new ReadableStream({ start(c) {
        chunks.forEach((k) => window.setTimeout(() => c.enqueue(enc.encode(k.text)), k.t / speed));
        window.setTimeout(() => c.close(), chunks[chunks.length - 1].t / speed + 50);
      } });
      return Promise.resolve(new Response(body, { status: 200, headers: { "content-type": "text/event-stream" } }));
    }
    if (url.includes("/api/team/beat")) return Promise.resolve(new Response("{}"));   // no "what I'm doing" heartbeats from captures
    if (url.includes("/api/speak")) return Promise.resolve(new Response("", { status: 503 }));  // voice would use up the daily limit
    // hold the rule page's data back on the fake clock, so its loading screen is seen
    if (url.includes("/api/graph") && replays.graphDelay) return realFetch(u, o).then((r) => new Promise((ok) => window.setTimeout(() => ok(r), replays.graphDelay)));
    return realFetch(u, o);
  };
  window.__tick = async (dt) => {
    const goal = now + dt;
    for (let guard = 0; guard < 5000; guard++) {
      let next = null, id = null;
      for (const [k, t] of timers) if (t.at <= goal && (!next || t.at < next.at)) { next = t; id = k; }
      if (!next) break;
      now = Math.max(now, next.at);
      if (next.every) next.at += next.every; else timers.delete(id);
      try { typeof next.f === "function" ? next.f(...next.a) : 0; } catch (e) { console.error(e); }
      await Promise.resolve();
    }
    now = goal;
    stepAnims(dt);
    const due = [...rafs.values()]; rafs.clear();
    for (const f of due) { try { f(now); } catch (e) { console.error(e); } }
    stepAnims(0);
    await new Promise((r) => { const ch = new MessageChannel(); ch.port1.onmessage = r; ch.port2.postMessage(0); });
  };
}

const easeInOut = (t) => t < .5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;

// Open the PFAS map with the opening animation already over.
export async function openRule(T, query = "") {
  await T.page.evaluateOnNewDocument(() => { try { localStorage.setItem("ov-hint", "1"); } catch {} });
  await T.page.goto(SITE + "/rule/PFAS" + query, { waitUntil: "networkidle2", timeout: 60000 });
  for (let i = 0; i < 80 && !(await T.page.evaluate(() => !!window.__og)); i++) { await T.skip(.2); await T.settle(150); }
  await T.skip(6); await T.settle(400); await T.skip(.5);
}

// A recorded reply as evenly paced events: ms per lookup, ms per piece of text.
export function paced(name, toolMs, textMs) {
  const raw = JSON.parse(fs.readFileSync(path.join(here, "recorded", name + ".json"), "utf8")).map((c) => c.text).join("");
  let t = 500;
  const chunks = raw.split("\n\n").filter(Boolean).map((e) => {
    const type = e.startsWith("data: ") ? JSON.parse(e.slice(6)).type : "";
    t += type === "text" ? textMs : type === "tool" || type === "phase" ? toolMs : 150;
    return { t, text: e + "\n\n" };
  });
  return { chunks, speed: 1 };
}

export async function openTake(name, { replays = {}, chrome } = {}) {
  const exe = chrome || (process.platform === "win32" ? "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe" : process.env.CHROME);
  const dir = path.join(here, "takes", name);
  fs.rmSync(dir, { recursive: true, force: true });
  fs.mkdirSync(dir, { recursive: true });
  const browser = await puppeteer.launch({ executablePath: exe, headless: true, protocolTimeout: 120000,
    args: ["--hide-scrollbars", "--force-color-profile=srgb", "--mute-audio", "--no-first-run", `--window-size=${W},${H + 120}`,
      ...(process.platform === "win32" ? ["--use-angle=d3d11"] : ["--no-sandbox", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"])] });
  const page = await browser.newPage();
  await page.setViewport({ width: W, height: H, deviceScaleFactor: SCALE });
  await page.evaluateOnNewDocument(shim, replays);
  await page.evaluateOnNewDocument(() => {
    const add = () => { const s = document.createElement("style"); s.textContent = "html{scroll-behavior:auto!important}*{cursor:none!important}"; document.documentElement.appendChild(s); };
    document.documentElement ? add() : addEventListener("DOMContentLoaded", add);
  });
  // teammates' real names on the demo's seeded team become roles
  await page.evaluateOnNewDocument(() => {
    const NAMES = { Aidan: "Team lead", Aadil: "Analyst A", Livia: "Analyst B", Rishi: "Analyst C", Andrew: "Analyst D" };
    const re = /\b(Aidan|Aadil|Livia|Rishi|Andrew)\b/g;
    const fix = (n) => { if (n.nodeType === 3) { if (re.test(n.data)) n.data = n.data.replace(re, (m) => NAMES[m]); re.lastIndex = 0; return; }
      if (n.nodeType !== 1) return; if ((n.tagName === "INPUT" || n.tagName === "TEXTAREA") && re.test(n.value)) n.value = n.value.replace(re, (m) => NAMES[m]); re.lastIndex = 0;
      const w = document.createTreeWalker(n, NodeFilter.SHOW_TEXT); for (let t; (t = w.nextNode());) { if (re.test(t.data)) t.data = t.data.replace(re, (m) => NAMES[m]); re.lastIndex = 0; } };
    const start = () => { fix(document.documentElement); new MutationObserver((ms) => ms.forEach((m) => { if (m.type === "characterData") fix(m.target); else m.addedNodes.forEach(fix); })).observe(document.documentElement, { childList: true, subtree: true, characterData: true }); };
    document.documentElement ? start() : addEventListener("DOMContentLoaded", start);
  });
  // THEME=light: the site's own light theme, set where the page reads it, so the address keeps no ?theme=
  if (process.env.THEME) await page.evaluateOnNewDocument((t) => { try { localStorage.setItem("sf-theme", t); } catch {} }, process.env.THEME);
  page.on("pageerror", (e) => console.log("pageerror", String(e.message).slice(0, 200)));
  const cdp = page._client();
  const T = { page, n: 0, cursor: { x: W * .62, y: H * .8 }, meta: { name, w: W, h: H, fps: FPS, cursor: [], clicks: [], marks: {} }, dir };

  T.frame = async () => {
    await page.evaluate((dt) => window.__tick(dt), 1000 / FPS);
    const { data } = await cdp.send("Page.captureScreenshot", { format: "jpeg", quality: 90, optimizeForSpeed: true });
    fs.writeFileSync(path.join(dir, String(T.n).padStart(5, "0") + ".jpg"), Buffer.from(data, "base64"));
    T.meta.cursor.push([Math.round(T.cursor.x * 10) / 10, Math.round(T.cursor.y * 10) / 10]);
    T.n++;
  };
  T.hold = async (s) => { for (let i = 0; i < Math.round(s * FPS); i++) await T.frame(); };
  // run the page's clock without recording, to get past something
  T.skip = async (s) => { for (let i = 0; i < Math.round(s * FPS); i++) await page.evaluate((dt) => window.__tick(dt), 1000 / FPS); };
  // let real time pass (network) while the page's clock barely moves, without recording
  T.settle = async (ms = 400) => { await new Promise((r) => setTimeout(r, ms)); await page.evaluate(() => window.__tick(1)); };
  T.box = (sel, index = 0) => page.evaluate((s, i) => { const e = document.querySelectorAll(s)[i]; if (!e) return null; const b = e.getBoundingClientRect(); return { x: b.left, y: b.top, w: b.width, h: b.height }; }, sel, index);
  T.mark = async (label, sels = {}) => {
    const boxes = {};
    for (const [k, v] of Object.entries(sels)) boxes[k] = typeof v === "string" ? await T.box(v) : Array.isArray(v) ? await T.box(...v) : v;
    T.meta.marks[label] = { f: T.n, boxes };
  };
  T.move = async (x, y, s = .7) => {
    const from = { ...T.cursor }, n = Math.max(1, Math.round(s * FPS));
    for (let i = 1; i <= n; i++) {
      const k = easeInOut(i / n);
      // a slight arc, so the path looks hand-made
      const bow = Math.sin(Math.PI * k) * Math.min(40, Math.hypot(x - from.x, y - from.y) * .06);
      T.cursor = { x: from.x + (x - from.x) * k, y: from.y + (y - from.y) * k - bow };
      await page.mouse.move(T.cursor.x, T.cursor.y);
      await T.frame();
    }
  };
  T.moveTo = async (sel, s = .7, at = [.5, .5], index = 0) => {
    const b = await T.box(sel, index);
    if (!b) throw new Error("not found: " + sel);
    await T.move(b.x + b.w * at[0], b.y + b.h * at[1], s);
  };
  T.click = async ({ settle = 250 } = {}) => {
    T.meta.clicks.push({ f: T.n, x: T.cursor.x, y: T.cursor.y });
    await page.mouse.down(); await T.frame(); await T.frame(); await page.mouse.up();
    await T.settle(settle); await T.frame();
  };
  T.scrollTo = async (y, s = 1.4) => {
    const from = await page.evaluate(() => scrollY), n = Math.round(s * FPS);
    for (let i = 1; i <= n; i++) { await page.evaluate((v) => scrollTo(0, v), from + (y - from) * easeInOut(i / n)); await T.frame(); }
  };
  T.scrollIn = async (sel, by, s = 1.2) => {
    const from = await page.evaluate((q) => document.querySelector(q).scrollTop, sel), n = Math.round(s * FPS);
    for (let i = 1; i <= n; i++) { await page.evaluate((q, v) => { document.querySelector(q).scrollTop = v; }, sel, from + by * easeInOut(i / n)); await T.frame(); }
  };
  T.wheel = async (delta, n) => { for (let i = 0; i < n; i++) { await page.mouse.wheel({ deltaY: delta }); await T.frame(); } };
  T.drag = async (dx, dy, s = 1) => {
    const from = { ...T.cursor }, n = Math.round(s * FPS);
    await page.mouse.down();
    for (let i = 1; i <= n; i++) { const k = easeInOut(i / n); T.cursor = { x: from.x + dx * k, y: from.y + dy * k }; await page.mouse.move(T.cursor.x, T.cursor.y); await T.frame(); }
    await page.mouse.up();
  };
  T.type = async (text, perChar = 2) => { for (const ch of text) { await page.keyboard.type(ch); for (let i = 0; i < perChar; i++) await T.frame(); } };
  T.node = async (id) => page.evaluate((i) => { const p = window.__og.vp(i), b = document.querySelector("#graph").getBoundingClientRect(); return { x: b.left + p.x, y: b.top + p.y }; }, id);
  T.toNode = async (id, s = .6) => { const p = await T.node(id); await T.move(p.x, p.y, s); };
  T.done = async () => {
    fs.writeFileSync(path.join(dir, "meta.json"), JSON.stringify(T.meta));
    await browser.close();
    console.log(`${name}: ${T.n} frames (${(T.n / FPS).toFixed(1)} s), marks ${Object.entries(T.meta.marks).map(([k, v]) => k + "@" + v.f).join(" ")}`);
  };
  return T;
}
