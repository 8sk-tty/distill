// mode="slides", one test per finding of the review rounds (#1-#11: first, N2-N5: second): what a slide
// draws must be what was planned, on screen and in print, and its controls must stay usable.
import { expect, test, type Locator, type Page } from "@playwright/test";
import { parsePdf } from "../fixtures/pdf.ts";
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

// A slides table of up to 500 rows is one request (m5.md 3.5), so its only page is the one that fails.
test("#8 a failed table prints the same fallback as the screen", async ({ page }) => {
  const body = doc(section("s", "明細", [bigTable]));
  await open(page, body, { rows: 250, failPage: 0 });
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

test("a cover without children draws the notes of the wrappers around it", async ({ page }) => {
  const cover = section("s", "表紙", [], {
    source: "章の出典",
    layout: { slides: { template: "cover" } },
  });
  const wrapped = {
    id: "w",
    type: "stack",
    source: "外側の出典",
    footnote: "外側の注記",
    children: [cover],
  };
  await open(page, doc(wrapped));
  const slide = page.locator(SLIDE);
  for (const text of ["章の出典", "外側の出典", "外側の注記"])
    await expect(slide.getByText(text)).toHaveCount(1);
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

// Follow-up F1-F5: a block that settles after its wait is measured again.

const slow = { id: "slow", type: "custom", name: "e2e-slow-settles", props: {} };
const never = { id: "never", type: "custom", name: "e2e-never-settles", props: {} };
const after = markdown("after", "後ろの本文", { title: "after" });
const setLateMs = (page: Page, ms: number) =>
  page.addInitScript((value) => {
    (window as { __distillLateMs?: number }).__distillLateMs = value;
  }, ms);
const readyCount = (page: Page) =>
  page.evaluate(
    () => (window as unknown as { __distill: { readyCount: number } }).__distill.readyCount,
  );

test("F1 a block is measured again when the table fetch used up the ready timeout", async ({
  page,
}) => {
  await setLateMs(page, 300);
  await visit(page, doc(section("s", "遅い取得", [slow, after, bigTable])), {
    delay: 1500,
    readyTimeout: 1000,
  });
  await expect(page.locator(SLIDE)).toContainText("読み込み完了", { timeout: 15_000 });
  await expect.poll(() => overlaps(page)).toBe(false);
});

test("F2 a new state is not ready while the slides of the old one are shown", async ({ page }) => {
  await open(
    page,
    doc(
      section("s", "明細", [
        {
          id: "sw",
          type: "switch",
          title: "表示",
          children: [markdown("a", "候補Aの本文", { title: "A" }), { ...never, title: "B" }],
        },
        bigTable,
      ]),
    ),
    { delay: 3000, readyTimeout: 4000 },
  );
  await page.evaluate(() => {
    const seen = window as { __textAtReady?: string };
    const root = document.querySelector("[data-distill-ready]")!;
    new MutationObserver(() => {
      if (root.getAttribute("data-distill-ready") !== "true") return;
      seen.__textAtReady ??= [...document.querySelectorAll("[data-distill-slide]")]
        .map((slide) => slide.textContent)
        .join("");
    }).observe(root, { attributes: true });
    (window as unknown as { __distillParent: Parent }).__distillParent.setState({
      switch: { sw: "never" },
      sort: { bigTable: [{ field: "amount", direction: "desc" }] },
    });
  });
  const text = () => page.evaluate(() => (window as { __textAtReady?: string }).__textAtReady);
  await expect.poll(text, { timeout: 15_000 }).toBeDefined();
  expect(await text()).not.toContain("候補Aの本文");
});

test("F3 a block that never settles does not delay later changes", async ({ page }) => {
  await open(
    page,
    doc(
      section("s", "非同期", [
        never,
        {
          id: "sw",
          type: "switch",
          title: "表示",
          children: [
            markdown("a", "候補Aの本文", { title: "A" }),
            markdown("b", "候補Bの本文", { title: "B" }),
          ],
        },
      ]),
    ),
    // Short enough for `open` to see ready, long enough for a wait per change (half of it) to show.
    { readyTimeout: 4000 },
  );
  const pickTab = async (name: string) => {
    await page.locator(SLIDE).getByRole("tab", { name }).click();
    await expect(page.locator(SLIDE)).toContainText(`候補${name}の本文`, { timeout: 1500 });
  };
  const mounts = () =>
    page.evaluate(
      () => (window as unknown as { __distillNeverMounts: number }).__distillNeverMounts,
    );
  await pickTab("B");
  const before = await mounts();
  await pickTab("A");
  await pickTab("B");
  expect(await mounts()).toBe(before);
  // Nor may a change that the never-settling block itself reads bring the wait back.
  await page.evaluate(() =>
    (window as unknown as { __distillParent: Parent }).__distillParent.setState({
      switch: { sw: "a" },
      sort: { never: [{ field: "amount", direction: "desc" }] },
    }),
  );
  await expect(page.locator(SLIDE)).toContainText("候補Aの本文", { timeout: 1500 });
});

test("F5 an endless readyTimeout is read the way the renderer reads it", async ({ page }) => {
  test.slow();
  await page.addInitScript(() => {
    const seen = window as { __slidesAtReady?: number };
    new MutationObserver(() => {
      const root = document.querySelector('[data-distill-ready="true"]');
      if (!root || seen.__slidesAtReady !== undefined) return;
      seen.__slidesAtReady = document.querySelectorAll("[data-distill-slide]").length;
    }).observe(document, { subtree: true, attributes: true });
  });
  await visit(page, doc(section("s", "明細", [bigTable, never])), {
    delay: 8000,
    readyTimeout: "Infinity",
  });
  await expect(page.locator(ROOT).first()).toHaveAttribute("data-distill-ready", "true", {
    timeout: 20_000,
  });
  expect(
    await page.evaluate(() => (window as { __slidesAtReady?: number }).__slidesAtReady),
  ).toBeGreaterThan(0);
});

const PARAGRAPHS = Array.from({ length: 14 }, (_, i) =>
  markdown(`p${i}`, `段落${i}:` + "あ".repeat(70)),
);
const firstItem = (page: Page) => page.locator(`${SLIDE} ${ITEM}`).first();

test("late settle: the reader stays with the block they were reading", async ({ page }) => {
  await setLateMs(page, 2500);
  const slower = { ...slow, id: "slow2" };
  await open(page, doc(section("s", "長文", [slow, slower, ...PARAGRAPHS])), {
    readyTimeout: 1000,
  });
  await page.evaluate(() =>
    (window as unknown as { __distillParent: Parent }).__distillParent.goToSlide(1),
  );
  await expect(page.locator('[data-distill-slide="1"]')).toBeVisible();
  const reading = (await firstItem(page).innerText()).split(":")[0]!;
  await expect(page.locator('[data-distill-slide="1"]')).toHaveCount(0, { timeout: 15_000 });
  await expect(page.locator(SLIDE)).toContainText(`${reading}:`);
  await expect(page.locator("[data-distill-slide-stage]")).toHaveCount(0);
});

test("late settle: blocks that settle one after another keep the reader with the same block", async ({
  page,
}) => {
  // Each one makes a new plan; after the first, the block being read is no longer first on its slide.
  await page.addInitScript(() => {
    (window as { __distillLateMsById?: object }).__distillLateMsById = { slow: 2500, slow2: 4000 };
  });
  const slower = { ...slow, id: "slow2" };
  await open(page, doc(section("s", "長文", [slow, slower, ...PARAGRAPHS])), {
    readyTimeout: 1000,
  });
  await page.evaluate(() =>
    (window as unknown as { __distillParent: Parent }).__distillParent.goToSlide(1),
  );
  await expect(page.locator('[data-distill-slide="1"]')).toBeVisible();
  const reading = (await firstItem(page).innerText()).split(":")[0]!;
  await expect(page.locator("[data-distill-slide-stage]")).toHaveCount(0, { timeout: 15_000 });
  await expect(page.locator(SLIDE)).toContainText(`${reading}:`);
});

test("late settle: a reader who does not move gets no second onReady", async ({ page }) => {
  await setLateMs(page, 1500);
  await open(page, doc(section("s", "非同期", [slow, after])), { readyTimeout: 1000 });
  const before = await readyCount(page);
  await expect(page.locator(SLIDE)).toContainText("読み込み完了", { timeout: 15_000 });
  await expect.poll(() => overlaps(page)).toBe(false);
  await expect(page.locator("[data-distill-slide-stage]")).toHaveCount(0);
  expect(await readyCount(page)).toBe(before);
});

test("late settle: a height read under a newer state is not kept for the older one", async ({
  page,
}) => {
  test.slow();
  await setLateMs(page, 6000);
  await visit(page, doc(section("s", "状態", [slow, after, bigTable])), {
    delay: 3000,
    readyTimeout: 20_000,
  });
  const root = page.locator(ROOT).first();
  // Not `ready`: the drawn copy of the slow block holds that until the watched one has settled too.
  await expect(page.locator(SLIDE)).toBeVisible({ timeout: 15_000 });
  const set = (height: number, state: object) =>
    page.evaluate(
      ([px, next]) => {
        (window as { __distillLateHeight?: number }).__distillLateHeight = px as number;
        (window as unknown as { __distillParent: Parent }).__distillParent.setState(next as object);
      },
      [height, state] as const,
    );
  // The watched block settles while the new state is still fetching its table.
  await page.waitForTimeout(4500);
  await set(200, {
    switch: {},
    sort: { bigTable: [{ field: "amount", direction: "desc" }], slow: [] },
  });
  await page.waitForTimeout(500);
  await expect(root).toHaveAttribute("data-distill-ready", "true", { timeout: 15_000 });
  await set(400, { switch: {}, sort: {} });
  // The refetch (3s), then a watched block (6s); no stage is mounted during the first of the two.
  await page.waitForTimeout(12_000);
  await expect(page.locator("[data-distill-slide-stage]")).toHaveCount(0, { timeout: 30_000 });
  await expect(page.locator(SLIDE)).toContainText("読み込み完了");
  await expect.poll(() => overlaps(page)).toBe(false);
});

test("late settle: a block still watched adds no page to the print", async ({ page }) => {
  await open(page, doc(section("s", "印刷", [never, after])), { readyTimeout: 4000 });
  await expect(page.locator("[data-distill-slide-stage]")).toHaveCount(1);
  const count = Number(
    await page.locator("[data-distill-slides]").getAttribute("data-distill-slides"),
  );
  // The first page is the test host's own button; every other one is a slide.
  const [host, ...slides] = parsePdf(
    await page.pdf({ preferCSSPageSize: true, printBackground: true }),
  );
  expect(host!.text).toContain("parent re-render");
  expect(host!.text).not.toContain("まだ読み込み中");
  expect(slides).toHaveLength(count);
});

// Follow-up R10, R9, R14, R8.

test("R10 a block that settles while the deck is hidden is measured once it is shown", async ({
  page,
}) => {
  await setLateMs(page, 2500);
  await open(page, doc(section("s", "非表示", [slow, after])), { readyTimeout: 1000 });
  const display = (value: string) =>
    page.evaluate((next) => {
      document.getElementById("root")!.style.display = next;
    }, value);
  await display("none");
  // Past the block's load and the batch that follows it.
  await page.waitForTimeout(3500);
  await display("");
  await expect(page.locator(SLIDE)).toContainText("読み込み完了");
  await expect.poll(() => overlaps(page)).toBe(false);
});

test("R9 a block known never to settle does not delay the measuring of another", async ({
  page,
}) => {
  await open(
    page,
    doc(
      section("s", "非同期", [
        {
          id: "sw",
          type: "switch",
          title: "表示",
          children: [
            markdown("a", "候補Aの本文", { title: "A" }),
            markdown("b", "候補Bの本文", { title: "B" }),
          ],
        },
        never,
        { id: "late", type: "custom", name: "e2e-late-settles", props: {} },
      ]),
    ),
    // A wait per pass is half of this; the other block takes 600ms.
    { readyTimeout: 4000 },
  );
  // One change both custom blocks read, so both are measured again.
  await page.evaluate(() =>
    (window as unknown as { __distillParent: Parent }).__distillParent.setState({
      switch: { sw: "b" },
      sort: {
        never: [{ field: "amount", direction: "desc" }],
        late: [{ field: "amount", direction: "desc" }],
      },
    }),
  );
  await expect(page.locator(SLIDE)).toContainText("候補Bの本文", { timeout: 1500 });
});

/** Two late blocks over linked paragraphs: the plan that follows them moves what slide 1 showed. */
async function openLinked(page: Page) {
  await setLateMs(page, 2500);
  const linked = Array.from({ length: 14 }, (_, i) =>
    markdown(`p${i}`, `[段落${i}](https://example.com/${i}):` + "あ".repeat(70)),
  );
  await open(page, doc(section("s", "長文", [slow, { ...slow, id: "slow2" }, ...linked])), {
    readyTimeout: 1000,
  });
  await page.evaluate(() =>
    (window as unknown as { __distillParent: Parent }).__distillParent.goToSlide(1),
  );
  await expect(page.locator('[data-distill-slide="1"]')).toBeVisible();
}
const replanned = (page: Page) =>
  expect(page.locator('[data-distill-slide="1"]')).toHaveCount(0, { timeout: 15_000 });
const shownSlide = async (page: Page) =>
  Number(await page.locator(SLIDE).getAttribute("data-distill-slide"));

test("R14 focus in the block that moved stays in the deck after a late re-plan", async ({
  page,
}) => {
  await openLinked(page);
  await page.locator(SLIDE).getByRole("link").first().focus();
  await replanned(page);
  await expect(page.locator("[data-distill-slide-box]")).toBeFocused();
  const at = await shownSlide(page);
  await page.keyboard.press("ArrowRight");
  await expect(page.locator(`[data-distill-slide="${at + 1}"]`)).toBeVisible();
});

test("R14 a late re-plan leaves focus outside the deck alone", async ({ page }) => {
  await openLinked(page);
  await page.getByTestId("parent-rerender").focus();
  await replanned(page);
  await expect(page.getByTestId("parent-rerender")).toBeFocused();
});

test("R14 a late re-plan leaves focus on a toolbar button", async ({ page }) => {
  await openLinked(page);
  const notes = page.locator('[data-distill-slides-toggle="notes"]');
  await notes.focus();
  await replanned(page);
  await expect(notes).toBeFocused();
});

/** A deck in a shadow root, uncontrolled by the URL, on slide 1 with the last link there focused. */
async function openShadow(page: Page, blocks: object[], options: Record<string, number> = {}) {
  await setLateMs(page, 2500);
  await open(page, doc(section("s", "長文", blocks)), {
    readyTimeout: 1000,
    shadow: 1,
    ...options,
  });
  await page.evaluate(() =>
    (window as unknown as { __distillParent: Parent }).__distillParent.setState({
      switch: {},
      sort: {},
      slide: 1,
    }),
  );
  await expect(page.locator('[data-distill-slide="1"]')).toBeVisible();
  const link = page.locator(SLIDE).getByRole("link").last();
  await link.focus();
}

const linked = (id: string, chars: number) =>
  markdown(id, `[${id}](https://example.com/${id}):` + "あ".repeat(chars));

test("in a shadow root the focus stays on a tab whose control moves", async ({ page }) => {
  await open(
    page,
    doc({
      id: "sw",
      type: "switch",
      title: "表示",
      children: [
        section("s", "章の候補", [markdown("a", "章の本文")]),
        markdown("b", "ブロックの本文", { title: "ブロックの候補" }),
      ],
    }),
    { shadow: 1 },
  );
  const slide = page.locator(SLIDE);
  for (const [name, text] of [
    ["ブロックの候補", "ブロックの本文"],
    ["章の候補", "章の本文"],
  ] as const) {
    const tab = slide.getByRole("tab", { name });
    await tab.focus();
    await tab.press("Enter");
    await expect(slide).toContainText(text);
    await expect(tab).toBeFocused();
  }
});

/** `depth` horizontal stacks nested in one another, each opened only once the one around it is. */
function nested(depth: number): object {
  // The plan computes 240px for a custom block at any width; this one draws 300.
  const custom = (id: string) => ({ id, type: "custom", name: "e2e-slow-settles", props: {} });
  const column = (id: string, direction: string, children: object[]) => ({
    id,
    type: "stack",
    props: { direction },
    children,
  });
  let node: object = column("v", "vertical", [custom("a"), custom("b")]);
  for (let i = 0; i < depth; i++)
    node = column(`s${i}`, "vertical", [
      column(`h${i}`, "horizontal", [node, markdown(`c${i}`, `c${i}`)]),
    ]);
  const half = { layout: { span: 6 } };
  return {
    id: "g",
    type: "grid",
    children: [{ ...node, ...half }, markdown("d", "d", half)],
  };
}

// Only measured heights open the innermost column and place its second block under the first.
for (const depth of [1, 5])
  test(`blocks opened out of ${depth} nested rows are placed by their measured heights`, async ({
    page,
  }) => {
    await page.addInitScript(() =>
      Object.assign(window, { __distillLateMs: 0, __distillLateHeight: 300 }),
    );
    const body = JSON.stringify(doc(nested(depth)));
    await page.route(`**${DOC_PATH}`, (route) =>
      route.fulfill({ body, contentType: "application/json" }),
    );
    await page.goto(
      e2eUrl("clean/pie-chart", { mode: "slides" }) +
        `&scenario=controlled&docUrl=${encodeURIComponent(DOC_PATH)}`,
    );
    await expect(page.locator(ROOT)).toHaveAttribute("data-distill-ready", "true");
    await page.locator("[data-distill-slide-box]").focus();
    const number = page.locator(`${SLIDE} [data-distill-slide-page]`);
    const seen: string[] = [];
    for (;;) {
      const found = await page.locator(SLIDE).evaluate((slide, item) => {
        const frame = slide.getBoundingClientRect();
        const scale = frame.height / 720;
        const boxes = [...slide.querySelectorAll<HTMLElement>(item)].map((e) => {
          const r = e.getBoundingClientRect();
          return {
            ids: [...e.querySelectorAll("[data-distill-block]")].map((b) =>
              b.getAttribute("data-distill-block")!,
            ),
            left: r.left / scale,
            right: r.right / scale,
            top: (r.top - frame.top) / scale,
            bottom: (r.bottom - frame.top) / scale,
          };
        });
        const wrong = boxes.flatMap((a, i) => [
          ...(a.bottom > 648.5 ? [`below the content: ${a.bottom}`] : []),
          ...boxes
            .slice(i + 1)
            .filter(
              (b) =>
                Math.min(a.right, b.right) - Math.max(a.left, b.left) > 1 &&
                Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 1,
            )
            .map((b) => `overlap: top ${b.top}, above bottom ${a.bottom}`),
        ]);
        return { wrong, ids: boxes.flatMap((b) => b.ids) };
      }, ITEM);
      expect(found.wrong).toEqual([]);
      seen.push(...found.ids);
      const [at, count] = (await number.innerText()).split("/").map(Number);
      if (at === count) break;
      await page.keyboard.press("ArrowRight");
      await expect(number).toHaveText(`${at! + 1} / ${count}`);
    }
    expect(seen.filter((id) => id === "a" || id === "b").sort()).toEqual(["a", "b"]);
  });

test("R14 a deck in a shadow root leaves focus outside it alone", async ({ page }) => {
  // The block that shrinks moves the first item of slide 1 to slide 0; the host holds back.
  const shrinks = { id: "shrinks", type: "custom", name: "e2e-shrink-settles", props: {} };
  const paragraphs = Array.from({ length: 40 }, (_, i) => linked(`p${i}`, 100));
  await openShadow(page, [shrinks, ...paragraphs], { lock: 1 });
  // The deck asked for slide 0, and put the focus on its stage for the move.
  await expect(page.locator("[data-distill-slide-box]")).toBeFocused({ timeout: 15_000 });
  await page.evaluate(() => {
    const input = document.createElement("input");
    input.id = "outside";
    document.body.prepend(input);
    input.focus();
    const app = window as unknown as {
      __distillParent: Parent;
      __distill: { stateChanges: object[] };
    };
    app.__distillParent.setState(app.__distill.stateChanges.at(-1)!);
  });
  await expect(page.locator('[data-distill-slide="1"]')).toHaveCount(0);
  await expect(page.locator("#outside")).toBeFocused();
});

// A block the planner widens (its row did not fit one slide) divides its columns over the width it was
// given, not over its share in the document.
test("a widened table and repeat have the columns of the same blocks placed alone", async ({
  page,
}) => {
  const months = ["m1", "m2", "m3", "m4"];
  const trends = ["t1", "t2", "t3", "t4", "t5"];
  const props = {
    columns: ["name", ...trends],
    sparklines: trends.map((key) => ({ key, label: key, columns: months })),
  };
  const table = (id: string) => ({ id, type: "table", dataset: "rows", props });
  const repeat = (id: string) => ({
    id,
    type: "repeat",
    dataset: "rows",
    props: { by: "g", columns: 1, template: { id: `${id}-t`, type: "table", props } },
  });
  const beside = (id: string, children: object[]) => ({
    id,
    type: "stack",
    props: { direction: "horizontal" },
    children,
  });
  await visit(page, {
    version: "1",
    meta: { title: "Widened", locale: "en-US" },
    datasets: {
      rows: {
        type: "inline",
        columns: [
          { key: "g", type: "string", label: "Group" },
          { key: "name", type: "string", label: "Name" },
          ...months.map((key) => ({ key, type: "number", label: key })),
        ],
        rows: Array.from({ length: 40 }, (_, i) => ({
          g: i % 2 ? "b" : "a",
          name: `Item ${i + 1}`,
          ...Object.fromEntries(months.map((key, m) => [key, i + m])),
        })),
      },
    },
    root: {
      id: "root",
      type: "grid",
      children: [
        beside("h", [table("first"), table("second")]),
        table("solo"),
        beside("rh", [repeat("left"), markdown("long", "word ".repeat(600))]),
        repeat("alone"),
      ],
    },
  });
  await ready(page);
  /** The column widths of the first part of a block, on whichever slide it is. */
  const columns = async (id: string) => {
    await page.keyboard.press("Home");
    const head = page.locator(`${SLIDE} [data-distill-block="${id}"] thead tr`).first();
    for (let i = 0; i < 30 && !(await head.isVisible()); i++)
      await page.keyboard.press("ArrowRight");
    return head.evaluate((tr) => Array.from(tr.children, (th) => (th as HTMLElement).offsetWidth));
  };
  await page.locator("[data-distill-slide-box]").focus();
  expect(await columns("first")).toEqual(await columns("solo"));
  expect(await columns("left#1")).toEqual(await columns("alone#1"));
});

test("R14 a deck in a shadow root takes back focus that was lost inside it", async ({ page }) => {
  // The block that grows sits on slide 1, before the link: the slide stays, the link leaves it.
  const slow = { id: "slow", type: "custom", name: "e2e-slow-settles", props: {} };
  await openShadow(page, [
    markdown("fill", "あ".repeat(1500)),
    markdown("first", "い".repeat(100)),
    slow,
    linked("gone", 500),
  ]);
  await expect(page.locator(SLIDE).getByRole("link")).toHaveCount(0, { timeout: 15_000 });
  await expect(page.locator('[data-distill-slide="1"]')).toBeVisible();
  await expect(page.locator("[data-distill-slide-box]")).toBeFocused();
});
