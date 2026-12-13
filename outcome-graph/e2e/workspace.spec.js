import { expect, test } from "@playwright/test";

// The staff response queue and the page for one issue. These tests answer /api/workspace themselves, with
// two issues, and check what the pages show and send. The API is tested in tests/test_workspace_api.py.
const YEARS = { issue_id: "I1", label: "Allow twenty years for small systems", section: "§ 141.84", backers: 12, opponents: 3, n_letters_incl_copies: 40, n_campaigns: 1 };
const LINES = { issue_id: "I4", label: "Fund replacement of private lines", section: "§ 141.84", backers: 7, opponents: 0, n_letters_incl_copies: 7, n_campaigns: 0 };
const ana = { id: "u1", name: "Ana" }, ben = { id: "u2", name: "Ben" };
const team = { id: "t1", name: "Office of Ground Water", role: "owner" };
const rule = { docket: "TST", key: "LCRI", title: "Lead and Copper Rule Improvements" };
const statuses = ["unassigned", "drafting", "in review", "final"];
const counts = { unassigned: 2, drafting: 0, "in review": 0, final: 0 };
const quote = { claim_id: "C1", letter_id: "L-0001", campaign_id: null, side: "for", ask: YEARS.label, quote: "Small systems need twenty years.", evidence_type: ["data"], checked: true, copies: 1, type: "industry", who: "Denver Water", unit: "letter:L-0001" };

/** Answers the workspace API with two issues, and returns the writes the page sent. */
async function stub(page, { conflict = false } = {}) {
  const sent = [];
  const work = { [YEARS.issue_id]: { status: "unassigned", assignee: null, by_section: false }, [LINES.issue_id]: { status: "unassigned", assignee: null, by_section: false } };
  const response = { issue_id: "I1", body: "", option: null, by: null, at: null, version: 0 };
  await page.route("**/api/workspace/**", async (route) => {
    const req = route.request(), path = new URL(req.url()).pathname.replace("/api/workspace/LCRI", "");
    const json = (body, status = 200) => route.fulfill({ status, json: body });
    if (req.method() !== "GET") sent.push({ path, body: req.postDataJSON() });
    if (path === "/queue" || path === "/issues") {
      if (path === "/issues") for (const i of req.postDataJSON().issue_ids) work[i] = { status: "drafting", assignee: ben, by_section: false };
      const items = [YEARS, LINES].map((x, n) => ({ ...x, ...work[x.issue_id], rank: n + 1, section_ref: "S", theme_id: "T1", evidence: [], ask: null, has_response: false }));
      return json({ total: 2, offset: 0, items, statuses, me: "u1", counts, members: [ana, ben], progress: counts });
    }
    if (path === "/issue/I1") {
      return json({ me: ana, team, rule, statuses, options: { adopt: "Adopt", decline: "Decline" }, deadline: null, members: [ana, ben],
        issue: { ...YEARS, section_info: { section_ref: "S", label: "§ 141.84", title: "Lines" }, theme: null, independent: 15, n_claims: 1, by_type: { for: {}, against: {} }, stances: {} },
        work: work.I1, quotes: [quote], claims: 1, quotes_failed: 0, letters: { issue_id: "I1", letters: 1, independent: 1, items: [] }, offers: [], similar_ask: null, precedent: [], response, others: [] });
    }
    if (path === "/issue/I1/response") {
      const b = req.postDataJSON();
      if (conflict && b.version === 0) return json({ detail: { message: "Ben saved this response since you opened it.", saved: { ...response, body: "Text from Ben.", by: "Ben", at: new Date().toISOString(), version: 1 } } }, 409);
      return json({ response: { ...response, ...b, by: "Ana", at: new Date().toISOString(), version: b.version + 1 }, others: [], work: { status: "drafting", assignee: ana, by_section: false } });
    }
    if (path === "") return json({ me: ana, team, rule, statuses, deadline: null, members: [ana, ben], progress: counts, sections: [] });
    if (path === "/edits") return json({ id: "e1", summary: "Merged", issue: "I1" });
    return json({ detail: "not in this test" }, 404);
  });
  return sent;
}

test("the response queue is for signed-in team members", async ({ page, request }) => {
  for (const path of ["", "/queue", "/issue/I1", "/responses.docx"]) expect((await request.get(`/api/workspace/LCRI${path}`)).status()).toBe(401);
  await page.goto("/rule/LCRI/workspace");
  await expect(page.locator("main")).toContainText(/sign in/i);
  await expect(page.locator("[data-i]")).toHaveCount(0);
});

test("issues are ranked by backers, can be assigned, and can be merged", async ({ page }) => {
  const sent = await stub(page);
  await page.goto("/rule/LCRI/workspace");
  const rows = page.locator("[data-i]");
  await expect(rows).toHaveCount(2);
  await expect(rows.first()).toContainText(YEARS.label);
  await rows.first().locator("select[data-f=assignee]").selectOption("u2");
  await expect.poll(() => sent.length).toBe(1);
  expect(sent[0]).toMatchObject({ path: "/issues", body: { issue_ids: ["I1"], assignee: "u2" } });

  await rows.nth(0).locator("input").check();
  await rows.nth(1).locator("input").check();
  await page.getByRole("button", { name: "Merge" }).click();
  await page.locator(".up-modal").getByRole("button", { name: "Merge" }).click();
  await expect.poll(() => sent.length).toBe(2);
  expect(sent[1]).toMatchObject({ path: "/edits", body: { kind: "merge_issues", issue: "I1", issues: ["I1", "I4"] } });
});

test("a quote goes into the draft and the draft is saved", async ({ page }) => {
  const sent = await stub(page);
  await page.goto("/rule/LCRI/workspace/issue/I1");
  await page.locator("[data-cite]").first().click();
  await expect(page.locator("#body")).toHaveValue(/“Small systems need twenty years\.” \(L-0001\)/);
  await page.locator("#save").click();
  await expect(page.locator("#save-state")).toContainText("Saved");
  expect(sent.at(-1).body).toMatchObject({ version: 0 });
  await expect(page.locator("#copilot")).toBeVisible();
});

test("a second writer never overwrites the first", async ({ page }) => {
  const sent = await stub(page, { conflict: true });
  await page.goto("/rule/LCRI/workspace/issue/I1");
  await page.locator("#body").fill("Text from Ana.");
  await page.locator("#save").click();
  await expect(page.locator("#conflict")).toContainText("Ben saved this response");
  await expect(page.locator("#body")).toHaveValue("Text from Ana.");
  await page.locator("[data-add]").click();
  await expect(page.locator("#save-state")).toContainText("Saved");
  expect(sent.at(-1).body.body).toContain("Text from Ana.");
  expect(sent.at(-1).body.body).toContain("Text from Ben.");
});

test("a candidate for a significant comment is confirmed by a person", async ({ page }) => {
  await stub(page);
  const sent = [], item = { id: "c1", rank: 1, letter_id: "L-0001", quote: "It costs <b>$5</b> a line.", side: "for", who: "Denver Water", kinds: ["Costs"], issue_id: "I1", label: YEARS.label, backers: 12, state: null, by: null, at: null };
  await page.route("**/api/workspace/LCRI/candidates**", async (route) => {
    if (route.request().method() === "PUT") { sent.push(route.request().postDataJSON()); return route.fulfill({ json: {} }); }
    const left = sent.length ? [] : [item];
    return route.fulfill({ json: { total: left.length, offset: 0, items: left, kinds: [["cost", "Costs"]], counts: { open: left.length, confirmed: sent.length, dismissed: 0 } } });
  });
  await page.goto("/rule/LCRI/workspace?view=candidates");
  await expect(page.locator(".ws-cand")).toContainText("It costs <b>$5</b> a line.");
  await expect(page.locator(".ws-cand")).toContainText("May bring: costs");
  await page.getByRole("button", { name: "Confirm" }).click();
  await expect(page.locator(".ws-cand")).toHaveCount(0);
  expect(sent).toEqual([{ state: "confirmed" }]);
});
