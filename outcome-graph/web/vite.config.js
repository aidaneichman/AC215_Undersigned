import { defineConfig } from "vite";
import { resolve } from "node:path";

// Pages: landing, the map for one rule, organization scorecards, methods, connect (MCP), prepare, admin,
// and the platform pages (home, watchlist, comments, teams, explore, rulehub, developers).
const PAGES = ["index", "rule", "org", "methods", "connect", "prepare", "admin", "profile", "heard", "alliances", "odds", "rewrite", "rematch", "verdict", "team",
  "home", "map", "watchlist", "comments", "teams", "explore", "rulehub", "developers",
  "start", "ask", "grid", "inbox", "soon", "draft", "orgreport", "requests", "analysis", "raised",
  "workspace", "response", "mycomment"];  // the platform pages on the shared chrome (src/chrome.js)

// In production FastAPI maps /team, /rule/LCRI, /org/<slug> and so on to the built pages. The dev
// server needs the same map, or every pretty URL falls back to the landing page.
const prettyUrls = () => ({
  name: "pretty-urls",
  configureServer(server) {
    server.middlewares.use((req, _res, next) => {
      const [path, qs = ""] = req.url.split("?");
      const seg = path.split("/").filter(Boolean);
      let page = null;
      if (seg.length === 0 || (seg.length === 1 && seg[0] === "index.html")) page = "start";  // signed out: the entry; signed in: start.js sends you to /inbox
      else if (seg.length === 1 && (seg[0] === "home" || seg[0] === "map")) page = "map";
      else if (seg[0] === "ask" && seg.length === 2) page = "ask";
      else if (seg[0] === "rules" && seg.length === 1) page = "explore";  // the storefront rules page: search, results, requests
      else if (seg[0] === "rules" && seg.length === 2) page = "grid";
      else if (seg[0] === "org" && seg.length === 4 && seg[2] === "rule") page = "orgreport";  // org outcome report (src/page-org.js)
      else if (seg[0] === "rule" && seg.length === 3 && seg[2] === "draft") page = "draft";  // draft workspace (src/page-draft.js)
      else if (seg[0] === "rule" && seg[2] === "workspace") page = seg[3] === "issue" ? "response" : "workspace";  // staff response queue and one issue (src/page-workspace.js, src/page-response.js)
      else if (seg[0] === "rule" && seg[2] === "analysis") page = "analysis";  // team view of the letters (src/page-analysis.js)
      else if (seg[0] === "rule" && seg[2] === "raised") page = "raised";  // its public version (src/page-raised.js)
      else if (seg[0] === "my-comment" && seg.length === 1) page = "mycomment";  // find EPA's answers to one comment
      else if (seg[0] === "landing" && seg.length === 1) page = "index";
      else if (seg[0] === "desk" && seg.length === 1) page = "home";
      else if (seg[0] === "rule" && seg.length === 2) page = "rule";
      else if (seg[0] === "rule" && seg.length === 3) page = "rulehub";
      else if (seg[0] === "org" && seg.length === 2) page = "orgreport";  // the org's rules (src/page-org.js); /org alone is the claim page
      else if ((seg[0] === "org" || seg[0] === "prepare") && seg.length <= 2) page = seg[0];
      else if (seg.length === 1 && PAGES.includes(seg[0]) && seg[0] !== "index") page = seg[0];
      if (page) req.url = `/${page}.html${qs ? "?" + qs : ""}`;
      next();
    });
  },
});

const API = process.env.OVERSIGHT_API || "http://127.0.0.1:8077";
export default defineConfig({
  plugins: [prettyUrls()],
  // npm test: pure render helpers in jsdom; pages are covered by outcome-graph/e2e.
  test: { environment: "jsdom" },
  server: { host: "127.0.0.1", port: 5177, proxy: { "/api": API, "/calendar.ics": API, "/mcp": API, "/og": API, "/rtc": API } },
  build: {
    outDir: "dist", emptyOutDir: true, chunkSizeWarningLimit: 900,
    rollupOptions: { input: Object.fromEntries(PAGES.map((n) => [n, resolve(import.meta.dirname, `${n}.html`)])) },
  },
});
