import { expect, test } from "@playwright/test";

// The admin queue: an approved request waits for the hourly run, and a build needs its own approval.
// Sign-in is real (the Auth emulator, as compose's ADMIN_EMAILS account). The queue itself is served
// from here, since a real request needs the Federal Register.
const EMULATOR = "http://127.0.0.1:9099/identitytoolkit.googleapis.com/v1/accounts:signUp?key=demo-key";
const ADMIN = "admin@example.com";

const row = (docket, state, over = {}) => ({
  docket, title: `Rule ${docket}`, href: "/rules", state, label: state, requesters: [{ name: "Example requester", why: "Testing" }],
  history: [{ state, at: new Date().toISOString(), by: "Aidan" }], demo: false, built: false, can_build: false, build_approved: false, ...over });

const queue = (requests) => ({
  requests, pipeline: ["waiting", "collect", "split", "link", "ready"], labels: { collect: "Collecting comments", link: "Linking passages to sections", waiting: "Waiting for approval" },
  counts: { waiting: 0, running: requests.length, ready: 0, rejected: 0, failed: 0 }, manual: false,
  schedule: { max_builds: 3, last_run: "2026-12-12T16:00:00+00:00", summary: "2 checked, 1 built, 0 waiting for the next hour" } });

test("an admin sees the schedule and approves a build", async ({ page }) => {
  const created = await page.request.post(EMULATOR, { data: { email: ADMIN, password: "password", returnSecureToken: true } });
  expect(created.ok() || (await created.text()).includes("EMAIL_EXISTS")).toBeTruthy();

  let approved = false;
  await page.route("**/api/admin/requests**", async (route) => {
    const sent = route.request().postDataJSON?.();
    if (sent) { expect(sent).toEqual({ action: "build" }); approved = true; }
    await route.fulfill({ json: queue([
      row("TST-2030-0001", "collect", approved ? { build_approved: true } : { can_build: true }),
      row("TST-2030-0002", "link", { built: true, label: "Built, goes live at the next deploy" })]) });
  });

  await page.goto("/admin");
  await page.waitForFunction(() => typeof window.__oversightSignIn === "function");
  await page.evaluate((email) => window.__oversightSignIn(email, "password").then(() => true), ADMIN);
  await page.goto("/admin");

  await expect(page.locator("#schedule")).toContainText("Processing runs hourly; last run Dec 12, 2026");
  const rows = page.locator("#requests tbody tr");
  await expect(rows.nth(1)).toContainText("Built, goes live at the next deploy");
  await expect(page.getByRole("button", { name: /^Mark / })).toHaveCount(0);  // nobody moves a request by hand
  await rows.nth(0).getByRole("button", { name: "Approve build" }).click();
  await expect(rows.nth(0)).toContainText("Nothing to do");
  expect(approved).toBeTruthy();
});
