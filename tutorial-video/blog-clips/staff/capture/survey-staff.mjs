// One screenshot per staff page, to plan the blog clips.
import path from "node:path";
import { openTake, SITE } from "./lib.mjs";
const T = await openTake("survey-staff");
const pages = ["rule/LCRI/analysis?view=issues&as=Aadil", "rule/LCRI/analysis?view=types", "rule/LCRI/workspace", "rule/LCRI/workspace/issue/I004353"];
for (const p of pages) {
  await T.page.goto(SITE + "/" + p, { waitUntil: "networkidle2", timeout: 60000 }).catch((e) => console.log(p, e.message));
  for (let i = 0; i < 4; i++) await T.settle(500);
  await T.skip(2); await T.settle(300); await T.skip(.5);
  const name = p.split("?")[0].replaceAll("/", "_") + (p.includes("types") ? "_types" : "");
  await T.page.screenshot({ path: path.join(T.dir, name + ".jpg"), type: "jpeg", quality: 70 });
  console.log(p, "->", T.page.url(), await T.page.evaluate(() => [document.title, document.documentElement.scrollHeight].join(" ## ")));
}
await T.done();
