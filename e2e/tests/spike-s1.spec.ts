// M3 spike S1 (design m3.md 5, 7-2a): does plain Recharts mirror under `dir="rtl"`? Probe page: apps/playground/spike-s1.html
// (src/e2e/spike-s1.tsx), plain Recharts outside blocks/chart, seven kinds, each drawn three times:
//   plain       as written for LTR, only the surrounding box has dir="rtl"
//   mirrored    with the by-hand mirroring Recharts offers (XAxis reversed, YAxis orientation right)
//   ltr-inside  the design's fallback (7-2a): the chart's own box is dir="ltr" inside the rtl figure
// For each, the page is measured (axis order, axis side, overlaps, overflow, tooltip); the numbers are attached to the
// report as JSON and printed, and the assertions pin the verdict.
//
// VERDICT (S1 failed, Chromium, Recharts 3.11): Recharts does not mirror by itself (first category at the left, primary
// axis at the left), and SVG's text-anchor start / end follow the text direction, so under dir="rtl" the y labels run
// into the plot area, in the by-hand mirrored variant too (which also pushes the last x label out of the figure for line
// and area). Only a chart drawn in a dir="ltr" box is clean. So the design's fallback applies: the chart's interior stays
// LTR (the figure element gets dir="ltr"); the legend, title and notes of the block stay RTL (m3.md 7-2a). If a later
// Recharts fixes this, the "plain" / "mirrored" assertions below fail and say so: re-run S1 then.
//
// NOT part of the normal run: it is skipped unless E2E_SPIKES=1. The probe page loads Recharts through Vite's
// dependency pre-bundle, whose URL changes when the optimizer is cold, which can break a CI shard. The spec and the
// page stay in the repo for re-running when Recharts is upgraded:
//   E2E_SPIKES=1 pnpm --filter distill-e2e exec playwright test --project=chromium spike-s1
import { expect, type Page, test } from "@playwright/test";

test.skip(
  !process.env.E2E_SPIKES,
  "spike, not part of the normal run: set E2E_SPIKES=1 to re-run the S1 probe (it depends on Vite's pre-bundle URL)",
);

const KINDS = ["bar", "line", "area", "pie", "donut", "combo", "dual"] as const;
const VARIANTS = ["plain", "mirrored", "ltr-inside"] as const;
type Kind = (typeof KINDS)[number];
type Variant = (typeof VARIANTS)[number];

interface Rect {
  left: number;
  right: number;
  top: number;
  bottom: number;
}
interface Metrics {
  kind: Kind;
  variant: Variant;
  dir: string;
  /** Category ticks of the x axis exist and the first category is at the right of the last (mirrored x axis). */
  xFromRight: boolean | null;
  /** The y axis labels are at the right of the plot area (primary axis on the right). */
  yAxisOnRight: boolean | null;
  /** Two x tick labels (or a y label and the plot's bars/lines) overlap. */
  overlaps: string[];
  /** Pieces of the figure outside the figure box. */
  overflow: string[];
  /** The tooltip box after a hover in the middle of the chart is inside the figure (null: no tooltip appeared). */
  tooltipInside: boolean | null;
  /** First pie sector is drawn from the 12 o'clock position clockwise (the angle of its first point). */
  sectors: number;
}

async function open(page: Page, kind: Kind, variant: Variant): Promise<void> {
  await page.goto(`/spike-s1.html?kind=${kind}&variant=${variant}&dir=rtl`);
  await expect(page.getByTestId("figure").locator("svg.recharts-surface").first()).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
}

async function measure(page: Page, kind: Kind, variant: Variant): Promise<Metrics> {
  const figure = page.getByTestId("figure");
  // hover in the middle of the plot so the tooltip shows
  const box = (await figure.boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2 - 20);
  await page.mouse.move(box.x + box.width / 2 + 4, box.y + box.height / 2 - 20);
  await page.waitForTimeout(150);
  return figure.evaluate(
    (fig, meta): Metrics => {
      const rect = (el: Element): Rect => {
        const r = el.getBoundingClientRect();
        return { left: r.left, right: r.right, top: r.top, bottom: r.bottom };
      };
      const hit = (a: Rect, b: Rect) =>
        a.left < b.right - 0.5 &&
        b.left < a.right - 0.5 &&
        a.top < b.bottom - 0.5 &&
        b.top < a.bottom - 0.5;
      const f = rect(fig);
      // Recharts 3 draws the labels of an axis in their own group, next to the axis group (not inside it)
      const labels = (group: Element) =>
        [...group.querySelectorAll(".recharts-cartesian-axis-tick-value")].map((el) => ({
          text: el.textContent ?? "",
          r: rect(el),
        }));
      const xs = [...fig.querySelectorAll(".recharts-xAxis-tick-labels")].flatMap(labels);
      // the first y axis group is the primary one (the dual-axis probe lists "primary" first)
      const yGroups = [...fig.querySelectorAll(".recharts-yAxis-tick-labels")].map(labels);
      const ys = yGroups.flat();
      const grid = fig.querySelector(".recharts-cartesian-grid-horizontal line");
      const plot = grid ? rect(grid) : null;

      let xFromRight: boolean | null = null;
      if (xs.length > 1) xFromRight = xs[0]!.r.left > xs[xs.length - 1]!.r.left;

      let yAxisOnRight: boolean | null = null;
      const primary = yGroups[0];
      if (primary && primary.length > 0 && plot) {
        const mid = (plot.left + plot.right) / 2;
        const yMid =
          primary.reduce((sum, t) => sum + (t.r.left + t.r.right) / 2, 0) / primary.length;
        yAxisOnRight = yMid > mid;
      }

      const overlaps: string[] = [];
      for (let i = 0; i < xs.length; i++)
        for (let j = i + 1; j < xs.length; j++)
          if (hit(xs[i]!.r, xs[j]!.r)) overlaps.push(`x tick ${xs[i]!.text} / ${xs[j]!.text}`);
      if (plot)
        for (const y of ys)
          if (y.r.left < plot.right - 0.5 && y.r.right > plot.left + 0.5)
            overlaps.push(`y tick ${y.text} sits inside the plot`);
      const legend = fig.querySelector(".recharts-legend-wrapper");
      if (legend)
        for (const x of xs) if (hit(rect(legend), x.r)) overlaps.push(`legend / x tick ${x.text}`);

      const overflow: string[] = [];
      const inside = (r: Rect) =>
        r.left >= f.left - 0.5 &&
        r.right <= f.right + 0.5 &&
        r.top >= f.top - 0.5 &&
        r.bottom <= f.bottom + 0.5;
      for (const el of fig.querySelectorAll("svg text, .recharts-legend-wrapper"))
        if (!inside(rect(el)))
          overflow.push(`${el.tagName} ${(el.textContent ?? "").slice(0, 12)}`);

      const tip = fig.querySelector(".recharts-tooltip-wrapper");
      let tooltipInside: boolean | null = null;
      if (tip && getComputedStyle(tip).visibility !== "hidden") tooltipInside = inside(rect(tip));

      return {
        kind: meta.kind,
        variant: meta.variant,
        dir: getComputedStyle(fig).direction,
        xFromRight,
        yAxisOnRight,
        overlaps,
        overflow,
        tooltipInside,
        sectors: fig.querySelectorAll(".recharts-pie-sector").length,
      };
    },
    { kind, variant },
  );
}

for (const kind of KINDS) {
  for (const variant of VARIANTS) {
    test(`S1 probe: ${kind} (${variant}) under dir=rtl is measured`, async ({ page }, info) => {
      await open(page, kind, variant);
      const m = await measure(page, kind, variant);
      await info.attach(`s1-${kind}-${variant}.json`, {
        body: JSON.stringify(m, null, 2),
        contentType: "application/json",
      });
      console.log(`S1 ${JSON.stringify(m)}`);
      expect(m.dir).toBe("rtl");
      expect(m.sectors > 0 || m.xFromRight !== null, "the chart drew something").toBe(true);

      const cartesian = !["pie", "donut"].includes(kind);
      if (!cartesian) {
        // no axes: nothing to mirror or to collide with
        expect(m.overlaps).toEqual([]);
        expect(m.overflow).toEqual([]);
        expect(m.sectors).toBe(6);
        return;
      }
      if (variant === "plain") {
        expect(m.xFromRight, "Recharts does not put the first category on the right").toBe(false);
        expect(m.yAxisOnRight, "nor the primary axis").toBe(false);
        expect(
          m.overlaps.some((o) => o.startsWith("y tick")),
          "y labels run into the plot",
        ).toBe(true);
      } else if (variant === "mirrored") {
        expect(m.xFromRight).toBe(true);
        expect(m.yAxisOnRight).toBe(true);
        expect(
          m.overlaps.some((o) => o.startsWith("y tick")),
          "the labels still run into the plot (text-anchor follows the direction)",
        ).toBe(true);
      } else {
        // the fallback: the interior is LTR and clean
        expect(m.xFromRight).toBe(false);
        expect(m.overlaps).toEqual([]);
        expect(m.overflow).toEqual([]);
        expect(m.tooltipInside).toBe(true);
      }
    });
  }
}
