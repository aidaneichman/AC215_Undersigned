// What is behind each group of wheels on the two testing slides. Counts and times are from the GitHub Actions run on the submitted commit (run 47227301070).
const T = (n, c, d) => ({ n, c, d }), L = (n) => ({ n, big: 1 }), J = (n, d, steps, x = {}) => ({ n, d, steps, ...x });
export const DRAWERS = {
  tests: [
    { h: "172 server tests", p: "Every dot is one test. No network, no real database, a stand-in for Claude.", cols: 2, rows: [
      T("Finding and requesting rules", 57, "no fourth open request"), T("Asks, reports and drafts", 36, "people can co-sign a draft"),
      T("Reading the record", 35, "only a yes counts as a change"), T("Accounts and teams", 23, "only you see your drafts"),
      T("Iris and the coach", 21, "says so if Claude runs out"), { n: "82% of the server’s code tested", cov: 82, gate: 50, d: "goal: 50%" }] },
    { h: "6 integration tests", p: "Nothing is faked here: real API, real database, real search model, real rule.", cols: 2, rows: [
      L("The rule is loaded in the database"), L("Sections come back in reading order"), L("A plain question finds the lead pipe text"), L("Search works by word and by meaning"), L("A wrong rule number gets a clear error"), L("With no model loaded, it says so")] },
    { h: "12 browser tests", p: "A robot opens a real browser and clicks through the running app.", cols: 3, rows: [
      "Home lists the ready rules", "Search opens the best match", "A rule’s card opens the rule", "A section lists its comments", "Opening a topic lists its asks", "Iris opens from a rule", "No match? You can ask for it", "Asking for a rule needs sign-in", "So does your request list", "A teammate joins by link", "The map tour runs and closes", "No Claude key, no coach tab"].map(L) }],
  ci: [
    { h: "The pipeline: 8 checks", p: "Each one installs, checks the style, runs its tests and reports coverage.", cols: 2, rows: [
      T("data-collector", 18, "downloads the comments"), T("data-processor", 69, "gets the text out of PDFs and scans"), T("campaign-builder", 78, "finds copies of the same letter"), T("passage-stage", 53, "cuts letters into passages"),
      T("rule-passages", 100, "cuts up the rule and searches it"), T("response-index", 23, "lines up EPA’s answers"), T("argument-graph", 46, "pulls out the arguments"), T("linker-train", 5, "trains our section model")] },
    { h: "The servers: 2 checks", p: "Passing the tests isn’t enough. Too little coverage fails the check too.", cols: 1, rows: [
      { n: "outcome-graph", c: 172, d: "the app", cov: 82, gate: 75 }, { n: "api-service", c: 55, d: "the older API", cov: 94, gate: 50 }] },
    { h: "The web pages: 2 checks", p: "If a page won’t build, we find out here, not on the live site.", cols: 1, rows: [
      J("oversight-web", "the app’s pages", ["Install", "Build every page"]), J("frontend", "the older rule page", ["Install", "Style check", "21 tests", "Build"])] },
    { h: "Everything running: 2 checks", p: "These start the real containers, the same way you would on a laptop.", cols: 1, rows: [
      J("oversight-e2e", "3 min 10 s", ["Start app, database, sign-in", "Open a browser", "12 tests"]), J("integration", "4 min 48 s", ["Wait for the 10 Python checks", "Start the search services", "6 tests"])] }],
};
const dots = (n) => { let h = ""; for (let i = 0; i < n; i += 50) h += `<i class="dots" style="--n:${Math.min(50, n - i)};--d:${(i / 50) * 0.3}s"></i>`; return h; };
export function drawerHtml(id, i) { const D = DRAWERS[id][i];
  return `<h2>${D.h}</h2><p>${D.p}</p><div class="rows k${D.cols}">${D.rows.map((r, j) => `<div class="row${r.big ? " big" : ""}" style="--j:${j}"><div class="top"><em></em><b>${r.n}</b>${r.d ? `<span>${r.d}</span>` : ""}${r.c ? `<strong>${r.c}</strong>` : ""}</div>${r.c && r.cov == null ? dots(r.c) : ""}${r.cov != null ? `<div class="cov"><i style="width:${r.cov}%"></i><u style="left:${r.gate}%"></u></div>${D.cols === 1 ? `<div class="covt">${r.cov}% covered<small>fails below ${r.gate}%</small></div>` : ""}` : ""}${r.steps ? `<div class="steps">${r.steps.map((s) => `<span>${s}</span>`).join("<u></u>")}</div>` : ""}</div>`).join("")}</div>`; }
