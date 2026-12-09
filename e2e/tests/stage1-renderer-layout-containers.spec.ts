// T1.2 (tier, layout, grid, switch) on the stage-1 stubs: the neighbours (blocks, UI parts) are stubs, so
// this spec asserts only geometry (bounding boxes of [data-distill-block]), roles and which blocks are
// mounted. It never gates on data-distill-ready (the stub chart / ref table do not report settlement) and
// never asserts on styling. Real Tabs / Select behaviour (keyboard, 44px) is proven after the merge.
import { expect, type Page, test } from "@playwright/test";
import { e2eUrl } from "../fixtures/samples.ts";

const GAP = 16; // = PAIR_GAP_PX (internal/geometry.ts); e2e does not import react sources, keep in sync

const block = (page: Page, id: string) => page.locator(`[data-distill-block="${id}"]`);

async function box(page: Page, id: string) {
  const el = block(page, id);
  await el.first().waitFor({ state: "attached" });
  const b = await el.first().boundingBox();
  if (!b) throw new Error(`no box for block ${id}`);
  return b;
}

async function rootBox(page: Page) {
  const b = await page.locator("[data-distill-root]").boundingBox();
  if (!b) throw new Error("no root box");
  return b;
}

/** Width of `span` of 12 columns in a grid of total width `w` (gap 16). */
const spanWidth = (w: number, span: number) => ((w - 11 * GAP) / 12) * span + (span - 1) * GAP;
const halfWidth = (w: number) => (w - GAP) / 2;

async function open(
  page: Page,
  viewportWidth: number,
  sample: string,
  options: Parameters<typeof e2eUrl>[1] = {},
) {
  await page.setViewportSize({ width: viewportWidth, height: 900 });
  await page.goto(e2eUrl(sample, options));
}

async function tierIs(page: Page, tier: string) {
  await expect(page.locator("[data-distill-root]")).toHaveAttribute("data-distill-tier", tier);
}

test.describe("tier: the box of the renderer, not the viewport", () => {
  for (const [width, tier] of [
    [500, "narrow"],
    [800, "medium"],
    [1280, "wide"],
  ] as const) {
    test(`a ${width}px renderer inside a 1280px viewport is ${tier}`, async ({ page }) => {
      await open(page, 1280, "clean/kpi-dashboard", { width });
      await tierIs(page, tier);
    });
  }

  test("a narrow box never paints the wide layout on the first frames", async ({ page }) => {
    // Sample the root's tier in every animation frame from the start of the page: a rAF callback runs just
    // before the frame is painted, so what it reads is what that frame shows.
    await page.addInitScript(() => {
      const samples: string[] = [];
      (window as unknown as { __tierSamples: string[] }).__tierSamples = samples;
      const tick = () => {
        const root = document.querySelector("[data-distill-root]");
        if (root) samples.push(root.getAttribute("data-distill-tier") ?? "");
        if (samples.length < 20) requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
    });
    await open(page, 1280, "clean/kpi-dashboard", { width: 390 });
    await tierIs(page, "narrow");
    await expect
      .poll(() =>
        page.evaluate(
          () => (window as unknown as { __tierSamples: string[] }).__tierSamples.length,
        ),
      )
      .toBeGreaterThanOrEqual(10);
    const samples = await page.evaluate(
      () => (window as unknown as { __tierSamples: string[] }).__tierSamples,
    );
    expect(samples.every((s) => s === "narrow")).toBe(true);
  });

  test("target=print is the print tier whatever the width", async ({ page }) => {
    await open(page, 1280, "clean/kpi-dashboard", { width: 500, target: "print" });
    await tierIs(page, "print");
  });

  test("the tier follows a resize of the box", async ({ page }) => {
    await open(page, 1280, "clean/kpi-dashboard");
    await tierIs(page, "wide");
    await page.setViewportSize({ width: 700, height: 900 });
    await tierIs(page, "medium");
    await page.setViewportSize({ width: 600, height: 900 });
    await tierIs(page, "narrow");
  });
});

test.describe("grid on screen (dashboard)", () => {
  test("kpi-dashboard at 1280: 12 columns, stack 8 + period 4 share a row", async ({ page }) => {
    await open(page, 1280, "clean/kpi-dashboard");
    await tierIs(page, "wide");
    const root = await rootBox(page);
    const stack = await box(page, "stack");
    const period = await box(page, "period");
    expect(stack.width).toBeCloseTo(spanWidth(root.width, 8), 0);
    expect(period.width).toBeCloseTo(spanWidth(root.width, 4), 0);
    expect(period.y).toBeCloseTo(stack.y, 0);
    expect(period.x).toBeCloseTo(stack.x + stack.width + GAP, 0);
    const kpi = await box(page, "kpi");
    expect(kpi.width).toBeCloseTo(root.width, 0);
    expect(stack.y).toBeGreaterThan(kpi.y);
  });

  test("kpi-dashboard at 768 (medium): 8 -> full, 4 -> half, each on its own row", async ({
    page,
  }) => {
    await open(page, 768, "clean/kpi-dashboard");
    await tierIs(page, "medium");
    const root = await rootBox(page);
    const stack = await box(page, "stack");
    const period = await box(page, "period");
    expect(stack.width).toBeCloseTo(root.width, 0);
    expect(period.width).toBeCloseTo(spanWidth(root.width, 6), 0);
    expect(period.x).toBeCloseTo(root.x, 0);
    expect(period.y).toBeGreaterThan(stack.y + stack.height - 1);
  });

  test("kpi-dashboard at 390 (narrow): one full-width column, no horizontal overflow", async ({
    page,
  }) => {
    await open(page, 390, "clean/kpi-dashboard");
    await tierIs(page, "narrow");
    const root = await rootBox(page);
    let previousBottom = -1;
    for (const id of ["kpi", "stack", "period", "detail"]) {
      const b = await box(page, id);
      expect(b.x).toBeCloseTo(root.x, 0);
      expect(b.width).toBeCloseTo(root.width, 0);
      expect(b.y).toBeGreaterThanOrEqual(previousBottom - 1);
      previousBottom = b.y + b.height;
    }
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    expect(overflow).toBeLessThanOrEqual(0);
  });

  test("monthly-report in dashboard at 1280: two colSpan-6 charts side by side; a report-only block is not mounted", async ({
    page,
  }) => {
    await open(page, 1280, "clean/monthly-report");
    await tierIs(page, "wide");
    const root = await rootBox(page);
    const sales = await box(page, "sales-chart");
    const mrr = await box(page, "mrr-chart");
    expect(sales.width).toBeCloseTo(spanWidth(root.width, 6), 0);
    expect(mrr.y).toBeCloseTo(sales.y, 0);
    expect(mrr.x).toBeGreaterThan(sales.x + sales.width);
    await expect(block(page, "notes")).toHaveCount(0);
  });
});

test.describe("grid in the report flow (halves pair, a full block sits alone)", () => {
  for (const width of [1280, 768] as const) {
    test(`monthly-report at ${width}: sales + mrr share a row (two half-width blocks)`, async ({
      page,
    }) => {
      await open(page, width, "clean/monthly-report", { mode: "report" });
      await tierIs(page, width === 1280 ? "wide" : "medium");
      const root = await rootBox(page);
      const sales = await box(page, "sales-chart");
      const mrr = await box(page, "mrr-chart");
      expect(sales.width).toBeCloseTo(halfWidth(root.width), 0);
      expect(mrr.width).toBeCloseTo(halfWidth(root.width), 0);
      expect(mrr.y).toBeCloseTo(sales.y, 0);
      expect(mrr.x).toBeCloseTo(sales.x + sales.width + GAP, 0);
      // a full-width block is alone on its row, and a report-only block is mounted in report mode
      const summary = await box(page, "summary");
      expect(summary.width).toBeCloseTo(root.width, 0);
      await expect(block(page, "notes")).toHaveCount(1);
    });
  }

  test("monthly-report at 390: one block per row, all full width", async ({ page }) => {
    await open(page, 390, "clean/monthly-report", { mode: "report" });
    await tierIs(page, "narrow");
    const root = await rootBox(page);
    const sales = await box(page, "sales-chart");
    const mrr = await box(page, "mrr-chart");
    expect(sales.width).toBeCloseTo(root.width, 0);
    expect(mrr.width).toBeCloseTo(root.width, 0);
    expect(mrr.x).toBeCloseTo(sales.x, 0);
    expect(mrr.y).toBeGreaterThan(sales.y + sales.height - 1);
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    expect(overflow).toBeLessThanOrEqual(0);
  });

  test("an odd half stays half width on the left (kpi-dashboard report at 1280: period is colSpan 4)", async ({
    page,
  }) => {
    await open(page, 1280, "clean/kpi-dashboard", { mode: "report" });
    await tierIs(page, "wide");
    const root = await rootBox(page);
    const period = await box(page, "period");
    expect(period.width).toBeCloseTo(halfWidth(root.width), 0);
    expect(period.x).toBeCloseTo(root.x, 0);
    const stack = await box(page, "stack"); // colSpan 8 -> full
    expect(stack.width).toBeCloseTo(root.width, 0);
  });

  test("target=print lays the same flow out whatever the viewport", async ({ page }) => {
    await open(page, 1280, "clean/monthly-report", { mode: "report", target: "print", width: 703 });
    await tierIs(page, "print");
    const root = await rootBox(page);
    const sales = await box(page, "sales-chart");
    const mrr = await box(page, "mrr-chart");
    expect(sales.width).toBeCloseTo(halfWidth(root.width), 0);
    expect(mrr.y).toBeCloseTo(sales.y, 0);
  });
});

test.describe("one DOM tree across layouts (no remount when the layout values change)", () => {
  // The e2e page cannot flip screen -> print (Ctrl+P needs T2.2's beforeprint hook, mode / target are URL
  // parameters), so the flip below is the tier change; the cell elements are keyed by node path in one
  // grid container whatever the layout (the screen -> print key list equality is proven by `bun test`).
  const markAndFlip = async (
    page: Page,
    ids: string[],
    sample: string,
    mode: "dashboard" | "report",
  ) => {
    await open(page, 1280, sample, { mode });
    await tierIs(page, "wide");
    for (const id of ids) await block(page, id).first().waitFor({ state: "attached" });
    await page.evaluate((list) => {
      for (const id of list)
        (
          document.querySelector(`[data-distill-block="${id}"]`) as unknown as { __mark: string }
        ).__mark = id;
    }, ids);
    await page.setViewportSize({ width: 700, height: 900 });
    await tierIs(page, "medium");
    await page.setViewportSize({ width: 390, height: 900 });
    await tierIs(page, "narrow");
    return page.evaluate(
      (list) =>
        list.map(
          (id) =>
            (
              document.querySelector(`[data-distill-block="${id}"]`) as unknown as {
                __mark?: string;
              } | null
            )?.__mark,
        ),
      ids,
    );
  };

  test("dashboard: blocks keep their DOM node across wide -> medium -> narrow", async ({
    page,
  }) => {
    expect(
      await markAndFlip(
        page,
        ["kpi", "stack", "period", "q4-note"],
        "clean/kpi-dashboard",
        "dashboard",
      ),
    ).toEqual(["kpi", "stack", "period", "q4-note"]);
  });

  test("report flow: blocks keep their DOM node across wide -> medium -> narrow", async ({
    page,
  }) => {
    expect(
      await markAndFlip(
        page,
        ["sales-chart", "mrr-chart", "tokyo", "osaka"],
        "clean/monthly-report",
        "report",
      ),
    ).toEqual(["sales-chart", "mrr-chart", "tokyo", "osaka"]);
  });
});

test.describe("switch with the real Tabs / Select", () => {
  test("ARIA: only the selected tab has aria-controls, and it points at a tabpanel labelled by that tab", async ({
    page,
  }) => {
    await open(page, 1280, "clean/monthly-report");
    await tierIs(page, "wide");
    const tabs = page.getByRole("tablist", { name: "地域" }).getByRole("tab");
    for (const [selectedName, otherName] of [
      ["東京", "大阪"],
      ["大阪", "東京"],
    ] as const) {
      if (selectedName === "大阪") await tabs.filter({ hasText: "大阪" }).click();
      const selected = tabs.filter({ hasText: selectedName });
      const other = tabs.filter({ hasText: otherName });
      await expect(selected).toHaveAttribute("aria-selected", "true");
      await expect(other).not.toHaveAttribute("aria-controls", /.+/);
      const controls = await selected.getAttribute("aria-controls");
      const tabId = await selected.getAttribute("id");
      expect(controls).toBeTruthy();
      expect(tabId).toBeTruthy();
      const panel = page.locator("[role=tabpanel]");
      await expect(panel).toHaveCount(1);
      expect(await panel.getAttribute("id")).toBe(controls);
      expect(await panel.getAttribute("aria-labelledby")).toBe(tabId);
      await expect(page.getByRole("tabpanel", { name: selectedName })).toHaveCount(1);
    }
  });

  test("keyboard: arrows (wrapping), Home and End move the selection and the focus", async ({
    page,
  }) => {
    await open(page, 1280, "clean/monthly-report");
    await tierIs(page, "wide");
    const tabs = page.getByRole("tablist", { name: "地域" }).getByRole("tab");
    const tokyo = tabs.filter({ hasText: "東京" });
    const osaka = tabs.filter({ hasText: "大阪" });
    await tokyo.focus();
    await page.keyboard.press("ArrowRight");
    await expect(osaka).toBeFocused();
    await expect(osaka).toHaveAttribute("aria-selected", "true");
    await expect(block(page, "osaka")).toHaveCount(1);
    await expect(block(page, "tokyo")).toHaveCount(0);
    await page.keyboard.press("ArrowRight"); // wraps
    await expect(tokyo).toBeFocused();
    await expect(tokyo).toHaveAttribute("aria-selected", "true");
    await page.keyboard.press("End");
    await expect(osaka).toBeFocused();
    await expect(osaka).toHaveAttribute("aria-selected", "true");
    await page.keyboard.press("Home");
    await expect(tokyo).toBeFocused();
    await expect(block(page, "tokyo")).toHaveCount(1);
    await expect(block(page, "osaka")).toHaveCount(0);
  });

  test("re-clicking the selected tab keeps the selection", async ({ page }) => {
    await open(page, 1280, "clean/monthly-report");
    const tokyo = page.getByRole("tab", { name: "東京" });
    await tokyo.click();
    await expect(tokyo).toHaveAttribute("aria-selected", "true");
    await expect(block(page, "tokyo")).toHaveCount(1);
  });

  for (const [sample, viewport, role, name] of [
    ["clean/monthly-report", 1280, "tab", "東京"],
    ["clean/monthly-report", 390, "combobox", "地域"],
    ["clean/kpi-dashboard", 1280, "combobox", "期間"],
  ] as const) {
    test(`${role} "${name}" is at least 44px (viewport ${viewport})`, async ({ page }) => {
      await open(page, viewport, sample);
      await tierIs(page, viewport === 390 ? "narrow" : "wide");
      const b = await page.getByRole(role, { name }).first().boundingBox();
      if (!b) throw new Error("no box");
      expect(b.height).toBeGreaterThanOrEqual(44);
      expect(b.width).toBeGreaterThanOrEqual(44);
    });
  }

  test("the tab panel follows the selection when the output is the dashboard on a medium box", async ({
    page,
  }) => {
    await open(page, 768, "clean/monthly-report");
    await tierIs(page, "medium");
    await page.getByRole("tab", { name: "大阪" }).click();
    await expect(page.getByRole("tabpanel", { name: "大阪" })).toHaveCount(1);
  });
});

test.describe("switch", () => {
  test("select control (kpi-dashboard `period`): defaultValue q4, only one candidate mounted, picking q3 swaps it", async ({
    page,
  }) => {
    await open(page, 1280, "clean/kpi-dashboard");
    await tierIs(page, "wide");
    const select = page.getByRole("combobox", { name: "期間" });
    await expect(select).toHaveValue("q4");
    await expect(page.getByRole("tablist")).toHaveCount(0);
    await expect(block(page, "q4")).toHaveCount(1);
    await expect(block(page, "q4-note")).toHaveCount(1);
    await expect(block(page, "q3")).toHaveCount(0);
    await select.selectOption("q3");
    await expect(select).toHaveValue("q3");
    await expect(block(page, "q3")).toHaveCount(1);
    await expect(block(page, "q3-note")).toHaveCount(1);
    await expect(block(page, "q4")).toHaveCount(0);
  });

  test("tabs control at wide (monthly-report `region`): tablist, first candidate, picking a tab swaps the candidate", async ({
    page,
  }) => {
    await open(page, 1280, "clean/monthly-report");
    await tierIs(page, "wide");
    const tablist = page.getByRole("tablist", { name: "地域" });
    await expect(tablist).toBeVisible();
    await expect(tablist.getByRole("tab")).toHaveText(["東京", "大阪"]);
    await expect(tablist.getByRole("tab", { name: "東京" })).toHaveAttribute(
      "aria-selected",
      "true",
    );
    await expect(page.getByRole("tabpanel", { name: "東京" })).toHaveCount(1);
    await expect(block(page, "tokyo")).toHaveCount(1);
    await expect(block(page, "osaka")).toHaveCount(0);
    await tablist.getByRole("tab", { name: "大阪" }).click();
    await expect(tablist.getByRole("tab", { name: "大阪" })).toHaveAttribute(
      "aria-selected",
      "true",
    );
    await expect(page.getByRole("tabpanel", { name: "大阪" })).toHaveCount(1);
    await expect(block(page, "osaka")).toHaveCount(1);
    await expect(block(page, "tokyo")).toHaveCount(0);
  });

  test("narrow tier turns tabs into a select, keeping the selection", async ({ page }) => {
    await open(page, 1280, "clean/monthly-report");
    await page.getByRole("tab", { name: "大阪" }).click();
    await expect(block(page, "osaka")).toHaveCount(1);
    await page.setViewportSize({ width: 390, height: 900 });
    await tierIs(page, "narrow");
    await expect(page.getByRole("tablist")).toHaveCount(0);
    const select = page.getByRole("combobox", { name: "地域" });
    await expect(select).toHaveValue("osaka");
    await expect(block(page, "osaka")).toHaveCount(1);
    await expect(block(page, "tokyo")).toHaveCount(0);
  });

  test("segmented (reserved) renders as tabs", async ({ page }) => {
    await open(page, 1280, "reserved/segmented-switch");
    await tierIs(page, "wide");
    const tablist = page.getByRole("tablist", { name: "表示" });
    await expect(tablist.getByRole("tab")).toHaveCount(2);
    await expect(block(page, "a")).toHaveCount(1);
    await expect(block(page, "b")).toHaveCount(0);
  });

  test("a switch on a narrow screen is a select even for segmented", async ({ page }) => {
    await open(page, 390, "reserved/segmented-switch");
    await tierIs(page, "narrow");
    await expect(page.getByRole("combobox", { name: "表示" })).toHaveCount(1);
    await expect(page.getByRole("tablist")).toHaveCount(0);
  });

  test("report mode, tabs with 5 or fewer candidates (printAs default all): every candidate, no control", async ({
    page,
  }) => {
    await open(page, 1280, "clean/monthly-report", { mode: "report" });
    await tierIs(page, "wide");
    await expect(page.getByRole("tablist")).toHaveCount(0);
    await expect(page.getByRole("combobox")).toHaveCount(0);
    await expect(block(page, "tokyo")).toHaveCount(1);
    await expect(block(page, "osaka")).toHaveCount(1);
    await expect(
      block(page, "region").getByRole("heading", { name: "東京" }).first(),
    ).toBeAttached();
    await expect(
      block(page, "region").getByRole("heading", { name: "大阪" }).first(),
    ).toBeAttached();
  });

  test("report mode, select (printAs default current): only the selected candidate and 「表示中：…」", async ({
    page,
  }) => {
    await open(page, 1280, "clean/kpi-dashboard", { mode: "report" });
    await tierIs(page, "wide");
    await expect(page.getByRole("combobox")).toHaveCount(0);
    await expect(block(page, "q4")).toHaveCount(1);
    await expect(block(page, "q3")).toHaveCount(0);
    await expect(block(page, "period")).toContainText("表示中：Q4");
  });

  test("the print output does not change with the screen width (declared control decides printAs)", async ({
    page,
  }) => {
    for (const width of [390, 1280]) {
      await open(page, width, "clean/monthly-report", { mode: "report" });
      await expect(block(page, "tokyo")).toHaveCount(1);
      await expect(block(page, "osaka")).toHaveCount(1);
    }
  });
});

// [needs fixture] Browser proof for these needs a page this spec cannot build today (see the report):
//  - a switch with 6+ tab candidates and printAs "current" / "hide" in report mode (printAs defaults are
//    proven by `bun test`: test/layout-switch.test.ts),
//  - a document with a hidden candidate inside a switch (visibility on a candidate),
//  - a controlled `state` prop with a stale switch id (state.switch[...] pointing at a removed candidate),
//  - a screen -> print flip (Ctrl+P, or a mode / target toggle) with a marked DOM node that must survive: the e2e
//    page cannot flip it (the beforeprint hook is T2.2's; mode / target are URL parameters),
//  - a switch with `printAs: "hide"` (or no visible candidate) between two half blocks in report mode (no empty
//    half slot) and a switch whose selected candidate must keep its DOM node from screen to print,
//  - a grid placed DIRECTLY inside another grid (no sample has one; a grid inside a switch candidate is
//    covered above by kpi-dashboard `period` > q3 / q4 grids).
