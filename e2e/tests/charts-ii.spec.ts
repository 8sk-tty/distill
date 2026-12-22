// M3 T3b, charts II on the real components (samples/clean/m3-charts.json): a combo of bars and a line, two Y axes (the
// secondary one on the right), reference lines, annotations (text in the figure at wide widths, plus the same text as a
// visually hidden list for screen readers), axes with only one bound (the given end exact, the open end round), and the
// chart filling a frame whose height is definite (the C2 min-height contract). Two axes in a zoomed-out print column are
// in pages.spec.ts. The numbered list at 390 px is in mobile/charts.spec.ts and
// the direction of the chart interior in rtl.spec.ts. The rules themselves are unit tests (blocks-chart-*.test.tsx): the
// print-target markup has no SVG, so what is drawn is only visible here. So is the print CSS that scales a chart down in a
// narrow host page (samples/clean/pie-chart.json too).
import { expect, type Locator, type Page, test } from "@playwright/test";
import { e2eUrl } from "../fixtures/samples.ts";

test.use({ viewport: { width: 1280, height: 900 } });

const ROOT = "[data-distill-root]";
const block = (id: string) => `[data-distill-block="${id}"]`;

async function open(page: Page, id: string, extra = ""): Promise<Locator> {
  await page.goto(`${e2eUrl("clean/m3-charts", { width: 1280 })}${extra}`);
  await expect(page.locator(ROOT)).toHaveAttribute("data-distill-ready", "true", {
    timeout: 30_000,
  });
  const chart = page.locator(`${block(id)} [data-distill-chart]`);
  await expect(chart).toHaveAttribute("data-distill-settled", "success", { timeout: 30_000 });
  return page.locator(block(id));
}

test.describe("combo: a series draws as its own type", () => {
  test("sales are bars, cost is a line, both in one plot", async ({ page }) => {
    const b = await open(page, "combo");
    await expect(b.locator(".recharts-bar-rectangle").first()).toBeVisible();
    await expect(b.locator(".recharts-line-curve")).toHaveCount(1);
    expect(await b.locator(".recharts-bar-rectangle").count()).toBe(6);
  });
});

test.describe("two Y axes", () => {
  test("the secondary axis is on the right of the plot, the primary on the left", async ({
    page,
  }) => {
    const b = await open(page, "dual");
    const axes = b.locator(".recharts-yAxis-tick-labels");
    await expect(axes).toHaveCount(2);
    const grid = (await b.locator(".recharts-cartesian-grid").first().boundingBox())!;
    const centre = grid.x + grid.width / 2;
    const boxes = await axes.evaluateAll((els) =>
      els.map((el) => {
        const r = el.getBoundingClientRect();
        return { x: r.x, width: r.width };
      }),
    );
    const left = boxes.filter((r) => r.x + r.width / 2 < centre);
    const right = boxes.filter((r) => r.x + r.width / 2 > centre);
    expect(left).toHaveLength(1);
    expect(right).toHaveLength(1);
  });

  test("each axis has its own label and its own scale (explicit min / max)", async ({ page }) => {
    const b = await open(page, "dual");
    await expect(b.locator(".recharts-label", { hasText: "Sales" })).toHaveCount(1);
    await expect(b.locator(".recharts-label", { hasText: "Rate" })).toHaveCount(1);
    const ticks = await b
      .locator(".recharts-yAxis-tick-labels .recharts-cartesian-axis-tick-value")
      .allTextContents();
    // primary 0..200 (currency), secondary 0..4
    expect(ticks.some((t) => t.includes("200"))).toBe(true);
    expect(ticks.some((t) => t.trim() === "4")).toBe(true);
  });

  test("the axes follow the legend: a series that is switched off takes its axis with it", async ({
    page,
  }) => {
    const b = await open(page, "dual");
    await b.locator("[data-distill-legend-item]").nth(1).click();
    await expect(b.locator(".recharts-yAxis-tick-labels")).toHaveCount(1);
  });
});

test.describe("reference lines and annotations", () => {
  test("both reference lines are drawn with their label (the skip rules are unit tests)", async ({
    page,
  }) => {
    const b = await open(page, "marked");
    // An annotation without a series is a reference line too (a band): leave those out of the count.
    const lines = b.locator(".recharts-reference-line:not(:has([data-distill-chart-annotation]))");
    await expect(lines).toHaveCount(2);
    await expect(b.locator(".recharts-label", { hasText: "Goal" })).toHaveCount(1);
    await expect(b.locator(".recharts-label", { hasText: "Price change" })).toHaveCount(1);
  });

  test("at a wide width the annotation text is in the figure, and the list is there for screen readers only", async ({
    page,
  }) => {
    const b = await open(page, "marked");
    const marks = b.locator("[data-distill-chart-annotation]");
    await expect(marks).toHaveCount(2);
    await expect(marks.filter({ hasText: "Freight spike" })).toHaveCount(1);
    await expect(marks.filter({ hasText: "Best month" })).toHaveCount(1);
    // The figure is role="img": its SVG text never reaches a screen reader, so the same text is also a real list.
    const list = b.locator("[data-distill-chart-annotations]");
    await expect(list).toHaveCount(1);
    await expect(list.getByRole("listitem")).toHaveText(["Freight spike", "Best month"]);
    // ... and it takes no room: visually hidden (clipped to a 1 px box), not display:none.
    const box = (await list.boundingBox())!;
    expect(box.width).toBeLessThanOrEqual(1);
    expect(box.height).toBeLessThanOrEqual(1);
    await expect(list).not.toBeHidden();
  });

  test("a band annotation (no series) hangs its label from the top of the plot, not from the bottom", async ({
    page,
  }) => {
    const b = await open(page, "marked");
    const grid = (await b.locator(".recharts-cartesian-grid").first().boundingBox())!;
    const label = (await b
      .locator("[data-distill-chart-annotation]", { hasText: "Best month" })
      .locator("text")
      .first()
      .boundingBox())!;
    // just under the top edge of the plot, nowhere near the bottom (where the x-axis labels are)
    expect(label.y).toBeGreaterThanOrEqual(grid.y - 6); // the text box starts a little above its baseline
    expect(label.y + label.height).toBeLessThan(grid.y + grid.height / 4);
  });

  test("an annotation sits inside the plot area", async ({ page }) => {
    const b = await open(page, "marked");
    const plot = (await b.locator("[data-distill-chart-plot]").boundingBox())!;
    for (const m of await b.locator("[data-distill-chart-annotation]").all()) {
      const r = (await m.boundingBox())!;
      expect(r.x).toBeGreaterThanOrEqual(plot.x - 1);
      expect(r.x + r.width).toBeLessThanOrEqual(plot.x + plot.width + 1);
    }
  });

  test("a target line above every bar is drawn, and the axis grows up to it (no explicit bound)", async ({
    page,
  }) => {
    const b = await open(page, "target-above"); // sales 120..181, the line is at 250
    await expect(b.locator(".recharts-reference-line")).toHaveCount(1);
    await expect(b.locator(".recharts-label", { hasText: "Target 250" })).toHaveCount(1);
    const grid = (await b.locator(".recharts-cartesian-grid").first().boundingBox())!;
    const line = (await b.locator(".recharts-reference-line line").first().boundingBox())!;
    // inside the plot, not clipped or pushed outside of it
    expect(line.y).toBeGreaterThanOrEqual(grid.y - 1);
    expect(line.y).toBeLessThanOrEqual(grid.y + grid.height + 1);
    const ticks = await b
      .locator(".recharts-yAxis-tick-labels .recharts-cartesian-axis-tick-value")
      .allTextContents();
    const top = Math.max(...ticks.map((t) => Number(t.replace(/[^0-9.]/g, "")) || 0));
    expect(top).toBeGreaterThanOrEqual(250);
  });

  test("an annotation point beyond an explicit axis maximum is left out, silently; the one inside stays", async ({
    page,
  }) => {
    const b = await open(page, "note-beyond-max"); // axis 0..150, June is 181
    const marks = b.locator("[data-distill-chart-annotation]");
    await expect(marks).toHaveCount(1);
    await expect(marks.filter({ hasText: "Start 120" })).toHaveCount(1);
    await expect(b.getByText("Peak 181")).toHaveCount(0);
    const plot = (await b.locator("[data-distill-chart-plot]").boundingBox())!;
    const r = (await marks.first().boundingBox())!;
    expect(r.y).toBeGreaterThanOrEqual(plot.y - 1);
    expect(r.y + r.height).toBeLessThanOrEqual(plot.y + plot.height + 1);
  });
});

test.describe("the chart fills its frame (C2 min-height contract)", () => {
  // A frame in a grid row that is taller than the chart: the grid stretches the frame, the frame's content area is
  // `flex: 1; min-height: 0`, so a percentage height resolves against it. The cell that sets `--ds-block-min-height`
  // (T5) is not built yet; this sets the same thing by hand on the frame's parent.
  async function stretch(page: Page, id: string, px: number): Promise<void> {
    await page.evaluate(
      ([sel, h]) => {
        const frame = document.querySelector(sel as string) as HTMLElement;
        const cell = frame.parentElement as HTMLElement;
        cell.style.display = "grid";
        cell.style.gridTemplateRows = `${h}px`;
      },
      [block(id), px] as const,
    );
  }
  const heights = (b: Locator) =>
    b.evaluate((el) => ({
      frame: el.getBoundingClientRect().height,
      root: (el.querySelector("[data-distill-chart]") as HTMLElement).getBoundingClientRect()
        .height,
      plot: (el.querySelector("[data-distill-chart-plot]") as HTMLElement).getBoundingClientRect()
        .height,
    }));

  for (const id of ["combo", "share-donut"]) {
    test(`${id}: in flow it keeps the tier height; in a taller cell the plot takes the room`, async ({
      page,
    }) => {
      const b = await open(page, id);
      const natural = await heights(b);
      expect(natural.plot).toBeGreaterThanOrEqual(299);
      expect(natural.plot).toBeLessThan(400);
      await stretch(page, id, 700);
      await expect.poll(async () => (await heights(b)).root).toBeGreaterThanOrEqual(699);
      const grown = await heights(b);
      expect(grown.frame).toBeGreaterThanOrEqual(699);
      expect(grown.plot).toBeGreaterThan(natural.plot + 150);
    });
  }

  test("a cell that is shorter than the chart does not squeeze it below its own height", async ({
    page,
  }) => {
    const b = await open(page, "combo");
    await stretch(page, "combo", 200);
    const h = await heights(b);
    expect(h.plot).toBeGreaterThanOrEqual(299);
  });
});

test.describe("pie / donut: a hidden slice that is no row", () => {
  test("an unknown name in state.hiddenSeries is ignored and the pie is drawn whole", async ({
    page,
  }) => {
    await page.goto(
      e2eUrl("clean/m3-charts", {
        width: 1280,
        hiddenSeries: { "share-pie": ["nowhere"] },
      }),
    );
    await expect(page.locator(ROOT)).toHaveAttribute("data-distill-ready", "true", {
      timeout: 30_000,
    });
    const b = page.locator(block("share-pie"));
    await expect(b.locator("[data-distill-chart]")).toHaveAttribute(
      "data-distill-settled",
      "success",
    );
    await expect(b.locator(".recharts-pie-sector")).toHaveCount(4);
  });
});

// A bound the document gives is exact, and the other end of the axis is a round number (never Recharts' outward
// rounding past the given bound, never raw ticks like -37.3, -3.9, 29.4). The data is in the `readings` dataset.
test.describe("an axis with only one bound", () => {
  /** The value at the top and at the bottom edge of the plot, read from the tick labels' own positions. */
  async function domainEnds(b: Locator) {
    const grid = (await b.locator(".recharts-cartesian-grid").first().boundingBox())!;
    const ticks = await b
      .locator(".recharts-yAxis-tick-labels .recharts-cartesian-axis-tick-value")
      .evaluateAll((els) =>
        els.map((el) => {
          const r = el.getBoundingClientRect();
          return { text: el.textContent ?? "", y: r.y + r.height / 2 };
        }),
      );
    const values = ticks.map((t) => ({ v: Number(t.text.replace(/[^0-9.-]/g, "")), y: t.y }));
    const [a, c] = [values[0]!, values[values.length - 1]!];
    const perPx = (c.v - a.v) / (c.y - a.y);
    return {
      labels: ticks.map((t) => t.text),
      values: values.map((t) => t.v),
      top: a.v + (grid.y - a.y) * perPx,
      bottom: a.v + (grid.y + grid.height - a.y) * perPx,
    };
  }

  test("only a minimum (15, data 20..87): the axis starts exactly at 15 and ends on a round number", async ({
    page,
  }) => {
    const b = await open(page, "min-only");
    const d = await domainEnds(b);
    expect(Math.abs(d.bottom - 15)).toBeLessThan(2); // exact: not widened down to 0 by outward rounding
    expect(Math.abs(d.top - 100)).toBeLessThan(2); // a round number above 87
    expect(d.values.every((v) => v % 10 === 0 && v >= 15)).toBe(true); // 20, 40, ... 100
  });

  test("only a maximum (100, data -37.3..71.6): the axis ends exactly at 100 and starts on a round number", async ({
    page,
  }) => {
    const b = await open(page, "max-only");
    const d = await domainEnds(b);
    expect(Math.abs(d.top - 100)).toBeLessThan(2);
    expect(Math.abs(d.bottom + 50)).toBeLessThan(2); // a round number below -37.3, not the raw -37.3
    // round tick labels only: no -37.3, -3.9, 29.4 ...
    expect(d.values.every((v) => Number.isInteger(v) && v % 10 === 0)).toBe(true);
    expect(d.labels.some((t) => t.includes("."))).toBe(false);
  });
});

// A host page narrower than the fixed A4 chart width (its own margins or sidebar): styles/print/chart.css scales the
// drawing down to its box. The rule names the elements between the plot box and the SVG, so only a browser sees it.
test.describe("print in a narrow host: charts scale down to their box", () => {
  for (const sample of ["clean/m3-charts", "clean/pie-chart"]) {
    test(sample, async ({ page }) => {
      await page.goto(`${e2eUrl(sample, { width: 1280 })}&target=print`);
      await expect(page.locator(ROOT)).toHaveAttribute("data-distill-ready", "true", {
        timeout: 30_000,
      });
      await page.addStyleTag({ content: `${ROOT} { width: 420px !important; }` });
      await page.emulateMedia({ media: "print" });
      const charts = await page.locator("[data-distill-chart-plot]").evaluateAll((plots) =>
        plots.map((plot) => {
          const svg = plot.querySelector("svg.recharts-surface")!;
          const drawn = svg.getBoundingClientRect();
          const view = svg.getAttribute("viewBox")!.split(" ").map(Number);
          return {
            overflow: drawn.right - plot.closest("section")!.getBoundingClientRect().right,
            width: drawn.width,
            natural: view[2]!,
            distortion: drawn.width / drawn.height / (view[2]! / view[3]!),
          };
        }),
      );
      expect(charts.length).toBeGreaterThan(0);
      for (const chart of charts) {
        expect(chart.width, "narrower than it was drawn").toBeLessThan(chart.natural);
        expect(chart.overflow, "inside its card").toBeLessThanOrEqual(0);
        expect(Math.abs(chart.distortion - 1), "aspect ratio kept").toBeLessThan(0.02);
      }
    });
  }
});
