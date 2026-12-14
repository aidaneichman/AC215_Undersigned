// Local demo probe: Find my comment flow, and signed-in Follow -> desk / watchlist. Removes the follow afterwards.
import path from "node:path";
import { openTake, SITE } from "./lib.mjs";
const T = await openTake("survey-blog5");
const { page } = T;
const shot = async (n) => { await page.screenshot({ path: path.join(T.dir, n + ".jpg"), type: "jpeg", quality: 70 }); console.log("shot", n, page.url()); };
const go = async (p) => { await page.goto(SITE + p, { waitUntil: "networkidle2", timeout: 90000 }); for (let i = 0; i < 4; i++) await T.settle(500); await T.skip(2); await T.settle(300); };
const links = () => page.evaluate(() => [...document.querySelectorAll("a,button")].map((e) => (e.tagName + (e.id ? "#" + e.id : "") + " " + (e.getAttribute("href") || "") + " | " + e.textContent.trim().replace(/\s+/g, " ").slice(0, 50))).join("\n"));
await go("/rule/LCRI/overview?as=Aadil");
await shot("ov-in");
await page.click("#follow"); await T.settle(800); await T.skip(.5); await shot("followed");
console.log(await page.evaluate(() => document.body.innerText.match(/Follow[^\n]*/g)));
for (const p of ["/home", "/watchlist", "/"]) { await go(p); await shot("desk" + p.replace(/\//g, "_")); console.log(await links()); }
// clean up: unfollow
const r = await page.evaluate(async () => { const w = await (await fetch("/api/watch", { headers: { "X-Dev-User": "Aadil" } })).json(); const out = []; for (const x of w.mine) out.push((await fetch("/api/watch/" + encodeURIComponent(x.id), { method: "DELETE", headers: { "X-Dev-User": "Aadil" } })).status); return out; });
console.log("unfollowed", r);
await go("/my-comment?as=out");
await page.click("#q"); await page.keyboard.type("AWWA"); await page.keyboard.press("Enter"); await T.settle(1500); await T.skip(.5); await shot("mc-choose");
await page.click(".mc-choice"); await T.settle(2500); await T.skip(.5); await shot("mc-found");
console.log(await page.evaluate(() => [...document.querySelectorAll(".mc-g")].slice(0, 6).map((e) => { const b = e.getBoundingClientRect(); return [Math.round(b.top), Math.round(b.height), e.innerText.slice(0, 80).replace(/\s+/g, " ")].join(" "); }).join("\n")));
await T.done();
