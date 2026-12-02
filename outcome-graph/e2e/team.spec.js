import { expect, test } from "@playwright/test";

// The Auth emulator will register any email. Sign-in still needs the account to exist, so the test
// creates it on the emulator, then uses the hook the page exposes only while that emulator is on.
const EMULATOR = "http://127.0.0.1:9099/identitytoolkit.googleapis.com/v1/accounts:signUp?key=demo-key";

async function signIn(page, email, password) {
  const created = await page.request.post(EMULATOR, {
    data: { email, password, returnSecureToken: true },
  });
  if (!created.ok()) throw new Error(`emulator sign-up failed: ${await created.text()}`);

  await page.goto("/team");
  await page.waitForFunction(() => typeof window.__oversightSignIn === "function");
  await page.evaluate(async ({ email, password }) => {
    await window.__oversightSignIn(email, password);
    return true;
  }, { email, password });
}

// Two team rooms render their 3D scene at once in software WebGL on the CI runner, which starves the
// pages for seconds at a time. Without WebGL the room shows only the member list, which is what this
// test checks, so it runs with WebGL off.
test.use({ launchOptions: { args: ["--disable-webgl"] } });

test("a second person joins with an invite link", async ({ browser }) => {
  const stamp = Date.now();
  const ownerEmail = `ada-${stamp}@example.com`;
  const guestEmail = `bo-${stamp}@example.com`;
  const ownerName = ownerEmail.split("@")[0];
  const guestName = guestEmail.split("@")[0];
  const teamName = `Playwright ${stamp}`;

  const ownerContext = await browser.newContext();
  const guestContext = await browser.newContext();
  const owner = await ownerContext.newPage();
  const guest = await guestContext.newPage();

  try {
    await signIn(owner, ownerEmail, "password");
    await expect(owner.locator("#tm-create")).toBeVisible();
    await owner.locator('#tm-create input[name="name"]').fill(teamName);
    await owner.locator("#tm-create button").click();
    await expect(owner.locator("#tm-name")).toHaveText(teamName);

    await owner.locator("#tm-invite-btn").click();
    await owner.locator('#tm-inv input[name="email"]').fill(guestEmail);
    await owner.locator("#tm-inv button").click();
    const inviteUrl = await owner.locator("#tm-url").inputValue();

    await signIn(guest, guestEmail, "password");
    await guest.goto(inviteUrl);
    await guest.locator("#tm-join").click();

    const members = guest.locator("#tm-members");
    await expect(members).toContainText(ownerName);
    await expect(members).toContainText(guestName);
    await expect(owner.locator("#tm-members")).toContainText(guestName);
  } finally {
    await ownerContext.close();
    await guestContext.close();
  }
});
