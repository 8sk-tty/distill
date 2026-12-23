// M6: the public chart adapter API (design v1/m6.md 3.1). A second adapter (plain SVG, given with the
// `chartAdapters` prop: apps/playground/src/e2e/chart-adapter-fixture.tsx) draws on screen and in the three print
// routes, and what a document writes reaches it as text only.
import { expect, test, type Page } from "@playwright/test";
import { e2eUrl } from "../fixtures/samples.ts";

const DOC_PATH = "/e2e-fixtures/chart-adapter.json";
const ROOT = "[data-distill-root]";
const DRAWN = "svg[data-fake-adapter]";
const block = (id: string) => `[data-distill-block="${id}"]`;
const ATTACK = "<img src=x onerror=alert(1)>";

/** What the fake adapter records (chart-adapter-fixture.tsx). */
interface Recorded {
  __fakeAdapter?: {
    renders: { blockId: string; slices?: { label: string }[]; onSettled: unknown }[];
    settled: string[];
  };
}

const columns = (seriesLabel: string, columnLabel: string) => [
  { key: "month", label: columnLabel, type: "string" },
  { key: "plan", label: "Plan", type: "string" },
  { key: "sales", label: seriesLabel, type: "number" },
  { key: "cost", label: "Cost", type: "number" },
];
const rows = (cell: string) => [
  // cannot be drawn as a slice: `rowIndex` of the slices behind it must still point at `rows`
  { month: "Jan", plan: "A", sales: null, cost: 1 },
  { month: cell, plan: "B", sales: 30, cost: 2 },
  { month: "Mar", plan: "C", sales: 20, cost: 3 },
];
const bar = {
  id: "bar",
  type: "chart",
  title: "Bar",
  dataset: "d",
  props: {
    chartType: "bar",
    x: "month",
    series: [{ field: "sales" }, { field: "cost" }],
    referenceLines: [{ value: 10, label: "target" }],
  },
};
const pie = {
  id: "pie",
  type: "chart",
  title: "Pie",
  dataset: "d",
  props: { chartType: "pie", x: "month", series: [{ field: "sales" }] },
};
const documentOf = (
  children: object[],
  text = { series: "Sales", column: "Month", cell: "Feb" },
) => ({
  version: "1",
  meta: { title: "Adapter", locale: "en-US", timezone: "UTC" },
  datasets: {
    d: { type: "inline", columns: columns(text.series, text.column), rows: rows(text.cell) },
  },
  root: { id: "root", type: "grid", children },
});

async function open(
  page: Page,
  body: object,
  variant: string,
  extra: { mode?: "slides" | "report"; target?: "print" } = {},
) {
  await page.route(`**${DOC_PATH}`, (route) => route.fulfill({ json: body }));
  await page.goto(
    `${e2eUrl("clean/pie-chart", { width: 1280, ...extra })}&fakeAdapter=${variant}` +
      `&docUrl=${encodeURIComponent(DOC_PATH)}`,
  );
}

const ready = (page: Page) =>
  expect(page.locator(ROOT).first()).toHaveAttribute("data-distill-ready", "true", {
    timeout: 30_000,
  });
const settled = (page: Page, id: string) =>
  expect(page.locator(`${block(id)} [data-distill-chart]`)).toHaveAttribute(
    "data-distill-settled",
    "success",
  );

const diagnostics = (page: Page) =>
  page.evaluate(() =>
    (
      window as unknown as {
        __distill: { events: { diagnostics?: { code: string; message: string }[] }[] };
      }
    ).__distill.events.flatMap((e) => e.diagnostics ?? []),
  );
const codes = async (page: Page) => (await diagnostics(page)).map((d) => d.code);
const errors = (page: Page) =>
  page.evaluate(() => (window as unknown as { __distill: { errors: number } }).__distill.errors);

test("the fake adapter draws bar and pie on screen; the document is ready", async ({ page }) => {
  await open(page, documentOf([bar, pie]), "svg");
  await ready(page);
  await settled(page, "bar");
  await settled(page, "pie");
  await expect(page.locator(`${block("bar")} ${DRAWN} [data-fake-reference]`)).toHaveCount(1);
  await expect(page.locator(".recharts-surface")).toHaveCount(0);
  expect(await errors(page)).toBe(0);
  // the first row has no value for the pie
  expect(await codes(page)).toEqual(["chart_value_skipped"]);
});

test("a legend toggle hides the slice the adapter draws, and `rowIndex` points at the row", async ({
  page,
}) => {
  await open(page, documentOf([pie]), "svg");
  await ready(page);
  const marks = page.locator(`${block("pie")} ${DRAWN} [data-fake-mark]`);
  await expect(marks).toHaveCount(2);
  // the first row has no value: the slices are those of rows 1 and 2
  await expect(marks.nth(0)).toHaveAttribute("data-row-index", "1");
  await expect(marks.nth(0)).toHaveAttribute("data-label", "Feb");
  await expect(marks.nth(1)).toHaveAttribute("data-row-index", "2");

  const legend = page.locator(`${block("pie")} [data-distill-legend-item]`);
  await expect(legend).toHaveCount(2);
  await legend.first().click();
  await expect(legend.first()).toHaveAttribute("aria-pressed", "false");
  await expect(marks).toHaveCount(1);
  await expect(marks).toHaveAttribute("data-row-index", "2");
  await settled(page, "pie");
});

test("the legend lists the slices the adapter got; a draw keeps one `onSettled`", async ({
  page,
}) => {
  await open(page, documentOf([bar, pie]), "svg");
  await ready(page);
  const slices = await page.evaluate(() =>
    (
      (window as unknown as Recorded).__fakeAdapter?.renders
        .filter((r) => r.blockId === "pie")
        .at(-1)?.slices ?? []
    ).map((slice) => slice.label),
  );
  expect(slices).toEqual(["Feb", "Mar"]);
  await expect(page.locator(`${block("pie")} [data-distill-legend-item]`)).toHaveText(slices);

  const draws = () =>
    page.evaluate(() => {
      const state = (window as unknown as Recorded).__fakeAdapter;
      return ["bar", "pie"].map((id) => [
        new Set(state?.renders.filter((r) => r.blockId === id).map((r) => r.onSettled)).size,
        state?.settled.filter((done) => done === id).length,
      ]);
    });
  const before = await draws();
  // one function per draw
  expect(before.map(([functions]) => functions)).toEqual([1, 1]);
  await page.evaluate(() =>
    (window as unknown as { __distillParent: { rerender(): void } }).__distillParent.rerender(),
  );
  await page.evaluate(
    () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))),
  );
  expect(await draws()).toEqual(before);
});

test("an adapter that throws gives the fallback; the other chart is still drawn", async ({
  page,
}) => {
  await open(page, documentOf([bar, pie]), "throw");
  await ready(page);
  // the fallback of the block stands where the chart was
  await expect(page.locator(block("bar"))).toBeVisible();
  await expect(page.locator(`${block("bar")} [data-distill-chart]`)).toHaveCount(0);
  await settled(page, "pie");
  expect(await errors(page)).toBe(1);
  expect(await codes(page)).toContain("chart_adapter_error");
});

test("`supportsOption` false gives `chart_option_unsupported` with the option name", async ({
  page,
}) => {
  await open(page, documentOf([bar]), "unsupported");
  await ready(page);
  await settled(page, "bar");
  const found = (await diagnostics(page)).filter((d) => d.code === "chart_option_unsupported");
  expect(found).toHaveLength(1);
  expect(found[0]?.message).toContain("referenceLines");
});

for (const variant of ["svg", "canvas"] as const) {
  test(`${variant}: target="print" draws with the adapter and is ready`, async ({ page }) => {
    await open(page, documentOf([bar, pie]), variant, { target: "print" });
    await ready(page);
    await expect(page.locator(DRAWN)).toHaveCount(2);
    for (const drawn of await page.locator(DRAWN).all()) {
      await expect(drawn).toHaveAttribute("data-target", "print");
      await expect(drawn).toHaveAttribute("data-color-scheme", "light");
    }
    expect(await errors(page)).toBe(0);
  });

  test(`${variant}: the print button's copy draws with the adapter and is ready`, async ({
    page,
  }) => {
    await page.addInitScript(() => {
      window.print = () => {
        const copy = document.querySelector("[data-distill-print-copy]");
        document.body.dataset["printed"] = JSON.stringify({
          ready: copy?.getAttribute("data-distill-ready"),
          drawn: [...(copy?.querySelectorAll("svg[data-fake-adapter]") ?? [])].map(
            (el) => `${el.getAttribute("data-target")} ${el.getAttribute("data-color-scheme")}`,
          ),
        });
      };
    });
    await open(page, documentOf([bar, pie]), variant);
    await ready(page);
    await page.evaluate(
      () =>
        void (
          window as unknown as { __distillParent: { print(): Promise<void> } }
        ).__distillParent.print(),
    );
    await expect(page.locator("body[data-printed]")).toHaveCount(1, { timeout: 30_000 });
    const printed = JSON.parse((await page.locator("body").getAttribute("data-printed")) ?? "{}");
    expect(printed).toEqual({ ready: "true", drawn: ["print light", "print light"] });
  });

  test(`${variant}: Ctrl+P on a dark page draws with the adapter in light colours`, async ({
    page,
  }) => {
    await open(page, documentOf([bar, pie]), variant);
    await ready(page);
    const lightBg = await page.locator(DRAWN).first().getAttribute("data-bg");
    await page.evaluate(() => document.documentElement.classList.add("dark"));
    await expect(page.locator(DRAWN).first()).toHaveAttribute("data-color-scheme", "dark");
    await page.evaluate(() => window.dispatchEvent(new Event("beforeprint")));
    await expect(page.locator(`${DRAWN}[data-color-scheme="light"]`)).toHaveCount(2);
    if (variant === "canvas") {
      expect(lightBg).toMatch(/^#[0-9a-f]{6}$/);
      await expect(page.locator(DRAWN).first()).toHaveAttribute("data-bg", lightBg ?? "");
    }
    expect(await codes(page)).not.toContain("chart_adapter_error");
  });
}

test("slides with `needsResolvedColor`: ready, and the chart of a later slide is drawn", async ({
  page,
}) => {
  const body = documentOf([
    {
      id: "s1",
      type: "section",
      title: "Text",
      children: [{ id: "m", type: "markdown", props: { content: "text" } }],
    },
    { id: "s2", type: "section", title: "Chart", children: [bar] },
  ]);
  await open(page, body, "canvas", { mode: "slides" });
  await ready(page);
  await page.evaluate(() =>
    (
      window as unknown as { __distillParent: { goToSlide(i: number): void } }
    ).__distillParent.goToSlide(1),
  );
  const drawn = page.locator(`[data-distill-slide="1"] ${DRAWN}`).first();
  await expect(drawn).toBeVisible();
  await expect(drawn.locator("[data-fake-mark]").first()).toHaveAttribute("fill", /^#[0-9a-f]{6}$/);
  expect(await errors(page)).toBe(0);
  expect(await codes(page)).not.toContain("chart_adapter_error");
});

test("Ctrl+P on a dark deck draws a template heatmap of an off-screen slide in light colours", async ({
  page,
}) => {
  const body = documentOf([
    {
      id: "s1",
      type: "section",
      title: "Text",
      children: [{ id: "m", type: "markdown", props: { content: "text" } }],
    },
    {
      id: "s2",
      type: "section",
      title: "Heat",
      children: [
        {
          id: "by-plan",
          type: "repeat",
          dataset: "d",
          props: {
            by: "plan",
            values: ["B"],
            template: {
              id: "heat",
              type: "chart",
              props: {
                chartType: "heatmap",
                x: "month",
                y: "plan",
                series: [{ field: "cost" }],
                alt: "Cost by month.",
              },
            },
          },
        },
      ],
    },
  ]);
  await open(page, body, "canvas", { mode: "slides" });
  await ready(page);
  await page.evaluate(() => document.documentElement.classList.add("dark"));
  await page.evaluate(() => window.dispatchEvent(new Event("beforeprint")));
  const drawn = page.locator(`[data-distill-slide="1"] ${DRAWN}[data-fake-adapter="heatmap"]`);
  await expect(drawn).toBeAttached();
  await expect(drawn).toHaveAttribute("data-color-scheme", "light");
  const bg = (await drawn.getAttribute("data-bg")) ?? "";
  // light: every channel of the resolved background is high
  expect(bg).toMatch(/^#[c-f][0-9a-f][c-f][0-9a-f][c-f][0-9a-f]$/);
  expect(await codes(page)).not.toContain("chart_adapter_error");
});

test("markup in a series name, a column label and a cell is drawn as text", async ({ page }) => {
  const dialogs: string[] = [];
  page.on("dialog", (dialog) => {
    dialogs.push(dialog.message());
    void dialog.dismiss();
  });
  const text = { series: ATTACK, column: ATTACK, cell: ATTACK };
  await open(page, documentOf([bar, pie], text), "svg");
  await ready(page);
  await settled(page, "bar");
  await settled(page, "pie");
  const drawn = page.locator(`${block("bar")} ${DRAWN}`);
  await expect(drawn.locator("[data-fake-series]").first()).toHaveText(ATTACK);
  await expect(drawn.locator("[data-fake-category]").nth(1)).toHaveText(ATTACK);
  await expect(drawn.locator("text").first()).toHaveText(ATTACK);
  await expect(page.locator(`${block("pie")} ${DRAWN} [data-fake-mark]`).first()).toHaveAttribute(
    "data-label",
    ATTACK,
  );
  await expect(page.locator("img")).toHaveCount(0);
  expect(dialogs).toEqual([]);
});

// An explicit band scale makes Recharts take one tick per cell unless the axis is given its categories. With one
// column they all sit at one place, and the two it keeps have the same key.
test("the built-in heatmap gives React no duplicate tick keys", async ({ page }) => {
  const warnings: string[] = [];
  page.on("console", (message) => {
    if (message.text().includes("same key")) warnings.push(message.text().slice(-30));
  });
  const cells = Array.from({ length: 40 }, (_, y) => [
    { hour: "c0", store: `Store ${y + 1}`, v: y },
  ]).flat();
  const heatmap = {
    version: "1",
    meta: { title: "Heatmap", locale: "en-US", timezone: "UTC" },
    datasets: {
      d: {
        type: "inline",
        columns: [
          { key: "hour", label: "Hour", type: "string" },
          { key: "store", label: "Store", type: "string" },
          { key: "v", label: "Value", type: "number" },
        ],
        rows: cells,
      },
    },
    root: {
      id: "root",
      type: "grid",
      children: [
        {
          id: "heat",
          type: "chart",
          title: "Heat",
          dataset: "d",
          props: { chartType: "heatmap", x: "hour", y: "store", series: [{ field: "v" }] },
        },
      ],
    },
  };
  await open(page, heatmap, "none");
  await expect(page.locator(DRAWN)).toHaveCount(0);
  await ready(page);
  await settled(page, "heat");
  await expect(page.locator(`${block("heat")} svg text`, { hasText: /^c0$/ })).toHaveCount(1);
  expect(warnings.slice(0, 3)).toEqual([]);
});

test("another `chartAdapters` after load: the charts draw again and `onReady` fires again", async ({
  page,
}) => {
  const readyCount = () =>
    page.evaluate(
      () => (window as unknown as { __distill: { readyCount: number } }).__distill.readyCount,
    );
  const swap = (variant: string) =>
    page.evaluate((v) => {
      (window as unknown as { __swapAdapters(v: string): void }).__swapAdapters(v);
    }, variant);
  await open(page, documentOf([bar, pie]), "throw");
  await ready(page);
  await expect(page.locator(`${block("bar")} svg.recharts-surface`)).toHaveCount(0);
  expect(await readyCount()).toBe(1);

  // the chart that fell back is tried again
  await swap("svg");
  await expect.poll(readyCount).toBe(2);
  await expect(page.locator(DRAWN)).toHaveCount(2);

  // the built-in adapter takes over, and readiness waits for its draw
  await swap("");
  await expect.poll(readyCount, { timeout: 30_000 }).toBe(3);
  await ready(page);
  await expect(page.locator(DRAWN)).toHaveCount(0);
  await expect(page.locator(`${block("bar")} svg.recharts-surface`).first()).toBeVisible();
  expect(await errors(page)).toBe(0);
});

for (const mode of [undefined, "report"] as const) {
  test(`Ctrl+P on a ${mode ?? "dashboard"} draws the chart replicas that were never scrolled into view`, async ({
    page,
  }) => {
    const body = documentOf([
      { id: "m", type: "markdown", props: { content: "text\n\n".repeat(200) } },
      {
        id: "by-plan",
        type: "repeat",
        dataset: "d",
        props: { by: "plan", columns: 1, template: { ...bar, id: "t", dataset: undefined } },
      },
    ]);
    await open(page, body, "canvas", mode ? { mode } : {});
    await ready(page);
    const replicas = page.locator("[data-ds-replica]");
    await expect(replicas).toHaveCount(3);
    await expect(replicas.locator(DRAWN)).toHaveCount(0);
    await page.evaluate(() => window.dispatchEvent(new Event("beforeprint")));
    await expect(page.locator(`${DRAWN}[data-color-scheme="light"]`)).toHaveCount(3);
    expect(await errors(page)).toBe(0);
    expect(await codes(page)).not.toContain("chart_adapter_error");
  });
}
