// example-next smoke and PDF script (T2.3 / T2.3b). Needs the opt-in Next server: E2E_NEXT=1 (see playwright.config.ts).
// Asserts readiness, rendered content, the print button's existence, and that the PDF script writes both
// print-copy PDFs (direct and button path). The script itself asserts the print tree before page.pdf().
// The four-path print e2e (T2.6) is a separate spec.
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

  test("Ctrl+P registers no print-media listener, and the print tree stays until afterprint", async ({
    page,
  }) => {
    // Chrome fires matchMedia('print') change(matches:false) ~50ms after beforeprint while the dialog is still open, so the app must not listen to it at all: capture every print listener (addEventListener and legacy addListener).
    await page.addInitScript(() => {
      const captured = new Set<(event: unknown) => void>();
      (window as unknown as { __printMediaListeners: typeof captured }).__printMediaListeners =
        captured;
      const original = window.matchMedia.bind(window);
      window.matchMedia = (query: string) => {
        const mql = original(query);
        if (query.trim() === "print") {
          const add = mql.addEventListener.bind(mql) as (
            type: string,
            listener: EventListenerOrEventListenerObject,
            options?: unknown,
          ) => void;
          (mql as { addEventListener: unknown }).addEventListener = (
            type: string,
            listener: EventListenerOrEventListenerObject,
            options?: unknown,
          ) => {
            if (type === "change" && typeof listener === "function")
              captured.add(listener as (event: unknown) => void);
            add(type, listener, options);
          };
          // Legacy MediaQueryList.addListener (Safari < 14 style) counts as a print listener too.
          const addLegacy = (
            mql as unknown as { addListener(listener: (event: unknown) => void): void }
          ).addListener.bind(mql);
          (mql as unknown as { addListener: unknown }).addListener = (
            listener: (event: unknown) => void,
          ) => {
            if (typeof listener === "function") captured.add(listener);
            addLegacy(listener);
          };
        }
        return mql;
      };
    });
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto(`${base}/`, { waitUntil: "domcontentloaded" });
    const root = page.locator("[data-distill-root]");
    await expect(root).toHaveAttribute("data-distill-ready", "true", { timeout: 120_000 });
    await expect(root).toHaveAttribute("data-distill-target", "screen");
    await expect(root.getByRole("tablist").first()).toBeVisible();
    await page.emulateMedia({ media: "print" });

    await page.evaluate(() => window.dispatchEvent(new Event("beforeprint")));
    await expect(root).toHaveAttribute("data-distill-target", "print");
    const registered = await page.evaluate(
      () =>
        (window as unknown as { __printMediaListeners: Set<unknown> }).__printMediaListeners.size,
    );
    // The contract: the app registers no listener on matchMedia('print') (restoring on its change would put the screen tree back while the dialog is open).
    expect(
      registered,
      "number of distinct listeners the app registered on matchMedia('print') (addEventListener or addListener)",
    ).toBe(0);
    await page.evaluate(
      () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))),
    );
    await expect(root, "still the print tree after beforeprint").toHaveAttribute(
      "data-distill-target",
      "print",
    );
    await expect(root.getByRole("tablist"), "no tabs in the print tree").toHaveCount(0);
    await page.waitForFunction(
      () => document.querySelectorAll("[data-distill-root] svg.recharts-surface").length >= 3,
    );

    await page.evaluate(() => window.dispatchEvent(new Event("afterprint")));
    await expect(root, "afterprint restores the screen tree").toHaveAttribute(
      "data-distill-target",
      "screen",
    );
    await expect(root.getByRole("tablist").first()).toBeVisible();
    await page.emulateMedia({ media: null });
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

/** Leaf page objects of a Chromium PDF (`/Type /Page`, not `/Type /Pages`). */
const pageCount = (pdf: Buffer) =>
  (pdf.toString("latin1").match(/\/Type\s*\/Page(?![A-Za-z])/g) ?? []).length;

test.describe("example-next PDF script", () => {
  // The script asserts the print tree (500 rows, omitted note, zero errors) on both print paths and
  // exits 1 on any failure; here: exit code 0, two real PDFs, and that they are the print copy
  // (page count far above a plain screen PDF of the same document). PDF text is not extracted.
  test("writes the direct and the button PDF, both the print copy", async ({ page }) => {
    mkdirSync(EVIDENCE, { recursive: true });
    const direct = join(EVIDENCE, "stage2-next.pdf");
    const button = join(EVIDENCE, "stage2-next-button.pdf");
    // execFile rejects on a non-zero exit code.
    await run("node", ["scripts/print-pdf.mjs", "--url", base, "--out", direct], {
      cwd: APP_DIR,
      timeout: 150_000,
    });

    // Baseline: the screen page printed as it is (no print run).
    await page.goto(`${base}/`, { waitUntil: "domcontentloaded" });
    await expect(page.locator("[data-distill-root]")).toHaveAttribute(
      "data-distill-ready",
      "true",
      { timeout: 120_000 },
    );
    const screenPages = pageCount(await page.pdf({ format: "A4", printBackground: true }));
    expect(screenPages).toBeGreaterThan(0);

    for (const file of [direct, button]) {
      const pdf = readFileSync(file);
      expect(statSync(file).size, file).toBeGreaterThan(1000);
      expect(pdf.subarray(0, 5).toString("latin1")).toBe("%PDF-");
      // 500 table rows alone take many pages; the screen print is a few.
      expect(
        pageCount(pdf),
        `${file}: print copy vs screen baseline ${screenPages}`,
      ).toBeGreaterThan(screenPages * 2);
    }
  });
});
