// Shared Playwright config (owner: T0.4 for all of M1). Stage 2 tasks add spec files only.
import { defineConfig, devices } from "@playwright/test";

export default defineConfig({
  testDir: "./tests",
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  reporter: [["list"]],
  // Deterministic captures: fixed locale / time zone, no motion reduction (charts settle by readiness).
  use: {
    baseURL: "http://localhost:5173",
    locale: "ja-JP",
    timezoneId: "Asia/Tokyo",
    reducedMotion: "no-preference",
    trace: "retain-on-failure",
  },
  expect: { toHaveScreenshot: { animations: "disabled", maxDiffPixelRatio: 0.002 } },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
  webServer: [
    {
      command: "pnpm --filter distill-playground run dev",
      url: "http://localhost:5173",
      reuseExistingServer: !process.env.CI,
      timeout: 120_000,
    },
  ],
});
