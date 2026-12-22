// mode="slides": the document is planned into 16:9 slides (m4.md 3.1-3.4). The screen draws one slide,
// print stacks all of them, and both plan the same slides.
import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { e2eUrl } from "../fixtures/samples.ts";

const DOC_PATH = "/e2e-fixtures/slides-render.json";
const ROOT = "[data-distill-ready]";
const SLIDE = "[data-distill-slide]";

const ref = (sourceKey: string) => ({
  type: "ref",
  sourceKey,
  columns: [
    { key: "name", label: "Name", type: "string" },
    { key: "amount", label: "Amount", type: "number" },
  ],
});

const table = (id: string, dataset: string, extra: object = {}) => ({
  id,
  type: "table",
  title: id,
  dataset,
  ...extra,
});

const markdown = (id: string, content: string) => ({ id, type: "markdown", props: { content } });

const section = (id: string, title: string, children: object[], template?: string) => ({
  id,
  type: "section",
  title,
  ...(template ? { layout: { slides: { template } } } : {}),
  children,
});

const chart = (id: string) => ({
  id,
  type: "chart",
  title: id,
  dataset: "monthly",
  props: { chartType: "bar", x: "k", series: [{ field: "v", label: "v" }] },
});

const LONG_TEXT = Array.from({ length: 40 }, (_, i) => `Paragraph ${i + 1} of a long text.`).join(
  "\n\n",
);

const DOC = {
  version: "1",
  meta: { title: "Slides render", locale: "ja", confidentiality: "Internal" },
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
    big: ref("big"),
    second: ref("second"),
  },
  root: {
    id: "root",
    type: "grid",
    children: [
      section("s1", "表紙", [markdown("m1", "期間の概要")], "cover"),
      section(
        "s2",
        "概要",
        [
          {
            id: "k",
            type: "kpi_grid",
            props: {
              items: [
                { label: "A", value: 1 },
                { label: "B", value: 2 },
              ],
            },
          },
          chart("c1"),
        ],
        "kpi-chart",
      ),
      section("s3", "構成", [markdown("m2", "左"), markdown("m3", "右")], "two-column"),
      section("s4", "推移", [chart("c2"), markdown("m4", "補足")], "hero"),
      section("s5", "明細", [table("bigTable", "big")]),
      section("s6", "補足", [
        markdown("m5", "短い"),
        { id: "br", type: "page_break" },
        markdown("m6", LONG_TEXT),
        table("secondTable", "second", { print: { maxRows: 5 } }),
      ]),
    ],
  },
};

const TITLES = [
  "1 表紙",
  "2 概要",
  "3 構成",
  "4 推移",
  "4 推移（続き 2/2）",
  "5 明細",
  "5 明細（続き 2/3）",
  "5 明細（続き 3/3）",
  "6 補足",
  "6 補足（続き 2/3）",
  "6 補足（続き 3/3）",
];

interface Probe {
  ready: boolean;
  errors: number;
  resolverCalls: { sourceKey: string }[];
}
const probe = (page: Page) =>
  page.evaluate(() => (window as unknown as { __distill: Probe }).__distill);

async function open(page: Page, options: Record<string, string | number> = {}) {
  await page.route(`**${DOC_PATH}`, (route) => route.fulfill({ json: DOC }));
  await page.goto(
    e2eUrl("clean/pie-chart", { mode: "slides", rows: 30, ...options }) +
      `&scenario=controlled&docUrl=${encodeURIComponent(DOC_PATH)}`,
  );
  await expect(page.locator(ROOT).first()).toHaveAttribute("data-distill-ready", "true");
}

async function goTo(page: Page, slide: number) {
  await page.evaluate((index) => {
    (
      window as unknown as { __distillParent: { setState(s: object): void } }
    ).__distillParent.setState({ switch: {}, sort: {}, slide: index });
  }, slide);
  await expect(page.locator(`[data-distill-slide="${slide}"]`)).toBeVisible();
  await expect(page.locator(ROOT).first()).toHaveAttribute("data-distill-ready", "true");
}

interface Seen {
  title: string;
  rows: number;
}

const readSlides = (page: Page): Promise<Seen[]> =>
  page.locator(SLIDE).evaluateAll((slides) =>
    slides.map((slide) => ({
      title: slide.getAttribute("data-distill-slide-title") ?? "",
      rows: slide.querySelectorAll("[data-distill-table] tbody tr").length,
    })),
  );

/** Walks the screen slide by slide. */
async function screenSlides(page: Page): Promise<Seen[]> {
  const count = Number(
    await page.locator("[data-distill-slides]").getAttribute("data-distill-slides"),
  );
  const seen: Seen[] = [];
  for (let i = 0; i < count; i++) {
    await goTo(page, i);
    await expect(page.locator(SLIDE)).toHaveCount(1);
    seen.push(...(await readSlides(page)));
  }
  return seen;
}

test("screen draws one slide of the planned deck with titles, footer and table rows", async ({
  page,
}) => {
  await open(page);
  await expect(page.locator("[data-distill-slides]")).toHaveAttribute(
    "data-distill-slides",
    String(TITLES.length),
  );
  const seen = await screenSlides(page);
  expect(seen.map((s) => s.title)).toEqual(TITLES);
  // 30 rows over three slides, then 5 of the 30 rows of the second table (maxRows).
  expect(seen.slice(5, 8).reduce((sum, s) => sum + s.rows, 0)).toBe(30);
  expect(seen[10]!.rows).toBe(5);
  await expect(page.locator("[data-distill-slide-page]")).toHaveText("11 / 11");
  await expect(page.locator(SLIDE)).toContainText("他 25 件");
  await goTo(page, 0);
  await expect(page.locator(SLIDE)).toContainText("Internal");
});

test("an index past the end shows the last slide", async ({ page }) => {
  await open(page);
  await page.evaluate(() => {
    (
      window as unknown as { __distillParent: { setState(s: object): void } }
    ).__distillParent.setState({ switch: {}, sort: {}, slide: 99 });
  });
  await expect(page.locator(`[data-distill-slide="${TITLES.length - 1}"]`)).toBeVisible();
});

test("every table is fetched before ready, those of other slides included", async ({ page }) => {
  await open(page);
  const { resolverCalls } = await probe(page);
  expect(new Set(resolverCalls.map((c) => c.sourceKey))).toEqual(new Set(["big", "second"]));
});

test("print stacks the same slides as the screen walks", async ({ page }) => {
  await open(page);
  const screen = await screenSlides(page);
  await open(page, { target: "print" });
  await expect(page.locator(SLIDE)).toHaveCount(TITLES.length);
  expect(await readSlides(page)).toEqual(screen);
});

test("three renders give identical slides, at any container width", async ({ page }) => {
  const renders: string[][] = [];
  for (const width of [1280, 702, 1280]) {
    await open(page, { target: "print", width });
    await expect(page.locator(SLIDE)).toHaveCount(TITLES.length);
    renders.push(await page.locator(SLIDE).allInnerTexts());
  }
  expect(renders[1]).toEqual(renders[0]);
  expect(renders[2]).toEqual(renders[0]);
});

test("no measuring stage or duplicate id is left", async ({ page }) => {
  await open(page, { target: "print" });
  await expect(page.locator("[data-distill-slide-stage]")).toHaveCount(0);
  const duplicates = await page.evaluate(() => {
    const ids = [...document.querySelectorAll("[id]")].map((el) => el.id);
    return ids.filter((id, i) => ids.indexOf(id) !== i);
  });
  expect(duplicates).toEqual([]);
});

test("a failing resolver settles with a bounded number of calls", async ({ page }) => {
  await open(page, { failResolvers: 1 });
  const first = (await probe(page)).resolverCalls.length;
  expect(first).toBeLessThanOrEqual(4);
  await page.waitForTimeout(1000);
  expect((await probe(page)).resolverCalls.length).toBe(first);
  await page.evaluate(() => {
    (
      window as unknown as { __distillParent: { setState(s: object): void } }
    ).__distillParent.setState({
      switch: {},
      sort: { bigTable: [{ field: "amount", direction: "asc" }] },
    });
  });
  await page.waitForTimeout(1500);
  const sorted = (await probe(page)).resolverCalls.length;
  expect(sorted).toBeLessThanOrEqual(first + 4);
  await page.waitForTimeout(1000);
  expect((await probe(page)).resolverCalls.length).toBe(sorted);
  await expect(page.locator(ROOT).first()).toHaveAttribute("data-distill-ready", "true");
});

test("retry on a failed slide table refetches and the deck is planned again", async ({ page }) => {
  await open(page, { failResolvers: 1 });
  await goTo(page, 5);
  const slide = page.locator(SLIDE);
  const retry = slide.getByRole("button", { name: "再試行" });
  await expect(retry).toBeVisible();
  await expect(slide.locator("[data-distill-table] tbody tr")).toHaveCount(0);
  const before = (await probe(page)).resolverCalls.length;
  await page.evaluate(() => {
    (window as unknown as { __distillHeal: boolean }).__distillHeal = true;
  });
  await retry.click();
  await expect(slide).toHaveAttribute("data-distill-slide-title", "5 明細");
  await expect(slide.locator("[data-distill-table] tbody tr").first()).toBeVisible();
  expect((await probe(page)).resolverCalls.length).toBeGreaterThan(before);
  await goTo(page, 7);
  await expect(slide).toHaveAttribute("data-distill-slide-title", "5 明細（続き 3/3）");
});

test("a failed slide table offers no retry in print", async ({ page }) => {
  await open(page, { failResolvers: 1, target: "print" });
  await expect(page.locator(SLIDE).first()).toBeVisible();
  await expect(page.locator(SLIDE).getByRole("button", { name: "再試行" })).toHaveCount(0);
});

test("axe: a slide on screen has no WCAG 2.1 A/AA violations", async ({ page }) => {
  await open(page);
  for (const slide of [0, 1, 5]) {
    await goTo(page, slide);
    const results = await new AxeBuilder({ page })
      .include(ROOT)
      .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
      .analyze();
    expect(results.violations.map((v) => v.id)).toEqual([]);
  }
});
