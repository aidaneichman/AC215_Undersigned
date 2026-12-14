import { build } from "esbuild"; import fs from "fs";
const r = await build({ entryPoints: ["src/main.js"], bundle: true, minify: true, format: "esm", write: false, loader: { ".json": "json", ".webp": "dataurl" } });
const js = r.outputFiles[0].text.replaceAll("</script", "<\\/script"), f = fs.readFileSync("inter-latin.woff2").toString("base64");
const html = fs.readFileSync("page.html", "utf8").replace("FONT", () => "data:font/woff2;base64," + f).replace("/*APP*/", () => js);
const OUT = process.argv[2] || "index.html"; fs.writeFileSync(OUT + ".tmp", html); fs.renameSync(OUT + ".tmp", OUT); // swap in one step, so index.html is never half written
console.log(OUT, (fs.statSync(OUT).size / 1024) | 0, "KB");
