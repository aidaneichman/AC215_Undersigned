import fs from "node:fs"; import path from "node:path";
import { openTake, SITE } from "./lib.mjs";
const T = await openTake("survey");
for (const p of ["org/american-water-works-association", "methods", "connect", "verdict", "odds", "rematch", "rewrite", "alliances", "heard", "team", "profile"]) {
  await T.page.goto(SITE + "/" + p, { waitUntil: "networkidle2", timeout: 60000 }).catch((e) => console.log(p, e.message));
  for (let i = 0; i < 3; i++) await T.settle(500);
  await T.skip(3.5); await T.settle(300); await T.skip(.5);
  await T.page.screenshot({ path: path.join(T.dir, p.split("/")[0] + ".jpg"), type: "jpeg", quality: 70 });
  console.log(p, await T.page.evaluate(() => [document.title, document.documentElement.scrollHeight, [...document.querySelectorAll("nav a, header a")].map((a) => a.textContent.trim() + ":" + a.getAttribute("href")).join(" | ")].join(" ## ")));
}
await T.done();
