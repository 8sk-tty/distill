// `slots` (design v1/m5.md 3.3) through the real blocks. Page: apps/playground/src/e2e/slots-click.tsx.
import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";

interface Recorded {
  renderErrors: string[];
  diagnostics: { code: string; message: string }[];
  heal: boolean;
}

const slot = (page: Page, name: string, id: string) =>
  page.locator(`[data-slot="${name}"][data-block="${id}"]`);
const read = (page: Page) => page.evaluate(() => (window as unknown as { __sc: Recorded }).__sc);

const HEADERS = ["kpi", "kpi-none", "table", "table-slow", "notes", "summary", "note"];
const EMPTY = ["kpi-none", "table-none", "notes"];
const ERRORS = ["table-failing", "table-missing", "blocked", "custom"];

test("the four slots replace the default look in each block type", async ({ page }) => {
  await page.goto("/slots-click.html?slots=custom");
  for (const id of HEADERS) await expect(slot(page, "header", id)).toBeVisible();
  await expect(slot(page, "header", "kpi")).toHaveAttribute("data-level", "3");
  await expect(slot(page, "header", "kpi")).toHaveAttribute("data-title", "KPIs");
  // The default heading is `children`.
  await expect(slot(page, "header", "kpi").getByRole("heading", { name: "KPIs" })).toBeVisible();
  for (const id of EMPTY) await expect(slot(page, "empty", id)).toHaveText("host empty");
  for (const id of ERRORS) await expect(slot(page, "error", id)).toBeVisible();
  await expect(slot(page, "loading", "table-slow")).toHaveText("host loading");
});

test("retry reaches blockError only for a failed dataset, and retries", async ({ page }) => {
  await page.goto("/slots-click.html?slots=custom");
  const retry = slot(page, "error", "table-failing").getByRole("button", { name: "host retry" });
  await expect(retry).toBeVisible();
  for (const id of ["table-missing", "blocked", "custom"]) {
    await expect(slot(page, "error", id)).toBeVisible();
    await expect(slot(page, "error", id).getByRole("button", { name: "host retry" })).toHaveCount(
      0,
    );
  }
  await page.evaluate(() => {
    (window as unknown as { __sc: Recorded }).__sc.heal = true;
  });
  await retry.click();
  await expect(page.getByRole("cell", { name: "healed" })).toBeVisible();
});

test("a print tree uses the slots with target print, and never blockLoading", async ({ page }) => {
  await page.goto("/slots-click.html?slots=custom&target=print&mode=report");
  await expect(slot(page, "header", "table")).toHaveAttribute("data-target", "print");
  await expect(slot(page, "empty", "table-none")).toHaveAttribute("data-target", "print");
  await expect(slot(page, "error", "table-missing")).toHaveAttribute("data-target", "print");
  await expect(page.locator('[data-slot="loading"]')).toHaveCount(0);
});

test("a throwing slot falls back to the default look, reported once", async ({ page }) => {
  await page.goto("/slots-click.html?slots=throw");
  await expect(page.getByRole("heading", { name: "KPIs", exact: true })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Note", exact: true })).toBeVisible();
  await expect(page.getByRole("note").filter({ hasText: "Missing" })).toBeVisible();
  await expect.poll(async () => (await read(page)).renderErrors).toContain("table-failing");
  const { diagnostics, renderErrors } = await read(page);
  const about = diagnostics.filter((d) => d.code === "slot_error");
  // One per slot and block, also under StrictMode.
  expect(about.length).toBeGreaterThan(0);
  expect(new Set(about.map((d) => d.message)).size).toBe(about.length);
  for (const id of ["kpi", "kpi-none", "table-failing", "table-slow"])
    expect(renderErrors).toContain(id);
  // The default loading display is there.
  await expect(page.locator('[data-distill-block="table-slow"] [aria-busy="true"]')).toBeVisible();
});

test("axe: a screen with slots has no violations", async ({ page }) => {
  await page.goto("/slots-click.html?slots=custom&click=1");
  await expect(slot(page, "error", "table-failing")).toBeVisible();
  const result = await new AxeBuilder({ page })
    .include("[data-distill-root]")
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
    .analyze();
  expect(result.violations.map((v) => `${v.id}: ${v.nodes[0]?.target}`)).toEqual([]);
});
