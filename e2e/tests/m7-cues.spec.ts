// M7 (S18): the colorblind and grayscale presets stay readable without colour (docs/design/v1/m7.md 3.1, 5, 6).
//   - on a desaturated picture, the four bar patterns differ and the four line dashes differ
//   - the pattern a mark or a legend entry points at is the one of its own tree, in every tree the chart is drawn in
//     (screen, slides, the three print paths, a repeat)
//   - axe over the three presets, light and dark (the light presets of the m7 samples are also in a11y.spec.ts)
//   - screenshots (E2E_BASELINES=1 only; the baselines are darwin-only and committed, like print.spec.ts)
import AxeBuilder from "@axe-core/playwright";
import { expect, type Page, test } from "@playwright/test";
import { openSample, PRINT_PATHS, type PrintPath } from "../fixtures/print-structure.ts";

const ROOT = "[data-distill-root]";
const READY = `${ROOT}[data-distill-ready="true"]`;
const DOC_PATH = "/e2e-fixtures/m7-cues.json";
const FIELDS = ["a", "b", "c", "d"];
const PRESETS = ["default", "colorblind", "grayscale"] as const;
const SCHEMES = ["light", "dark"] as const;

const chart = (id: string, chartType: string, props: Record<string, unknown> = {}) => ({
  id,
  type: "chart",
  dataset: "flat",
  props: { chartType, x: "k", series: FIELDS.map((field) => ({ field })), alt: id, ...props },
});

/** Four series with a constant value each: level lines and equally tall bars, so a crop of one is all pattern. */
function flatDocument(children: object[]) {
  const row = (k: string) => ({ k, a: 40, b: 30, c: 20, d: 10 });
  return {
    version: "1",
    minRenderer: "0.7.0",
    meta: { title: "M7 cues", locale: "en-US", timezone: "UTC" },
    datasets: {
      flat: {
        type: "inline",
        columns: [
          { key: "k", type: "string", label: "K" },
          ...FIELDS.map((key) => ({ key, type: "number", label: key.toUpperCase() })),
        ],
        rows: ["x", "y", "z"].map(row),
      },
    },
    root: { id: "root", type: "grid", children },
  };
}

async function open(page: Page, doc: object, params: Record<string, string>) {
  await page.route(`**${DOC_PATH}`, (route) =>
    route.fulfill({ contentType: "application/json", body: JSON.stringify(doc) }),
  );
  await page.goto(`/e2e.html?${new URLSearchParams({ docUrl: DOC_PATH, ...params })}`);
  await expect(page.locator(READY).first()).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
}

interface Clip {
  x: number;
  y: number;
  width: number;
  height: number;
}

/**
 * The crop of the desaturated page as rows of booleans: true where a pixel differs from the card under it. A mask,
 * not the shades: two series of different grays must differ by their texture or dash, which is what a black and
 * white printout keeps.
 */
async function inked(page: Page, clip: Clip): Promise<boolean[][]> {
  // no grid lines: a level line can lie on one, which would fill its gaps
  const style = "html { filter: grayscale(1) } .recharts-cartesian-grid { display: none }";
  const png = await page.screenshot({ clip, style });
  return page.evaluate(async (base64) => {
    const bytes = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
    const image = await createImageBitmap(new Blob([bytes], { type: "image/png" }));
    const canvas = new OffscreenCanvas(image.width, image.height);
    const context = canvas.getContext("2d")!;
    context.drawImage(image, 0, 0);
    const { data } = context.getImageData(0, 0, image.width, image.height);
    return Array.from({ length: image.height }, (_, y) =>
      Array.from({ length: image.width }, (__, x) => data[(y * image.width + x) * 4]! < 230),
    );
  }, png.toString("base64"));
}

/** What a crop of a bar shows. It does not depend on where in the tile the crop starts. */
function textureOf(rows: boolean[][]): string {
  const share = rows.map((r) => r.filter(Boolean).length / r.length);
  if (share.every((s) => s > 0.95)) return "solid";
  if (share.some((s) => s > 0.95)) return "grid";
  if (share.some((s) => s < 0.05)) return "dots";
  return "diagonal";
}

/** The lengths (CSS px) of the dashes along a level line: "solid", or each length once. */
function dashOf(rows: boolean[][], scale: number): string {
  const line = rows[Math.floor(rows.length / 2)]!;
  const runs: number[] = [];
  let length = 0;
  for (const on of line) {
    if (on) length++;
    else if (length > 0) {
      runs.push(length);
      length = 0;
    }
  }
  if (runs.length === 0) return length === line.length ? "solid" : "none";
  // the first run may start before the crop; the one still open at its end was never pushed
  const whole = runs.slice(1).map((r) => Math.round(r / scale));
  return [...new Set(whole)].sort((a, b) => a - b).join("+");
}

/** Every `url(#…)` fill inside a Distill root names exactly one element of the page, in that same root. */
const strayFills = (page: Page) =>
  page.evaluate(() => {
    const fills = [...document.querySelectorAll('.ds-root [fill^="url(#"]')];
    const stray = fills.flatMap((el) => {
      const id = el.getAttribute("fill")!.slice(5, -1);
      const targets = document.querySelectorAll(`[id="${CSS.escape(id)}"]`);
      return targets.length === 1 && el.closest(".ds-root")!.contains(targets[0]!) ? [] : [id];
    });
    return { count: fills.length, stray };
  });

test.describe("grayscale, desaturated", () => {
  test.use({ viewport: { width: 1280, height: 900 }, deviceScaleFactor: 2 });

  test("the four bar patterns differ", async ({ page }) => {
    await open(page, flatDocument([chart("bars", "bar")]), { palette: "grayscale" });
    const bars = page.locator('[data-distill-block="bars"] .recharts-bar');
    await expect(bars).toHaveCount(4);
    const textures: string[] = [];
    for (let i = 0; i < 4; i++) {
      const box = (await bars.nth(i).locator(".recharts-rectangle").first().boundingBox())!;
      // inside the bar's outline
      const clip = { x: box.x + 3, y: box.y + 3, width: box.width - 6, height: 24 };
      textures.push(textureOf(await inked(page, clip)));
    }
    expect(textures).toEqual(["solid", "diagonal", "dots", "grid"]);
  });

  test("the four line dashes differ", async ({ page }) => {
    await open(page, flatDocument([chart("lines", "line")]), { palette: "grayscale" });
    const lines = page.locator('[data-distill-block="lines"] path.recharts-line-curve');
    await expect(lines).toHaveCount(4);
    const dashes: string[] = [];
    for (let i = 0; i < 4; i++) {
      const box = await lines
        .nth(i)
        .evaluate((el) => el.getBoundingClientRect().toJSON() as DOMRect);
      // between the markers of the first two points
      const clip = { x: box.x + 12, y: box.y - 2, width: box.width / 2 - 24, height: 4 };
      dashes.push(dashOf(await inked(page, clip), 2));
    }
    expect(dashes).toEqual(["solid", "6", "2", "2+8"]);
  });
});

test("colorblind: the widest bubbles of every shape stay inside the chart", async ({ page }) => {
  // the fourth series (diamond) has the widest bubbles in both top corners, the third (triangle) at the left
  const rows = [
    { k: 0, a: 40, b: 50, c: 60, d: 100, s: 100 },
    { k: 50, a: 20, b: 20, c: 20, d: 20, s: 1 },
    { k: 100, a: 40, b: 50, c: 60, d: 100, s: 100 },
  ];
  const doc = flatDocument([chart("bubbles", "scatter", { size: "s" })]);
  doc.datasets.flat.columns = ["k", ...FIELDS, "s"].map((key) => ({
    key,
    type: "number",
    label: key,
  }));
  doc.datasets.flat.rows = rows as never;
  await open(page, doc, { palette: "colorblind" });
  const block = page.locator('[data-distill-block="bubbles"]');
  await expect(block.locator(".recharts-symbols")).toHaveCount(12);
  await expect
    .poll(() =>
      block.evaluate((el) => {
        const svg = el.querySelector("svg.recharts-surface")!.getBoundingClientRect();
        // the x axis line starts where the y axis is
        const axis = el.querySelector(".recharts-xAxis line")!.getBoundingClientRect();
        return [...el.querySelectorAll(".recharts-symbols")].filter((s) => {
          const r = s.getBoundingClientRect();
          return r.top < svg.top || r.right > svg.right || r.left < axis.left;
        }).length;
      }),
    )
    .toBe(0);
});

test.describe("patterns belong to their own tree", () => {
  const document_ = () =>
    flatDocument([
      chart("bars", "bar"),
      chart("areas", "area"),
      chart("pie", "pie", { series: [{ field: "a" }] }),
    ]);

  for (const [name, params] of [
    ["dashboard", {}],
    ["report", { mode: "report" }],
    ["slides", { mode: "slides" }],
    ["slides, print", { mode: "slides", target: "print" }],
  ] as [string, Record<string, string>][]) {
    test(name, async ({ page }) => {
      await open(page, document_(), { palette: "grayscale", ...params });
      await expect.poll(async () => (await strayFills(page)).count).toBeGreaterThan(0);
      expect((await strayFills(page)).stray).toEqual([]);
    });
  }

  test("page preview", async ({ page }) => {
    await open(page, document_(), { palette: "grayscale", mode: "report", pagePreview: "1" });
    const paper = page.locator("[data-distill-preview-paper]");
    await expect(paper.first()).toBeVisible();
    await expect(page.locator('.ds-root [fill^="url(#"]').first()).toBeAttached();
    expect((await strayFills(page)).stray).toEqual([]);
  });

  test("slides, presenting", async ({ page }) => {
    await open(page, document_(), { palette: "grayscale", mode: "slides" });
    await page.getByRole("button", { name: /Present|発表/ }).click();
    await expect(page.locator("[data-distill-presenting]")).toBeAttached();
    await expect.poll(async () => (await strayFills(page)).count).toBeGreaterThan(0);
    expect((await strayFills(page)).stray).toEqual([]);
  });

  test("a repeat", async ({ page }) => {
    const repeated = {
      id: "each",
      type: "repeat",
      dataset: "flat",
      props: { by: "k", template: chart("bars", "bar") },
    };
    await open(page, flatDocument([repeated]), { palette: "grayscale", mode: "report" });
    await expect(page.locator(".recharts-bar")).toHaveCount(12);
    expect((await strayFills(page)).stray).toEqual([]);
  });

  for (const path of PRINT_PATHS) {
    test(`print: ${path}`, async ({ page }) => {
      await openPrint(page, path);
      // the screen tree, when it is still there, keeps its own patterns
      expect((await strayFills(page)).stray).toEqual([]);
      const printed = page.locator('.ds-root[data-distill-target="print"]');
      const block = printed.locator('[data-distill-block="bar-grouped"]');
      await expect(block.locator('.recharts-rectangle[fill^="url(#"]').first()).toBeAttached();
      await expect(block.locator('li svg rect[fill^="url(#"]').first()).toBeAttached();
    });
  }
});

/** The grayscale sample on one print path, left in the state the printer would see it. */
async function openPrint(page: Page, path: PrintPath) {
  await openSample(page, { sample: "m7-grayscale", path });
  await page.emulateMedia({ media: "print" });
  // Ctrl+P: the print tree exists from `beforeprint`
  if (path === "ctrlp") await page.evaluate(() => window.dispatchEvent(new Event("beforeprint")));
  await expect(
    page.locator('.ds-root[data-distill-target="print"] .recharts-bar').first(),
  ).toBeAttached();
}

test.describe("axe", () => {
  for (const preset of PRESETS)
    for (const scheme of SCHEMES)
      test(`${preset}, ${scheme}`, async ({ page }) => {
        const sample = `clean/m7-${preset === "default" ? "colorblind" : preset}`;
        const params = { sample, palette: preset, colorScheme: scheme, width: "1280" };
        await page.goto(`/e2e.html?${new URLSearchParams(params)}`);
        await expect(page.locator(ROOT)).toHaveAttribute("data-distill-ready", "true");
        const result = await new AxeBuilder({ page })
          .include(ROOT)
          .withTags(["wcag2a", "wcag2aa", "wcag21aa"])
          .analyze();
        expect(result.violations.map((v) => `${v.id}: ${v.nodes[0]?.target.join(" ")}`)).toEqual(
          [],
        );
      });
});

// Gated by E2E_BASELINES=1 like print.spec.ts; the baselines are darwin-only and committed.
test.describe("screenshots", () => {
  test.skip(!process.env.E2E_BASELINES, "screenshots run only with E2E_BASELINES=1");
  test.use({ viewport: { width: 1280, height: 900 } });
  const all = () =>
    flatDocument([
      chart("lines", "line"),
      chart("bars", "bar"),
      chart("areas", "area", { stacked: true }),
      chart("pie", "pie", { series: [{ field: "a" }] }),
    ]);

  for (const preset of PRESETS)
    for (const scheme of SCHEMES)
      test(`${preset}, ${scheme}`, async ({ page }) => {
        await open(page, all(), { palette: preset, colorScheme: scheme });
        await expect(page.locator(ROOT)).toHaveScreenshot(`${preset}-${scheme}.png`);
      });

  test("grayscale, areas not stacked, the smallest first", async ({ page }) => {
    const doc = flatDocument([chart("areas", "area")]);
    doc.datasets.flat.rows = ["u", "v", "w", "x", "y", "z"].map((k, i) => {
      const wave = i % 2 === 0 ? 0 : 4;
      return { k, a: 10 + wave, b: 20 + wave, c: 30 + wave, d: 40 + wave };
    });
    await open(page, doc, { palette: "grayscale" });
    await expect(page.locator(ROOT)).toHaveScreenshot("grayscale-areas.png");
  });

  for (const path of PRINT_PATHS)
    test(`grayscale, print: ${path}`, async ({ page }) => {
      await openPrint(page, path);
      const block = page.locator(
        '.ds-root[data-distill-target="print"] [data-distill-block="bar-grouped"]',
      );
      await expect(block).toHaveScreenshot(`print-${path}.png`);
    });
});
