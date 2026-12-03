import { expect, test } from "@playwright/test";

// The guided tour of the map. Automated browsers don't get it on their own, so ?tour=1 asks for it.
test("the map tour steps through and closes", async ({ page }) => {
  await page.goto("/rule/LCRI?tour=1");
  // The map takes about 8 s to build in software WebGL on the CI runner; the tour starts after it.
  const card = page.locator(".tour-card");
  await expect(card).toBeVisible({ timeout: 30_000 });
  await expect(card.locator("h3")).toHaveText("Every dot is one ask");
  await expect(card.locator(".tour-count")).toContainText("1 of");

  await card.locator(".tour-next").click();
  await expect(card.locator("h3")).toHaveText("The colors are the agency's answer");
  await expect(page.locator(".tour-rail .on span")).toHaveText("Read the map");

  await page.keyboard.press("Escape");
  await expect(page.locator(".tour")).toHaveCount(0);
  await expect(page.locator("#tour-open")).toBeVisible();
});
