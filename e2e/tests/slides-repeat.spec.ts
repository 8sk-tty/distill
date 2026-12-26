// A `repeat` on slides (m6.md 3.2): it continues on the next slide at replica row boundaries, and no
// replica is cut by the slide body, on the screen and in slide print.
import { expect, test, type Page } from "@playwright/test";
import { PLANS, refRepeat } from "../fixtures/repeat.ts";
import { e2eUrl } from "../fixtures/samples.ts";
import { WIDE_DOC } from "../fixtures/sparklines.ts";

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

async function open(
  page: Page,
  options: Record<string, string> = {},
  doc: object = DOC,
  timeout?: number,
) {
  await page.route(`**${DOC_PATH}`, (route) => route.fulfill({ json: doc }));
  await page.goto(
    e2eUrl("clean/pie-chart", { mode: "slides", ...options }) +
      `&scenario=controlled&docUrl=${encodeURIComponent(DOC_PATH)}`,
  );
  const ready = page.locator(ROOT).first();
  await expect(ready).toHaveAttribute("data-distill-ready", "true", timeout ? { timeout } : {});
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

test("a custom replica that settles after the measuring wait is planned again", async ({
  page,
}) => {
  // The measuring stage waits 3 s for a block to settle; these settle after 4 s.
  await page.addInitScript(() => {
    (window as { __distillLateMs?: number }).__distillLateMs = 4000;
  });
  const custom = repeat("own", { id: "x", type: "custom", name: "e2e-slow-settles", props: {} });
  // Ready only once the blocks of the drawn slide have settled too.
  await open(page, {}, docOf(custom), 15_000);
  // Planned at the fallback height first (two per slide), then one per slide at 400 px.
  await expect.poll(() => slideCount(page)).toBe(STORES.length);
  // Each slide walked to mounts its block anew: it need not load for 4 s again.
  await page.evaluate(() => {
    (window as { __distillLateMs?: number }).__distillLateMs = 0;
  });
  const slides = (await walk(page, '[data-distill-block^="own#"]')).filter((s) => s.length > 0);
  expect(slides.map((s) => s.map((r) => r.id))).toEqual(ids("own").map((id) => [id]));
  for (const replica of slides.flat()) {
    expect(replica.past, replica.id).toBeLessThanOrEqual(0.5);
    expect(replica.height, replica.id).toBeGreaterThanOrEqual(400);
  }
});

/**
 * A `blockHeader` slot by title (slides-repeat.html): "Osaka" has 100 px below the default header,
 * "Tokyo" a 4 px header in place of its 22 px title line.
 */
const HEADED_PX: Record<string, number> = {
  "charts#1": CHART_REPLICA_PX - 22 + 4,
  "charts#2": CHART_REPLICA_PX + 100,
};

async function openHeaded(page: Page, doc: object) {
  await page.route(`**${DOC_PATH}`, (route) => route.fulfill({ json: doc }));
  await page.goto(`/slides-repeat.html?${new URLSearchParams({ doc: DOC_PATH })}`);
  await expect(page.locator(ROOT).first()).toHaveAttribute("data-distill-ready", "true");
}

function expectPlanned(replicas: Replica[]) {
  for (const replica of replicas) {
    const planned = HEADED_PX[replica.id] ?? CHART_REPLICA_PX;
    expect
      .soft(
        Math.abs(replica.height - planned),
        `${replica.id} is ${replica.height}px, planned ${planned}px`,
      )
      .toBeLessThanOrEqual(1);
  }
}

test("each replica chart is drawn at the height its row was planned with", async ({ page }) => {
  await openHeaded(page, docOf(repeat("charts", BAR)));
  const slides = (await walk(page, CHART_REPLICA)).filter((s) => s.length > 0);
  expect(slides.flat().map((r) => r.id)).toEqual(ids("charts"));
  expectWhole(slides.flat());
  expectPlanned(slides.flat());
});

test("a header shorter than the default one shortens its replica chart", async ({ page }) => {
  const one = repeat("charts", BAR);
  Object.assign(one.props, { values: ["Tokyo"] });
  await openHeaded(page, docOf(one));
  const replicas = await readReplicas(page, CHART_REPLICA);
  expect(replicas.map((r) => r.id)).toEqual(["charts#1"]);
  expectPlanned(replicas);
});

test("replica charts inside a container are drawn at their rows' heights", async ({ page }) => {
  const two = repeat("charts", BAR);
  Object.assign(two.props, { values: ["Tokyo", "Osaka"], columns: 1 });
  // Two rows are higher than a slide body: the row is opened and the repeat is divided between its rows.
  await openHeaded(page, docOf(beside(two)));
  const slides = (await walk(page, CHART_REPLICA)).filter((s) => s.length > 0);
  expect(slides.map((s) => s.map((r) => r.id))).toEqual([["charts#1"], ["charts#2"]]);
  expectWhole(slides.flat());
  expectPlanned(slides.flat());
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

/** The mock `urlHandler` of the e2e page answers 12 rows, a store each. */
const URL_DATASETS = {
  sales: {
    type: "url",
    url: "https://example.com/sales.json",
    columns: DOC.datasets.sales.columns,
  },
};
const URL_REPLICAS = 12;

/** The codes of all that `onError` got: those of a `diagnostics` event, else the code of the event itself. */
const errorCodes = (page: Page) =>
  page.evaluate(() =>
    (
      window as unknown as {
        __distill: { events: { code?: string; diagnostics?: { code: string }[] }[] };
      }
    ).__distill.events.flatMap((e) => (e.diagnostics ?? [e]).map((d) => d.code)),
  );

const urlIds = (repeatId: string) =>
  Array.from({ length: URL_REPLICAS }, (_, i) => `${repeatId}#${i + 1}`);

for (const [name, template] of [
  ["charts", BAR],
  ["tables", { id: "t", type: "table", props: {} }],
] as const) {
  test(`a url repeat of ${name} without values is planned again once its rows arrive`, async ({
    page,
  }) => {
    const doc = docOf(repeat("own", template), URL_DATASETS);
    await open(page, {}, doc);
    const slides = (await walk(page, '[data-distill-block^="own#"]')).filter((s) => s.length > 0);
    expect(slides.flat().map((r) => r.id)).toEqual(urlIds("own"));
    expectWhole(slides.flat());
    expect(await errorCodes(page)).not.toContain("slide_block_overflow");
    await open(page, { target: "print" }, doc);
    await expect(page.locator(`${SLIDE} [data-distill-block^="own#"]`)).toHaveCount(URL_REPLICAS);
    expectWhole(await readReplicas(page, '[data-distill-block^="own#"]'));
    expect(await errorCodes(page)).not.toContain("slide_block_overflow");
  });
}

for (const [name, values, count] of [
  ["without values", undefined, URL_REPLICAS],
  ["with values", ["Store 1", "Store 2"], 2],
] as const) {
  test(`custom replicas of a url repeat ${name} are measured once its rows are in`, async ({
    page,
  }) => {
    await page.addInitScript(() => {
      (window as { __distillLateMs?: number }).__distillLateMs = 100;
    });
    const custom = repeat("own", { id: "x", type: "custom", name: "e2e-slow-settles", props: {} });
    if (values) Object.assign(custom.props, { values });
    await open(page, {}, docOf(custom, URL_DATASETS));
    const slides = (await walk(page, '[data-distill-block^="own#"]')).filter((s) => s.length > 0);
    // Two 400 px blocks are higher than a slide body.
    expect(slides.map((s) => s.map((r) => r.id))).toEqual(
      urlIds("own")
        .slice(0, count)
        .map((id) => [id]),
    );
    for (const replica of slides.flat()) {
      expect(replica.past, replica.id).toBeLessThanOrEqual(0.5);
      expect(replica.height, replica.id).toBeGreaterThanOrEqual(400);
    }
  });
}

test("a ref repeat draws every replica whole, on screen and in slide print", async ({ page }) => {
  const ROWS = '[data-distill-block^="by-plan#"]';
  await open(page, { rows: "8" }, refRepeat);
  const slides = (await walk(page, ROWS)).filter((s) => s.length > 0);
  expect(slides.flat().map((r) => r.id)).toEqual(PLANS.map((_, i) => `by-plan#${i + 1}`));
  expectWhole(slides.flat());
  await open(page, { rows: "8", target: "print" }, refRepeat);
  await expect(page.locator(`${SLIDE} ${ROWS}`)).toHaveCount(PLANS.length);
  expectWhole(await readReplicas(page, ROWS));
  expect(await errorCodes(page)).not.toContain("slide_block_overflow");
});

test("three columns put three replicas in one row, planned as one row", async ({ page }) => {
  const charts = repeat("charts", BAR);
  Object.assign(charts.props, { columns: 3 });
  await open(page, {}, docOf(charts));
  const slides = (await walk(page, CHART_REPLICA)).filter((s) => s.length > 0);
  const all = ids("charts");
  // Two rows of cards are higher than a slide body.
  expect(slides.map((s) => s.map((r) => r.id))).toEqual([all.slice(0, 3), all.slice(3)]);
  expectWhole(slides.flat());
});

/** The height and place of the repeat's own frame on each part, and the text of its title and note. */
const readParts = (page: Page) =>
  page.locator(`${SLIDE} [data-distill-block="charts"]`).evaluateAll((frames) =>
    frames.map((frame) => {
      let body = frame.parentElement!;
      while (getComputedStyle(body).overflow !== "hidden" || !body.style.height)
        body = body.parentElement!;
      const scale = body.getBoundingClientRect().height / body.offsetHeight;
      return {
        height: (frame as HTMLElement).offsetHeight,
        past: (frame.getBoundingClientRect().bottom - body.getBoundingClientRect().bottom) / scale,
        title: frame.querySelector("h2, h3, h4")?.textContent ?? null,
        note: /\d+ more rows|他 \d+ 件/.test(frame.textContent!),
      };
    }),
  );

for (const [name, title, head] of [
  ["a title", "Stores", 38],
  ["a title of two lines", "A long title of a repeat that does not fit on one line ".repeat(4), 60],
] as const) {
  test(`${name} is counted on every part, the omitted note on the last`, async ({ page }) => {
    const charts = { ...repeat("charts", BAR), title };
    Object.assign(charts.props, { max: 2 });
    await open(page, { target: "print" }, docOf(charts));
    const parts = await readParts(page);
    expect(parts.map((p) => p.note)).toEqual([false, true]);
    expect(parts.map((p) => p.title?.trim())).toEqual([title.trim(), title.trim()]);
    for (const part of parts) expect(part.past).toBeLessThanOrEqual(0.5);
    // the omitted note is 20 px with a 16 px gap above it
    for (const [i, expected] of [head + 320, head + 320 + 36].entries())
      expect(
        Math.abs(parts[i]!.height - expected),
        `part ${i + 1} is ${parts[i]!.height}px`,
      ).toBeLessThanOrEqual(1);
  });
}

for (const [name, template, extra] of [
  ["charts", BAR, {}],
  // no title over the charts: a chart under the 200 px header leaves no room for one
  ["tables", { id: "t", type: "table", props: {} }, { title: "Stores" }],
] as const) {
  test(`a taller blockHeader slot is planned for a repeat of ${name}`, async ({ page }) => {
    const doc = docOf({ ...repeat("own", template), ...extra });
    await page.route(`**${DOC_PATH}`, (route) => route.fulfill({ json: doc }));
    await page.goto(`/slides-gaps.html?${new URLSearchParams({ doc: DOC_PATH, header: "tall" })}`);
    await expect(page.locator(ROOT).first()).toHaveAttribute("data-distill-ready", "true");
    const slides = (await walk(page, '[data-distill-block^="own#"]')).filter((s) => s.length > 0);
    expect(slides.flat().map((r) => r.id)).toEqual(ids("own"));
    expectWhole(slides.flat());
  });
}

/** `repeat` and the text under it: the planner put the text one gap under the height it planned. */
const followed = (of: object) => ({
  ...DOC,
  datasets: {
    ...DOC.datasets,
    none: { ...DOC.datasets.sales, rows: [] },
    noneUrl: { ...URL_DATASETS.sales, url: "https://example.com/none.json" },
  },
  root: {
    id: "root",
    type: "grid",
    children: [of, { id: "after", type: "markdown", props: { content: "After" } }],
  },
});

/** The drawn height of the repeat's slide item, and the height the plan gave it. */
const plannedAndDrawn = async (page: Page) => {
  const item = (id: string) =>
    page.locator(`${SLIDE} [data-distill-slide-item]`).filter({
      has: page.locator(`[data-distill-block="${id}"]`),
    });
  const top = (id: string) => item(id).evaluate((el) => (el as HTMLElement).offsetTop);
  return {
    drawn: await item("charts").evaluate((el) => (el as HTMLElement).offsetHeight),
    planned: (await top("after")) - (await top("charts")) - 16,
  };
};

const DESCRIBED = { title: "Stores", description: "Sales of every store" };

for (const [name, extra, props, drawnPx] of [
  ["a title and a description", DESCRIBED, { values: ["Nagoya"] }, 22 + 4 + 20 + 16 + 320],
  ["no replicas", DESCRIBED, {}, 82],
  ["no replicas and a tall blockEmpty slot", { title: "Tall empty" }, {}, 22 + 16 + 300],
  ["no replicas from a url and a tall blockEmpty slot", { title: "Tall empty" }, {}, 22 + 16 + 300],
] as const) {
  test(`a repeat with ${name} is planned as tall as it is drawn`, async ({ page }) => {
    const of = { ...repeat("charts", BAR), ...extra };
    Object.assign(of.props, props);
    if (name.startsWith("no replicas")) of.dataset = name.includes("url") ? "noneUrl" : "none";
    await openHeaded(page, followed(of));
    const { drawn, planned } = await plannedAndDrawn(page);
    expect(Math.abs(drawn - drawnPx), `drawn ${drawn}px`).toBeLessThanOrEqual(1);
    expect(Math.abs(planned - drawn), `planned ${planned}px, drawn ${drawn}px`).toBeLessThanOrEqual(
      1,
    );
  });
}

test("a header slot is told the repeat's id, never a replica's", async ({ page }) => {
  await openHeaded(page, docOf(repeat("charts", BAR)));
  await walk(page, CHART_REPLICA);
  const told = await page.evaluate(() => [
    ...(window as unknown as { __headerIds: Set<string> }).__headerIds,
  ]);
  expect(told).toEqual(["charts"]);
});

/** A vertical stack of one: inside another container it is not flattened, and nor is its repeat. */
const inStack = (child: object) => ({ id: "inner", type: "stack", children: [child] });

/** Where the slide does not flatten a stack: the repeat is not the slide's item. */
const CONTAINERS: readonly (readonly [string, (child: object) => object])[] = [
  ["a horizontal stack", beside],
  [
    "a switch",
    (child) => ({
      id: "sw",
      type: "switch",
      props: { control: "tabs" },
      children: [child, { id: "other", type: "markdown", props: { content: "Other" } }],
    }),
  ],
  ...(["two-column", "hero"] as const).map(
    (template) =>
      [
        `the first child of a ${template} section`,
        (child: object) => ({
          id: "templated",
          type: "section",
          title: "Templated",
          layout: { slides: { template } },
          children: [child, { id: "text", type: "markdown", props: { content: "Text" } }],
        }),
      ] as const,
  ),
];

/** How far each chart reaches past its replica's frame, in layout px. */
const chartsPast = (page: Page) =>
  page.locator(`${SLIDE} ${CHART_REPLICA}`).evaluateAll((frames) =>
    frames.map((frame) => {
      const own = frame.getBoundingClientRect();
      const scale = own.width / (frame as HTMLElement).offsetWidth;
      const drawing = frame.querySelector("svg.recharts-surface")!.getBoundingClientRect();
      return (drawing.right - own.right) / scale;
    }),
  );

for (const [where, wrap] of CONTAINERS) {
  test(`replica charts side by side in a stack in ${where} stay inside their cells`, async ({
    page,
  }) => {
    for (const columns of [3, 2]) {
      const charts = repeat("charts", BAR);
      Object.assign(charts.props, { columns, values: STORES.slice(0, columns) });
      for (const target of ["screen", "print"]) {
        await open(page, { target }, docOf(wrap(inStack(charts))));
        await expect(page.locator(`${SLIDE} ${CHART_REPLICA} svg.recharts-surface`)).toHaveCount(
          columns,
        );
        for (const past of await chartsPast(page))
          expect.soft(past, `${columns} columns, ${target}`).toBeLessThanOrEqual(0.5);
      }
    }
  });
}

/** Nine data columns and two sparklines: room on a whole slide, none in half or a third of one. */
const WIDE_TABLE = {
  id: "t",
  type: "table",
  props: { sparklines: WIDE_DOC.root.children[0]!.props.sparklines },
};

for (const [where, wrap, whole] of [
  ["a section", (child: object) => child, true],
  ["a stack in a horizontal stack", (child: object) => beside(inStack(child)), false],
] as const) {
  test(`replica tables in ${where} give up fixed sparkline columns by their own width`, async ({
    page,
  }) => {
    for (const columns of [1, 2, 3]) {
      const tables = { ...repeat("tables", WIDE_TABLE), dataset: "wide" };
      Object.assign(tables.props, { by: "name", columns, values: ["Item 1"] });
      for (const target of ["screen", "print"]) {
        await open(page, { target }, docOf(wrap(tables), WIDE_DOC.datasets));
        const table = page.locator(`${SLIDE} ${TABLE_REPLICA} table[data-distill-table]`);
        await expect(table).toHaveCount(1);
        await expect
          .soft(table.locator("colgroup"), `${columns} columns, ${target}`)
          .toHaveCount(columns === 1 && whole ? 1 : 0);
      }
    }
  });
}

test("a custom replica that grows when sorted is planned again, and only it", async ({ page }) => {
  const custom = repeat("own", { id: "x", type: "custom", name: "e2e-sort-grows", props: {} });
  await open(page, {}, docOf(custom));
  await page.evaluate(() => {
    (window as { __distillStageMounts?: string[] }).__distillStageMounts = [];
  });
  await page.locator(`${SLIDE} [data-distill-block="own#1"] button`).click();
  await expect
    .poll(async () => (await readReplicas(page, '[data-distill-block="own#1"]'))[0]?.height)
    .toBeGreaterThanOrEqual(400);
  const measured = () =>
    page.evaluate(
      () => (window as unknown as { __distillStageMounts: string[] }).__distillStageMounts,
    );
  await expect.poll(measured).toContain(STORES[0]);
  const slides = (await walk(page, '[data-distill-block^="own#"]')).filter((s) => s.length > 0);
  expect(slides.flat().map((r) => r.id)).toEqual(ids("own"));
  for (const replica of slides.flat()) expect(replica.past, replica.id).toBeLessThanOrEqual(0.5);
  expect([...new Set(await measured())]).toEqual([STORES[0]]);
});

const LONG_ROWS = 40;
const LONG_STORES = ["Tokyo", "Osaka"];
/** Two replica tables side by side, each with more rows than a slide holds. */
const longRepeat = () => {
  const node = repeat("long", { id: "t", type: "table", props: {} });
  Object.assign(node.props, { columns: 2, values: LONG_STORES });
  return docOf(node, {
    sales: {
      ...DOC.datasets.sales,
      rows: LONG_STORES.flatMap((store) =>
        Array.from({ length: LONG_ROWS }, (_, i) => ({ store, month: `Row ${i + 1}`, sales: i })),
      ),
    },
  });
};

/** What each replica table of `scope` shows: its rows, its omitted line and whether the slide cuts it. */
const readCutTables = (page: Page, scope: string) =>
  page.locator(`${scope} [data-distill-block^="long#"]`).evaluateAll((frames) =>
    frames.map((frame) => {
      let body = frame.parentElement!;
      while (getComputedStyle(body).overflow !== "hidden" || !body.style.height)
        body = body.parentElement!;
      const line = [...frame.querySelectorAll("*")].find(
        (el) => el.children.length === 0 && /^[\d,]+ more rows$/.test(el.textContent ?? ""),
      );
      return {
        rows: frame.querySelectorAll("tbody tr").length,
        line: line?.textContent ?? "",
        linePast: line
          ? line.getBoundingClientRect().bottom - body.getBoundingClientRect().bottom
          : Number.POSITIVE_INFINITY,
        height: (frame as HTMLElement).offsetHeight,
      };
    }),
  );

async function expectCutWithCount(page: Page, scope: string) {
  await expect(page.locator(`${scope} [data-distill-block^="long#"]`)).toHaveCount(
    LONG_STORES.length,
  );
  const tables = await readCutTables(page, scope);
  for (const table of tables) {
    expect(table.rows).toBeGreaterThan(0);
    expect(table.rows).toBeLessThan(LONG_ROWS);
    expect(table.line).toBe(`${LONG_ROWS - table.rows} more rows`);
    expect(table.linePast).toBeLessThanOrEqual(0.5);
    expect(table.height).toBe(tables[0]!.height);
  }
}

test("a replica table with more rows than a slide holds says how many are left out", async ({
  page,
}) => {
  await open(page, {}, longRepeat());
  await expectCutWithCount(page, SLIDE);
  expect(await errorCodes(page)).toContain("slide_block_overflow");
});

test("presenting a deck keeps the left-out count of its replica tables", async ({ page }) => {
  await open(page, {}, longRepeat());
  await page.evaluate(() =>
    (
      window as unknown as { __distillParent: { startPresenting(): void } }
    ).__distillParent.startPresenting(),
  );
  await expectCutWithCount(page, SLIDE);
});

for (const route of ["direct", "button", "ctrl-p"] as const) {
  test(`slide print (${route}) keeps the left-out count of replica tables`, async ({ page }) => {
    await page.addInitScript(() => {
      window.print = () => {};
    });
    await open(page, route === "direct" ? { target: "print" } : {}, longRepeat());
    let scope = SLIDE;
    if (route === "button") {
      scope = `[data-distill-print-copy] ${SLIDE}`;
      await page.evaluate(() => {
        void (window as unknown as { __distillParent: { print(): void } }).__distillParent.print();
      });
      await expect(page.locator(scope).first()).toBeAttached({ timeout: 30_000 });
      await page.emulateMedia({ media: "print" });
    }
    if (route === "ctrl-p") {
      // The print tree of Ctrl+P is built by the `beforeprint` listener.
      await page.evaluate(() => window.dispatchEvent(new Event("beforeprint")));
      await page.emulateMedia({ media: "print" });
    }
    await expectCutWithCount(page, scope);
  });
}

test("a resolver table of a repeat says how many rows are left out", async ({ page }) => {
  await page.goto(e2eUrl("clean/m6-repeat-ref", { mode: "slides" }));
  await expect(page.locator(ROOT).first()).toHaveAttribute("data-distill-ready", "true");
  const tables = page.locator(`${SLIDE} [data-distill-block^="by-plan#"]`);
  await expect(tables).toHaveCount(2);
  for (const table of await tables.all())
    await expect(table.getByText(/^[\d,]+ more rows$/)).toBeInViewport({ ratio: 0.99 });
});

/** `rows` rows for each of `stores`. */
const salesOf = (
  stores: readonly string[],
  rows: number,
  extra: (i: number, s: string) => object,
) =>
  stores.flatMap((store) =>
    Array.from({ length: rows }, (_, i) => ({
      store,
      month: `Row ${i + 1}`,
      sales: i,
      ...extra(i, store),
    })),
  );

/** What each replica table draws: its data rows, its last row and its omitted line. */
const readKeptRows = (page: Page) =>
  page.locator(`${SLIDE} [data-distill-block^="long#"]`).evaluateAll((frames) =>
    frames.map((frame) => {
      const rows = [...frame.querySelectorAll("tbody tr")];
      const line = [...frame.querySelectorAll("*")].find(
        (el) => el.children.length === 0 && /^[\d,]+ more rows$/.test(el.textContent ?? ""),
      );
      let body = frame.parentElement!;
      while (getComputedStyle(body).overflow !== "hidden" || !body.style.height)
        body = body.parentElement!;
      return {
        data: rows.filter((r) => !r.hasAttribute("data-distill-group-heading")).length,
        endsWithHeading: rows.at(-1)!.hasAttribute("data-distill-group-heading"),
        omitted: Number(/\d+/.exec(line?.textContent ?? "")?.[0] ?? 0),
        linePast: line
          ? line.getBoundingClientRect().bottom - body.getBoundingClientRect().bottom
          : Number.POSITIVE_INFINITY,
      };
    }),
  );

async function expectEveryRowCounted(page: Page) {
  await expect(page.locator(`${SLIDE} [data-distill-block^="long#"]`)).toHaveCount(
    LONG_STORES.length,
  );
  const tables = await readKeptRows(page);
  for (const table of tables) {
    expect(table.data).toBeGreaterThan(0);
    expect(table.data + table.omitted).toBe(LONG_ROWS);
    expect(table.endsWithHeading).toBe(false);
    expect(table.linePast).toBeLessThanOrEqual(0.5);
  }
}

test("slide print counts the rows of replica tables beside a text that is too tall", async ({
  page,
}) => {
  const long = repeat("long", { id: "t", type: "table", props: {} });
  Object.assign(long.props, { columns: 2, values: LONG_STORES });
  const half = { layout: { colSpan: 6 } };
  const doc = docOf(long, {
    sales: { ...DOC.datasets.sales, rows: salesOf(LONG_STORES, LONG_ROWS, () => ({})) },
  });
  const content = Array.from({ length: 30 }, (_, i) => `Line ${i + 1}`).join("\n\n");
  Object.assign(doc.root.children[0]!, {
    children: [
      { ...long, ...half },
      { id: "text", type: "markdown", props: { content }, ...half },
    ],
  });
  await open(page, { target: "print" }, doc);
  await expectEveryRowCounted(page);
});

/** Paragraphs that fit a slide once, and not twice. */
const PARAGRAPHS = Array.from({ length: 9 }, (_, i) => `Line ${i + 1}`).join("\n\n");

/** A slide of these blocks side by side in one cell, with the long tables of `LONG_STORES`. */
const stackedDoc = (...children: object[]) =>
  docOf(
    { id: "row", type: "stack", props: { direction: "horizontal" }, children },
    { sales: { ...DOC.datasets.sales, rows: salesOf(LONG_STORES, LONG_ROWS, () => ({})) } },
  );

const storeRepeat = (id: string, props: object) => {
  const made = repeat(id, { id: `${id}-t`, type: "table", props: {} });
  Object.assign(made.props, props);
  return made;
};

test("slide print counts the rows of replica tables beside a stack that is too tall", async ({
  page,
}) => {
  const text = (id: string) => ({ id, type: "markdown", props: { content: PARAGRAPHS } });
  const side = { id: "side", type: "stack", children: [text("first"), text("second")] };
  await open(
    page,
    { target: "print" },
    stackedDoc(storeRepeat("long", { columns: 2, values: LONG_STORES }), side),
  );
  await expectEveryRowCounted(page);
});

test("slide print leaves a repeat the rows it has room for beside a taller one", async ({
  page,
}) => {
  const one = storeRepeat("one", { values: LONG_STORES.slice(0, 1) });
  await open(
    page,
    { target: "print" },
    stackedDoc(storeRepeat("long", { columns: 1, values: LONG_STORES }), one),
  );
  await expectEveryRowCounted(page);
  const kept = await readKeptRows(page);
  const single = await page.locator(`${SLIDE} [data-distill-block^="one#"] tbody tr`).count();
  expect(single).toBeGreaterThan(kept[0]!.data * 2);
  const past = await page.locator(`${SLIDE} [data-distill-block^="one#"]`).evaluate((frame) => {
    let body = frame.parentElement!;
    while (getComputedStyle(body).overflow !== "hidden" || !body.style.height)
      body = body.parentElement!;
    return frame.getBoundingClientRect().bottom - body.getBoundingClientRect().bottom;
  });
  expect(past).toBeLessThanOrEqual(0.5);
});

test("slide print never ends a cut replica table on a group heading", async ({ page }) => {
  const long = repeat("long", { id: "t", type: "table", props: { groupBy: { field: "region" } } });
  Object.assign(long.props, { columns: 2, values: LONG_STORES });
  // Groups of one row; the second store starts with a group of two, so that the headings of the two
  // tables sit at indexes of different parity and one of them falls on the last row that fits.
  const region = (i: number, store: string) => ({
    region: `Area ${store === LONG_STORES[1] ? Math.max(i, 1) : i + 1}`,
  });
  const columns = [
    ...DOC.datasets.sales.columns,
    { key: "region", type: "string", label: "Region" },
  ];
  const rows = salesOf(LONG_STORES, LONG_ROWS, region);
  await open(
    page,
    { target: "print" },
    docOf(long, { sales: { ...DOC.datasets.sales, columns, rows } }),
  );
  await expectEveryRowCounted(page);
});
