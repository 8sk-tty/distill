// example-next smoke (T2.3, Phase A). Needs the opt-in Next server: E2E_NEXT=1 (see playwright.config.ts).
// Asserts readiness, rendered content, the print button's existence and a non-empty PDF.
// Does NOT assert what the button does or any print-copy content (print pipeline: Phase B).
import { execFile } from "node:child_process";
import { mkdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { promisify } from "node:util";
import { expect, test } from "@playwright/test";
import { nextPort } from "../playwright.config.ts";

const run = promisify(execFile);
const base = `http://localhost:${nextPort}`;
const EVIDENCE = join(import.meta.dirname, "../../.devflow/evidence");
const APP_DIR = join(import.meta.dirname, "../../apps/example-next");

test.skip(!process.env.E2E_NEXT, "set E2E_NEXT=1 to run against apps/example-next");
// The first request compiles the route (next dev), so allow a generous timeout.
test.setTimeout(180_000);

// Block titles of samples/clean/monthly-report.json (meta.title is not rendered inside the root).
const SAMPLE_TEXT = ["月次売上", "MRR 推移"];

test.describe("example-next /", () => {
  test("renders the dashboard and a print button", async ({ page }) => {
    await page.goto(`${base}/`, { waitUntil: "domcontentloaded" });
    const root = page.locator("[data-distill-root]");
    await expect(root).toHaveAttribute("data-distill-ready", "true", { timeout: 120_000 });
    // A ready page with failed blocks is still "ready": zero errors proves real content.
    await expect(root).toHaveAttribute("data-distill-errors", "0");
    await expect(root).toHaveAttribute("data-distill-mode", "dashboard");
    await expect(root).toHaveAttribute("data-distill-target", "screen");
    for (const text of SAMPLE_TEXT) await expect(root).toContainText(text);
    await expect(page.locator("[data-distill-block]").first()).toBeVisible();
    await expect(page.getByRole("heading", { level: 1, name: "Distill example" })).toBeVisible();
    await expect(page.getByTestId("print-button")).toBeVisible();
    await expect(page.getByTestId("print-button")).toBeEnabled();
  });
});

test.describe("example-next /print", () => {
  test("renders mode=report target=print without host UI", async ({ page }) => {
    await page.goto(`${base}/print`, { waitUntil: "domcontentloaded" });
    const root = page.locator("[data-distill-root]");
    await expect(root).toHaveAttribute("data-distill-ready", "true", { timeout: 120_000 });
    await expect(root).toHaveAttribute("data-distill-errors", "0");
    await expect(root).toHaveAttribute("data-distill-mode", "report");
    await expect(root).toHaveAttribute("data-distill-target", "print");
    for (const text of SAMPLE_TEXT) await expect(root).toContainText(text);
    await expect(page.getByTestId("print-button")).toHaveCount(0);
    await expect(page.getByRole("heading", { level: 1, name: "Distill example" })).toHaveCount(0);
  });
});

test.describe("example-next PDF script", () => {
  test("writes a non-empty PDF", async () => {
    mkdirSync(EVIDENCE, { recursive: true });
    const out = join(EVIDENCE, "stage2-next.pdf");
    await run("node", ["scripts/print-pdf.mjs", "--url", base, "--out", out], { cwd: APP_DIR, timeout: 150_000 });
    expect(statSync(out).size).toBeGreaterThan(1000);
    expect(readFileSync(out).subarray(0, 5).toString("latin1")).toBe("%PDF-");
  });
});
