import { expect, test } from "@playwright/test";

// The Sections tab on lead and copper: passages that name a section next to the ones the model linked.

const num = async (loc) => Number((await loc.innerText()).replace(/\D/g, ""));

test("a section counts both kinds of link, and each passage says which it is", async ({ page }) => {
  await page.goto("/rule/LCRI/sections?ref=141.84");
  const row = page.locator("#sec-table tr.is-sel td");
  await expect(row.first()).toContainText("141.84");
  expect(await num(row.nth(1))).toBe((await num(row.nth(2))) + (await num(row.nth(3))));
  await expect(page.locator(".panel .foot")).toContainText("counts both kinds of link");

  const first = page.locator("#sec-detail .psg").first();
  await expect(first).toContainText("Named in the text");
  await expect(first).toContainText("141.84");

  const model = page.getByRole("button", { name: "Linked by the model" });
  await model.click();
  await expect(model).toHaveAttribute("aria-pressed", "true"); // the list has been redrawn
  await expect(first).toContainText(/Linked by the model\s*score 0\.\d\d/);
  await expect(page.locator("#sec-detail .psg").filter({ hasText: "Named in the text" })).toHaveCount(0);
});

test("a passage linked to two sections shows under both", async ({ page, request }) => {
  const ref = "PART 141/§ 141.85";
  const url = "/api/rule/LCRI/section-links/passages";
  const { items } = await (await request.get(url, { params: { ref, kind: "model", limit: 50 } })).json();
  const x = items.find((p) => p.also.some((a) => a.how === "model"));
  const other = x.also.find((a) => a.how === "model");
  const all = [];
  for (let offset = 0, total = 1; offset < total; offset += 50) {
    const r = await (await request.get(url, { params: { ref: other.ref, limit: 50, offset } })).json();
    all.push(...r.items); total = r.total;
  }
  const there = all.find((p) => p.passage_id === x.passage_id);
  expect(there.score).toBe(other.score);
  expect(there.also.find((a) => a.ref === ref).score).toBe(x.score);

  await page.goto("/rule/LCRI/sections?ref=141.85");
  const model = page.getByRole("button", { name: "Linked by the model" });
  await model.click();
  await expect(model).toHaveAttribute("aria-pressed", "true"); // the list has been redrawn
  const also = page.locator("#sec-detail .also").first();
  await expect(also).toContainText("Also about § 14");
  const label = await also.locator("button").first().innerText();
  await also.locator("button").first().click();
  await expect(page.locator("#sec-detail h2")).toContainText(label);
});

test("the Sections tab fits a phone", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/rule/LCRI/sections?ref=141.84");
  await expect(page.locator("#sec-detail .psg").first()).toBeVisible();
  // the table scrolls inside its own box, and nothing in the tab is wider than the screen
  const right = await page.locator("#tab .panel, #tab .psg, #tab .sec-kinds button").evaluateAll((xs) => Math.max(...xs.map((x) => x.getBoundingClientRect().right)));
  expect(right).toBeLessThanOrEqual(390);
});
