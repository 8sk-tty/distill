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

test("a header slot that drops children leaves the block named by its title", async ({ page }) => {
  await page.goto("/slots-click.html?slots=bare");
  // A card, a KPI section and a callout.
  for (const [id, element, name] of [
    ["table", "section", "Sales"],
    ["kpi", "section", "KPIs"],
    ["note", "aside", "Note"],
  ] as const) {
    const named = page.locator(`[data-distill-block="${id}"] ${element}`).first();
    await expect(named).toHaveAttribute("aria-label", name);
    await expect(named).not.toHaveAttribute("aria-labelledby");
  }
});

test("without a header slot the block is still named by its heading", async ({ page }) => {
  await page.goto("/slots-click.html");
  for (const selector of ["table section", "note aside"]) {
    const [id, element] = selector.split(" ");
    const named = page.locator(`[data-distill-block="${id}"] ${element}`).first();
    await expect(named).toHaveAttribute("aria-labelledby", /.+/);
    await expect(named).not.toHaveAttribute("aria-label");
  }
});

test("a header slot does not drop the review badge of a callout", async ({ page }) => {
  await page.goto("/slots-click.html?slots=bare");
  await expect(slot(page, "header", "note")).toBeVisible();
  await expect(page.locator('[data-distill-block="note"] [data-review-status]')).toHaveCount(1);
});

// The host's own button leaves the DOM with the failed state: the focus must stay in the table.
async function retryKeepsFocus(page: Page) {
  const table = page.locator('[data-distill-block="table-failing"]');
  const retry = table.getByRole("button", { name: "host retry" });
  await retry.click();
  const focused = () => table.evaluate((el) => el.contains(document.activeElement));
  // It failed again, and that is announced.
  await expect(table.locator('[aria-live="polite"]').filter({ hasText: /could not/i })).toHaveCount(
    1,
  );
  await expect(retry).toBeVisible();
  expect(await focused()).toBe(true);
  await page.evaluate(() => {
    (window as unknown as { __sc: Recorded }).__sc.heal = true;
  });
  await retry.click();
  await expect(table.getByText("healed").first()).toBeVisible();
  expect(await focused()).toBe(true);
}

test("the host's retry button keeps the focus and announces (screen table)", async ({ page }) => {
  await page.goto("/slots-click.html?slots=custom");
  await retryKeepsFocus(page);
});

test("the host's retry button keeps the focus and announces (cards)", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 800 });
  await page.goto("/slots-click.html?slots=custom");
  // A table whose first load failed has no row count yet and shows rows: load the cards first,
  // then fail a sort.
  const table = page.locator('[data-distill-block="table-failing"]');
  const heal = (value: boolean) =>
    page.evaluate((v) => {
      (window as unknown as { __sc: Recorded }).__sc.heal = v;
    }, value);
  await expect(table.getByRole("button", { name: "host retry" })).toBeVisible();
  await heal(true);
  await table.getByRole("button", { name: "host retry" }).click();
  await expect(table.getByText("healed").first()).toBeVisible();
  await heal(false);
  await table.getByRole("combobox").selectOption({ index: 1 });
  await retryKeepsFocus(page);
  await expect(table.getByRole("combobox")).toBeVisible();
});

test("the host's retry button keeps the focus and announces (slide)", async ({ page }) => {
  await page.goto("/slots-click.html?slots=custom&mode=slides");
  await expect(page.locator('[data-distill-block="kpi"]')).toBeVisible();
  const retry = slot(page, "error", "table-failing").getByRole("button", { name: "host retry" });
  await expect(async () => {
    if (!(await retry.isVisible()))
      await page.getByRole("button", { name: "Next" }).click({ timeout: 500 });
    await expect(retry).toBeVisible({ timeout: 500 });
  }).toPass();
  await retryKeepsFocus(page);
});

test("a retry the host runs by itself does not take the focus from elsewhere", async ({ page }) => {
  await page.goto("/slots-click.html?slots=custom");
  await expect(slot(page, "error", "table-failing")).toBeVisible();
  const sort = page
    .locator('[data-distill-block="table"]')
    .getByRole("button", { name: "Sort by Sales" });
  await sort.focus();
  await page.evaluate(() => (window as unknown as { __sc: { retry(): void } }).__sc.retry());
  await expect(sort).toBeFocused();
});

test("slides overview: a thumbnail does not show the host's error", async ({ page }) => {
  await page.goto("/slots-click.html?slots=custom&mode=slides");
  await expect(page.locator('[data-distill-block="kpi"]')).toBeVisible();
  await page.locator("[data-distill-slide]").first().click();
  await page.keyboard.press("g");
  const overview = page.locator("[data-distill-slide-overview]");
  await expect(overview).toBeVisible();
  const places = overview.getByRole("button");
  // Draw every thumbnail in turn: only those in view are drawn.
  let notLoaded = 0;
  for (let i = 0; i < (await places.count()); i++) {
    await places.nth(i).scrollIntoViewIfNeeded();
    const thumbnail = places.nth(i).locator("xpath=..");
    await expect(thumbnail.locator("[data-distill-slide]")).toBeAttached();
    notLoaded += await thumbnail.locator('[data-fallback="missing-resolver"]').count();
    // `slow` is a ref table that has not failed: its thumbnail only says it is loading.
    await expect(thumbnail.locator('[data-slot="error"][data-block="table-slow"]')).toHaveCount(0);
  }
  expect(notLoaded).toBeGreaterThan(0);
});

test("slides overview: a thumbnail does not call blockError for a blocked image", async ({
  page,
}) => {
  await page.route("https://img.example/**", (route) =>
    route.fulfill({
      contentType: "image/svg+xml",
      body: '<svg xmlns="http://www.w3.org/2000/svg" width="4" height="4"/>',
    }),
  );
  await page.goto("/slots-click.html?slots=custom&mode=slides&remote=1");
  await expect(page.locator('[data-distill-block="kpi"]')).toBeVisible();
  await page.locator("[data-distill-slide]").first().click();
  await page.keyboard.press("g");
  const overview = page.locator("[data-distill-slide-overview]");
  await expect(overview).toBeVisible();
  const places = overview.getByRole("button");
  // A thumbnail allows no origin, so the healthy image is drawn as blocked there.
  let blocked = 0;
  for (let i = 0; i < (await places.count()); i++) {
    await places.nth(i).scrollIntoViewIfNeeded();
    const thumbnail = places.nth(i).locator("xpath=..");
    await expect(thumbnail.locator("[data-distill-slide]")).toBeAttached();
    blocked += await thumbnail.locator('[data-distill-image-state="blocked"]').count();
    await expect(thumbnail.locator('[data-slot="error"][data-block="remote"]')).toHaveCount(0);
  }
  expect(blocked).toBeGreaterThan(0);
});

async function followRef(page: Page, name: string) {
  await page.getByRole("button", { name: /^See below\./ }).click();
  await page.getByRole("button", { name }).click();
}

// A ref is followed to the block's own heading; a header slot may draw one without an id.
for (const [label, id, element] of [
  ["To KPIs", "kpi", "section"],
  ["To the table", "table", "section"],
  ["To the note", "note", "aside"],
] as const) {
  test(`following a ref focuses the named element of a bare header (${id})`, async ({ page }) => {
    await page.goto("/slots-click.html?slots=bare&refs=1");
    await followRef(page, label);
    const named = page.locator(`[data-distill-block="${id}"] ${element}[aria-label]`);
    await expect(named).toBeFocused();
    await expect(named).toHaveAttribute("tabindex", "-1");
    await named.blur();
    await expect(named).not.toHaveAttribute("tabindex");
  });
}

test("following a ref never focuses the named element of a nested block", async ({ page }) => {
  await page.goto("/slots-click.html?slots=bare&refs=1");
  await followRef(page, "To the group");
  await expect(page.locator('[data-distill-block="group"]')).toBeFocused();
});
