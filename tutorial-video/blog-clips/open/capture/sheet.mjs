// Contact sheet of frames or pictures, for checking takes. Usage: node sheet.mjs out.jpg COLS img1 img2 ...
import fs from "node:fs"; import path from "node:path"; import { createRequire } from "node:module";
const puppeteer = createRequire(import.meta.url)(path.join(import.meta.dirname, "..", "..", "..", "ac215_Undersigned", "tutorial-video", "capture", "node_modules", "puppeteer-core"));
const [out, cols, ...imgs] = process.argv.slice(2);
const w = Math.floor(1800 / +cols);
const html = `<body style="margin:0;background:#333;display:flex;flex-wrap:wrap;width:1800px;font:12px sans-serif;color:#fff">${imgs.map((p) => `<div style="width:${w}px;position:relative"><img style="width:${w - 4}px;display:block" src="data:image/jpeg;base64,${fs.readFileSync(p).toString("base64")}"><div style="position:absolute;left:2px;bottom:2px;background:#000a;padding:0 4px">${path.basename(p)}</div></div>`).join("")}</body>`;
const b = await puppeteer.launch({ executablePath: "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe", headless: true });
const p = await b.newPage(); await p.setViewport({ width: 1800, height: 1000 }); await p.setContent(html); await new Promise((r) => setTimeout(r, 500));
await p.screenshot({ path: out, fullPage: true, type: "jpeg", quality: 82 }); await b.close();
