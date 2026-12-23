// A `repeat` on slides (m6.md 3.2): it continues on the next slide at replica row boundaries, and no
// replica is cut by the slide body, on the screen and in slide print.
import { expect, test, type Page } from "@playwright/test";
import { e2eUrl } from "../fixtures/samples.ts";

const DOC_PATH = "/e2e-fixtures/slides-repeat.json";
const ROOT = "[data-distill-ready]";
const SLIDE = "[data-distill-slide]";
const CHART_REPLICA = '[data-distill-block^="charts#"]';
const TABLE_REPLICA = '[data-distill-block^="tables#"]';
const STORES = ["Tokyo", "Osaka", "Nagoya", "Fukuoka", "Sapporo"];
const MONTHS = ["Jan", "Feb", "Mar", "Apr"];
/** The planned height of one chart replica (the card of a chart on a slide). */
const CHART_REPLICA_PX = 320;

const section = (id: string, title: string, child: object) => ({
  id,
  type: "section",
  title,
  children: [child],
});

const repeat = (id: string, template: object) => ({
  id,
  type: "repeat",
  dataset: "sales",
  props: { by: "store", columns: 1, template },
});

const DOC = {
  version: "1",
  meta: { title: "Slides repeat" },
  datasets: {
    sales: {
      type: "inline",
      columns: [
        { key: "store", type: "string", label: "Store" },
        { key: "month", type: "string", label: "Month" },
        { key: "sales", type: "number", label: "Sales" },
      ],
      rows: STORES.flatMap((store, i) =>
        MONTHS.map((month, j) => ({ store, month, sales: (i + 1) * (j + 2) })),
      ),
    },
  },
  root: {
    id: "root",
    type: "grid",
    children: [
      section(
        "s1",
        "Charts",
        repeat("charts", {
          id: "c",
          type: "chart",
          props: { chartType: "bar", x: "month", series: [{ field: "sales" }] },
        }),
      ),
      section("s2", "Tables", repeat("tables", { id: "t", type: "table", props: {} })),
    ],
  },
};

async function open(page: Page, options: Record<string, string> = {}, doc: object = DOC) {
  await page.route(`**${DOC_PATH}`, (route) => route.fulfill({ json: doc }));
  await page.goto(
    e2eUrl("clean/pie-chart", { mode: "slides", ...options }) +
      `&scenario=controlled&docUrl=${encodeURIComponent(DOC_PATH)}`,
  );
  await expect(page.locator(ROOT).first()).toHaveAttribute("data-distill-ready", "true");
}

interface Replica {
  id: string;
  /** Layout height, before the slide is scaled. */
  height: number;
  /** How far it reaches past the box of the slide body, in screen px. */
  past: number;
  /** How far its chart or table reaches past its own frame, in screen px; infinite when it has neither. */
  drawingPast: number;
}

/** Every replica of every slide that is in the DOM. */
const readReplicas = (page: Page, selector: string): Promise<Replica[]> =>
  page.locator(`${SLIDE} ${selector}`).evaluateAll((frames) =>
    frames.map((frame) => {
      let body = frame.parentElement!;
      while (getComputedStyle(body).overflow !== "hidden" || !body.style.height)
        body = body.parentElement!;
      const outer = body.getBoundingClientRect();
      const own = frame.getBoundingClientRect();
      const drawing = frame.querySelector("svg.recharts-surface, table");
      const inner = drawing?.getBoundingClientRect();
      return {
        id: frame.getAttribute("data-distill-block")!,
        height: (frame as HTMLElement).offsetHeight,
        past: Math.max(own.bottom - outer.bottom, own.right - outer.right, outer.top - own.top),
        drawingPast: inner
          ? Math.max(inner.bottom - own.bottom, inner.right - own.right)
          : Number.POSITIVE_INFINITY,
      };
    }),
  );

const slideCount = async (page: Page) =>
  Number(await page.locator("[data-distill-slides]").getAttribute("data-distill-slides"));

/** Walks the screen with the arrow key and returns the replicas of each slide. */
async function walk(page: Page, selector: string): Promise<Replica[][]> {
  const count = await slideCount(page);
  const seen: Replica[][] = [];
  await page.locator("[data-distill-slide-box]").focus();
  for (let i = 0; i < count; i++) {
    await expect(page.locator("[data-distill-slide-page]")).toHaveText(`${i + 1} / ${count}`);
    await expect(page.locator(ROOT).first()).toHaveAttribute("data-distill-ready", "true");
    await expect(page.locator("[data-distill-slide-overflow]")).toHaveCount(0);
    seen.push(await readReplicas(page, selector));
    if (i + 1 < count) await page.keyboard.press("ArrowRight");
  }
  return seen;
}

const ids = (repeatId: string) => STORES.map((_, i) => `${repeatId}#${i + 1}`);

function expectWhole(replicas: Replica[]) {
  for (const replica of replicas) {
    expect(replica.past, replica.id).toBeLessThanOrEqual(0.5);
    expect(replica.drawingPast, replica.id).toBeLessThanOrEqual(0.5);
  }
}

test("a repeat of charts continues slide by slide, one whole replica row at a time", async ({
  page,
}, info) => {
  await open(page);
  const slides = (await walk(page, CHART_REPLICA)).filter((s) => s.length > 0);
  // Two chart cards are higher than a slide body, so each row has its own slide.
  expect(slides.map((s) => s.map((r) => r.id))).toEqual(ids("charts").map((id) => [id]));
  expectWhole(slides.flat());
  for (const replica of slides.flat())
    expect(Math.abs(replica.height - CHART_REPLICA_PX), replica.id).toBeLessThanOrEqual(1);
  await info.attach("last slide", { body: await page.screenshot(), contentType: "image/png" });
});

test("a repeat of tables continues slide by slide and draws every replica once", async ({
  page,
}) => {
  await open(page);
  const slides = (await walk(page, TABLE_REPLICA)).filter((s) => s.length > 0);
  expect(slides.length).toBeGreaterThan(1);
  expect(slides.flat().map((r) => r.id)).toEqual(ids("tables"));
  expectWhole(slides.flat());
});

test("slide print stacks the same plan with every replica whole", async ({ page }) => {
  await open(page);
  const count = await slideCount(page);
  await open(page, { target: "print" });
  await expect(page.locator(SLIDE)).toHaveCount(count);
  for (const [repeatId, selector] of [
    ["charts", CHART_REPLICA],
    ["tables", TABLE_REPLICA],
  ] as const) {
    const replicas = await readReplicas(page, selector);
    expect(replicas.map((r) => r.id)).toEqual(ids(repeatId));
    expectWhole(replicas);
  }
});

/** A document of one section over `datasets` (default: the sales of `DOC`). */
const docOf = (child: object, datasets: object = DOC.datasets) => ({
  version: "1",
  meta: { title: "Slides repeat" },
  datasets,
  root: { id: "root", type: "grid", children: [section("s1", "Part", child)] },
});

/** A repeat beside a text in a horizontal stack: it is planned whole, on one slide. */
const beside = (child: object) => ({
  id: "row",
  type: "stack",
  props: { direction: "horizontal" },
  children: [child, { id: "text", type: "markdown", props: { content: "Text" } }],
});

const BAR = {
  id: "c",
  type: "chart",
  props: { chartType: "bar", x: "month", series: [{ field: "sales" }] },
};

test("replica charts with legends of different heights are drawn without an update loop", async ({
  page,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("console", (message) => {
    if (message.type() === "error") errors.push(message.text());
  });
  const categories = (store: string, count: number) =>
    Array.from({ length: count }, (_, i) => ({
      store,
      month: `A rather long category name ${i + 1}`,
      sales: i + 1,
    }));
  const datasets = {
    sales: {
      ...DOC.datasets.sales,
      rows: [...categories("Tokyo", 2), ...categories("Osaka", 8)],
    },
  };
  const pie = repeat("pies", {
    id: "c",
    type: "chart",
    props: { chartType: "pie", x: "month", series: [{ field: "sales" }] },
  });
  Object.assign(pie.props, { columns: 2 });
  await open(page, {}, docOf(pie, datasets));
  await expect(
    page.locator(`${SLIDE} [data-distill-block^="pies#"] svg.recharts-surface`).first(),
  ).toBeAttached();
  // long enough for a loop to reach React's update limit
  await page.waitForTimeout(500);
  expect(errors).toEqual([]);
});

test("charts of a repeat inside a container are drawn at the planned height", async ({ page }) => {
  const one = repeat("nested", BAR);
  Object.assign(one.props, { columns: 1, values: ["Tokyo"] });
  for (const target of ["screen", "print"]) {
    await open(page, { target }, docOf(beside(one)));
    const replicas = await readReplicas(page, '[data-distill-block^="nested#"]');
    expect(replicas.map((r) => r.id)).toEqual(["nested#1"]);
    expectWhole(replicas);
    expect(Math.abs(replicas[0]!.height - CHART_REPLICA_PX), target).toBeLessThanOrEqual(1);
  }
});

test("a custom replica taller than the fallback height is neither clipped nor overlapping", async ({
  page,
}) => {
  await page.addInitScript(() => {
    (window as { __distillLateMs?: number }).__distillLateMs = 100;
  });
  const custom = repeat("own", { id: "x", type: "custom", name: "e2e-slow-settles", props: {} });
  await open(page, {}, docOf(custom));
  const slides = (await walk(page, '[data-distill-block^="own#"]')).filter((s) => s.length > 0);
  // Two 400 px blocks are higher than a slide body.
  expect(slides.map((s) => s.map((r) => r.id))).toEqual(ids("own").map((id) => [id]));
  for (const replica of slides.flat()) {
    expect(replica.past, replica.id).toBeLessThanOrEqual(0.5);
    expect(replica.height, replica.id).toBeGreaterThanOrEqual(400);
  }
});

test("a move to the next part of a repeat is announced", async ({ page }) => {
  await open(page, {}, docOf(repeat("charts", BAR)));
  const count = await slideCount(page);
  const live = page.locator("[data-distill-slides-live]");
  await page.locator("[data-distill-slide-box]").focus();
  for (let i = 2; i <= count; i++) {
    await page.keyboard.press("ArrowRight");
    await expect(live).toContainText(`${i} of ${count}`);
  }
});

test("a repeat drawn as one fallback card takes one slide", async ({ page }) => {
  const datasets = {
    sales: { type: "ref", sourceKey: "nothing", columns: DOC.datasets.sales.columns },
  };
  const table = repeat("tables", { id: "t", type: "table", props: {} });
  Object.assign(table.props, { columns: 1, values: STORES });
  await open(page, { noResolvers: "1", target: "print" }, docOf(table, datasets));
  await expect(page.locator(SLIDE)).toHaveCount(1);
});
