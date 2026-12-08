// Shared Playwright config (owner: T0.4 for all of M1). Stage 2 tasks add spec files only.
import { defineConfig, devices } from "@playwright/test";

// One server per worktree: PLAYGROUND_PORT (default 5173); never reuse a server that may
// belong to another worktree.
const port = Number(process.env.PLAYGROUND_PORT ?? 5173);

export default defineConfig({
  testDir: "./tests",
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  reporter: [["list"]],
  // Deterministic captures: fixed locale / time zone, no motion reduction (charts settle by readiness).
  use: {
    baseURL: `http://localhost:${port}`,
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
      url: `http://localhost:${port}/e2e.html`,
      env: { PLAYGROUND_PORT: String(port) },
      reuseExistingServer: false,
      timeout: 120_000,
    },
  ],
});
