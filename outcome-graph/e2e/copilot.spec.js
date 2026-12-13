import { expect, test } from "@playwright/test";

// The Copilot beside the response editor. These tests answer /api/workspace themselves and check what the
// panel shows, streams and puts in the editor. The API is tested in tests/test_copilot.py.
const API = "/api/workspace/LCRI", I1 = `${API}/issue/I1`;
const ana = { id: "u1", name: "Ana" };
const statuses = ["unassigned", "drafting", "in review", "final"];
const OPTIONS = { adopt: "Adopt", partly_adopt: "Partly adopt", decline: "Decline", clarify: "Clarify" };
const DRAFT = "The EPA declines. “Small systems need <b>twenty</b> years.” (L-0001) [staff: the reason]";
const comment = { id: "C1", letter_id: "L-0001", side: "for", who: "Denver Water", copies: 1, quote: "Small systems need <b>twenty</b> years.", checked: true };
const past = { id: "P1", rule: "LCRR", rule_title: "Revisions", final: "2021", ask: "Allow fifteen years", verdict: "declined", href: "/rule/LCRR?ask=1" };
const section = { section: "141.84", title: "Service lines", why: ["the issue is filed here"], paras: [{ id: "R1", cite: "§ 141.84(d)(4)", op: "modified", text: "Within [-ten-] {+10 program+} years." }] };
const row = (key, label, ok, items = []) => ({ key, label, test: `${label} test.`, ok, n: items.length, failed: ok ? 0 : 1, items, why: items.length ? "" : "Nothing here." });
const sse = (events) => ({ status: 200, contentType: "text/event-stream", body: events.map((e) => `data: ${JSON.stringify(e)}\n\n`).join("") });

/** Answers the API with one issue. `on: false` is a server with no model. Returns the writes the page sent. */
async function stub(page, { on = true, fail = null } = {}) {
  const sent = [], model = { on, message: on ? null : "The model is off on this server.", left: 40, limit: 40 };
  const stamp = { by: "Ana", at: new Date().toISOString(), evidence: "k", refs: { C1: comment, R1: section.paras[0], P1: past } };
  const checks = (text) => [/\[staff/.test(text) ? row("complete", "Finished text", false, [{ what: "[staff: the reason]", ok: false, why: "A note to staff is still in the text." }]) : row("complete", "Finished text", true, [{ what: "3 words", ok: true, why: "Nothing is left to fill in." }]), row("revisions", "Stated revisions", true)];
  let work = { status: "drafting", assignee: ana, by_section: false }, body = "Ana's own words.";
  await page.route("**/api/workspace/**", async (route) => {
    const req = route.request(), path = new URL(req.url()).pathname, b = req.method() === "GET" ? null : req.postDataJSON();
    const json = (x, status = 200) => route.fulfill({ status, json: x });
    if (b) sent.push({ path, body: b });
    if (path === I1) {
      return json({ me: ana, team: { id: "t1", name: "Water", role: "owner" }, rule: { docket: "TST", key: "LCRI", title: "Lead" }, statuses, options: OPTIONS, deadline: null, members: [ana],
        issue: { issue_id: "I1", label: "Allow twenty years", section: "§ 141.84", backers: 12, opponents: 3, n_letters_incl_copies: 40, n_campaigns: 1, section_info: { section_ref: "S", label: "§ 141.84", title: "Lines" }, theme: null, independent: 15, n_claims: 1, by_type: { for: {}, against: {} }, stances: {} },
        work, quotes: [], claims: 1, quotes_failed: 0, letters: { issue_id: "I1", letters: 1, independent: 1, items: [] }, offers: [], similar_ask: null, precedent: [], response: { issue_id: "I1", body, option: "adopt", by: "Ana", at: stamp.at, version: 1 }, others: [] });
    }
    if (path === `${I1}/copilot`) {
      return json({ issue_id: "I1", final: true, comments: [comment], letters: 40, sections: [section], notes: [], past: [past], written: { options: null, drafts: {} }, model,
        options: Object.entries(OPTIONS).map(([key, label]) => ({ key, label, comments: key === "adopt" ? ["C1"] : [], rule: [], past: key === "decline" ? ["P1"] : [] })) });
    }
    if (path === `${I1}/copilot/options`) {
      if (fail) return route.fulfill(sse([{ type: "start" }, { type: "option", key: "adopt", means: "Half.", for: "", against: "" }, { type: "error", code: "away", message: fail }]));
      const items = Object.keys(OPTIONS).map((key) => ({ key, means: `What ${key} means.`, for: "They need time [C1].", against: "A like ask was declined [P1]." }));
      return route.fulfill(sse([{ type: "start" }, ...items.map((i) => ({ type: "option", ...i })), { type: "options", items, ...stamp }, { type: "done", ms: 5, model: { ...model, left: 39 } }]));
    }
    if (path === `${I1}/copilot/draft`) {
      return route.fulfill(sse([{ type: "start" }, ...DRAFT.match(/.{1,9}/gs).map((delta) => ({ type: "text", delta })), { type: "draft", option: b.option, text: DRAFT, note: b.note, ...stamp, checks: checks(DRAFT) }, { type: "done", ms: 5, model: { ...model, left: 38 } }]));
    }
    if (path === `${I1}/checks`) return json({ checks: checks(b.body), failed: [] });
    if (path === `${I1}/response`) { body = b.body; return json({ response: { issue_id: "I1", ...b, by: "Ana", at: stamp.at, version: b.version + 1 }, others: [], work }); }
    if (path === `${API}/issues`) {
      if (b.status === "final" && /\[staff/.test(body) && !b.despite_checks) return json({ detail: { message: "The checks on the response failed.", failed: [{ issue_id: "I1", label: "Allow twenty years", failed: ["Finished text"], why: ["Finished text: A note to staff is still in the text."] }] } }, 409);
      work = { ...work, status: b.status };
      return json({ items: [{ issue_id: "I1", ...work }], progress: {} });
    }
    return json({ detail: "not in this test" }, 404);
  });
  return sent;
}
const open = (page) => page.goto("/rule/LCRI/workspace/issue/I1");
const tab = (page, name) => page.locator("#copilot").getByRole("tab", { name }).click();

test("the Copilot's routes are for signed-in team members", async ({ request }) => {
  expect((await request.get(`${I1}/copilot`)).status()).toBe(401);
  for (const path of ["/copilot/options", "/copilot/draft", "/checks"]) expect((await request.post(I1 + path, { data: { option: "adopt", body: "" } })).status()).toBe(401);
});

test("evidence and checks work with no model", async ({ page }) => {
  await stub(page, { on: false });
  await open(page);
  const panel = page.locator("#copilot");
  await expect(panel).toContainText("The model is off on this server.");
  await expect(panel).toContainText("Small systems need <b>twenty</b> years.");  // a letter's markup is text
  await expect(panel).toContainText("Matched by wording");
  await expect(panel.getByRole("link", { name: "Allow fifteen years" })).toHaveAttribute("href", "/rule/LCRR?ask=1");
  await tab(page, "Options");
  await expect(panel.locator("[data-write]")).toBeDisabled();
  await expect(panel.locator(".cp-opt b")).toHaveText(Object.values(OPTIONS));
  await tab(page, "Checks");
  await expect(panel.locator(".cp-check").first()).toContainText("Pass");
});

test("options are written on request, and their marks open the evidence", async ({ page }) => {
  await stub(page);
  await open(page);
  await tab(page, "Options");
  const panel = page.locator("#copilot");
  await panel.locator("[data-write]").click();
  await expect(panel.locator(".cp-opt dl")).toHaveCount(4);
  await expect(panel).toContainText("39 model calls left today");
  await panel.locator("[data-ref=P1]").first().click();
  await expect(panel.locator("#cp-P1")).toHaveClass(/here/);
});

test("a draft goes in only on a click, below what is there", async ({ page }) => {
  await stub(page);
  await open(page);
  const panel = page.locator("#copilot"), editor = page.locator("#body");
  await tab(page, "Options");
  await panel.locator("[data-draft=decline]").click();
  await expect(panel.locator(".cp-draft")).toHaveText(DRAFT);
  await expect(editor).toHaveValue("Ana's own words.");
  await editor.selectText();  // a selection is not replaced either
  await panel.locator("[data-insert]").click();
  await expect(editor).toHaveValue(`Ana's own words.\n\n${DRAFT}`);
  await expect(page.locator("#options .on, #options [aria-pressed=true], #options :checked")).not.toHaveText(/Decline/);
  await panel.locator("[data-set]").click();
  await expect(panel.locator("[data-set]")).toHaveCount(0);
  await tab(page, "Checks");
  await expect(panel.locator(".cp-check").first()).toContainText("Fail");
});

test("a failed check asks before a response is final", async ({ page }) => {
  const sent = await stub(page);
  await open(page);
  await expect(page.locator("#copilot .cp-item").first()).toBeVisible();
  await page.locator("#body").fill("The EPA declines. [staff: the reason]");
  const status = page.locator("#work select[data-f=status]");
  await status.selectOption("final");
  const box = page.locator(".up-modal");
  await expect(box).toContainText("A note to staff is still in the text");
  await box.getByRole("button", { name: "Go back" }).click();
  await expect(status).toHaveValue("drafting");
  await status.selectOption("final");
  await box.getByRole("button", { name: "Mark final anyway" }).click();
  await expect(status).toHaveValue("final");
  expect(sent.filter((s) => s.path === `${API}/issues`).map((s) => !!s.body.despite_checks)).toEqual([false, false, true]);
});

test("a model that stops says so, and half of its options are not kept", async ({ page }) => {
  await stub(page, { fail: "The model is not available right now." });
  await open(page);
  await tab(page, "Options");
  await page.locator("#copilot [data-write]").click();
  await expect(page.getByRole("alert")).toContainText("not available right now");
  await expect(page.locator(".cp-opt dl")).toHaveCount(0);
});
