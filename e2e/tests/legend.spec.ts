// M3 T3a: the chart legend as a toggle (clean/pie-chart: one pie, one slice per month). Clicking, Enter and Space
// switch a slice off and on (`aria-pressed`, the number of drawn sectors), switching everything off replaces the figure
// by a message and keeps the legend, and the print legend carries the state as plain text with 「（非表示）」.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { SAMPLES_DIR, e2eUrl } from "../fixtures/samples.ts";

const SAMPLE = "clean/pie-chart";
const BLOCK = '[data-distill-block="pie"]';
const BUTTONS = `${BLOCK} [data-distill-legend-item]`;
const SECTORS = `${BLOCK} .recharts-pie-sector`;
const SLICES = 12; // rows of the sample's dataset

test.use({ viewport: { width: 1280, height: 900 } });

async function open(page: Page, options: Parameters<typeof e2eUrl>[1] = {}) {
  await page.goto(e2eUrl(SAMPLE, { width: 1280, ...options }));
  await expect(page.locator("[data-distill-root]")).toHaveAttribute("data-distill-ready", "true", {
    timeout: 30_000,
  });
}

const chart = (page: Page) => page.locator(`${BLOCK} [data-distill-chart]`);

test("the legend lists one pressed toggle per slice and every slice is drawn", async ({ page }) => {
  await open(page);
  await expect(chart(page)).toHaveAttribute("data-distill-settled", "success");
  await expect(page.locator(BUTTONS)).toHaveCount(SLICES);
  for (const b of await page.locator(BUTTONS).all())
    await expect(b).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator(SECTORS)).toHaveCount(SLICES);
  // series colours come from the theme variables, never from a literal
  const fills = await page
    .locator(`${SECTORS} path`)
    .evaluateAll((els) => els.map((el) => el.getAttribute("fill") ?? ""));
  expect(fills).toHaveLength(SLICES);
  expect(fills.every((f) => /^var\(--ds-series-\d+\)$/.test(f))).toBe(true);
  // ... and the variables resolve: a sector is neither unpainted nor the black of an undefined variable
  const computed = await page
    .locator(`${SECTORS} path`)
    .evaluateAll((els) => els.map((el) => getComputedStyle(el).fill));
  for (const c of computed) expect(["none", "rgb(0, 0, 0)", ""]).not.toContain(c);
  // 12 slices over the default palette of 8 colours: the 9th slice repeats the 1st
  expect(new Set(computed).size).toBe(8);
});

test("a click switches a slice off and on: aria-pressed and the drawn sectors follow, the block stays settled", async ({
  page,
}) => {
  await open(page);
  const first = page.locator(BUTTONS).first();
  await first.click();
  await expect(first).toHaveAttribute("aria-pressed", "false");
  await expect(page.locator(SECTORS)).toHaveCount(SLICES - 1);
  await expect(chart(page)).toHaveAttribute("data-distill-settled", "success");
  await first.click();
  await expect(first).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator(SECTORS)).toHaveCount(SLICES);
  await expect(chart(page)).toHaveAttribute("data-distill-settled", "success");
});

test("Enter and Space toggle the focused entry", async ({ page }) => {
  await open(page);
  const second = page.locator(BUTTONS).nth(1);
  await second.focus();
  await page.keyboard.press("Enter");
  await expect(second).toHaveAttribute("aria-pressed", "false");
  await expect(second).toBeFocused();
  await page.keyboard.press("Space");
  await expect(second).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator(SECTORS)).toHaveCount(SLICES);
});

test("switching every slice off shows the message instead of the figure; the legend stays and the block settles", async ({
  page,
}) => {
  await open(page);
  for (const b of await page.locator(BUTTONS).all()) await b.click();
  await expect(page.locator(`${BLOCK} [role="img"]`)).toHaveCount(0);
  await expect(page.locator(SECTORS)).toHaveCount(0);
  await expect(page.locator(BLOCK)).toContainText("表示する系列がありません");
  await expect(page.locator(BUTTONS)).toHaveCount(SLICES);
  await expect(chart(page)).toHaveAttribute("data-distill-settled", "success");
  // one more click brings the figure back
  await page.locator(BUTTONS).first().click();
  await expect(page.locator(SECTORS)).toHaveCount(1);
});

test("print: the state carries over, the hidden entry is marked （非表示） and there are no buttons", async ({
  page,
}) => {
  await open(page, {
    mode: "report",
    target: "print",
    hiddenSeries: { pie: ["2025-12-01"] },
  });
  await expect(chart(page)).toHaveAttribute("data-distill-settled", "success");
  await expect(page.locator(BUTTONS)).toHaveCount(0);
  const marks = page.locator(`${BLOCK} [data-distill-legend-hidden]`);
  await expect(marks).toHaveCount(1);
  await expect(marks).toHaveText("（非表示）");
  await expect(page.locator(SECTORS)).toHaveCount(SLICES - 1);
});

test("under an rtl root the figure stays left-to-right while the legend follows the root (Recharts does not mirror)", async ({
  page,
}) => {
  await open(page);
  await expect(chart(page)).toHaveAttribute("data-distill-settled", "success");
  await page.locator("[data-distill-root]").evaluate((el) => el.setAttribute("dir", "rtl"));
  const directionOf = (selector: string) =>
    page
      .locator(`${BLOCK} ${selector}`)
      .first()
      .evaluate((el) => getComputedStyle(el).direction);
  expect(await directionOf("[data-distill-chart-plot]")).toBe("ltr");
  expect(await directionOf("[data-distill-chart-legend]")).toBe("rtl");
  await expect(page.locator(`${BLOCK} [data-distill-chart-plot]`)).toHaveAttribute("dir", "ltr");
});

test("axe: the legend and the figure have no violations", async ({ page }) => {
  await open(page);
  await expect(chart(page)).toHaveAttribute("data-distill-settled", "success");
  await page.locator(BUTTONS).first().click(); // a pressed and an unpressed toggle in the same pass
  const results = await new AxeBuilder({ page })
    .include(BLOCK)
    .withTags(["wcag2a", "wcag2aa", "wcag21aa"])
    .analyze();
  expect(
    results.violations.map((v) => ({ rule: v.id, nodes: v.nodes.map((n) => n.target.join(" ")) })),
  ).toEqual([]);
  expect(results.passes.length).toBeGreaterThan(0);
});

// m3.md 3.10: rows that cannot be slices (null, 0, negative, not a number) are left out and reported once as
// `chart_value_skipped`. The sample is served with three such rows (docUrl, like fixtures `unsupportedChartUrl`).
test("rows left out of a pie are reported once as chart_value_skipped, and the other slices are still drawn", async ({
  page,
}) => {
  const path = "/e2e-doc/pie-skipped-rows.json";
  const doc = JSON.parse(readFileSync(join(SAMPLES_DIR, "clean/pie-chart.json"), "utf8")) as {
    datasets: { m: { rows: { sales: number | null }[] } };
  };
  const rows = doc.datasets.m.rows;
  rows[0]!.sales = null;
  rows[1]!.sales = 0;
  rows[2]!.sales = -5;
  await page.route(`**${path}`, (route) => route.fulfill({ json: doc }));
  await page.goto(`${e2eUrl(SAMPLE, { width: 1280 })}&docUrl=${encodeURIComponent(path)}`);
  await expect(chart(page)).toHaveAttribute("data-distill-settled", "success", { timeout: 30_000 });
  await expect(page.locator(SECTORS)).toHaveCount(SLICES - 3);
  type Probe = {
    events: {
      kind: string;
      diagnostics?: { code: string; blockId?: string; path?: (string | number)[] }[];
    }[];
  };
  const skipped = () =>
    page.evaluate(() =>
      (window as unknown as { __distill: Probe }).__distill.events
        .flatMap((e) => (e.kind === "diagnostics" ? (e.diagnostics ?? []) : []))
        .filter((d) => d.code === "chart_value_skipped"),
    );
  await expect.poll(async () => (await skipped()).length).toBe(1);
  expect((await skipped())[0]?.blockId).toBe("pie");
  // the path is the parser's node path (the pie is root.children[0]), the shape a host maps back to the JSON with
  expect((await skipped())[0]?.path).toEqual([
    "root",
    "children",
    0,
    "props",
    "series",
    0,
    "field",
  ]);
  // switching a slice off and on does not report again (same code + path)
  await page.locator(BUTTONS).nth(5).click();
  await page.locator(BUTTONS).nth(5).click();
  expect((await skipped()).length).toBe(1);
});
