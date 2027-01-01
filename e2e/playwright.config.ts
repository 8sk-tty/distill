// Shared Playwright config (owner: T0.4 for all of M1). Stage 2 tasks add spec files only.
import { defineConfig, devices } from "@playwright/test";

// One server per worktree: PLAYGROUND_PORT (default 5173); never reuse a server that may
// belong to another worktree.
const port = Number(process.env.PLAYGROUND_PORT ?? 5173);

// Opt-in servers (stage 2). They consume the built packages, so run `pnpm build` first.
// - E2E_HOSTS=1: CSS host fixtures tw4 / tw3 / plain on HOST_PORT_BASE+0/+1/+2 (default 5274).
// - E2E_NEXT=1: apps/example-next (next dev) on NEXT_PORT (default 3100).
// Specs that need them read the same variables and skip when the flag is not set.
const hostPortBase = Number(process.env.HOST_PORT_BASE ?? 5274);
export const hostPorts = {
  tw4: hostPortBase,
  tw3: hostPortBase + 1,
  plain: hostPortBase + 2,
} as const;
export const nextPort = Number(process.env.NEXT_PORT ?? 3100);
const hostServers = process.env.E2E_HOSTS
  ? (Object.entries(hostPorts) as [keyof typeof hostPorts, number][]).map(([name, p]) => ({
      command: `pnpm --filter distill-host-${name} exec vite --port ${p} --strictPort`,
      url: `http://localhost:${p}/`,
      reuseExistingServer: false,
      timeout: 120_000,
    }))
  : [];
const nextServers = process.env.E2E_NEXT
  ? [
      {
        command: `pnpm --filter distill-example-next exec next dev --port ${nextPort}`,
        url: `http://localhost:${nextPort}/`,
        reuseExistingServer: false,
        timeout: 180_000,
      },
    ]
  : [];

const expectOptions = {
  toHaveScreenshot: { animations: "disabled", maxDiffPixelRatio: 0.002 },
} as const;
// Firefox and WebKit draw slowly on the CI machines. The library itself waits up to 10 s (`readyTimeout`) before it
// reports ready, so the default 5 s would fail a page that is only slow.
const crossBrowserExpect = { ...expectOptions, timeout: 15_000 };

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
  expect: expectOptions,
  // chromium runs everything. firefox / webkit run only the specs tagged `@cross-browser` (M3 SP-0); `page.pdf()` is
  // Chromium-only, so no PDF check carries the tag.
  projects: [
    { name: "chromium", use: { ...devices["Desktop Chrome"] } },
    {
      name: "firefox",
      grep: /@cross-browser/,
      expect: crossBrowserExpect,
      use: { ...devices["Desktop Firefox"] },
    },
    {
      name: "webkit",
      grep: /@cross-browser/,
      expect: crossBrowserExpect,
      use: { ...devices["Desktop Safari"] },
    },
  ],
  webServer: [
    {
      // Bundled pages of the sources, not a dev server: see apps/playground/vite.config.ts.
      command: "pnpm --filter distill-playground run e2e",
      url: `http://localhost:${port}/e2e.html`,
      env: { PLAYGROUND_PORT: String(port) },
      reuseExistingServer: false,
      timeout: 120_000,
    },
    ...hostServers,
    ...nextServers,
  ],
});
