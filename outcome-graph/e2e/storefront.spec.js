import { expect, test } from "@playwright/test";

// The storefront flow, signed out: home, search, the best match, the rule's product page, its sections,
// Iris's slide-over, an empty search, and the requests page asking to sign in.

test("home shows the catalog's ready rules", async ({ page }) => {
  await page.goto("/");
  await expect(page.locator(".sf-top .sf-places a")).toHaveText(["Rules", "Your comment", "Teams", "Requests", "Methods"]);
  await expect(page.locator("#ready .sf-tile")).toHaveCount(3);
  await expect(page.locator("#ready")).toContainText("Lead and Copper Rule Improvements");
});

test("a search features the best match and opens its rule page", async ({ page }) => {
  await page.goto("/");
  await page.locator(".sf-hero input[name=q]").fill("lead and copper");
  await page.getByRole("button", { name: "Search rules" }).click();
  await expect(page).toHaveURL(/\/rules\?q=lead/);
  const best = page.locator("#best .sf-best");
  await expect(best).toContainText("Lead and Copper Rule");
  await best.getByRole("link", { name: "Open rule" }).click();

  await expect(page).toHaveURL(/\/rule\/[A-Z]+\/overview/);
  await expect(page.locator(".sf-tabs a.on")).toHaveText("Overview");
  await expect(page.locator(".sf-box")).toContainText("Open the Oversight map");
});

test("the sections tab lists the passages that cite a section", async ({ page }) => {
  await page.goto("/rule/LCRI/sections?ref=141.84");
  await expect(page.locator("#sec-table tr.is-sel")).toContainText("141.84");
  await expect(page.locator("#sec-detail .psg").first()).toBeVisible();
});

test("Iris opens in a slide-over from the rule page", async ({ page }) => {
  await page.goto("/rule/LCRI/overview");
  await page.locator(".sf-fab").click();
  const over = page.locator(".sf-over");
  await expect(over).toHaveClass(/on/);
  await expect(over).toContainText("Ask the record");
  await expect(over.locator(".sf-sugg button").first()).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(over).not.toHaveClass(/on/);
});

test("a search with no match offers a request by docket ID", async ({ page }) => {
  await page.goto("/rules?q=zzqxj%20wvvk");
  await expect(page.locator("#empty .sf-state")).toContainText("No rule matches", { timeout: 20_000 });
  await expect(page.locator("#by-docket input[name=docket]")).toBeVisible();
});

test("a rule that is not built asks a signed-out visitor to sign in", async ({ page }) => {
  // The demo catalog is three ready rules. A rule that is not built shows up from the Federal Register,
  // so the search there is stubbed with one rule instead of depending on what the live site returns.
  const rule = {
    docket: "EPA-HQ-OW-2018-0780", key: "EPA-HQ-OW-2018-0780", title: "Drinking Water: Perchlorate",
    agency: "EPA", abstract: "A test rule.", status: "proposed", proposed_on: "2025-01-15", comments: 0, fr_url: "",
  };
  await page.route("**/api/catalog/federal-register?*", (route) => route.fulfill({ json: { rules: [rule], q: "perchlorate", sort: "relevance" } }));
  await page.goto("/rules?q=perchlorate");
  await expect(page.locator("#loading")).toBeHidden();
  const tile = page.locator("#fr .sf-tile.fr").first();
  await expect(tile.getByRole("button", { name: "Sign in to request" })).toBeVisible({ timeout: 20_000 });
  await expect(tile).not.toContainText("requests left");
  await expect(page.locator("#req-left")).toBeEmpty();
});

test("clicking a ready rule's card opens its overview", async ({ page }) => {
  await page.goto("/rules");
  await expect(page.locator("#loading")).toBeHidden();
  const tile = page.locator("#more .sf-tile.ready").first();
  await expect(tile).toBeVisible();
  await tile.locator("h3").click();
  await expect(page).toHaveURL(/\/rule\/[^/]+\/overview/);
});

test("requests ask a signed-out visitor to sign in", async ({ page }) => {
  await page.goto("/requests");
  await expect(page.locator(".sf-top .sf-places a.on")).toHaveText("Requests");
  await expect(page.locator(".gate h1")).toHaveText("Your rule requests");
});
