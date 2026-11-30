import { expect, test } from "@playwright/test";

// "wide-mouth" matches one node on LCRI: topic 4.5, Wide-mouth bottles.
// The ring is a canvas, so the test uses the search box, which calls the same select path.
const TOPIC = "topic:4.5";
const QUERY = "wide-mouth";

test("opening a topic lists its asks", async ({ page }) => {
  await page.goto("/rule/LCRI");
  await expect(page.locator("#loading")).toHaveCount(0);

  await page.locator("#search").fill(QUERY);
  const topic = page.locator(`#results .res[data-id="${TOPIC}"]`);
  await expect(topic).toBeVisible();
  await topic.click();

  const asks = page.locator('#inspect details[data-k="t-asks"]');
  await expect(asks.locator("summary")).toContainText("What commenters asked");
  await asks.locator("summary").click();
  await expect(asks.locator('.row[data-id^="ask:"]').first()).toBeVisible();
});
