// Makes one real Iris call and one real Coach call and saves each streamed reply with its timing.
// The captures replay these files, so retakes do not use up the daily limit. Usage: node record.mjs ask|coach
import fs from "node:fs";
const SITE = "https://outcome-graph-658318685216.us-central1.run.app";
const DOCKET = "EPA-HQ-OW-2022-0114";
const DRAFT = `Our small utility serves 3,000 people from two wells. We ask EPA to give systems serving under 10,000 people five years to comply with the PFAS MCLs instead of three.

EPA should drop the Hazard Index and regulate only PFOA and PFOS, since the science on the other four is weak.

We also need federal money to pay for treatment, because our customers cannot absorb a doubling of rates. Finally, EPA should let us use point-of-use filters instead of central treatment.`;
const BODIES = {
  ask: { question: "Did anyone get more time to comply? What did EPA say?", docket: DOCKET, conversation_id: null, history: [] },
  coach: { draft: DRAFT, docket: DOCKET, draft_id: null },
};
const name = process.argv[2];
const t0 = Date.now();
const res = await fetch(`${SITE}/api/${name}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(BODIES[name]) });
if (!res.ok) { console.error(res.status, await res.text()); process.exit(1); }
const chunks = [];
const dec = new TextDecoder();
for await (const part of res.body) chunks.push({ t: Date.now() - t0, text: dec.decode(part, { stream: true }) });
fs.writeFileSync(`recorded/${name}.json`, JSON.stringify(chunks));
console.log(name, chunks.length, "chunks,", Date.now() - t0, "ms");
