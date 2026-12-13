// Survey pages of the live site: screenshot + list of buttons/links, to plan the blog clips.
import path from "node:path";
import fs from "node:fs";
import { openTake, SITE } from "./lib.mjs";
const T = await openTake("survey-blog");
const pages = (process.argv[2] || "").split(",");
for (const p of pages) {
  await T.page.goto(SITE + "/" + p, { waitUntil: "networkidle2", timeout: 60000 }).catch((e) => console.log(p, e.message));
  for (let i = 0; i < 3; i++) await T.settle(500);
  await T.skip(3.5); await T.settle(300); await T.skip(.5);
  const name = (p || "home").replaceAll("/", "_").replaceAll("?", "_");
  await T.page.screenshot({ path: path.join(T.dir, name + ".jpg"), type: "jpeg", quality: 70, fullPage: true });
  const info = await T.page.evaluate(() => ({ title: document.title, url: location.href, h: document.documentElement.scrollHeight,
    links: [...document.querySelectorAll("a,button,input")].map((e) => (e.tagName + " " + (e.id ? "#" + e.id + " " : "") + (e.className && typeof e.className === "string" ? "." + e.className.split(" ").join(".") + " " : "") + (e.getAttribute("href") || "") + " | " + (e.textContent || e.placeholder || "").trim().replace(/\s+/g, " ").slice(0, 60))).slice(0, 120),
    text: document.body.innerText.slice(0, 2500) }));
  fs.writeFileSync(path.join(T.dir, name + ".json"), JSON.stringify(info, null, 1));
  console.log(p || "/", "->", info.url, info.title, info.h);
}
await T.done();
