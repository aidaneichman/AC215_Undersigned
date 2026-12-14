// One real Iris call on LCRI, saved with its timing so the capture can replay it. Usage: node record-lcri.mjs
import fs from "node:fs";
const SITE = "https://undersigned.me";
const body = { question: "Which asks actually changed the final rule on service line replacement?", docket: "EPA-HQ-OW-2022-0801", conversation_id: null, history: [] };
const t0 = Date.now();
const res = await fetch(`${SITE}/api/ask`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
if (!res.ok) { console.error(res.status, await res.text()); process.exit(1); }
const chunks = [];
const dec = new TextDecoder();
for await (const part of res.body) chunks.push({ t: Date.now() - t0, text: dec.decode(part, { stream: true }) });
fs.writeFileSync("recorded/ask-lcri.json", JSON.stringify(chunks));
console.log(chunks.length, "chunks,", Date.now() - t0, "ms");
