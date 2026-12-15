// The registry items (registry/items/**), copied into the tw4 host and registered with defineBlock
// (e2e/hosts/tw4/src/registry-page.tsx). The host consumes the BUILT package: run `pnpm build`
// first, then `E2E_HOSTS=1 pnpm e2e -- registry`.
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { expect, type Page, test } from "@playwright/test";
import { hostPorts } from "../playwright.config.ts";

test.skip(
  !process.env.E2E_HOSTS,
  "needs the host servers: run `pnpm build`, then E2E_HOSTS=1 pnpm e2e -- registry",
);

// The vite dev server compiles on the first request (and the machine may be shared).
test.describe.configure({ timeout: 90_000 });

const EVIDENCE_DIR = join(import.meta.dirname, "../../.devflow/evidence");

interface Diagnostic {
  code: string;
  severity: string;
  blockId?: string;
}

/** The card an item draws: the first element inside the block's frame. */
// The frame wraps every block in a content area (`FrameShell` in block-frame.tsx), so the item's own
// element is the frame's grandchild.
const card = (page: Page, id: string) => page.locator(`[data-distill-block="${id}"] > div > div`);

test.beforeEach(async ({ page }) => {
  await page.goto(`http://localhost:${hostPorts.tw4}/?page=registry`);
  await expect(page.locator("html")).toHaveAttribute("data-host-ready", "true");
  await expect(page.locator("[data-distill-root]")).toHaveAttribute("data-distill-ready", "true");
});

test("the copied items render the document's values", async ({ page }) => {
  const orders = card(page, "orders");
  await expect(orders.getByRole("heading", { name: "受注件数" })).toBeVisible();
  await expect(orders).toContainText("1,240件");
  await expect(orders).toContainText("+12%");

  await expect(card(page, "churn")).toContainText("-3.4%");

  const review = card(page, "review");
  await expect(review.getByRole("heading", { name: "今月の考察" })).toBeVisible();
  await expect(review).toContainText("受注は伸びた一方で、解約の内訳に偏りがある。");
  await expect(review.getByRole("listitem")).toHaveText([
    "新規の受注が増えた",
    "小口の解約が続いている",
  ]);

  await expect(page.locator("[data-distill-root]")).toHaveAttribute("data-distill-errors", "0");
  mkdirSync(EVIDENCE_DIR, { recursive: true });
  await page
    .locator('[data-host="registry"]')
    .screenshot({ path: join(EVIDENCE_DIR, "registry-tw4.png") });
});

test("the items take their colours from the host's shadcn variables", async ({ page }) => {
  const orders = card(page, "orders");
  await expect(orders).toHaveCSS("background-color", "rgb(244, 247, 255)"); // --card
  await expect(orders).toHaveCSS("color", "rgb(20, 33, 61)"); // --card-foreground
  await expect(orders).toHaveCSS("border-top-color", "rgb(183, 195, 224)"); // --border
  await expect(orders).toHaveCSS("border-top-width", "1px");
  // A fall is shown in --destructive.
  await expect(card(page, "churn").getByText("-3.4%")).toHaveCSS("color", "rgb(180, 35, 24)");
});

test("a change that is displayed as 0% is neutral, not red", async ({ page }) => {
  const change = card(page, "flat").getByText("0%", { exact: true });
  await expect(change).toBeVisible();
  await expect(change).toHaveCSS("color", "rgb(91, 100, 117)"); // --muted-foreground
});

test("text from the document is shown as text, never as HTML", async ({ page }) => {
  const review = card(page, "review");
  await expect(review).toContainText('<img src="x" alt="injected">');
  await expect(review.locator("img")).toHaveCount(0);
});

test("an unregistered custom name is reported and falls back", async ({ page }) => {
  const fallback = page.locator('[data-fallback="invalid"][data-block-id="funnel"]');
  await expect(fallback).toBeVisible();
  // Only that node falls back; its neighbours are the registered items.
  await expect(page.locator("[data-fallback]")).toHaveCount(1);

  const diagnostics = await page.evaluate(
    () => (window as unknown as { __registryDiagnostics: Diagnostic[] }).__registryDiagnostics,
  );
  expect(diagnostics.map(({ code, severity, blockId }) => ({ code, severity, blockId }))).toEqual([
    { code: "unknown_custom_block", severity: "warning", blockId: "funnel" },
  ]);
});
