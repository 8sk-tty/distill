// M3 T1 direction (non-chart): the root's `dir` (document locale, the `dir` prop, print), the text edge of a mirrored
// layout, the segmented switch's arrow keys swapped under rtl, and `dir="auto"` on the shared UI text. Charts are
// mirrored (or not) by the S1 probe (spike-s1.spec.ts) and by the chart block's own specs (design m3.md 3.4, 6).
import { expect, type Page, test } from "@playwright/test";
import { e2eUrl, type PageOptions } from "../fixtures/samples.ts";

const ROOT = "[data-distill-root]";

test.use({ viewport: { width: 1280, height: 900 } });

type Props = PageOptions & { dir?: string };

async function open(page: Page, sample: string, options: Props = {}): Promise<void> {
  // `dir` is a url-props.ts parameter that PageOptions (fixtures) does not list
  const { dir, ...rest } = options;
  const extra = new URLSearchParams();
  if (dir) extra.set("dir", dir);
  await page.goto(`${e2eUrl(sample, { width: 1280, ...rest })}&${extra}`);
  await expect(page.locator(ROOT)).toHaveAttribute("data-distill-ready", "true");
}

const direction = (page: Page) =>
  page.locator(ROOT).evaluate((el) => getComputedStyle(el).direction);

test.describe("root direction", { tag: "@cross-browser" }, () => {
  test("dir=auto follows the document locale (ar-SA is rtl); without the prop it stays ltr (v0.1)", async ({
    page,
  }) => {
    await open(page, "clean/m3-rtl-ar", { dir: "auto" });
    await expect(page.locator(ROOT)).toHaveAttribute("dir", "rtl");
    expect(await direction(page)).toBe("rtl");

    await open(page, "clean/m3-rtl-ar");
    await expect(page.locator(ROOT)).toHaveAttribute("dir", "ltr");

    await open(page, "clean/kpi-dashboard", { dir: "auto" });
    await expect(page.locator(ROOT)).toHaveAttribute("dir", "ltr");
  });

  test("dir=ltr overrides an RTL locale; dir=rtl overrides an LTR locale", async ({ page }) => {
    await open(page, "clean/m3-rtl-ar", { dir: "ltr" });
    await expect(page.locator(ROOT)).toHaveAttribute("dir", "ltr");
    expect(await direction(page)).toBe("ltr");

    await open(page, "clean/kpi-dashboard", { dir: "rtl" });
    await expect(page.locator(ROOT)).toHaveAttribute("dir", "rtl");
    expect(await direction(page)).toBe("rtl");
  });

  test("the print copy keeps the direction", async ({ page }) => {
    await open(page, "clean/m3-rtl-ar", { target: "print", dir: "auto" });
    await expect(page.locator(ROOT)).toHaveAttribute("dir", "rtl");
    expect(await direction(page)).toBe("rtl");
  });

  test("a mirrored layout: the text of a paragraph sits at the right edge, mirrored under dir=ltr", async ({
    page,
  }) => {
    // The edge of the first paragraph's text, measured with a Range so the paragraph's own (full) width does not matter.
    const edges = () =>
      page.locator(ROOT).evaluate((root) => {
        const p = root.querySelector("p");
        if (!p) throw new Error("no paragraph in the sample");
        const r = document.createRange();
        r.selectNodeContents(p);
        const text = r.getBoundingClientRect();
        const box = p.getBoundingClientRect();
        return { toLeft: text.left - box.left, toRight: box.right - text.right };
      });
    await open(page, "clean/m3-rtl-ar", { dir: "auto" });
    const rtl = await edges();
    expect(rtl.toRight, "the text starts at the right edge").toBeLessThan(rtl.toLeft);
    await open(page, "clean/m3-rtl-ar", { dir: "ltr" });
    const ltr = await edges();
    expect(ltr.toLeft, "and at the left edge under ltr").toBeLessThan(ltr.toRight);
  });

  test("no sideways page scroll at 390 px in rtl", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(`${e2eUrl("clean/m3-rtl-ar")}&dir=auto`);
    await expect(page.locator(ROOT)).toHaveAttribute("data-distill-ready", "true");
    const scroll = await page.evaluate(() => ({
      inner: window.innerWidth,
      scrollWidth: document.documentElement.scrollWidth,
    }));
    expect(scroll.scrollWidth).toBeLessThanOrEqual(scroll.inner);
  });
});

test.describe("segmented switch arrow keys", { tag: "@cross-browser" }, () => {
  // reserved/segmented-switch: three tabs (a, b, c). Arrow keys follow the reading direction.
  const SAMPLE = "reserved/segmented-switch";
  const tabs = (page: Page) => page.locator(`${ROOT} [role="tab"]`);
  const selected = (page: Page) => page.locator(`${ROOT} [role="tab"][aria-selected="true"]`);
  const selectedIndex = async (page: Page) =>
    tabs(page).evaluateAll((all) =>
      all.findIndex((t) => t.getAttribute("aria-selected") === "true"),
    );

  test("ltr: ArrowRight goes to the next tab, ArrowLeft back", async ({ page }) => {
    await open(page, SAMPLE, { dir: "ltr" });
    await tabs(page).first().focus();
    expect(await selectedIndex(page)).toBe(0);
    await page.keyboard.press("ArrowRight");
    await expect(selected(page)).toHaveText(/b/i);
    await page.keyboard.press("ArrowLeft");
    await expect(selected(page)).toHaveText(/a/i);
  });

  test("rtl: ArrowLeft goes to the next tab, ArrowRight back; Home and End do not swap", async ({
    page,
  }) => {
    await open(page, SAMPLE, { dir: "rtl" });
    await tabs(page).first().focus();
    await page.keyboard.press("ArrowLeft");
    await expect(selected(page)).toHaveText(/b/i);
    await page.keyboard.press("ArrowRight");
    await expect(selected(page)).toHaveText(/a/i);
    await page.keyboard.press("End");
    expect(await selectedIndex(page)).toBe((await tabs(page).count()) - 1);
    await page.keyboard.press("Home");
    expect(await selectedIndex(page)).toBe(0);
  });

  test("the first tab is at the right under rtl, and every tab label isolates its own direction", async ({
    page,
  }) => {
    await open(page, SAMPLE, { dir: "rtl" });
    const first = await tabs(page).first().boundingBox();
    const last = await tabs(page).last().boundingBox();
    expect(first!.x).toBeGreaterThan(last!.x);
    const dirs = await tabs(page).evaluateAll((all) => all.map((t) => t.getAttribute("dir")));
    expect(dirs.every((d) => d === "auto")).toBe(true);
  });
});

// M3 T3b, the real charts (S1 re-check, m3.md 7-2a). Plain Recharts does not mirror under dir="rtl": the plot is pinned
// `dir="ltr"` (the picture keeps one orientation: first category on the left, the secondary axis on the right), and the
// legend, the annotation list and the card text follow the root. Run on `clean/m3-charts` at 1280 px and 390 px.
test.describe("charts under rtl", { tag: "@cross-browser" }, () => {
  const SAMPLE = "clean/m3-charts";
  const settled = async (page: Page, id: string) => {
    await expect(page.locator(`[data-distill-block="${id}"] [data-distill-chart]`)).toHaveAttribute(
      "data-distill-settled",
      "success",
      { timeout: 30_000 },
    );
  };

  test("the plot interior stays ltr: first category left of the last; the legend follows rtl", async ({
    page,
  }) => {
    await open(page, SAMPLE, { dir: "rtl" });
    await settled(page, "combo");
    const block = page.locator('[data-distill-block="combo"]');
    const plot = block.locator("[data-distill-chart-plot]");
    await expect(plot).toHaveAttribute("dir", "ltr");
    expect(await plot.evaluate((el) => getComputedStyle(el).direction)).toBe("ltr");
    const ticks = block.locator(".recharts-xAxis-tick-labels .recharts-cartesian-axis-tick-value");
    const first = (await ticks.first().boundingBox())!;
    const last = (await ticks.last().boundingBox())!;
    expect(first.x).toBeLessThan(last.x);
    expect(
      await block
        .locator("[data-distill-chart-legend]")
        .evaluate((el) => getComputedStyle(el).direction),
    ).toBe("rtl");
  });

  test("the secondary axis stays on the right and the primary on the left under rtl", async ({
    page,
  }) => {
    await open(page, SAMPLE, { dir: "rtl" });
    await settled(page, "dual");
    const block = page.locator('[data-distill-block="dual"]');
    const grid = (await block.locator(".recharts-cartesian-grid").first().boundingBox())!;
    const centre = grid.x + grid.width / 2;
    const axes = await block.locator(".recharts-yAxis-tick-labels").evaluateAll((els) =>
      els.map((el) => {
        const r = el.getBoundingClientRect();
        return r.x + r.width / 2;
      }),
    );
    expect(axes).toHaveLength(2);
    expect(axes.filter((x) => x < centre)).toHaveLength(1);
    expect(axes.filter((x) => x > centre)).toHaveLength(1);
  });

  test("the plots stay inside their blocks; no sideways page scroll", async ({ page }) => {
    await open(page, SAMPLE, { dir: "rtl" });
    for (const id of ["combo", "dual", "marked"]) {
      await settled(page, id);
      const block = (await page.locator(`[data-distill-block="${id}"]`).boundingBox())!;
      const plot = (await page
        .locator(`[data-distill-block="${id}"] [data-distill-chart-plot]`)
        .boundingBox())!;
      expect(plot.x).toBeGreaterThanOrEqual(block.x - 1);
      expect(plot.x + plot.width).toBeLessThanOrEqual(block.x + block.width + 1);
    }
    const scroll = await page.evaluate(() => ({
      inner: window.innerWidth,
      scrollWidth: document.documentElement.scrollWidth,
    }));
    expect(scroll.scrollWidth).toBeLessThanOrEqual(scroll.inner);
  });

  test("the tooltip opens inside the block under rtl", async ({ page }) => {
    await open(page, SAMPLE, { dir: "rtl" });
    await settled(page, "combo");
    const block = page.locator('[data-distill-block="combo"]');
    await block.locator(".recharts-bar-rectangle").last().hover();
    const tip = block.locator(".recharts-tooltip-wrapper");
    await expect(tip).toBeVisible();
    const box = (await tip.boundingBox())!;
    const frame = (await block.boundingBox())!;
    expect(box.x).toBeGreaterThanOrEqual(frame.x - 1);
    expect(box.x + box.width).toBeLessThanOrEqual(frame.x + frame.width + 1);
  });

  test("the annotation list follows rtl at 390 px", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await open(page, SAMPLE, { dir: "rtl", width: 390 });
    await settled(page, "marked");
    const list = page.locator('[data-distill-block="marked"] [data-distill-chart-annotations]');
    await expect(list).toHaveCount(1);
    expect(await list.evaluate((el) => getComputedStyle(el).direction)).toBe("rtl");
    // the numbers sit at the inline start: the right edge of the list
    const block = (await page.locator('[data-distill-block="marked"]').boundingBox())!;
    const item = (await list.locator("li").first().boundingBox())!;
    expect(item.x + item.width).toBeGreaterThan(block.x + block.width / 2);
  });
});
