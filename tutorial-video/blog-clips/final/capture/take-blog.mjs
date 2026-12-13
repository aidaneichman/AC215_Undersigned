// Short takes for the blog clips, all on the Lead and Copper Rule Improvements (LCRI).
// Usage: node take-blog.mjs changes|campaigns|iris|coach [SUFFIX]   (SUFFIX names a variant take, e.g. "light")
import { openTake, SITE, paced } from "./lib.mjs";
const name = process.argv[2];
// the draft behind recorded/coach.json (record.mjs)
const DRAFT = `Our small utility serves 3,000 people from two wells. We ask EPA to give systems serving under 10,000 people five years to comply with the PFAS MCLs instead of three.

EPA should drop the Hazard Index and regulate only PFOA and PFOS, since the science on the other four is weak.

We also need federal money to pay for treatment, because our customers cannot absorb a doubling of rates. Finally, EPA should let us use point-of-use filters instead of central treatment.`;
const REPLAYS = { iris: { ask: paced("ask-lcri", 650, 38), agentOn: true }, coach: { coach: paced("coach", 650, 60), agentOn: true } };
const T = await openTake("blog-" + name + (process.argv[3] ? "-" + process.argv[3] : ""), { replays: REPLAYS[name] || {} });
const { page } = T;
// no first-visit hint or guided tour on the map
await page.evaluateOnNewDocument(() => { try { localStorage.setItem("ov-hint", "1"); localStorage.setItem("ov-tour", "1"); localStorage.setItem("sf-theme", "light"); } catch {} });
const open = async (p, skip = 0) => {
  await page.goto(SITE + p, { waitUntil: "networkidle2", timeout: 60000 });
  for (let i = 0; i < 3; i++) await T.settle(500);
  if (skip) { await T.skip(skip); await T.settle(300); await T.skip(0.3); }
};

const clips = {
  // The Changes view: § 141.85(c)(2), "three calendar days" becomes "three business days".
  changes: async () => {
    // ?t= breaks the live page, so: load (it autoplays to final), then play once off camera to get back to the proposal
    await page.goto(SITE + "/rewrite?rule=LCRI", { waitUntil: "networkidle2", timeout: 60000 });
    for (let k = 0; k < 60 && !(await page.evaluate(() => !!document.querySelector("#sheet .p"))); k++) { await T.skip(0.2); await T.settle(250); }
    const i = await page.evaluate(() => [...document.querySelectorAll("#sheet .p")].find((e) => /Timing of notification/.test(e.textContent) && /calendar/.test(e.textContent))?.dataset.i);   // 501 on the live site
    console.log("paragraph", i);
    await page.goto(SITE + `/rewrite?rule=LCRI&p=${i}`, { waitUntil: "networkidle2", timeout: 60000 });
    for (let k = 0; k < 60 && !(await page.evaluate(() => !!document.querySelector("#sheet .p"))); k++) { await T.skip(0.2); await T.settle(250); }
    await T.skip(6); await T.settle(300);
    await page.click("#play"); await T.skip(4); await T.settle(300); await T.skip(0.5);
    await page.mouse.move(1000, 330);
    console.log("slider at", await page.evaluate(() => document.querySelector("#t").value));
    const para = `#sheet .p[data-i="${i}"]`;
    console.log("para text", await page.evaluate((q) => document.querySelector(q).textContent.slice(0, 200), para));
    const words = async () => page.evaluate((q) => {
      const p = document.querySelector(q), out = {};
      for (const s of p.querySelectorAll("span.a, span.r")) if (/^(calendar|business)\b/.test(s.textContent.trim())) { const b = s.getBoundingClientRect(); out[s.className + ":" + s.textContent.trim()] ??= { x: b.left, y: b.top, w: b.width, h: b.height }; }
      return out;
    }, para);
    T.cursor = { x: 1000, y: 330 };
    await T.mark("start", { para, play: "#play", track: ".rw-track", side: "#side", doc: "#doc", sec: "#s-141\\.85 .sh" });
    console.log("words at start", JSON.stringify(await words()));
    console.log("side", (await page.evaluate(() => document.querySelector("#side").innerText)).slice(0, 600));
    await T.hold(0.8);
    await T.moveTo("#play", 0.8); await T.hold(0.2);
    await T.click();
    await T.mark("play", { para });
    await T.hold(3.0);
    await T.mark("final", { para, side: "#side" });
    console.log("words at end", JSON.stringify(await words()));
    await T.move(1000, 560, 0.8);
    await T.hold(2.0);
  },
  // The Campaigns tab: form letters grouped, one letter for its copies.
  campaigns: async () => {
    await open("/rule/LCRI/campaigns", 2);
    T.cursor = { x: 1100, y: 160 };
    const rows = (k) => ["#camp tr.click", k];
    console.log("lead", await page.evaluate(() => document.querySelector("#tab")?.innerText.slice(0, 300)));
    await T.mark("page", { tab: "#tab", table: "#camp", head: "#camp thead", r0: rows(0), r1: rows(1), r2: rows(2), r3: rows(3), panel: ".panel" });
    console.log("row cells", await page.evaluate(() => [...document.querySelectorAll("#camp tr.click td")].slice(0, 5).map((t) => { const b = t.getBoundingClientRect(); return `${Math.round(b.left)},${Math.round(b.top)},${Math.round(b.width)}x${Math.round(b.height)}`; }).join(" | ")));
    await T.hold(0.8);
    await T.moveTo(...rows(0).slice(0, 1), 0.8, [0.25, 0.5]);
    await T.mark("hover0", { r0: rows(0) });
    await T.hold(2.4);
    await T.moveTo("#camp tr.click", 0.6, [0.25, 0.5], 1);
    await T.mark("hover1", { r1: rows(1) });
    await T.hold(2.0);
  },
  // Iris on the LCRI map: a recorded reply, replayed.
  iris: async () => {
    await page.evaluateOnNewDocument(() => { try { localStorage.setItem("ov-hint", "1"); } catch {} });
    await page.goto(SITE + "/rule/LCRI", { waitUntil: "networkidle2", timeout: 60000 });
    for (let i = 0; i < 80 && !(await page.evaluate(() => !!window.__og)); i++) { await T.skip(0.2); await T.settle(150); }
    await T.skip(6); await T.settle(400); await T.skip(0.5);
    T.cursor = { x: 1420, y: 640 };
    await T.mark("start", { panel: "#panel", suggest: ".suggest", q0: [".suggest button", 0], graph: "#graph", chat: "#chat" });
    console.log("suggestions", await page.evaluate(() => [...document.querySelectorAll(".suggest button")].map((b) => b.textContent).join(" | ")));
    await T.hold(0.4);
    await T.moveTo(".suggest button", 0.8, [0.5, 0.5], 0); await T.hold(0.2);
    await T.click();
    await T.mark("sent", { panel: "#panel", graph: "#graph" });
    let done = null;
    for (let i = 0; i < 400; i++) { await T.frame(); if (i % 10 === 0) { const b = await page.evaluate(() => !!document.querySelector(".msg.bot .cost") || (!document.querySelector(".msg.bot .b.cursor") && !!document.querySelector(".msg.bot .b")?.textContent)); if (b) { done = i; break; } } }
    console.log("reply after frames", done);
    await T.settle(500); await T.hold(0.8);
    // the chips still in view once the chat has scrolled to the end of the reply
    const chips = await page.evaluate(() => {
      const c = document.querySelector("#chat").getBoundingClientRect();
      return [...document.querySelectorAll(".msg.bot .b .chip")].map((e, i) => { const b = e.getBoundingClientRect(); return { i, x: b.left, y: b.top, w: b.width, h: b.height, ok: b.top > c.top + 30 && b.bottom < c.bottom - 30, t: e.textContent.slice(0, 60) }; });
    });
    console.log("chips", JSON.stringify(chips));
    const k = chips.find((c) => c.ok)?.i ?? 0;
    const sel = [".msg.bot .b .chip", k];
    await T.mark("answer", { b: ".msg.bot .b", chip: sel, graph: "#graph", chat: "#chat" });
    console.log("answer", (await page.evaluate(() => document.querySelector("#chat").innerText)).slice(-500));
    await T.moveTo(".msg.bot .b .chip", 0.8, [0.4, 0.5], k);
    await T.mark("hover", { chip: sel, tip: "#tip" });
    await T.hold(2.2);
  },
  // Coach on the PFAS map (the tutorial's recorded check): paste the example, check it, show the changes.
  coach: async () => {
    await page.goto(SITE + "/rule/PFAS", { waitUntil: "networkidle2", timeout: 60000 });
    for (let i = 0; i < 80 && !(await page.evaluate(() => !!window.__og)); i++) { await T.skip(0.2); await T.settle(150); }
    await T.skip(6); await T.settle(400); await T.skip(0.5);
    await page.click('#tabs [data-tab="coach"]'); await T.skip(0.6); await T.settle(300); await T.skip(0.3);
    T.cursor = { x: 1420, y: 620 };
    await T.mark("coach", { panel: "#panel", box: "#coach-box", ta: "#coach-draft", go: "#coach-go", graph: "#graph" });
    await T.hold(0.3);
    // paste the draft the recorded check was made with (record.mjs), as a paste: all at once
    await T.moveTo("#coach-draft", 0.6, [0.4, 0.4]); await T.hold(0.15); await T.click();
    await page.evaluate((t) => { const ta = document.querySelector("#coach-draft"); ta.value = t; ta.dispatchEvent(new Event("input", { bubbles: true })); }, DRAFT);
    await T.hold(0.7);
    await T.mark("draft", { box: "#coach-box", go: "#coach-go" });
    await T.moveTo("#coach-go", 0.5); await T.hold(0.15); await T.click({ settle: 1200 });
    await T.mark("sent", { panel: "#panel", graph: "#graph" });
    let n = 0;
    for (; n < 330; n++) { await T.frame(); if (n % 10 === 0 && await page.evaluate(() => !!document.querySelector("#coach-out .ccard"))) break; }
    console.log("result after frames", n);
    await T.hold(0.3);
    const sc = await page.evaluate(() => { let e = document.querySelector("#coach-out"); while (e && !(e.scrollHeight > e.clientHeight + 4 && /auto|scroll/.test(getComputedStyle(e).overflowY))) e = e.parentElement; return e ? "#" + e.id : null; });
    const by = await page.evaluate((q) => { const b = document.querySelector(".cbest"), e = document.querySelector(q); return b.getBoundingClientRect().top - e.getBoundingClientRect().top - 14; }, sc);
    console.log("scroller", sc, by);
    await T.scrollIn(sc, by, 0.8); await T.hold(0.3);
    await T.mark("result", { best: ".cbest", body: "#cb-body", diff: "#cb-diff", panel: "#panel" });
    await T.hold(0.6);
    await T.moveTo("#cb-diff", 0.6); await T.mark("diff", { b: "#cb-diff", body: "#cb-body" }); await T.click(); await T.hold(0.4);
    await T.mark("shown", { best: ".cbest", body: "#cb-body" });
    console.log("result text", (await page.evaluate(() => document.querySelector(".cbest")?.innerText || "")).slice(0, 700));
    await T.hold(2.4);
  },
};
await clips[name]();
await T.done();
