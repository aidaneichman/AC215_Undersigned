// Film viewer.html frame by frame: node capture.cjs <pages dir> <frames dir> [seconds] [fps]
const puppeteer = require(process.env.PUP);
const fs = require("fs"), path = require("path");
(async () => {
  const [pages, out, secs = 12, fps = 30] = process.argv.slice(2);
  const nums = fs.readdirSync(pages).filter((f) => /^page-\d{4}\.png$/.test(f)).map((f) => +f.slice(5, 9)).sort((a, b) => a - b);
  const hl = encodeURIComponent(fs.readFileSync(path.join(__dirname, "highlight.json"), "utf8"));
  const b = await puppeteer.launch({ executablePath: process.env.CHROME, args: ["--no-sandbox", "--allow-file-access-from-files"], headless: true });
  const p = await b.newPage(); await p.setViewport({ width: 1920, height: 1080 });
  await p.goto(`file://${path.join(__dirname, "viewer.html")}?pages=${encodeURIComponent("file://" + path.resolve(pages))}&nums=${nums.join(",")}&hl=${hl}`, { waitUntil: "load" });
  await p.waitForFunction(() => window.allLoaded(), { timeout: 120000 });
  const n = Math.round(secs * fps);
  for (let i = 0; i < n; i++) {
    await p.evaluate((t) => window.frame(t), i / fps);
    await p.screenshot({ path: `${out}/f${String(i).padStart(4, "0")}.png` });
  }
  console.log(n, "frames,", nums.length, "pages in the strip");
  await b.close();
})();
