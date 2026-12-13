// Read-only: screenshot of the top issue on k8s and the Copilot panel's markup outline.
import fs from "node:fs";
import path from "node:path";
import { openTake } from "./lib.mjs";
const T = await openTake("demo-look", { userDataDir: "C:\\Users\\aadil\\undersigned-capture-fresh" });
await T.page.goto("https://k8s.undersigned.me/rule/LCRI/workspace/issue/I004353", { waitUntil: "networkidle2", timeout: 90000 });
for (let i = 0; i < 40; i++) { await T.skip(.2); await T.settle(250); }
await T.page.screenshot({ path: path.join(T.dir, "issue.jpg"), type: "jpeg", quality: 70 });
const html = await T.page.evaluate(() => document.querySelector("#copilot")?.outerHTML || "none");
fs.writeFileSync(path.join(T.dir, "copilot.html"), html.replace(/\S+@\S+\.\w+/g, "<email>"));
await T.done();
