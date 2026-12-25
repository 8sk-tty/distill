// The same value labels survive on paper by each of the three print routes: the offscreen copy of the print button,
// `target="print"` and Ctrl+P. The fixtures: apps/playground/src/e2e-print/css/labels.tsx.
import { expect, test, type Page } from "@playwright/test";

const READY = '[data-distill-root][data-distill-ready="true"]';
const COPY = "[data-distill-print-copy]";

type Written = { labels: string[]; notes: string[]; lines: string[]; overlaps: string[] };

/** What each chart under `scope` writes, and the pairs of those texts whose boxes overlap. Runs in the page. */
function written(scope: string): Record<string, Written> {
  const out: Record<string, Written> = {};
  for (const id of ["line", "scatter", "waterfall"]) {
    const root = document.querySelector(`${scope} [data-distill-block="${id}"]`)!;
    const labels =
      "[data-distill-data-label], [data-distill-waterfall-value], [data-distill-waterfall-cumulative]";
    const notes = "[data-distill-chart-annotation] text";
    const lines = "text.recharts-label";
    const texts = (selector: string) =>
      [...root.querySelectorAll(selector)].map((e) => e.textContent!);
    const boxes = [...root.querySelectorAll(`${labels}, ${notes}, ${lines}`)].map((e) => ({
      text: e.textContent!,
      box: e.getBoundingClientRect(),
    }));
    out[id] = {
      labels: texts(labels),
      notes: texts(notes),
      lines: texts(lines),
      overlaps: boxes.flatMap((a, i) =>
        boxes
          .slice(i + 1)
          .filter(
            (b) =>
              a.box.left < b.box.right &&
              b.box.left < a.box.right &&
              a.box.top < b.box.bottom &&
              b.box.top < a.box.bottom,
          )
          .map((b) => `${a.text} / ${b.text}`),
      ),
    };
  }
  return out;
}

const texts = (labels: string[], note = "Campaign", line = "Goal"): Written => ({
  labels,
  notes: [note],
  lines: [line],
  overlaps: [],
});

// only the first of the two nearly equal series keeps its labels
const EXPECTED = {
  line: texts(["1,000", "1,100", "1,200", "1,300"]),
  scatter: texts(["1,000", "1,100", "1,200", "1,300"]),
  // +1,000 is under the reference text and +300 under the annotation
  waterfall: texts(
    ["+200", "-150", "+50", "-50", "+40", "-40"],
    "Campaign started",
    "Target value",
  ),
};

async function open(page: Page, fixture: string) {
  await page.addInitScript(() => {
    const w = window as unknown as { __printCalls: number };
    w.__printCalls = 0;
    window.print = () => void (w.__printCalls += 1);
  });
  await page.goto(`/e2e-print.html?fixture=${fixture}`);
  await expect(page.locator(READY).first()).toBeVisible({ timeout: 30_000 });
  await page.evaluate(() => document.fonts.ready);
}

test("button: the offscreen print copy", async ({ page }) => {
  await open(page, "labels-button");
  await page.locator("#print-button").click();
  await expect
    .poll(() => page.evaluate(() => (window as unknown as { __printCalls: number }).__printCalls), {
      timeout: 30_000,
    })
    .toBe(1);
  await page.emulateMedia({ media: "print" });
  expect(await page.evaluate(written, COPY)).toEqual(EXPECTED);
});

test('target="print"', async ({ page }) => {
  await open(page, "labels-direct");
  await page.emulateMedia({ media: "print" });
  expect(await page.evaluate(written, "body")).toEqual(EXPECTED);
});

test("Ctrl+P", async ({ page }) => {
  await open(page, "labels-ctrlp");
  // added after React's own listener, so it sees the committed print tree
  await page.addScriptTag({
    content: `addEventListener("beforeprint", () => { window.__found = (${written.toString()})("body"); });`,
  });
  await page.pdf({ preferCSSPageSize: true, printBackground: true });
  const found = await page.evaluate(() => (window as unknown as { __found: unknown }).__found);
  expect(found).toEqual(EXPECTED);
});
