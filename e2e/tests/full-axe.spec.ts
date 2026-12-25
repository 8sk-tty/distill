// Opt-in (`E2E_FULL=1`), m10.md 3.2: axe over every example of samples/clean and samples/edge in dashboard, report
// and slides, light and dark. The light dashboard and report runs of the clean examples are already part of the default
// run (a11y.spec.ts) and are not repeated here. Scope, tags and width are the same as there.
//
// Each run first proves what it checks: the root carries the expected scheme and paints a light or dark background,
// and in slides mode a deck with one slide on screen is shown. Slides mode mounts one slide at a time, so every slide
// of the deck is walked and checked.
import AxeBuilder from "@axe-core/playwright";
import { expect, type Page, test } from "@playwright/test";
import { EVERY_SAMPLE, FULL, readSample } from "../fixtures/all-samples.ts";
import { manifest, manifestSampleUrl } from "../fixtures/samples.ts";

const WIDTH = 1280;
const TAGS = ["wcag2a", "wcag2aa", "wcag21aa"];
const ROOT = "[data-distill-root]";
const SCHEMES = ["light", "dark"] as const;

test.use({ viewport: { width: WIDTH, height: 900 } });
test.skip(!FULL, "long: run with E2E_FULL=1");

/** Relative luminance (0 to 1) of the root's background, read through a canvas so that `oklch()` works. */
function rootLuminance(page: Page): Promise<number> {
  return page.locator(ROOT).evaluate((root) => {
    const context = document.createElement("canvas").getContext("2d") as CanvasRenderingContext2D;
    context.fillStyle = getComputedStyle(root).backgroundColor;
    context.fillRect(0, 0, 1, 1);
    const [r = 0, g = 0, b = 0, a = 0] = context.getImageData(0, 0, 1, 1).data;
    if (a !== 255) return Number.NaN; // no opaque background: the check below fails
    const linear = (v: number) =>
      v / 255 <= 0.04045 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4;
    return 0.2126 * linear(r) + 0.7152 * linear(g) + 0.0722 * linear(b);
  });
}

async function violations(page: Page) {
  const results = await new AxeBuilder({ page }).include(ROOT).withTags(TAGS).analyze();
  return results.violations.map((v) => ({
    id: v.id,
    nodes: v.nodes.slice(0, 3).map((n) => `${n.target.join(" ")} :: ${n.any[0]?.message ?? ""}`),
    count: v.nodes.length,
  }));
}

for (const sample of EVERY_SAMPLE) {
  const [dir, name] = sample.split("/") as [string, string];
  const inDefaultRun = dir === "clean" && name in manifest.clean;
  // the document's own colour scheme wins over the prop (theme/index.ts)
  const fixed = readSample<{ theme?: { colorScheme?: string } }>(sample).theme?.colorScheme;

  for (const mode of ["dashboard", "report", "slides"]) {
    for (const scheme of SCHEMES) {
      if (inDefaultRun && scheme === "light" && mode !== "slides") continue;

      test(`axe: ${sample} (${mode}, ${scheme})`, async ({ page }) => {
        test.setTimeout(240_000);
        // a document with `theme.colorScheme: "auto"` follows the OS, whatever the prop says
        await page.emulateMedia({ colorScheme: scheme });
        await page.goto(
          `${manifestSampleUrl(sample, { mode, width: WIDTH })}&colorScheme=${scheme}`,
        );
        const ready = () =>
          expect(page.locator(ROOT)).toHaveAttribute("data-distill-ready", "true");
        await ready();
        await page.evaluate(() => document.fonts.ready);

        const expected = fixed === "light" || fixed === "dark" ? fixed : scheme;
        await expect(page.locator(ROOT)).toHaveAttribute("data-ds-scheme", expected);
        if (expected === "dark") expect(await rootLuminance(page)).toBeLessThan(0.1);
        else expect(await rootLuminance(page)).toBeGreaterThan(0.8);

        if (mode !== "slides") {
          await expect(page.locator("[data-distill-slides]")).toHaveCount(0);
          expect(await violations(page)).toEqual([]);
          return;
        }

        await expect(page.locator("[data-distill-slides]")).toBeVisible();
        const position = page.locator("[data-distill-slide-position]");
        await expect(position).toHaveText(/^1 \/ \d+$/);
        const total = Number((await position.textContent())?.split("/")[1]);
        const found: unknown[] = [];
        for (let slide = 0; slide < total; slide++) {
          await page.evaluate((i) => {
            const w = window as unknown as { __distillParent: { goToSlide(index: number): void } };
            w.__distillParent.goToSlide(i);
          }, slide);
          await expect(position).toHaveText(`${slide + 1} / ${total}`);
          await ready();
          await expect(page.locator("[data-distill-slide]:visible")).toHaveCount(1);
          for (const v of await violations(page)) found.push({ slide: slide + 1, ...v });
        }
        expect(found).toEqual([]);
      });
    }
  }
}
