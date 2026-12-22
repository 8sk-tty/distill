// mode="slides", one test per finding of the review rounds (#1-#11: first, N2-N5: second): what a slide
// draws must be what was planned, on screen and in print, and its controls must stay usable.
import { expect, test, type Locator, type Page } from "@playwright/test";
import { e2eUrl } from "../fixtures/samples.ts";

const DOC_PATH = "/e2e-fixtures/slides-render-fixes.json";
const ROOT = "[data-distill-ready]";
const SLIDE = "[data-distill-slide]";
const ITEM = "[data-distill-slide-item]";

const markdown = (id: string, content: string, extra: object = {}) => ({
  id,
  type: "markdown",
  props: { content },
  ...extra,
});
const section = (id: string, title: string, children: object[], extra: object = {}) => ({
  id,
  type: "section",
  title,
  children,
  ...extra,
});
const chart = (id: string, extra: object = {}) => ({
  id,
  type: "chart",
  title: id,
  dataset: "monthly",
  props: { chartType: "bar", x: "k", series: [{ field: "v", label: "v" }] },
  ...extra,
});
const bigTable = { id: "bigTable", type: "table", title: "bigTable", dataset: "big" };

const doc = (...sections: object[]) => ({
  version: "1",
  meta: { title: "Slides fixes", locale: "ja" },
  datasets: {
    monthly: {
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
    heat: {
      type: "inline",
      columns: [
        { key: "hour", type: "string" },
        { key: "day", type: "string" },
        { key: "visits", type: "number" },
      ],
      rows: [
        { hour: "9", day: "Mon", visits: 1 },
        { hour: "10", day: "Mon", visits: 5 },
        { hour: "9", day: "Tue", visits: 9 },
        { hour: "10", day: "Tue", visits: 3 },
      ],
    },
    big: {
      type: "ref",
      sourceKey: "big",
      columns: [
        { key: "name", label: "Name", type: "string" },
        { key: "amount", label: "Amount", type: "number" },
      ],
    },
  },
  root: { id: "root", type: "grid", children: sections },
});

interface Parent {
  setState(s: object): void;
  goToSlide(index: number): void;
}
/** The codes of every diagnostic the host was told about. */
const diagnostics = (page: Page) =>
  page.evaluate(() =>
    (
      window as unknown as { __distill: { events: { diagnostics?: { code: string }[] }[] } }
    ).__distill.events.flatMap((e) => (e.diagnostics ?? []).map((d) => d.code)),
  );

async function visit(page: Page, body: object, options: Record<string, string | number> = {}) {
  await page.route(`**${DOC_PATH}`, (route) => route.fulfill({ json: body }));
  await page.goto(
    e2eUrl("clean/pie-chart", { mode: "slides", rows: 30, ...options }) +
      `&scenario=controlled&docUrl=${encodeURIComponent(DOC_PATH)}`,
  );
}

async function ready(page: Page) {
  await expect(page.locator(ROOT).first()).toHaveAttribute("data-distill-ready", "true");
  await expect(page.locator(SLIDE).first()).toBeVisible();
}

async function open(page: Page, body: object, options: Record<string, string | number> = {}) {
  await visit(page, body, options);
  await ready(page);
}

async function goTo(page: Page, slide: number) {
  await page.evaluate((index) => {
    (window as unknown as { __distillParent: Parent }).__distillParent.setState({
      switch: {},
      sort: {},
      slide: index,
    });
  }, slide);
  await expect(page.locator(`[data-distill-slide="${slide}"]`)).toBeVisible();
  await expect(page.locator(ROOT).first()).toHaveAttribute("data-distill-ready", "true");
}

/** Where every planned item sits, slide by slide: the screen walks them, print has all at once. */
async function positions(page: Page, target: "screen" | "print"): Promise<string[][]> {
  const read = () =>
    page
      .locator(SLIDE)
      .evaluateAll((slides) =>
        slides.map((slide) =>
          [...slide.querySelectorAll<HTMLElement>("[data-distill-slide-item]")].map(
            (item) => `${item.style.left} ${item.style.top} ${item.style.width}`,
          ),
        ),
      );
  if (target === "print") return read();
  const count = Number(
    await page.locator("[data-distill-slides]").getAttribute("data-distill-slides"),
  );
  const seen: string[][] = [];
  for (let i = 0; i < count; i++) {
    await goTo(page, i);
    seen.push(...(await read()));
  }
  return seen;
}

test("#1 a chart that fits reports no overflow", async ({ page }) => {
  await open(
    page,
    doc(
      section("s", "推移", [
        chart("c", {
          description: "月ごとの推移",
          source: "集計バッチ",
          props: {
            chartType: "bar",
            x: "k",
            series: [
              { field: "v", label: "v" },
              { field: "v", label: "w" },
            ],
          },
        }),
      ]),
    ),
  );
  await expect(page.locator(`${SLIDE} [data-distill-chart-plot] svg`).first()).toBeVisible();
  await page.waitForTimeout(500);
  expect(await diagnostics(page)).not.toContain("slide_block_overflow");
  await expect(page.locator("[data-distill-slide-overflow]")).toHaveCount(0);
});

const NESTED = doc(
  section("s", "親", [
    section("n", "子の見出し", [markdown("narrow", "狭いブロック", { layout: { colSpan: 4 } })], {
      footnote: "子の注記",
    }),
  ]),
);

test("#2 a nested section draws its heading and notes at its own width", async ({ page }) => {
  await open(page, NESTED);
  const slide = page.locator(SLIDE);
  const width = (selector: string) =>
    slide
      .locator(selector)
      .first()
      .evaluate((el) => (el as HTMLElement).offsetWidth);
  expect(await width("h3")).toBe(1168);
  expect(await width("[data-distill-notes]")).toBe(1168);
});

test("#9 a nested section heading shows its section number", async ({ page }) => {
  await open(page, NESTED);
  await expect(page.locator(`${SLIDE} h3`)).toHaveText(/^1\.1\s*子の見出し$/);
});

test("#3 charts inside a container stay within the planned height", async ({ page }) => {
  await open(
    page,
    doc(
      section("s", "比較", [
        {
          id: "row",
          type: "stack",
          props: { direction: "horizontal" },
          children: [chart("left"), chart("right")],
        },
      ]),
    ),
  );
  const charts = page.locator(`${SLIDE} [data-distill-chart-plot] svg`);
  await expect(charts).toHaveCount(2);
  await page.waitForTimeout(500);
  const height = await page
    .locator(`${SLIDE} ${ITEM}`)
    .evaluate((el) => (el as HTMLElement).offsetHeight);
  expect(height).toBeLessThanOrEqual(321);
});

const SWITCH = doc(
  section("s", "切替", [
    {
      id: "sw",
      type: "switch",
      children: [
        markdown("a", "一つ目の本文", { title: "候補A" }),
        markdown("b", "二つ目の本文", { title: "候補B" }),
      ],
    },
  ]),
);

test("#4 a switch on a slide keeps its control on screen and its caption in print", async ({
  page,
}) => {
  await open(page, SWITCH);
  const slide = page.locator(SLIDE);
  const tab = slide.getByRole("tab", { name: "候補B" });
  await expect(tab).toBeVisible();
  const [list, card] = await Promise.all([
    slide.getByRole("tablist").boundingBox(),
    slide.locator("[data-ds-card]").boundingBox(),
  ]);
  expect(list!.y + list!.height).toBeLessThanOrEqual(card!.y);
  await tab.focus();
  await tab.press("Enter");
  await expect(slide).toContainText("二つ目の本文");
  await expect(slide.getByRole("tab", { name: "候補B" })).toBeFocused();

  await open(page, SWITCH, { target: "print" });
  await expect(page.locator(SLIDE)).toContainText("表示中：候補A");
  await expect(page.locator(SLIDE).getByRole("tab")).toHaveCount(0);
});

// Full-width characters are 16px: 72 of them wrap in a padded card (1134px) and not in a flat one.
const WRAPPING = doc(
  section(
    "s",
    "折り返し",
    Array.from({ length: 14 }, (_, i) => markdown(`p${i}`, "あ".repeat(72))),
  ),
);

test("#5 screen and print split the same when a paragraph wraps near the card edge", async ({
  page,
}) => {
  await open(page, WRAPPING);
  const screen = await positions(page, "screen");
  await open(page, WRAPPING, { target: "print" });
  expect(await positions(page, "print")).toEqual(screen);
});

test("#6 Ctrl+P from another slide prints the heatmap, not its fallback", async ({ page }) => {
  await open(
    page,
    doc(
      section("s1", "本文", [markdown("m", "本文")]),
      section("s2", "分布", [
        {
          id: "h",
          type: "chart",
          title: "h",
          dataset: "heat",
          props: {
            chartType: "heatmap",
            x: "hour",
            y: "day",
            series: [{ field: "visits" }],
            alt: "Visits by hour.",
          },
        },
      ]),
    ),
    { heatmapAdapter: 1 },
  );
  await page.evaluate(() => window.dispatchEvent(new Event("beforeprint")));
  const second = page.locator('[data-distill-slide="1"]');
  await expect(second).toBeAttached();
  await expect(second.locator("[data-e2e-heatmap]")).toBeAttached();
  expect(await diagnostics(page)).not.toContain("chart_adapter_error");
});

test("#7 goToSlide before the plan exists is kept", async ({ page }) => {
  await visit(page, doc(section("s", "明細", [bigTable])), { rows: 60, delay: 1500 });
  await expect(page.locator('[data-distill-slides="0"]')).toBeAttached();
  await page.evaluate(() =>
    (window as unknown as { __distillParent: Parent }).__distillParent.goToSlide(2),
  );
  await ready(page);
  await expect(page.locator('[data-distill-slide="2"]')).toBeVisible();
});

test("#8 a partly failed table prints the same fallback as the screen", async ({ page }) => {
  const body = doc(section("s", "明細", [bigTable]));
  await open(page, body, { rows: 250, failPage: 1 });
  await expect(page.locator(SLIDE)).toContainText("表示できませんでした");
  await expect(page.locator(`${SLIDE} tbody tr`)).toHaveCount(0);
  await page.evaluate(() => window.dispatchEvent(new Event("beforeprint")));
  await expect(page.locator(SLIDE)).toContainText(["表示できませんでした"]);
  await expect(page.locator(`${SLIDE} tbody tr`)).toHaveCount(0);
});

test("#10 an async custom block is planned at the height it settles at", async ({ page }) => {
  await open(
    page,
    doc(
      section("s", "非同期", [
        { id: "late", type: "custom", name: "e2e-late-settles", props: {} },
        markdown("after", "後ろの本文", { title: "after" }),
      ]),
    ),
  );
  await expect(page.locator(SLIDE)).toContainText("読み込み完了");
  const overlapping = await page.locator(SLIDE).evaluateAll((slides) =>
    slides.some((slide) => {
      const boxes = [...slide.querySelectorAll("[data-distill-slide-item]")].map((item) =>
        item.getBoundingClientRect(),
      );
      return boxes.some((a, i) => boxes.slice(i + 1).some((b) => b.top < a.bottom - 1));
    }),
  );
  expect(overlapping).toBe(false);

  // A change the block does not read plans again without a new request from it.
  const mounts = () =>
    page.evaluate(() => (window as unknown as { __distillLateMounts: number }).__distillLateMounts);
  const before = await mounts();
  await page.evaluate(() =>
    (window as unknown as { __distillParent: Parent }).__distillParent.setState({
      switch: {},
      sort: { none: [{ field: "amount", direction: "asc" }] },
    }),
  );
  await page.waitForTimeout(1500);
  await expect(page.locator(ROOT).first()).toHaveAttribute("data-distill-ready", "true");
  expect(await mounts()).toBe(before);
});

test("#11 retry on a slide table keeps keyboard focus and announces the result", async ({
  page,
}) => {
  await open(page, doc(section("s", "明細", [bigTable])), { failResolvers: 1 });
  const slide = page.locator(SLIDE);
  const retry = slide.getByRole("button", { name: "再試行" });
  await retry.focus();
  await retry.press("Enter");
  await expect(slide.locator('[aria-live="polite"]').filter({ hasText: /\S/ })).toBeAttached();
  await page.waitForTimeout(500);
  expect(await page.evaluate(() => document.activeElement !== document.body)).toBe(true);
  // The resolver keeps failing: the second failure is announced too.
  await expect(slide.locator('[aria-live="polite"]')).toHaveText("表示できませんでした");
});

/** Whether any two planned items of a slide cover each other. */
const overlaps = (page: Page) =>
  page.locator(SLIDE).evaluateAll((slides) =>
    slides.some((slide) => {
      const boxes = [...slide.querySelectorAll("[data-distill-slide-item]")].map((item) =>
        item.getBoundingClientRect(),
      );
      return boxes.some((a, i) =>
        boxes
          .slice(i + 1)
          .some((b) => b.top < a.bottom - 1 && b.left < a.right - 1 && a.left < b.right - 1),
      );
    }),
  );

test("N2 a height read after the wait ran out is measured again", async ({ page }) => {
  await visit(
    page,
    doc(
      section("s", "非同期", [
        { id: "slow", type: "custom", name: "e2e-slow-settles", props: {} },
        markdown("after", "後ろの本文", { title: "after" }),
      ]),
    ),
  );
  await expect(page.locator(SLIDE)).toContainText("読み込み完了", { timeout: 15_000 });
  await page.evaluate(() => {
    (window as { __distillLateMs?: number }).__distillLateMs = 100;
    // A change the block does not read plans again.
    (window as unknown as { __distillParent: Parent }).__distillParent.setState({
      switch: {},
      sort: { none: [{ field: "amount", direction: "asc" }] },
    });
  });
  await expect.poll(() => overlaps(page)).toBe(false);
});

test("N3 a nested section's source stays under its own column", async ({ page }) => {
  const lines = Array.from({ length: 10 }, (_, i) => `左の段落 ${i + 1}`).join("\n\n");
  await open(
    page,
    doc(
      section(
        "s",
        "二段",
        [
          markdown("left", lines),
          section("n", "右の節", [markdown("right", "右の本文")], { source: "子の出典" }),
        ],
        { layout: { slides: { template: "two-column" } }, footnote: "親の注記" },
      ),
    ),
  );
  const box = async (locator: Locator) => (await locator.boundingBox())!;
  const slide = page.locator(SLIDE);
  const item = (text: string) => slide.locator(ITEM).filter({ hasText: text });
  const left = await box(item("左の段落 1"));
  const right = await box(item("右の本文"));
  const source = await box(slide.getByText("子の出典"));
  const footnote = await box(slide.getByText("親の注記"));
  expect(source.y - (right.y + right.height)).toBeGreaterThanOrEqual(0);
  expect(source.y - (right.y + right.height)).toBeLessThan(30);
  expect(footnote.y).toBeGreaterThanOrEqual(left.y + left.height);
});

test("N4 ready waits for the first slide, however long the block takes", async ({ page }) => {
  await page.addInitScript(() => {
    const seen = window as { __slidesAtReady?: number };
    new MutationObserver(() => {
      const root = document.querySelector('[data-distill-ready="true"]');
      if (!root || seen.__slidesAtReady !== undefined) return;
      seen.__slidesAtReady = document.querySelectorAll("[data-distill-slide]").length;
    }).observe(document, { subtree: true, attributes: true });
  });
  await visit(
    page,
    doc(
      section("s", "明細", [
        bigTable,
        { id: "never", type: "custom", name: "e2e-never-settles", props: {} },
      ]),
    ),
    { rows: 30, delay: 3000, readyTimeout: 4000 },
  );
  await expect(page.locator(ROOT).first()).toHaveAttribute("data-distill-ready", "true", {
    timeout: 15_000,
  });
  expect(
    await page.evaluate(() => (window as { __slidesAtReady?: number }).__slidesAtReady),
  ).toBeGreaterThan(0);
});

test("N5 Ctrl+P keeps charts inside a container at their planned height", async ({ page }) => {
  const titled = (id: string) =>
    chart(id, {
      title: `グラフ ${id}`,
      description: "この期間の推移を二つの系列で比べたもの",
      source: "社内の集計",
      props: {
        chartType: "bar",
        x: "k",
        series: [
          { field: "v", label: "今期" },
          { field: "v", label: "前期" },
        ],
      },
    });
  await open(
    page,
    doc(
      section("s", "比較", [
        {
          id: "row",
          type: "stack",
          props: { direction: "horizontal" },
          children: [titled("a"), titled("b")],
        },
        markdown("after", "後ろの本文", { title: "after" }),
      ]),
    ),
  );
  // Read in the same task: a ResizeObserver would correct the size afterwards.
  const printed = await page.evaluate(() => {
    window.dispatchEvent(new Event("beforeprint"));
    const items = [...document.querySelectorAll<HTMLElement>("[data-distill-slide-item]")];
    return {
      plots: document.querySelectorAll("[data-distill-chart-plot]").length,
      frames: ["a", "b"].map(
        (id) => document.querySelector<HTMLElement>(`[data-distill-block="${id}"]`)!.offsetHeight,
      ),
      overlap: items[0]!.offsetTop + items[0]!.offsetHeight > items[1]!.offsetTop,
    };
  });
  expect(printed.plots).toBe(2);
  expect(Math.max(...printed.frames)).toBeLessThanOrEqual(320);
  expect(printed.overlap).toBe(false);
});
