// M7 (S19): data labels, legend placement and grid lines (docs/design/v1/m7.md 3.2, 6), on the m7-decorations sample.
//   - which charts write labels, and that every label stays inside its plot: light and dark, wide and narrow
//   - `legend`: its place, and `"none"` leaves no legend button and names the series in the accessible name
//   - the grid lines each chart draws
//   - the same on the three print paths
//   - on slides the card keeps its planned height whatever the legend's place
import { expect, type Page, test } from "@playwright/test";
import { openSample, PRINT_PATHS } from "../fixtures/print-structure.ts";

const SAMPLE = "m7-decorations";
const READY = '[data-distill-root][data-distill-ready="true"]';
const LABEL = "[data-distill-data-label]";

/** The labels each chart of the sample writes. A stacked segment under 14px writes none, so those are "some". */
const LABELS: Record<string, number | "some"> = {
  line: 28, // 36 marks: see `combo`
  "bar-grouped": 36,
  "bar-stacked": "some",
  area: "some",
  combo: 14, // 18 marks; a label meeting an earlier series' one is left out
  pie: 6,
  donut: 6,
  scatter: 14,
  "scatter-horizontal": 14,
  waterfall: 0, // writes its values itself
  funnel: 0,
  heatmap: 0,
};
/** Horizontal and vertical grid lines: whether there are any. */
const GRID: Record<string, [boolean, boolean]> = {
  line: [true, false],
  "bar-grouped": [true, true],
  "bar-stacked": [false, false],
  area: [true, true],
  combo: [true, false],
  scatter: [true, true],
  "scatter-horizontal": [true, false],
  waterfall: [true, true],
};

/** On paper a chart is 700px wide: six bars a month are narrower than 14px there and write nothing. */
const PRINT_LABELS = { ...LABELS, "bar-grouped": 0 };

interface ChartFacts {
  labels: number;
  /** Labels whose box leaves the plot's svg by more than half a pixel. */
  outside: string[];
  horizontal: boolean;
  vertical: boolean;
  legend: "top" | "bottom" | "none";
}

/** Read from the DOM of every chart block under `root`, so a print copy is read the same way as the screen. */
const factsOf = (page: Page, root = "body") =>
  page.evaluate(
    ({ root, ids }) => {
      const facts: Record<string, ChartFacts> = {};
      const scope = document.querySelector(root)!;
      for (const id of ids) {
        const frame = scope.querySelector(`[data-distill-block="${id}"]`)!;
        const svg = frame.querySelector("svg.recharts-surface");
        const bounds = svg?.getBoundingClientRect();
        const labels = [...frame.querySelectorAll("[data-distill-data-label]")];
        const plot = frame.querySelector("[data-distill-chart-plot]")!;
        const legend = frame.querySelector(
          "[data-distill-legend-item], [data-distill-legend-entry]",
        );
        facts[id] = {
          labels: labels.length,
          outside: labels.flatMap((label) => {
            const b = label.getBoundingClientRect();
            const inside =
              bounds !== undefined &&
              b.left >= bounds.left - 0.5 &&
              b.right <= bounds.right + 0.5 &&
              b.top >= bounds.top - 0.5 &&
              b.bottom <= bounds.bottom + 0.5;
            return inside ? [] : [label.textContent ?? ""];
          }),
          horizontal: frame.querySelector(".recharts-cartesian-grid-horizontal line") !== null,
          vertical: frame.querySelector(".recharts-cartesian-grid-vertical line") !== null,
          legend:
            legend === null
              ? "none"
              : legend.compareDocumentPosition(plot) & Node.DOCUMENT_POSITION_FOLLOWING
                ? "top"
                : "bottom",
        };
      }
      return facts;
    },
    { root, ids: Object.keys(LABELS) },
  );

function expectDecorations(facts: Record<string, ChartFacts>, expected = LABELS) {
  for (const [id, count] of Object.entries(expected)) {
    if (count === "some") expect(facts[id]!.labels, id).toBeGreaterThan(0);
    else expect(facts[id]!.labels, id).toBe(count);
    expect(facts[id]!.outside, id).toEqual([]);
  }
  for (const [id, [horizontal, vertical]] of Object.entries(GRID)) {
    expect([facts[id]!.horizontal, facts[id]!.vertical], id).toEqual([horizontal, vertical]);
  }
  expect(facts["bar-grouped"]!.legend).toBe("top");
  expect(facts["bar-stacked"]!.legend).toBe("bottom");
  expect(facts["pie"]!.legend).toBe("top");
  expect(facts["area"]!.legend).toBe("none");
  expect(facts["donut"]!.legend).toBe("none");
}

async function open(page: Page, params: Record<string, string> = {}) {
  await page.goto(`/e2e.html?${new URLSearchParams({ sample: `clean/${SAMPLE}`, ...params })}`);
  await expect(page.locator(READY).first()).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
}

/** Labels come once the marks have stopped animating. */
const labelled = async (page: Page) => {
  await expect(page.locator(`[data-distill-block="line"] ${LABEL}`).first()).toBeAttached();
  await expect(page.locator(`[data-distill-block="scatter"] ${LABEL}`)).toHaveCount(14);
};

test.describe("wide", () => {
  test.use({ viewport: { width: 1280, height: 900 } });

  for (const colorScheme of ["light", "dark"]) {
    test(`labels stay inside their plot, ${colorScheme}`, async ({ page }) => {
      await open(page, { colorScheme });
      await labelled(page);
      await expect.poll(async () => (await factsOf(page))["combo"]!.labels).toBe(14);
      expectDecorations(await factsOf(page));
    });
  }

  test("legend none: no legend button, the accessible name ends with the series", async ({
    page,
  }) => {
    await open(page);
    const area = page.locator('[data-distill-block="area"]');
    await expect(area.locator("button[aria-pressed]")).toHaveCount(0);
    await expect(area.locator('[role="img"], [role="group"]').first()).toHaveAttribute(
      "aria-label",
      /^Stacked area of monthly sales of six regions\. \(.+\)$/,
    );
  });
});

test.describe("narrow", () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test("more than 12 bars or points write nothing", async ({ page }) => {
    await open(page);
    await expect(page.locator(`[data-distill-block="pie"] ${LABEL}`).first()).toBeAttached();
    for (const id of ["line", "bar-grouped", "combo", "scatter"]) {
      await expect(page.locator(`[data-distill-block="${id}"] svg.recharts-surface`)).toBeVisible();
      await expect(page.locator(`[data-distill-block="${id}"] ${LABEL}`)).toHaveCount(0);
    }
    const facts = await factsOf(page);
    for (const id of Object.keys(LABELS)) expect(facts[id]!.outside, id).toEqual([]);
  });
});

test.describe("print", () => {
  for (const path of PRINT_PATHS) {
    test(`labels, legend and grid on the ${path} path`, async ({ page }) => {
      await openSample(page, { sample: SAMPLE, path });
      await page.emulateMedia({ media: "print" });
      // Ctrl+P draws the print tree only during `beforeprint`, which `page.pdf()` would fire: fire it and read there
      if (path === "ctrlp")
        await page.evaluate(() => window.dispatchEvent(new Event("beforeprint")));
      const root =
        '.ds-root[data-distill-target="print"], [data-distill-root][data-distill-target="print"]';
      await expect(page.locator(root).first()).toBeAttached();
      await expect.poll(async () => (await factsOf(page, root))["scatter"]!.labels).toBe(14);
      expectDecorations(await factsOf(page, root), PRINT_LABELS);
    });
  }
});

test("slides: a chart card keeps its planned height whatever the legend's place", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await open(page, { mode: "slides" });
  const deck = page.locator("[data-distill-slides]");
  await expect(deck).toBeVisible();
  const count = Number(await deck.getAttribute("data-distill-slides"));
  const seen: string[] = [];
  for (let slide = 0; slide < count; slide++) {
    // the deck takes the keys once it has the focus
    if (slide > 0) await page.keyboard.press("ArrowRight");
    else await deck.locator('[tabindex="-1"]').first().focus();
    const shown = page.locator(`[data-distill-slide="${slide}"]`);
    await expect(shown).toBeVisible();
    await expect(page.locator(READY).first()).toBeVisible();
    // the planned heights hold: nothing on the slide runs over
    await expect(page.locator("[data-distill-slide-overflow]")).toHaveCount(0);
    seen.push(
      ...(await shown
        .locator("[data-distill-block]")
        .evaluateAll((blocks) => blocks.map((b) => b.getAttribute("data-distill-block")!))),
    );
  }
  // every chart was on one of the slides
  expect(seen).toEqual(expect.arrayContaining(Object.keys(LABELS)));
});
