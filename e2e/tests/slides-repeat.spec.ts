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

async function open(page: Page, options: Record<string, string> = {}) {
  await page.route(`**${DOC_PATH}`, (route) => route.fulfill({ json: DOC }));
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
