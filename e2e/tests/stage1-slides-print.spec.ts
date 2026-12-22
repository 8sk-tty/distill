// Printed slides use the 12-column grid (m4.md 3.1) on the fixed 1280 px stage (3.6), and a printed
// chart has a fixed pixel size: every chart must be no wider than the cell it is in.
import { expect, test } from "@playwright/test";
import { e2eUrl } from "../fixtures/samples.ts";

const DOC_PATH = "/e2e-fixtures/slides-narrow-charts.json";

const chart = (id: string, colSpan: number) => ({
  id,
  type: "chart",
  title: id,
  dataset: "d",
  layout: { colSpan },
  props: { chartType: "bar", x: "k", series: [{ field: "v", label: "v" }] },
});

const DOC = {
  version: "1",
  meta: { title: "narrow charts" },
  datasets: {
    d: {
      type: "inline",
      columns: [
        { key: "k", type: "string" },
        { key: "v", type: "number" },
      ],
      rows: [
        { k: "a", v: 1 },
        { k: "b", v: 2 },
      ],
    },
  },
  root: {
    id: "root",
    type: "grid",
    children: [
      chart("q1", 3),
      chart("q2", 3),
      chart("q3", 3),
      chart("q4", 3),
      {
        id: "row",
        type: "stack",
        props: { direction: "horizontal", gap: "lg" },
        children: [chart("s1", 12), chart("s2", 12), chart("s3", 12)],
      },
      { id: "cell", type: "grid", layout: { colSpan: 6 }, children: [chart("nested", 12)] },
      {
        id: "seven",
        type: "stack",
        props: { direction: "horizontal" },
        children: [1, 2, 3, 4, 5, 6, 7].map((i) => chart(`w${i}`, 12)),
      },
      {
        id: "quarter",
        type: "grid",
        layout: { colSpan: 3 },
        children: [chart("h1", 6), chart("h2", 6)],
      },
    ],
  },
};

/** The slide stage, which is also the printed page (m4.md 3.6). */
const SLIDE_WIDTH = 1280;

test("charts on a printed slide stay inside their cells", async ({ page }) => {
  await page.route(`**${DOC_PATH}`, (route) => route.fulfill({ json: DOC }));
  const url = e2eUrl("clean/pie-chart", { mode: "slides", target: "print", width: SLIDE_WIDTH });
  await page.goto(`${url}&docUrl=${encodeURIComponent(DOC_PATH)}`);
  const root = page.locator("[data-distill-root]");
  await expect(root).toHaveAttribute("data-distill-ready", "true");
  expect((await root.boundingBox())!.width).toBe(SLIDE_WIDTH);
  const charts = root.locator("svg.recharts-surface");
  await expect(charts).toHaveCount(17);
  const boxes = await charts.evaluateAll((all) =>
    all.map((svg) => {
      const frame = svg.closest("[data-distill-block]") as HTMLElement;
      const cell = frame.parentElement as HTMLElement;
      const slide = svg.closest("[data-distill-slide]") as HTMLElement;
      const box = svg.getBoundingClientRect();
      return {
        left: box.left,
        right: box.right,
        top: box.top,
        bottom: box.bottom,
        pastCell: box.right - cell.getBoundingClientRect().right,
        // the card's padding and border take 34 px of the cell
        filled: box.width / (frame.getBoundingClientRect().width - 34),
        pastSlide: box.right - slide.getBoundingClientRect().right,
      };
    }),
  );
  expect(Math.max(...boxes.map((b) => Math.round(b.pastCell)))).toBeLessThanOrEqual(0);
  expect(Math.max(...boxes.map((b) => Math.round(b.pastSlide)))).toBeLessThanOrEqual(0);
  const overlapping = boxes.flatMap((a, i) =>
    boxes
      .slice(i + 1)
      .filter(
        (b) =>
          a.left < b.right - 0.5 &&
          b.left < a.right - 0.5 &&
          a.top < b.bottom - 0.5 &&
          b.top < a.bottom - 0.5,
      ),
  );
  expect(overlapping).toEqual([]);
  // every chart has the width of its card: not rounded down to a whole span, not the A4 paper width
  expect(Math.min(...boxes.map((b) => b.filled))).toBeGreaterThan(0.95);
  expect(Math.max(...boxes.map((b) => b.filled))).toBeLessThan(1.01);
});
