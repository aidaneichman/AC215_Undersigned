// Screenshots of the light local copy, to check the theme.
import path from "node:path";
import { openTake, SITE } from "./lib.mjs";
const T = await openTake("survey-light");
T.page.on("console", (m) => { if (m.type() === "error" || m.type() === "warn") console.log("console", m.type(), m.text().slice(0, 200)); });
T.page.on("requestfailed", (r) => console.log("failed", r.url().slice(0, 120)));
T.page.on("response", (r) => { if (r.status() >= 400) console.log("http", r.status(), r.url().slice(0, 120)); });
await T.page.evaluateOnNewDocument(() => { try { localStorage.setItem("ov-hint", "1"); localStorage.setItem("ov-tour", "1"); localStorage.setItem("sf-theme", "light"); } catch {} });
for (const p of (process.argv[2] || "rewrite?rule=LCRI&p=501,rule/LCRI,rule/PFAS").split(",")) {
  await T.page.goto(SITE + "/" + p, { waitUntil: "networkidle2", timeout: 90000 }).catch((e) => console.log(p, e.message));
  for (let i = 0; i < 40 && !(await T.page.evaluate(() => !!document.querySelector("#sheet .p") || !!window.__og)); i++) { await T.skip(.2); await T.settle(300); }
  await T.skip(7); await T.settle(300); await T.skip(.5);
  await T.page.screenshot({ path: path.join(T.dir, p.replace(/[/?=&]/g, "_") + ".jpg"), type: "jpeg", quality: 70 });
  console.log(p, "->", await T.page.evaluate(() => document.title + " og=" + !!window.__og + " tabs=" + document.querySelectorAll("#tabs [data-tab]").length + " suggest=" + document.querySelectorAll(".suggest button").length));
}
await T.done();
