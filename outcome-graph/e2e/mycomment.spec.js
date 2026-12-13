import { expect, test } from "@playwright/test";

// Find my comment: a real lead and copper comment ID lists EPA's answers, and an unknown one says so plainly.

test("a comment ID lists EPA's answers to it", async ({ page }) => {
  await page.goto("/my-comment");
  await expect(page.locator(".sf-top .sf-places a.on")).toHaveText("Your comment");
  await page.locator("#q").fill("EPA-HQ-OW-2022-0801-0716");
  await page.getByRole("button", { name: "Find" }).click();
  await expect(page).toHaveURL(/q=EPA-HQ-OW-2022-0801-0716/);
  await expect(page.locator(".mc-who")).toContainText("Individual commenter");
  await expect(page.locator(".mc-g")).toHaveCount(5);
  await expect(page.locator(".mc-g a[href^='/ask/']").first()).toBeVisible();
});

test("an ID EPA never quotes gets a plain answer", async ({ page }) => {
  await page.goto("/my-comment?q=EPA-HQ-OW-2022-0801-9999");
  await expect(page.locator(".sf-state")).toContainText("No match");
  await expect(page.locator(".sf-state a")).toHaveAttribute("href", /regulations\.gov\/comment\/EPA-HQ-OW-2022-0801-9999/);
});
