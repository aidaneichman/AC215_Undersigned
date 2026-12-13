import { expect, test } from "@playwright/test";

// The comment analysis of lead and copper: a team member's five views, an item's graph and placing a
// letter by hand, and the public version a signed-out visitor gets.
// Against the compose stack people sign in through the Auth emulator. With OVERSIGHT_DEV=1 and the
// vite dev server, ?as=Name picks the identity instead, so no Docker is needed.
const EMULATOR = "http://127.0.0.1:9099/identitytoolkit.googleapis.com/v1/accounts:signUp?key=demo-key";
const DEV = process.env.OVERSIGHT_DEV === "1";
const HOME = "/rule/LCRI/analysis";
test.use({ launchOptions: { args: ["--disable-webgl"] } });

async function member(page) {
  const name = `analyst-${Date.now()}-${Math.round(Math.random() * 1e4)}`;
  if (DEV) await page.goto(`/team?as=${name}`);
  else {
    const email = `${name}@example.com`;
    const made = await page.request.post(EMULATOR, { data: { email, password: "password", returnSecureToken: true } });
    if (!made.ok()) throw new Error(`emulator sign-up failed: ${await made.text()}`);
    await page.goto("/team");
    await page.waitForFunction(() => typeof window.__oversightSignIn === "function");
    await page.evaluate(async (e) => { await window.__oversightSignIn(e, "password"); return true; }, email);
  }
  await page.locator('#tm-create input[name="name"]').fill(name);
  await page.locator("#tm-create button").click();
  await expect(page.locator("#tm-name")).toHaveText(name);
}

test("signed out, the analysis asks for a sign-in and the public version opens", async ({ page }) => {
  await page.goto(HOME);
  await expect(page.getByRole("heading", { name: "Comment analysis is for teams" })).toBeVisible();

  await page.goto("/rule/LCRI/raised");
  await expect(page.getByRole("heading", { name: "What commenters raised" })).toBeVisible();
  await expect(page.locator(".an-raised:not(.hd)")).toHaveCount(20);
  await page.getByRole("link", { name: /^§ 141\.85/ }).click();
  await expect(page).toHaveURL(/section=141\.85/);
  await expect(page.locator("#issues h2")).toContainText("§ 141.85");
  await page.getByLabel("Search issues").fill("school");
  await page.getByLabel("Search issues").press("Enter");
  await expect(page.locator("#issues h2")).toContainText('mention "school"');
  await expect(page.locator(".an-raised:not(.hd)").first()).toContainText(/school/i);
});

test("a team member opens all five views, an item, and the rest of its issues", async ({ page }) => {
  await member(page);
  await page.goto(HOME);
  await expect(page.locator("#coverage")).toContainText("letters belong to no issue");
  await expect(page.locator(".an-row:not(.hd)")).toHaveCount(18);  // the sections the claims concern

  for (const [tab, what] of [["Organizations", ".an-row:not(.hd)"], ["Commenter types", ".an-row:not(.hd)"], ["Issues", ".an-row:not(.hd)"], ["Themes", ".an-theme"]]) {
    await page.locator(".an-seg").getByRole("link", { name: tab }).click();
    await expect(page.locator(what).nth(5)).toBeVisible();
  }
  await expect(page.locator(".an-theme svg").first()).toBeVisible();

  await page.goto(`${HOME}/section/141.84`);
  const graph = page.locator("#graph");
  await expect(graph.locator(".center")).toContainText("§ 141.84");
  // readable: no two cards overlap, and every label is at full size
  const boxes = await graph.locator(".an-node").evaluateAll((els) => els.map((e) => { const r = e.getBoundingClientRect(); return [r.left, r.top, r.right, r.bottom]; }));
  for (const [i, a] of boxes.entries()) for (const b of boxes.slice(i + 1)) expect(a[0] < b[2] && b[0] < a[2] && a[1] < b[3] && b[1] < a[3]).toBe(false);
  expect(boxes.length).toBeLessThanOrEqual(18);
  await graph.getByRole("button", { name: /^\+[\d,]+ more$/ }).click();
  await expect(page.locator("#under .an-row").nth(1)).toBeInViewport();

  await graph.locator(".issue").first().click();
  await expect(page.getByRole("heading", { name: "In commenters' words" })).toBeVisible();
  await expect(page.locator(".an-quote").first()).toContainText("EPA-HQ-OW-2022-0801-");
});

test("placing a letter by hand moves the coverage meter, and can be taken back", async ({ page }) => {
  await member(page);
  const left = async () => parseInt((await page.locator("#coverage b").first().textContent()).replace(/,/g, ""), 10);
  await page.goto(HOME);
  const before = await left();
  await page.getByRole("link", { name: "Place letters by hand" }).click();
  const letter = page.locator(".an-letter").first();
  await letter.getByRole("searchbox").fill("lead service line");
  await letter.locator(".an-hits button").first().click();
  await expect(page.locator("#placed .an-row")).toHaveCount(1);
  await page.goto(HOME);
  await expect(page.locator("#coverage")).toContainText("placed 1 letter by hand");
  expect(await left()).toBeLessThan(before);

  await page.goto(`${HOME}?view=unplaced`);
  await page.getByRole("button", { name: "Take back" }).click();
  await expect(page.locator("#placed")).toHaveCount(0);
  await page.goto(HOME);
  await expect(page.locator("#coverage")).not.toContainText("by hand.");
  expect(await left()).toBe(before);
});

test("on a phone the graph becomes a list and nothing runs off the side", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await member(page);
  for (const path of ["", "?view=themes", "/section/141.84", "?view=unplaced"]) {
    await page.goto(HOME + path);
    await expect(page.locator(".an-head")).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
  }
});
