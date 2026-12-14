import { openTake, SITE } from "./lib.mjs";
const T = await openTake("probe-blog");
T.page.on("console", (m) => console.log("console", m.type(), m.text().slice(0, 200)));
const { page } = T;
await page.goto(SITE + "/rewrite?rule=LCRI", { waitUntil: "networkidle2", timeout: 60000 });
for (let i = 0; i < 3; i++) await T.settle(500);
for (let i = 0; i < 60 && !(await page.evaluate(() => !!document.querySelector("#sheet .p"))); i++) { await T.skip(.2); await T.settle(250); }
await T.skip(2); await T.settle(300);
console.log(await page.evaluate(() => [...document.querySelectorAll("#sheet .p")].filter((e) => /calendar/.test(e.textContent) && /business/.test(e.textContent)).map((e) => e.dataset.i + " " + e.className + " :: " + e.textContent.slice(0, 160)).join("\n")));
await T.done();
