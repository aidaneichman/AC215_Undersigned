import { defineConfig } from "@playwright/test";

// The Oversight stack is already running. These tests only drive a browser.
// Locally: docker compose up, then npm test in this folder.
export default defineConfig({
  testDir: ".",
  timeout: 30_000,
  workers: process.env.CI ? 2 : undefined, // our own runner has 16 cores, and 8 browsers at once slow the first page loads
  use: {
    baseURL: process.env.OVERSIGHT_URL || "http://localhost:8080",
    viewport: { width: 1400, height: 900 },
    // A passing run keeps neither. A failure's screenshot and trace land in the HTML report CI already uploads.
    screenshot: "only-on-failure",
    trace: "retain-on-failure",
  },
  reporter: [["list"], ["html", { open: "never" }]],
});
