// Q&A cards. Plain white, big type, six rows at most. Iris can pull one up (show_card) and the M menu lists them.
const code = (s) => `<code>${s}</code>`;
export const CARDS = {
  why: { t: "Why this, and not that", cols: 3, rows: [
    ["One server for page and API", "not two services", "fewer things to break, but they scale together"],
    ["Rule files packed in the app", "not a database", "they only change when we build a rule"],
    ["Claude looks things up", "not from memory", "you can click and check"],
    ["One-way messages (SSE)", "not WebSockets", "we never talk back mid-answer"],
    ["Plain JavaScript", "not React", "pages are mostly reading"]] },
  coverage: { t: "82% of the server is tested", bars: true, rows: [["hub.py", 99], ["platform_api.py", 96], ["coach.py", 88], ["server.py", 74], ["build.py", 12], ["extract.py and assign.py", 0, "run by hand, they call Claude"]], foot: "4,646 lines, 815 not run by a test." },
  api: { t: "The API", cols: 2, rows: [
    [code("GET /api/catalog"), "search our rules"], [code("GET /api/rule/{key}"), "one rule"], [code("GET /api/asks/{id}"), "one ask and EPA's answer"],
    [code("POST /api/ask"), "a question for Iris, streamed"], [code("POST /api/requests"), "ask for a rule"], [code("POST /api/admin/requests/{docket}"), "approve or reject it"]] },
  tests: { t: "The tests", cols: 2, rows: [["Unit and API tests", "172, on the server"], ["Browser tests", "12"], ["Integration", "6"], ["Each pipeline container", "its own tests"]], foot: "All run on every pull request." },
  breaks: { t: "Three breaks, one line each", cols: 2, rows: [
    [code("MAX_OPEN_REQUESTS = 3000"), "5 failed, 167 passed"], [code("def _is_admin(u): return True"), "1 failed, 171 passed"], [code("def rule_has(quote): return True"), "1 failed, 171 passed"], ["Nothing changed", "172 passed"]] },
  sources: { t: "Where it comes from", cols: 2, rows: [["Map", "OpenStreetMap contributors"], ["Pipes", "Boston Water and Sewer Commission service line inventory"], ["EPA answers", "EPA response to comments documents"]], foot: "Map data © OpenStreetMap contributors" },
};
export const CARD_TITLES = { why: "Why this, not that", coverage: "Coverage", api: "The API", tests: "The tests", breaks: "The three breaks", sources: "Sources" };
export function cardHtml(k) { const c = CARDS[k]; if (!c) return "";
  const rows = c.rows.map((r) => c.bars ? `<div class="r bar"><span>${r[0]}</span><span class="track"><span style="width:${r[1]}%"></span></span><b>${r[1]}%</b>${r[2] ? `<small>${r[2]}</small>` : ""}</div>` : `<div class="r c${c.cols}">${r.map((x, i) => (i ? `<span>${x}</span>` : `<b>${x}</b>`)).join("")}</div>`).join("");
  return `<h2>${c.t}</h2>${rows}${c.foot ? `<p>${c.foot}</p>` : ""}`; }
