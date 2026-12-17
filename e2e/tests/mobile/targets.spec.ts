// M3 T1 touch targets (design m3.md 3.3, 6): at 390 px the shared UI (a switch is a native select on a narrow screen;
// the tabs are measured at 768 px) stays at 44 px or more in both densities, the density only changes the spacing (card padding, grid gap, row height), and print ignores it.
// Table and KPI targets belong to the table / parts specs. The chart legend, the collapse toggle and the edit button
// (M3 X1) are at the end of the file.
import { expect, type Page, test } from "@playwright/test";
import { e2eUrl } from "../../fixtures/samples.ts";

test.use({ viewport: { width: 390, height: 844 } });

const ROOT = "[data-distill-root]";
const MIN = 44;

async function open(page: Page, sample: string, density: string, target = "screen") {
  await page.goto(`${e2eUrl(sample, { target: target as "screen" | "print" })}&density=${density}`);
  await expect(page.locator(ROOT)).toHaveAttribute("data-distill-ready", "true");
}

const rootVar = (page: Page, name: string) =>
  page.locator(ROOT).evaluate((el, n) => getComputedStyle(el).getPropertyValue(n).trim(), name);

for (const density of ["comfortable", "compact"] as const) {
  test.describe(`shared UI, density=${density}`, () => {
    test("the tabs (at 768 px, where a switch is still tabs) are at least 44 x 44 px", async ({
      page,
    }) => {
      await page.setViewportSize({ width: 768, height: 900 });
      await open(page, "reserved/segmented-switch", density);
      await expect(page.locator(ROOT)).toHaveAttribute("data-ds-density", density);
      const boxes = await page.locator(`${ROOT} [role="tab"]`).evaluateAll((all) =>
        all.map((t) => {
          const r = t.getBoundingClientRect();
          return { w: r.width, h: r.height };
        }),
      );
      expect(boxes.length).toBeGreaterThan(1);
      for (const b of boxes) {
        expect(b.h).toBeGreaterThanOrEqual(MIN);
        expect(b.w).toBeGreaterThanOrEqual(MIN);
      }
    });

    test("the native select is at least 44 px tall (also the switch of a narrow screen)", async ({
      page,
    }) => {
      await open(page, "clean/kpi-dashboard", density);
      const select = page.locator(`${ROOT} select`).first();
      await expect(select).toBeVisible();
      const box = await select.boundingBox();
      expect(box!.height).toBeGreaterThanOrEqual(MIN);
      expect(box!.width).toBeGreaterThanOrEqual(MIN);
    });
  });
}

test.describe("density", () => {
  test("compact: row height x0.8 (29 px) and tighter spacing; comfortable: 36 px", async ({
    page,
  }) => {
    await open(page, "clean/kpi-dashboard", "comfortable");
    expect(await rootVar(page, "--ds-row-height")).toBe("36px");
    const comfortableGap = await rootVar(page, "--ds-grid-gap");
    const comfortablePadding = await rootVar(page, "--ds-card-padding");

    await open(page, "clean/kpi-dashboard", "compact");
    await expect(page.locator(ROOT)).toHaveAttribute("data-ds-density", "compact");
    expect(await rootVar(page, "--ds-row-height")).toBe("29px");
    expect(parseFloat(await rootVar(page, "--ds-grid-gap"))).toBeLessThan(
      parseFloat(comfortableGap),
    );
    expect(parseFloat(await rootVar(page, "--ds-card-padding"))).toBeLessThan(
      parseFloat(comfortablePadding),
    );
  });

  test("font sizes do not change with density", async ({ page }) => {
    const size = async () =>
      page
        .locator(`${ROOT} p`)
        .first()
        .evaluate((el) => getComputedStyle(el).fontSize);
    await open(page, "clean/kpi-dashboard", "comfortable");
    const before = await size();
    await open(page, "clean/kpi-dashboard", "compact");
    expect(await size()).toBe(before);
  });

  test("print ignores density: the comfortable values", async ({ page }) => {
    await open(page, "clean/kpi-dashboard", "compact", "print");
    await expect(page.locator(ROOT)).toHaveAttribute("data-ds-density", "comfortable");
    expect(await rootVar(page, "--ds-row-height")).not.toBe("29px");
  });
});

test("a switch on a narrow screen is a native select even for tabs", async ({ page }) => {
  await open(page, "reserved/segmented-switch", "compact");
  const select = page.locator(`${ROOT} select`).first();
  await expect(select).toBeVisible();
  expect((await select.boundingBox())!.height).toBeGreaterThanOrEqual(MIN);
});

// M3 X1: the chart legend entries, the collapse toggle and the edit button are 44 x 44 px or more at 390 px, in both
// densities (m3.md section 6; the density changes spacing, never a target). The edit button is drawn faintly until
// its block is hovered or focused, but it has its box (and is in the tab order) at all times.
for (const density of ["comfortable", "compact"] as const) {
  test.describe(`M3 targets, density=${density}`, () => {
    async function sizes(page: Page, selector: string) {
      return page.locator(selector).evaluateAll((all) =>
        all.map((el) => {
          const r = el.getBoundingClientRect();
          return { w: r.width, h: r.height };
        }),
      );
    }

    test("the legend entries of a chart", async ({ page }) => {
      await open(page, "clean/m3-charts", density);
      const boxes = await sizes(page, `${ROOT} [data-distill-legend-item]`);
      expect(boxes.length, "a chart with a legend").toBeGreaterThan(1);
      for (const b of boxes) {
        expect(b.h).toBeGreaterThanOrEqual(MIN);
        expect(b.w).toBeGreaterThanOrEqual(MIN);
      }
    });

    test("the collapse toggle of a section", async ({ page }) => {
      await open(page, "clean/m3-collapse-report", density);
      const boxes = await sizes(page, `${ROOT} h2 > button[aria-expanded]`);
      expect(boxes.length).toBe(4);
      for (const b of boxes) {
        expect(b.h).toBeGreaterThanOrEqual(MIN);
        expect(b.w).toBeGreaterThanOrEqual(MIN);
      }
    });

    test("the edit buttons of the callout and the insights", async ({ page }) => {
      await page.goto(`${e2eUrl("clean/m3-insight-edit")}&density=${density}&editable=1`);
      await expect(page.locator(ROOT)).toHaveAttribute("data-distill-ready", "true");
      await page.getByRole("button", { name: /Reading/ }).click(); // the section starts closed
      const boxes = await sizes(page, `${ROOT} [data-distill-edit-button]`);
      expect(boxes.length, "3 insights and a callout").toBe(4);
      for (const b of boxes) {
        expect(b.h).toBeGreaterThanOrEqual(MIN);
        expect(b.w).toBeGreaterThanOrEqual(MIN);
      }
    });
  });
}
