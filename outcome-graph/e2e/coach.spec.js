import { expect, test } from "@playwright/test";

// This stack has no model key, so the server reports the agent off and the page removes the coach tab.
test("the coach tab is absent when the agent is off", async ({ page }) => {
  await page.goto("/rule/LCRI");
  // The CI runner draws WebGL in software, so building the map takes about 8 s there, and part of that
  // lands after the load event that goto waits for. The default 5 s expect is too tight for that.
  await expect(page.locator("#loading")).toHaveCount(0, { timeout: 20_000 });

  await expect(page.locator('#tabs [data-tab="coach"]')).toHaveCount(0);
  await expect(page.locator('#tabs [data-tab="score"]')).toBeVisible();
});
