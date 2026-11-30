import { expect, test } from "@playwright/test";

// This stack has no model key, so the server reports the agent off and the page removes the coach tab.
test("the coach tab is absent when the agent is off", async ({ page }) => {
  await page.goto("/rule/LCRI");
  await expect(page.locator("#loading")).toHaveCount(0);

  await expect(page.locator('#tabs [data-tab="coach"]')).toHaveCount(0);
  await expect(page.locator('#tabs [data-tab="score"]')).toBeVisible();
});
