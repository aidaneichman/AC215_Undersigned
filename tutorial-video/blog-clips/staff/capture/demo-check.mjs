// Read-only: the team, the top of the LCRI queue, and whether the Copilot's model is on, through the app's own fetch.
import { openTake } from "./lib.mjs";
const K8S = "https://k8s.undersigned.me";
const T = await openTake("demo-check", { userDataDir: "C:\\Users\\aadil\\undersigned-capture-fresh" });
await T.page.goto(K8S + "/rule/LCRI/workspace", { waitUntil: "networkidle2", timeout: 90000 });
for (let i = 0; i < 60 && !(await T.page.$(".ws-list .ws-row:not(.hd)")); i++) { await T.skip(.2); await T.settle(300); }
const q = await T.page.evaluate(() => ({ lede: document.querySelector(".ws-lede")?.textContent, rows: [...document.querySelectorAll(".ws-list .ws-row:not(.hd)")].slice(0, 3).map((r) => [r.dataset.i, r.querySelector(".ws-t a")?.textContent, r.querySelector(".ws-st")?.value]) }));
console.log(JSON.stringify(q));
const id = q.rows[0]?.[0];
await T.page.goto(K8S + "/rule/LCRI/workspace/issue/" + id, { waitUntil: "networkidle2", timeout: 90000 });
for (let i = 0; i < 80 && !(await T.page.$("#copilot .cp-opt")); i++) { await T.skip(.2); await T.settle(300); }
console.log(JSON.stringify(await T.page.evaluate(() => ({ msg: document.querySelector("#copilot .cp-msg")?.textContent, left: document.querySelector("#copilot .cp-left")?.textContent, draftDisabled: document.querySelector('#copilot [data-draft="adopt"]')?.disabled, opts: [...document.querySelectorAll("#copilot .cp-opt")].map((o) => o.innerText.replace(/\s+/g, " ").slice(0, 60)), work: document.querySelector("#work")?.innerText.replace(/\s+/g, " ") }))));
await T.done();
