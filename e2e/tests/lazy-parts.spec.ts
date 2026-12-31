// The parts of the library that a page reads later (design v1/m10-rc7.md chapters 2 and 4): the chart drawing and the
// slide plan. Their files are delayed or refused here, as a slow network or a removed deploy does.
import { expect, test, type Page, type Route } from "@playwright/test";
import { e2eUrl, type PageOptions } from "../fixtures/samples.ts";

const DOC_PATH = "/e2e-fixtures/lazy-parts.json";
const CHARTS = /\/recharts-chart-[^/]*\.js/;
const DECK = /\/deck-[^/]*\.js/;
const NOT_LOADED = "This chart was not loaded. Use the print button to print it";
const ROOT = "[data-distill-root]";
const block = (id: string) => `[data-distill-block="${id}"]`;
const DRAWN = "svg.recharts-surface";

interface Probe {
  /** Ids of the blocks with a drawn chart, read in a Ctrl+P that comes in the same task as `onReady`. */
  __atReady?: string[];
  __distill: {
    ready: boolean;
    errors: number;
    readyCount: number;
    events: { kind: string; blockId?: string; diagnostics?: { code: string }[] }[];
  };
  __distillParent: { setState(state: unknown): void; print(): unknown };
  __swapAdapters(variant: string): void;
}

const chart = (id: string, extra: object = {}) => ({
  id,
  type: "chart",
  title: id,
  dataset: "d",
  props: { chartType: "bar", x: "month", series: [{ field: "sales" }] },
  ...extra,
});
const text = (id: string) => ({ id, type: "markdown", props: { content: `Text of ${id}` } });
const section = (id: string, children: object[], props: object = {}) => ({
  id,
  type: "section",
  title: id,
  props,
  children,
});
const closed = (id: string, children: object[]) =>
  section(id, children, { collapsible: true, defaultOpen: false });

const documentOf = (children: object[], extra: object = {}) => ({
  version: "1",
  meta: { title: "Lazy parts", locale: "en-US", timezone: "UTC" },
  datasets: {
    d: {
      type: "inline",
      columns: [
        { key: "month", label: "Month", type: "string" },
        { key: "sales", label: "Sales", type: "number" },
      ],
      rows: [
        { month: "Jan", sales: 10 },
        { month: "Feb", sales: 30 },
      ],
    },
  },
  root: { id: "root", type: "grid", children },
  ...extra,
});

async function open(page: Page, body: object, options: PageOptions = {}, query = "") {
  await page.route(`**${DOC_PATH}`, (route) => route.fulfill({ json: body }));
  await page.goto(
    `${e2eUrl("clean/pie-chart", { width: 1280, ...options })}` +
      `&docUrl=${encodeURIComponent(DOC_PATH)}${query}`,
  );
}

/** Holds a file back until `release` is called; `asked` counts the requests. */
async function holdBack(page: Page, file: RegExp) {
  const waiting: Route[] = [];
  const state = { asked: 0, open: false };
  await page.route(file, async (route) => {
    state.asked += 1;
    if (state.open) await route.continue();
    else waiting.push(route);
  });
  return {
    state,
    async release() {
      state.open = true;
      await Promise.all(waiting.splice(0).map((route) => route.continue()));
    },
  };
}

/** Refuses the first `times` requests of a file. */
async function refuse(page: Page, file: RegExp, times: number) {
  const state = { asked: 0, left: times };
  await page.route(file, async (route) => {
    state.asked += 1;
    if (state.left > 0) {
      state.left -= 1;
      await route.fulfill({ status: 404, body: "gone" });
    } else await route.continue();
  });
  return state;
}

const probe = (page: Page) => page.evaluate(() => (window as unknown as Probe).__distill);
const ready = (page: Page) =>
  page.waitForFunction(() => (window as unknown as Probe).__distill?.ready === true);
const beforePrint = (page: Page) =>
  page.evaluate(() => void window.dispatchEvent(new Event("beforeprint")));
const afterPrint = (page: Page) =>
  page.evaluate(() => void window.dispatchEvent(new Event("afterprint")));
const drawnIds = (page: Page) =>
  page.evaluate(
    (drawn) => [
      ...new Set(
        [...document.querySelectorAll(`[data-distill-block] ${drawn}`)].map((svg) =>
          svg.closest("[data-distill-block]")!.getAttribute("data-distill-block"),
        ),
      ),
    ],
    DRAWN,
  );

/** Presses Ctrl+P (its event) as soon as the document says it is ready, before any other task runs. */
async function printAtReady(page: Page) {
  await page.addInitScript((drawn) => {
    const observer = new MutationObserver(() => {
      if (!document.querySelector('[data-distill-root][data-distill-ready="true"]')) return;
      observer.disconnect();
      window.dispatchEvent(new Event("beforeprint"));
      const ids = [...document.querySelectorAll(`[data-distill-block] ${drawn}`)].map((svg) =>
        svg.closest("[data-distill-block]")!.getAttribute("data-distill-block")!,
      );
      (window as unknown as Probe).__atReady = [...new Set(ids)];
    });
    observer.observe(document, { subtree: true, childList: true, attributes: true });
  }, DRAWN);
}
const atReady = async (page: Page) => {
  await page.waitForFunction(() => (window as unknown as Probe).__atReady !== undefined);
  return page.evaluate(() => (window as unknown as Probe).__atReady!);
};

test.describe("Ctrl+P right after onReady draws a chart that is not on the screen", () => {
  const repeated = {
    id: "far",
    type: "repeat",
    dataset: "d",
    props: { by: "month", columns: 1, template: chart("each") },
  };
  const cases: [name: string, body: object, options: PageOptions, charts: string[]][] = [
    ["in a closed section", documentOf([closed("s", [chart("c")])]), {}, ["c"]],
    [
      "under a tab that is not selected",
      documentOf([
        {
          id: "tabs",
          type: "switch",
          props: { control: "tabs", label: "Tabs", defaultValue: "a" },
          children: [
            { id: "a", type: "grid", title: "A", children: [text("t")] },
            { id: "b", type: "grid", title: "B", children: [chart("c")] },
          ],
        },
      ]),
      {},
      ["c"],
    ],
    [
      "in a repeat below the screen",
      documentOf([...Array.from({ length: 60 }, (_, i) => text(`t${i}`)), repeated]),
      {},
      ["far#1", "far#2"],
    ],
    [
      "on another slide",
      documentOf([section("s1", [text("t")]), section("s2", [chart("c")])]),
      { mode: "slides" },
      ["c"],
    ],
    [
      "hidden on a narrow screen",
      documentOf([text("t"), chart("c", { layout: { narrow: { hidden: true } } })]),
      { width: 390 },
      ["c"],
    ],
  ];
  for (const [name, body, options, charts] of cases) {
    test(name, { tag: "@cross-browser" }, async ({ page }) => {
      const held = await holdBack(page, CHARTS);
      await printAtReady(page);
      await open(page, body, options);
      await expect.poll(() => held.state.asked).toBe(1);
      await expect(page.locator(ROOT).first()).toBeVisible();
      // long enough for a document that does not wait to say it is ready
      await page.waitForTimeout(500);
      expect((await probe(page))?.ready ?? false).toBe(false);
      await held.release();
      expect(await atReady(page)).toEqual(charts);
      expect((await probe(page)).errors).toBe(0);
    });
  }

  test("shown by a filter", async ({ page }) => {
    const held = await holdBack(page, CHARTS);
    await open(
      page,
      documentOf([text("t"), chart("c", { when: [{ filter: "f", op: "set" }] })], {
        filters: [{ id: "f", type: "search", bindings: [] }],
      }),
      {},
      "&scenario=controlled",
    );
    await ready(page);
    expect(held.state.asked).toBe(0);
    await page.evaluate(() =>
      (window as unknown as Probe).__distillParent.setState({
        switch: {},
        sort: {},
        filters: { f: "x" },
      }),
    );
    await expect.poll(() => held.state.asked).toBe(1);
    await expect(page.locator(ROOT).first()).not.toHaveAttribute("data-distill-ready", "true");
    await held.release();
    await expect(page.locator(ROOT).first()).toHaveAttribute("data-distill-ready", "true");
    await beforePrint(page);
    expect(await drawnIds(page)).toContain("c");
  });
});

test("Ctrl+P before the drawing is read puts a sentence where the chart goes @cross-browser", async ({
  page,
}) => {
  const held = await holdBack(page, CHARTS);
  await open(page, documentOf([chart("c")]));
  await expect.poll(() => held.state.asked).toBe(1);
  await expect(page.locator(block("c")).first()).toBeAttached();
  await beforePrint(page);
  await expect(page.getByText(NOT_LOADED).first()).toBeAttached();
  await afterPrint(page);
  await expect(page.getByText(NOT_LOADED)).toHaveCount(0);
  await held.release();
  await ready(page);
  await expect(page.locator(`${block("c")} ${DRAWN}`)).toBeVisible();
  expect(await probe(page)).toMatchObject({ errors: 0, readyCount: 1 });
});

test.describe("the drawing cannot be read", () => {
  const reported = async (page: Page) => {
    const { events } = await probe(page);
    return {
      render: events.filter((event) => event.kind === "render").map((event) => event.blockId),
      codes: events.flatMap((event) => event.diagnostics ?? []).map((entry) => entry.code),
    };
  };

  test("once: the automatic second read draws it, and nothing is told @cross-browser", async ({
    page,
  }) => {
    const state = await refuse(page, CHARTS, 1);
    await open(page, documentOf([chart("c")]));
    await ready(page);
    await expect(page.locator(`${block("c")} ${DRAWN}`)).toBeVisible();
    expect(state.asked).toBe(2);
    expect((await probe(page)).errors).toBe(0);
    expect(await reported(page)).toEqual({ render: [], codes: [] });
  });

  test("a chart that appears later reads it again and brings the failed ones back @cross-browser", async ({
    page,
  }) => {
    await refuse(page, CHARTS, 2);
    await open(page, documentOf([chart("a"), chart("b"), closed("More", [chart("c")])]));
    await ready(page);
    await expect(page.locator(DRAWN)).toHaveCount(0);
    expect((await probe(page)).errors).toBe(2);
    expect((await reported(page)).render.toSorted()).toEqual(["a", "b"]);

    await page.getByRole("button", { name: "More" }).click();
    for (const id of ["a", "b", "c"])
      await expect(page.locator(`${block(id)} ${DRAWN}`)).toBeVisible();
    expect((await reported(page)).render).toHaveLength(2);
  });

  test("with the only chart in a closed section, it is told once", async ({ page }) => {
    await refuse(page, CHARTS, 2);
    await open(page, documentOf([text("t"), closed("s", [chart("c")])]));
    await ready(page);
    expect(await probe(page)).toMatchObject({ errors: 1, readyCount: 1 });
    expect((await reported(page)).codes).toEqual(["chart_adapter_error"]);
  });
});

test("read after readyTimeout, the chart is drawn without a second onReady", async ({ page }) => {
  const held = await holdBack(page, CHARTS);
  await open(page, documentOf([chart("c")]), {}, "&readyTimeout=1000");
  await ready(page);
  expect(await probe(page)).toMatchObject({ errors: 1, readyCount: 1 });
  await held.release();
  await expect(page.locator(`${block("c")} ${DRAWN}`)).toBeVisible();
  expect(await probe(page)).toMatchObject({ errors: 1, readyCount: 1 });
});

test("a page that draws every chart with its own adapter does not read the drawing", async ({
  page,
}) => {
  const held = await holdBack(page, CHARTS);
  await open(page, documentOf([chart("c")]), {}, "&fakeAdapter=svg");
  await ready(page);
  await expect(page.locator(`${block("c")} svg[data-fake-adapter]`)).toBeVisible();
  expect(held.state.asked).toBe(0);
});

test("with an adapter for some of the types, the others are read and drawn", async ({ page }) => {
  const held = await holdBack(page, CHARTS);
  const line = chart("l", {
    props: { chartType: "line", x: "month", series: [{ field: "sales" }] },
  });
  await open(page, documentOf([chart("c"), line]), {}, "&fakeAdapter=svg");
  await expect(page.locator(`${block("c")} svg[data-fake-adapter]`)).toBeVisible();
  await expect.poll(() => held.state.asked).toBe(1);
  await held.release();
  await ready(page);
  await expect(page.locator(`${block("l")} ${DRAWN}`)).toBeVisible();
  expect((await probe(page)).errors).toBe(0);
});

test("changing from an own adapter to the built-in one reads the drawing then", async ({
  page,
}) => {
  const held = await holdBack(page, CHARTS);
  await open(page, documentOf([chart("c")]), {}, "&fakeAdapter=svg");
  await ready(page);
  await page.evaluate(() => (window as unknown as Probe).__swapAdapters("none"));
  await expect.poll(() => held.state.asked).toBe(1);
  await expect(page.locator(ROOT).first()).not.toHaveAttribute("data-distill-ready", "true");
  await held.release();
  await expect(page.locator(`${block("c")} ${DRAWN}`)).toBeVisible();
  await expect(page.locator(ROOT).first()).toHaveAttribute("data-distill-ready", "true");
  expect((await probe(page)).errors).toBe(0);
});

test.describe("the slide plan", () => {
  const slides = documentOf([section("s1", [text("t")]), section("s2", [chart("c")])]);
  /** Presses the print button; resolves with what is on the paper when the browser is asked to print. */
  const print = async (page: Page) => {
    await page.evaluate(() => {
      window.print = () => {
        const paper = document.querySelector("[data-distill-print-copy]");
        document.body.setAttribute("data-printed", paper?.textContent ?? "");
      };
      void (window as unknown as Probe).__distillParent.print();
    });
    await expect(page.locator("body[data-printed]")).toHaveCount(1, { timeout: 30_000 });
    return (await page.locator("body").getAttribute("data-printed")) ?? "";
  };

  test("the print button reads it again after a failure", async ({ page }) => {
    const state = await refuse(page, DECK, 2);
    await open(page, slides, { mode: "slides" });
    await ready(page);
    expect(state.asked).toBe(2);
    await expect(page.getByText("Text of t")).toHaveCount(0);
    expect(await print(page)).toContain("Text of t");
    expect(state.asked).toBe(3);
  });

  test("the print button waits for a late one", async ({ page }) => {
    const held = await holdBack(page, DECK);
    await open(page, slides, { mode: "slides" }, "&readyTimeout=1000");
    await ready(page);
    const printed = print(page);
    await held.release();
    expect(await printed).toContain("Text of t");
  });

  test("read late with a block that never settles, the time is counted once", async ({ page }) => {
    const never = { id: "n", type: "custom", name: "e2e-never-settles", title: "n", props: {} };
    const held = await holdBack(page, DECK);
    const body = documentOf([section("s1", [text("t"), never]), section("s2", [chart("c")])]);
    await open(page, body, { mode: "slides" }, "&scenario=controlled&readyTimeout=3000");
    await expect.poll(() => held.state.asked).toBe(1);
    const from = Date.now();
    await page.waitForTimeout(1500);
    await held.release();
    await ready(page);
    // The measuring gave up before `onReady` did, so the slides are there: its time runs from the start, not from
    // the arrival.
    expect(await page.locator("[data-distill-slides]").getAttribute("data-distill-slides")).toBe(
      "2",
    );
    expect(Date.now() - from).toBeLessThan(4000);
    await expect(page.getByText("Text of t").first()).toBeVisible();
    expect(await probe(page)).toMatchObject({ errors: 1, readyCount: 1 });
  });

  for (const target of [undefined, "print"] as const) {
    const where = target ?? "screen";
    test(`${where}: read late, onReady waits for it @cross-browser`, async ({ page }) => {
      const held = await holdBack(page, DECK);
      await open(page, slides, { mode: "slides", target });
      await expect.poll(() => held.state.asked).toBe(1);
      await page.waitForTimeout(500);
      expect((await probe(page))?.ready ?? false).toBe(false);
      await held.release();
      await ready(page);
      await expect(page.getByText("Text of t").first()).toBeVisible();
      expect(await probe(page)).toMatchObject({ errors: 0, readyCount: 1 });
    });

    test(`${where}: not readable, one error and no exception @cross-browser`, async ({ page }) => {
      const thrown: Error[] = [];
      page.on("pageerror", (error) => thrown.push(error));
      await refuse(page, DECK, 2);
      await open(page, slides, { mode: "slides", target });
      await ready(page);
      const { errors, readyCount, events } = await probe(page);
      expect({ errors, readyCount }).toEqual({ errors: 1, readyCount: 1 });
      const told = events.filter((event) => event.kind === "render");
      expect(told.map((event) => event.blockId)).toEqual(["root"]);
      expect(thrown).toEqual([]);
    });

    test(`${where}: read after readyTimeout, the slides are drawn without a second onReady`, async ({
      page,
    }) => {
      const held = await holdBack(page, DECK);
      await open(page, slides, { mode: "slides", target }, "&readyTimeout=1000");
      await ready(page);
      expect(await probe(page)).toMatchObject({ errors: 1, readyCount: 1 });
      await held.release();
      await expect(page.getByText("Text of t").first()).toBeVisible();
      expect(await probe(page)).toMatchObject({ errors: 1, readyCount: 1 });
    });
  }
});
