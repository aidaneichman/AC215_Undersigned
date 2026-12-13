// Screenshots of the pages the blog clips use.
import path from "node:path";
import { openTake, SITE } from "./lib.mjs";
const T = await openTake("survey-blog");
const pages = ["rewrite?rule=LCRI", "rule/LCRI/campaigns", "rule/LCRI", "rule/LCRI/overview"];
for (const p of pages) {
  await T.page.goto(SITE + "/" + p, { waitUntil: "networkidle2", timeout: 60000 }).catch((e) => console.log(p, e.message));
  for (let i = 0; i < 3; i++) await T.settle(500);
  await T.skip(6); await T.settle(300); await T.skip(.5);
  const name = p.replace(/[/?=]/g, "_");
  await T.page.screenshot({ path: path.join(T.dir, name + ".jpg"), type: "jpeg", quality: 70 });
  console.log(p, "->", T.page.url(), await T.page.evaluate(() => [document.title, document.documentElement.scrollHeight].join(" ## ")));
}
await T.done();
