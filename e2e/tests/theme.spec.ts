// M3 T1 colour: light / dark, the host's own dark class, `auto` following the OS, print always light, the palette
// (document palette beats the dark scheme and print keeps it), and axe in dark (design m3.md 3.1, 6).
// Colours are measured, not read from class names: the probe turns any CSS colour into sRGB through a canvas.
import AxeBuilder from "@axe-core/playwright";
import { expect, type Page, test } from "@playwright/test";
import { e2eUrl, type PageOptions } from "../fixtures/samples.ts";

const ROOT = "[data-distill-root]";
const SAMPLE = "clean/kpi-dashboard";

test.use({ viewport: { width: 1280, height: 900 } });

type Props = PageOptions & { colorScheme?: string; palette?: string };

async function open(page: Page, sample: string, options: Props = {}) {
  // colorScheme / palette are url-props.ts parameters that PageOptions (fixtures) does not list
  const { colorScheme, palette, ...rest } = options;
  const extra = new URLSearchParams();
  if (colorScheme) extra.set("colorScheme", colorScheme);
  if (palette) extra.set("palette", palette);
  await page.goto(`${e2eUrl(sample, { width: 1280, ...rest })}&${extra}`);
  await expect(page.locator(ROOT)).toHaveAttribute("data-distill-ready", "true");
}

type Rgb = [number, number, number];
/** A CSS colour as sRGB 0-255 (any syntax the browser accepts, oklch included). */
async function toRgb(page: Page, css: string): Promise<Rgb> {
  return page.evaluate((value) => {
    const c = document.createElement("canvas");
    c.width = c.height = 1;
    const ctx = c.getContext("2d", { willReadFrequently: true })!;
    ctx.fillStyle = "#000";
    ctx.fillStyle = value;
    ctx.fillRect(0, 0, 1, 1);
    const d = ctx.getImageData(0, 0, 1, 1).data;
    return [d[0]!, d[1]!, d[2]!] as [number, number, number];
  }, css);
}
const luma = ([r, g, b]: Rgb) => (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;

/** Background colour of the root as sRGB. */
async function rootBackground(page: Page): Promise<Rgb> {
  const css = await page.locator(ROOT).evaluate((el) => getComputedStyle(el).backgroundColor);
  return toRgb(page, css);
}
/** The computed `--ds-series-N` of the root as sRGB. */
async function series(page: Page, n: number): Promise<Rgb> {
  const css = await page
    .locator(ROOT)
    .evaluate((el, name) => getComputedStyle(el).getPropertyValue(name).trim(), `--ds-series-${n}`);
  expect(css, `--ds-series-${n} is set`).not.toBe("");
  return toRgb(page, css);
}

test.describe("light and dark", { tag: "@cross-browser" }, () => {
  test("colorScheme light / dark: the root says so and its colours follow", async ({ page }) => {
    await open(page, SAMPLE, { colorScheme: "light" });
    await expect(page.locator(ROOT)).toHaveAttribute("data-ds-scheme", "light");
    const lightBg = await rootBackground(page);
    const lightSeries = await series(page, 1);
    expect(luma(lightBg)).toBeGreaterThan(0.9);

    await open(page, SAMPLE, { colorScheme: "dark" });
    await expect(page.locator(ROOT)).toHaveAttribute("data-ds-scheme", "dark");
    const darkBg = await rootBackground(page);
    const darkSeries = await series(page, 1);
    expect(luma(darkBg)).toBeLessThan(0.25);
    // the default preset is lighter on a dark page (design 3.1: 3:1 against the page in both schemes)
    expect(luma(darkSeries)).toBeGreaterThan(luma(lightSeries));
  });

  test("auto follows the OS and flips live when it changes", async ({ page }) => {
    await page.emulateMedia({ colorScheme: "dark" });
    await open(page, SAMPLE, { colorScheme: "auto" });
    await expect(page.locator(ROOT)).toHaveAttribute("data-ds-scheme", "dark");
    expect(luma(await rootBackground(page))).toBeLessThan(0.25);

    await page.emulateMedia({ colorScheme: "light" });
    await expect(page.locator(ROOT)).toHaveAttribute("data-ds-scheme", "light");
    expect(luma(await rootBackground(page))).toBeGreaterThan(0.9);

    await page.emulateMedia({ colorScheme: "dark" });
    await expect(page.locator(ROOT)).toHaveAttribute("data-ds-scheme", "dark");
  });
});

test("palette=default: the preset, which changes with the scheme", async ({ page }) => {
  await open(page, SAMPLE, { palette: "default", colorScheme: "light" });
  const light = await series(page, 1);
  await open(page, SAMPLE, { palette: "default", colorScheme: "dark" });
  expect(await series(page, 1)).not.toEqual(light);
});

test.describe("the host's own dark class", () => {
  test("no colorScheme: a `.dark` ancestor makes it dark, removing it makes it light again", async ({
    page,
  }) => {
    await open(page, SAMPLE);
    await expect(page.locator(ROOT)).not.toHaveAttribute("data-ds-scheme", /.*/);
    expect(luma(await rootBackground(page))).toBeGreaterThan(0.9);
    await page.evaluate(() => document.documentElement.classList.add("dark"));
    expect(luma(await rootBackground(page))).toBeLessThan(0.25);
    await page.evaluate(() => {
      document.documentElement.classList.remove("dark");
      document.documentElement.setAttribute("data-theme", "dark");
    });
    expect(luma(await rootBackground(page))).toBeLessThan(0.25);
  });

  test("colorScheme=light inside a dark host stays light (an explicit scheme beats the host)", async ({
    page,
  }) => {
    await open(page, SAMPLE, { colorScheme: "light" });
    await page.evaluate(() => document.documentElement.classList.add("dark"));
    expect(luma(await rootBackground(page))).toBeGreaterThan(0.9);
  });

  test("colorScheme=dark in a light host is dark", async ({ page }) => {
    await open(page, SAMPLE, { colorScheme: "dark" });
    expect(luma(await rootBackground(page))).toBeLessThan(0.25);
  });

  test("colorScheme=light inside a dark shadcn host uses Distill's light palette, not the host's variables", async ({
    page,
  }) => {
    // /parts.html draws a shadcn root inside `.dark` (host variables are the dark ones).
    await page.goto("/parts.html?theme=shadcn&scheme=dark");
    const root = page.getByTestId("ds-root");
    await expect(root).toBeVisible();
    const hostDark = luma(
      await toRgb(page, await root.evaluate((el) => getComputedStyle(el).backgroundColor)),
    );
    expect(hostDark).toBeLessThan(0.25);
    await root.evaluate((el) => el.setAttribute("data-ds-scheme", "light"));
    const light = luma(
      await toRgb(page, await root.evaluate((el) => getComputedStyle(el).backgroundColor)),
    );
    expect(light).toBeGreaterThan(0.9);
    await root.evaluate((el) => el.setAttribute("data-ds-scheme", "dark"));
    expect(
      luma(await toRgb(page, await root.evaluate((el) => getComputedStyle(el).backgroundColor))),
    ).toBeLessThan(0.25);
  });
});

test.describe("print is always light", () => {
  test("target=print with colorScheme=dark is the light scheme", async ({ page }) => {
    await open(page, SAMPLE, { colorScheme: "dark", target: "print" });
    await expect(page.locator(ROOT)).toHaveAttribute("data-ds-scheme", "light");
    expect(luma(await rootBackground(page))).toBeGreaterThan(0.9);
  });

  test("target=print with auto on a dark OS is still light", async ({ page }) => {
    await page.emulateMedia({ colorScheme: "dark" });
    await open(page, SAMPLE, { colorScheme: "auto", target: "print" });
    await expect(page.locator(ROOT)).toHaveAttribute("data-ds-scheme", "light");
    expect(luma(await rootBackground(page))).toBeGreaterThan(0.9);
  });

  // /e2e-print.html puts dark-host shadcn variables on <html> with theme=shadcn: "pdf-button" is a plain screen mount
  // (the host variables reach it), "pdf-direct" is a target="print" mount: it follows the host on screen too, and is
  // light in print media.
  const printPage = (fixture: string, theme: string) =>
    `/e2e-print.html?fixture=${fixture}&theme=${theme}`;
  const TONES = ["--ds-positive", "--ds-negative", "--ds-warning", "--ds-info", "--ds-primary"];
  const SERIES = [1, 2, 3, 4, 5].map((n) => `--ds-series-${n}`);
  /** Everything a report paints with: background, text, card, border, the tones and series 1-5, as sRGB. */
  async function palette(page: Page, fixture: string, theme: string, media: "print" | "screen") {
    await page.goto(printPage(fixture, theme));
    await expect(page.locator(ROOT)).toHaveCount(1, { timeout: 30_000 });
    await page.emulateMedia({ media });
    const css = await page.locator(ROOT).evaluate(
      (el, names) => {
        const style = getComputedStyle(el);
        return {
          background: style.backgroundColor,
          color: style.color,
          ...Object.fromEntries(names.map((name) => [name, style.getPropertyValue(name).trim()])),
        };
      },
      [...TONES, "--ds-card", "--ds-border", ...SERIES],
    );
    const out: Record<string, Rgb> = {};
    for (const [name, value] of Object.entries(css)) {
      expect(value, `${name} is set`).not.toBe("");
      out[name] = await toRgb(page, value);
    }
    return out;
  }

  test("theme=shadcn on a dark host: a target=print root on screen follows the host like any root, one palette", async ({
    page,
  }) => {
    // on screen the pin to light (data-ds-scheme) must not change a target="print" mount: same palette as the plain
    // screen mount on the same dark host, every colour (nothing mixed: a dark background with light tones)
    const host = await palette(page, "pdf-button", "shadcn", "screen");
    expect(luma(host.background!)).toBeLessThan(0.25);
    const direct = await palette(page, "pdf-direct", "shadcn", "screen");
    expect(direct).toEqual(host);
    // non-vacuous: the same mount in print media is the light preset, not the host's colours
    const light = await palette(page, "pdf-direct", "default", "print");
    expect(luma(light.background!)).toBeGreaterThan(0.9);
    expect(direct["--ds-series-1"]).not.toEqual(light["--ds-series-1"]);
  });

  test("theme=shadcn on a dark host: in print media the report is the same light preset", async ({
    page,
  }) => {
    const light = await palette(page, "pdf-direct", "default", "print");
    expect(await palette(page, "pdf-direct", "shadcn", "print")).toEqual(light);
  });

  test("a document palette is the user's choice: the dark scheme and print both keep it", async ({
    page,
  }) => {
    // samples/clean/m3-charts.json: theme.palette starts with #1f6feb.
    const user: Rgb = [0x1f, 0x6f, 0xeb];
    await open(page, "clean/m3-charts", { colorScheme: "dark" });
    expect(await series(page, 1)).toEqual(user);
    await open(page, "clean/m3-charts", { colorScheme: "dark", target: "print" });
    expect(await series(page, 1)).toEqual(user);
    // a palette with fewer than 12 colours cycles
    const second: Rgb = [0xd1, 0x24, 0x2f];
    expect(await series(page, 2)).toEqual(second);
    expect(await series(page, 7)).toEqual(user);
  });
});

test.describe("axe in dark", () => {
  for (const sample of ["clean/kpi-dashboard", "clean/monthly-report"]) {
    for (const mode of ["dashboard", "report"]) {
      test(`axe: ${sample} (${mode}, dark) has no WCAG 2.1 A/AA violations`, async ({ page }) => {
        test.setTimeout(90_000);
        await open(page, sample, { mode, colorScheme: "dark" });
        await page.evaluate(() => document.fonts.ready);
        const results = await new AxeBuilder({ page })
          .include(ROOT)
          .withTags(["wcag2a", "wcag2aa", "wcag21aa"])
          .analyze();
        const summary = results.violations.map((v) => ({
          rule: v.id,
          nodes: v.nodes.map((n) => n.target.join(" ")),
        }));
        expect(summary, "axe violations").toEqual([]);
        expect(results.passes.length).toBeGreaterThan(0);
      });
    }
  }
});
