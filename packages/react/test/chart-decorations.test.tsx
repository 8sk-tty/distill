// `dataLabels`, `legend` and `grid` as the Renderer and the built-in adapter draw them (docs/design/v1/m7.md 3.2):
// real Recharts SVG in the fake DOM.
import { afterAll, afterEach, beforeAll, describe, expect, test } from "bun:test";
import { act } from "react";
import type { Root } from "react-dom/client";
import { shownWidth } from "../src/blocks/chart/adapters/heatmap-logic.ts";
import { DistillRenderer } from "../src/renderer/distill-renderer.tsx";
import type { DistillRendererProps } from "../src/types.ts";
import { tick } from "./data-helpers.ts";
import { FakeElement, installFakeDom, type FakeDom } from "./fake-dom.ts";

let dom: FakeDom;
let createRoot: typeof import("react-dom/client").createRoot;
const roots: Root[] = [];
const STUBS = ["offsetWidth", "getClientRects", "getElementsByClassName", "getRootNode"];

beforeAll(async () => {
  dom = installFakeDom();
  Object.defineProperties(FakeElement.prototype, {
    offsetWidth: {
      configurable: true,
      get(this: FakeElement) {
        return this.box.width;
      },
    },
    getClientRects: { configurable: true, value: () => [] },
    // Recharts' axes look up their ticks
    getElementsByClassName: { configurable: true, value: () => [] },
    // the mark layer listens outside its own box
    getRootNode: {
      configurable: true,
      value(this: FakeElement) {
        return this.ownerDocument;
      },
    },
  });
  Object.assign(globalThis.ResizeObserver.prototype, { unobserve() {} });
  createRoot = (await import("react-dom/client")).createRoot;
});
afterAll(() => {
  for (const key of STUBS) Reflect.deleteProperty(FakeElement.prototype, key);
  dom.restore();
});
afterEach(() => {
  for (const root of roots.splice(0)) act(() => root.unmount());
});

const settle = () =>
  act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 150));
    await tick(32);
  });

async function mount(props: DistillRendererProps) {
  const element = dom.document.createElement("div");
  dom.document.body.appendChild(element);
  const root = createRoot(element as unknown as Element);
  roots.push(root);
  await act(async () => {
    root.render(<DistillRenderer {...props} />);
    await tick(32);
  });
  await settle();
  return element;
}

const WIDE = { width: 900, height: 240 };
const NARROW = { width: 360, height: 240 };

const FIELDS = ["a", "b", "c"];
type Row = Record<string, unknown>;
const ROWS: Row[] = [
  { region: "East", a: 1000, b: 800, c: 300 },
  { region: "West", a: 1100, b: 700, c: 320 },
  { region: "North", a: 1200, b: 600, c: 340 },
];

interface Options {
  rows?: Row[];
  title?: string | null;
  box?: { width: number; height: number };
}

const documentOf = (
  chartType: string,
  props: Record<string, unknown>,
  { rows = ROWS, title = "Sales" }: Options,
) => ({
  version: "1",
  meta: { title: "Decorations", locale: "en-US" },
  datasets: {
    d: {
      type: "inline",
      columns: [
        { key: "region", label: "Region", type: "string" },
        ...FIELDS.map((key) => ({
          key,
          label: key.toUpperCase(),
          type: "number",
          format: { style: "currency", currency: "USD", maximumFractionDigits: 0 },
        })),
      ],
      rows,
    },
  },
  root: {
    id: "root",
    type: "grid",
    children: [
      {
        id: "c",
        type: "chart",
        ...(title === null ? {} : { title }),
        dataset: "d",
        props: { chartType, x: "region", series: FIELDS.map((field) => ({ field })), ...props },
      },
    ],
  },
});

const draw = (
  chartType: string,
  props: Record<string, unknown> = {},
  options: Options = {},
  renderer: Partial<DistillRendererProps> = {},
) => {
  dom.resize(options.box?.width ?? WIDE.width, options.box?.height ?? WIDE.height);
  return mount({ document: documentOf(chartType, props, options), ...renderer });
};

const tag = (el: FakeElement) => el.tagName.toLowerCase();
const hasClass = (el: FakeElement, name: string) =>
  (el.getAttribute("class") ?? "").split(" ").includes(name);
const labels = (el: FakeElement) => el.find((e) => e.hasAttribute("data-distill-data-label"));
const texts = (el: FakeElement) => labels(el).map((e) => e.textContent);
const gridLines = (el: FakeElement, direction: "horizontal" | "vertical") =>
  el
    .find((e) => hasClass(e, `recharts-cartesian-grid-${direction}`))
    .flatMap((g) => g.find((e) => tag(e) === "line")).length;
const legendItems = (el: FakeElement) =>
  el.find(
    (e) =>
      e.hasAttribute("data-distill-legend-item") || e.hasAttribute("data-distill-legend-entry"),
  );
const isFigure = (e: FakeElement) =>
  (e.getAttribute("role") === "img" || e.getAttribute("role") === "group") &&
  e.getAttribute("aria-label") !== null &&
  e.getAttribute("dir") === "ltr";
/** Legend items and the plot's figure, in document order. */
const order = (el: FakeElement) =>
  el
    .find((e) => e.hasAttribute("data-distill-legend-item") || isFigure(e))
    .map((e) => (isFigure(e) ? "figure" : "legend"))
    .filter((v, i, all) => v !== all[i - 1]);
const figureName = (el: FakeElement) => el.find(isFigure)[0]?.getAttribute("aria-label");

const money = (n: number) => `$${n.toLocaleString("en-US")}`;
const ALL = ROWS.flatMap((r) => FIELDS.map((f) => money(r[f] as number))).sort();

describe("legend", () => {
  test.each([
    ["top", WIDE, ["legend", "figure"]],
    ["top", NARROW, ["legend", "figure"]],
    ["bottom", WIDE, ["figure", "legend"]],
    ["bottom", NARROW, ["figure", "legend"]],
    ["auto", WIDE, ["legend", "figure"]],
    ["auto", NARROW, ["figure", "legend"]],
  ] as const)("%s at %o", async (legend, box, expected) => {
    expect(order(await draw("bar", { legend }, { box }))).toEqual([...expected]);
  });

  test("top and bottom do not give a single series a legend", async () => {
    const el = await draw("bar", { legend: "top", series: [{ field: "a" }] });
    expect(legendItems(el)).toHaveLength(0);
  });

  test("none: no legend, hiddenSeries is ignored, the name ends with the series", async () => {
    const el = await draw(
      "bar",
      { legend: "none", alt: "Sales by region." },
      {},
      { defaultState: { hiddenSeries: { c: ["a", "b", "c"] } } },
    );
    expect(legendItems(el)).toHaveLength(0);
    expect(el.find((e) => hasClass(e, "recharts-bar"))).toHaveLength(3);
    expect(figureName(el)).toBe("Sales by region. (A, B, C)");
  });

  test("none: the automatic name lists the series once", async () => {
    const name = figureName(await draw("bar", { legend: "none" }))!;
    expect(name.split("A, B, C")).toHaveLength(2);
  });

  test("none in print: the title is followed by the series", async () => {
    const el = await draw("bar", { legend: "none" }, {}, { target: "print" });
    expect(legendItems(el)).toHaveLength(0);
    expect(figureName(el)).toBe("Sales (A, B, C)");
  });
});

describe("grid", () => {
  const series = [{ field: "b" }];
  const OWN: Record<string, Record<string, unknown>> = {
    waterfall: { series },
    scatter: { x: "a", series },
  };
  test.each([
    ["line", undefined, [true, false]],
    ["bar", "horizontal", [true, false]],
    ["bar", "both", [true, true]],
    ["bar", "none", [false, false]],
    ["line", "both", [true, true]],
    ["area", "none", [false, false]],
    ["waterfall", undefined, [true, false]],
    ["waterfall", "both", [true, true]],
    ["waterfall", "none", [false, false]],
    ["scatter", undefined, [true, true]],
    ["scatter", "both", [true, true]],
    ["scatter", "horizontal", [true, false]],
    ["scatter", "none", [false, false]],
  ] as const)("%s %s", async (chartType, grid, expected) => {
    const el = await draw(chartType, { ...OWN[chartType], ...(grid ? { grid } : {}) });
    expect([gridLines(el, "horizontal") > 0, gridLines(el, "vertical") > 0]).toEqual([...expected]);
  });
});

describe("dataLabels", () => {
  test("off by default", async () => {
    expect(texts(await draw("bar"))).toEqual([]);
  });

  test.each(["bar", "line", "area"])("%s: each value in its format, aria-hidden", async (type) => {
    const el = await draw(type, { dataLabels: true });
    expect(texts(el).sort()).toEqual(ALL);
    expect(labels(el).every((e) => e.getAttribute("aria-hidden") === "true")).toBe(true);
  });

  test("the series format wins over the column's", async () => {
    const el = await draw("bar", {
      dataLabels: true,
      series: [{ field: "a", format: { maximumFractionDigits: 1, minimumFractionDigits: 1 } }],
    });
    expect(texts(el)).toEqual(["1,000.0", "1,100.0", "1,200.0"]);
  });

  test.each(["bar", "line", "area"])("stacked %s: own values, no total", async (type) => {
    const el = await draw(type, { dataLabels: true, stacked: true });
    expect(texts(el).sort()).toEqual(ALL);
  });

  test("a stacked segment under 14px high is left unlabelled", async () => {
    const rows = [{ region: "East", a: 1000, b: 10, c: 500 }];
    const el = await draw("bar", { dataLabels: true, stacked: true }, { rows });
    expect(texts(el).sort()).toEqual([money(1000), money(500)].sort());
  });

  test("bars under 14px wide are left unlabelled", async () => {
    const rows = Array.from({ length: 24 }, (_, i) => ({ region: `r${i}`, a: 5, b: 6, c: 7 }));
    const el = await draw("bar", { dataLabels: true }, { rows, box: { width: 640, height: 240 } });
    expect(el.find((e) => hasClass(e, "recharts-bar"))).toHaveLength(3);
    expect(texts(el)).toEqual([]);
  });

  test("a hidden series has no labels", async () => {
    const el = await draw(
      "bar",
      { dataLabels: true },
      {},
      { defaultState: { hiddenSeries: { c: ["b", "c"] } } },
    );
    expect(texts(el)).toEqual([money(1000), money(1100), money(1200)]);
  });

  test("narrow: kept at 12 marks, omitted above", async () => {
    const four = [...ROWS, { region: "South", a: 1000, b: 700, c: 300 }];
    const five = [...four, { region: "Online", a: 1, b: 2, c: 3 }];
    const options = (rows: Row[]) => ({ rows, box: NARROW });
    expect(texts(await draw("line", { dataLabels: true }, options(four)))).toHaveLength(12);
    expect(texts(await draw("line", { dataLabels: true }, options(five)))).toEqual([]);
  });

  test.each(["line", "area"])("%s over one row: a label per value, none without", async (type) => {
    const rows = [{ region: "East", a: 1000, b: null, c: 300 }];
    const el = await draw(type, { dataLabels: true }, { rows });
    expect(texts(el).sort()).toEqual([money(1000), money(300)].sort());
  });

  test("combo: every kind is labelled", async () => {
    const el = await draw("bar", {
      dataLabels: true,
      series: [
        { field: "a", type: "bar" },
        { field: "b", type: "line" },
        { field: "c", type: "area" },
      ],
    });
    expect(texts(el).sort()).toEqual(ALL);
  });

  test("a negative bar is labelled inside the figure", async () => {
    const rows = [{ region: "East", a: -50, b: 100, c: -100 }];
    const el = await draw("bar", { dataLabels: true }, { rows });
    expect(texts(el)).toHaveLength(3);
    for (const label of labels(el)) {
      const y = Number(label.getAttribute("y"));
      expect(y).toBeGreaterThan(0);
      expect(y).toBeLessThan(WIDE.height);
    }
  });

  test("labels stay inside the figure at the sides and the top", async () => {
    const rows = ROWS.map((r) => ({ ...r, a: 123456789, b: 40000000, c: 80000000 }));
    const el = await draw("line", { dataLabels: true }, { rows, box: NARROW });
    expect(labels(el)).toHaveLength(9);
    for (const label of labels(el)) {
      const x = Number(label.getAttribute("x"));
      const half = (label.textContent.length * 11 * 0.5) / 2;
      expect(x - half).toBeGreaterThanOrEqual(0);
      expect(x + half).toBeLessThanOrEqual(NARROW.width);
      // the y is the text's baseline: room for the digits above it
      expect(Number(label.getAttribute("y"))).toBeGreaterThanOrEqual(9);
    }
  });

  test("scatter: the y value of each point", async () => {
    const el = await draw("scatter", { dataLabels: true, x: "a", series: [{ field: "b" }] });
    expect(texts(el).sort()).toEqual([money(600), money(700), money(800)]);
  });

  test.each(["pie", "donut"])("%s: each value outside its slice", async (type) => {
    const el = await draw(type, { dataLabels: true, series: [{ field: "a" }] });
    expect(texts(el)).toEqual([money(1000), money(1100), money(1200)]);
    const sector = el.find((e) => hasClass(e, "recharts-sector"))[0]!;
    const radius = Number(/A ([\d.]+)/.exec(sector.getAttribute("d")!)![1]);
    for (const label of labels(el)) {
      const dx = Number(label.getAttribute("x")) - WIDE.width / 2;
      const dy = Number(label.getAttribute("y")) - WIDE.height / 2;
      expect(Math.hypot(dx, dy)).toBeGreaterThan(radius);
      expect(Math.abs(dy)).toBeLessThan(WIDE.height / 2);
    }
  });

  test("pie: a slice under 14px along its rim is left unlabelled", async () => {
    const rows = [
      { region: "East", a: 1000 },
      { region: "West", a: 5 },
      { region: "North", a: 900 },
    ];
    const el = await draw("pie", { dataLabels: true, series: [{ field: "a" }] }, { rows });
    expect(texts(el)).toEqual([money(1000), money(900)]);
  });

  test.each(["waterfall", "funnel", "heatmap"])(
    "%s writes its values once, with and without",
    async (type) => {
      const own = {
        series: [{ field: "a" }],
        ...(type === "heatmap" ? { y: "region" } : {}),
      };
      const written = async (dataLabels: boolean) => {
        const el = await draw(type, { ...own, dataLabels });
        return el.find((e) => tag(e) === "text").map((e) => e.textContent);
      };
      const off = await written(false);
      expect(off.join(" ")).toContain("$");
      expect(await written(true)).toEqual(off);
    },
  );
});

// The report's print size is computed, not measured: no decoration may change it.
describe("report print", () => {
  const plotSize = async (props: Record<string, unknown>) => {
    const el = await draw("bar", props, {}, { target: "print" });
    const svg = el.find((e) => hasClass(e, "recharts-surface"))[0];
    return [svg?.getAttribute("width"), svg?.getAttribute("height")];
  };

  test.each([
    { legend: "auto" },
    { legend: "top" },
    { legend: "bottom" },
    { legend: "none" },
    { dataLabels: true },
  ])("the plot keeps its size with %o", async (props) => {
    const plain = await plotSize({});
    expect(Number(plain[1])).toBeGreaterThan(0);
    expect(await plotSize(props)).toEqual(plain);
  });
});

// Where the labels and notes lie against the plot, the marks and each other.
describe("label placement", () => {
  const num = (e: FakeElement, name: string) => Number(e.getAttribute(name));
  const xAxis = (el: FakeElement) =>
    el.find((e) => hasClass(e, "recharts-cartesian-axis-line") && tag(e) === "line")[0]!;
  const plotBottom = (el: FakeElement) => num(xAxis(el), "y1");
  const plotLeft = (el: FakeElement) => num(xAxis(el), "x1");
  const labelOf = (el: FakeElement, text: string) =>
    labels(el).find((e) => e.textContent === text)!;
  const note = (el: FakeElement) =>
    el.find((e) => e.hasAttribute("data-distill-chart-annotation"))[0]!;
  const noteText = (el: FakeElement) => note(el).find((e) => tag(e) === "text")[0]!;
  const noteDot = (el: FakeElement) => note(el).find((e) => tag(e) === "circle")[0]!;
  const symbolCenters = (el: FakeElement) =>
    el
      .find((e) => hasClass(e, "recharts-symbols"))
      .map((s) => ({
        cy: Number(/, ([-\d.]+)\)/.exec(s.getAttribute("transform")!)![1]),
        d: s.getAttribute("d")!,
      }));

  test.each([
    ["at the axis end", {}],
    ["cut by min", { axes: { primary: { min: -50 } } }],
  ])("a negative bar %s is labelled inside the plot", async (_, extra) => {
    const rows = [{ region: "East", a: -100, b: 100, c: 50 }];
    const el = await draw("bar", { dataLabels: true, ...extra }, { rows });
    expect(num(labelOf(el, "-$100"), "y")).toBeLessThanOrEqual(plotBottom(el) - 2);
  });

  test.each(["bar", "area"])("stacked %s: a segment cut by min is measured cut", async (type) => {
    // of the first series 1 is left above min, a sliver
    const rows = [
      { region: "East", a: 41, b: 100 },
      { region: "West", a: 41, b: 100 },
    ];
    const series = [{ field: "a" }, { field: "b" }];
    const axes = { primary: { min: 40 } };
    const el = await draw(type, { dataLabels: true, stacked: true, series, axes }, { rows });
    expect(texts(el)).toEqual(["$100", "$100"]);
  });

  test("stacked area: the label sits in the visible part of a cut segment", async () => {
    const rows = [
      { region: "East", a: 50, b: 20 },
      { region: "West", a: 50, b: 20 },
    ];
    const series = [{ field: "a" }, { field: "b" }];
    const axes = { primary: { min: 40 } };
    const el = await draw("area", { dataLabels: true, stacked: true, series, axes }, { rows });
    expect(num(labelOf(el, "$50"), "y")).toBeLessThanOrEqual(plotBottom(el));
  });

  // Recharts skips the label of an area's point past the axis, though most of its segment may be seen.
  test.each(["bar", "area"])("stacked %s: a segment cut by max keeps its value", async (type) => {
    const rows = [
      { region: "East", a: 40, b: 60 },
      { region: "West", a: 40, b: 60 },
      { region: "North", a: 90, b: 60 },
    ];
    const series = [{ field: "a" }, { field: "b" }];
    const axes = { primary: { max: 80 } };
    const el = await draw(type, { dataLabels: true, stacked: true, series, axes }, { rows });
    // North: a fills the plot, b lies outside it
    expect(texts(el)).toEqual(["$40", "$40", "$90", "$60", "$60"]);
    const [a, , , b] = labels(el);
    // each in the middle of what is seen: 0 to 40 and 40 to 80
    const height = (label: FakeElement) => plotBottom(el) - (num(label, "y") - 4);
    expect(height(b!)).toBeCloseTo(3 * height(a!), 0);
  });

  test("stacked area: a repeated category labels each of its rows", async () => {
    const rows = [
      { region: "East", a: 40, b: 60 },
      { region: "East", a: 50, b: 70 },
      { region: "North", a: 45, b: null },
    ];
    const series = [{ field: "a" }, { field: "b" }];
    const el = await draw("area", { dataLabels: true, stacked: true, series }, { rows });
    expect(texts(el)).toEqual(["$40", "$50", "$45", "$60", "$70"]);
    const xs = labels(el).map((e) => num(e, "x"));
    expect(new Set(xs.slice(0, 3)).size).toBe(3);
    expect(xs.slice(3)).toEqual(xs.slice(0, 2));
  });

  test("the label of a bar cut by max sits at the cut, under a note on its category", async () => {
    const rows = [
      { region: "East", a: 60 },
      { region: "West", a: 100 },
      { region: "North", a: 80 },
    ];
    const el = await draw(
      "bar",
      {
        dataLabels: true,
        series: [{ field: "a" }],
        axes: { primary: { max: 80 } },
        annotations: [{ x: "West", text: "Campaign" }],
      },
      { rows },
    );
    // North ends at the same height
    expect(num(labelOf(el, "$100"), "y")).toBeCloseTo(num(labelOf(el, "$80"), "y"), 1);
    expect(num(noteText(el), "y")).toBeLessThanOrEqual(num(labelOf(el, "$100"), "y") - 12);
  });

  test("a grouped zero is written, a stacked zero and a null are not", async () => {
    const rows = [{ region: "East", a: 10, b: 0, c: null }];
    expect(texts(await draw("bar", { dataLabels: true }, { rows }))).toEqual(["$10", "$0"]);
    const stacked = await draw("bar", { dataLabels: true, stacked: true }, { rows });
    expect(texts(stacked)).toEqual(["$10"]);
    const plain = await draw("bar", {}, { rows });
    expect(plain.find((e) => hasClass(e, "recharts-bar-rectangle"))).toHaveLength(1);
  });

  const noted = { annotations: [{ x: "West", series: "a", text: "Campaign" }] };

  test.each(["bar", "line", "area"])("%s: a note goes above its value label", async (type) => {
    const el = await draw(type, { dataLabels: true, series: [{ field: "a" }], ...noted });
    // the label reaches about 10px above its baseline
    expect(num(noteText(el), "y")).toBeLessThanOrEqual(num(labelOf(el, "$1,100"), "y") - 12);
    // and the note's 12px text stays in the svg
    expect(num(noteText(el), "y")).toBeGreaterThanOrEqual(10);
  });

  test("scatter: a note goes above its value label", async () => {
    const el = await draw("scatter", {
      dataLabels: true,
      x: "a",
      series: [{ field: "b" }],
      annotations: [{ x: 1000, series: "b", text: "Top" }],
    });
    const y = num(noteText(el), "y");
    expect(y).toBeLessThanOrEqual(num(labelOf(el, "$800"), "y") - 12);
    expect(y).toBeGreaterThanOrEqual(10);
  });

  test("narrow: the number badge goes above the value label", async () => {
    const props = { dataLabels: true, series: [{ field: "a" }], ...noted };
    const el = await draw("line", props, { box: NARROW });
    const badge = note(el).find((e) => tag(e) === "circle" && e.getAttribute("r") === "8")[0]!;
    expect(num(badge, "cy") + 8).toBeLessThanOrEqual(num(labelOf(el, "$1,100"), "y") - 10);
    expect(num(badge, "cy") - 8).toBeGreaterThanOrEqual(0);
  });

  const band = { annotations: [{ x: "West", text: "Campaign" }] };

  test.each(["bar", "line", "area"])(
    "%s: a note on a category goes above the labels",
    async (type) => {
      const rows = [
        { region: "East", a: 60 },
        { region: "West", a: 95 },
        { region: "North", a: 80 },
      ];
      const el = await draw(
        type,
        { dataLabels: true, series: [{ field: "a" }], ...band },
        { rows },
      );
      expect(num(noteText(el), "y")).toBeLessThanOrEqual(num(labelOf(el, "$95"), "y") - 12);
      expect(num(noteText(el), "y")).toBeGreaterThanOrEqual(10);
    },
  );

  test.each([false, true])(
    "scatter: a note on an x goes above the labels (bubbles: %p)",
    async (sized) => {
      const rows = [
        { region: "East", a: 1, b: 50, c: 1 },
        { region: "West", a: 2, b: 100, c: 100 },
      ];
      const el = await draw(
        "scatter",
        {
          dataLabels: true,
          x: "a",
          ...(sized ? { size: "c" } : {}),
          series: [{ field: "b" }],
          axes: { primary: { max: 100 } },
          annotations: [{ x: 2, text: "Top" }],
        },
        { rows },
      );
      expect(num(noteText(el), "y")).toBeLessThanOrEqual(num(labelOf(el, "$100"), "y") - 12);
      expect(num(noteText(el), "y")).toBeGreaterThanOrEqual(10);
    },
  );

  test("narrow: the number badge on a category goes above the labels", async () => {
    const props = { dataLabels: true, series: [{ field: "a" }], ...band };
    const el = await draw("line", props, { box: NARROW });
    const badge = note(el).find((e) => tag(e) === "circle")[0]!;
    expect(num(badge, "cy") + 8).toBeLessThanOrEqual(num(labelOf(el, "$1,100"), "y") - 10);
    expect(num(badge, "cy") - 8).toBeGreaterThanOrEqual(0);
  });

  test("without labels a note on a category hangs from the plot's top", async () => {
    const top = (el: FakeElement) => {
      const rule = note(el).find((e) => tag(e) === "line")[0]!;
      return Math.min(num(rule, "y1"), num(rule, "y2"));
    };
    const props = { series: [{ field: "a" }], ...band };
    const wide = await draw("line", props);
    expect(num(noteText(wide), "y")).toBe(top(wide) + 12);
    const narrow = await draw("line", props, { box: NARROW });
    expect(num(note(narrow).find((e) => tag(e) === "circle")[0]!, "cy")).toBe(top(narrow) + 10);
  });

  test.each([
    ["bar", "min", 70, ["$80", "$100"]],
    ["line", "min", 70, ["$80", "$100"]],
    ["area", "min", 70, ["$80", "$100"]],
    ["scatter", "min", 70, ["$80", "$100"]],
    ["line", "max", 80, ["$60", "$80"]],
    ["area", "max", 80, ["$60", "$80"]],
    ["scatter", "max", 80, ["$60", "$80"]],
    // a bar past the max is still seen, up to the plot's edge
    ["bar", "max", 80, ["$60", "$80", "$100"]],
  ])("%s: no label for a mark outside an axis %s", async (type, end, limit, expected) => {
    const rows = [
      { region: "East", a: 1, b: 60 },
      { region: "West", a: 2, b: 80 },
      { region: "North", a: 3, b: 100 },
    ];
    const axes = { primary: { [end as string]: limit } };
    const props = { dataLabels: true, series: [{ field: "b" }], axes };
    const el = await draw(type, type === "scatter" ? { ...props, x: "a" } : props, { rows });
    expect(texts(el)).toEqual(expected);
  });

  test("without labels a note keeps its place", async () => {
    const el = await draw("line", { series: [{ field: "a" }], ...noted });
    expect(num(noteText(el), "y")).toBe(num(noteDot(el), "cy") - 10);
  });

  test.each(["line", "area", "scatter"])("%s: labels stay right of the axis", async (type) => {
    const rows = [
      { region: "East", a: 1, b: 123456789 },
      { region: "West", a: 2, b: 123456000 },
      { region: "North", a: 3, b: 123450000 },
    ];
    const props = { dataLabels: true, series: [{ field: "b" }] };
    const el = await draw(type, type === "scatter" ? { ...props, x: "a" } : props, { rows });
    const label = labelOf(el, "$123,456,789");
    const half = shownWidth(label.textContent, 11) / 2;
    expect(num(label, "x") - half).toBeGreaterThanOrEqual(plotLeft(el));
  });

  const bubble = (palette?: "colorblind") => {
    const rows = [
      { region: "East", a: 1, b: 50, c: 1 },
      // with three series, b stays away from the largest point of c: of two labels on one point only one is written
      { region: "West", a: 2, b: palette ? 20 : 100, c: 100 },
    ];
    // the third series takes the first marker shape that reaches further than a circle
    const series = palette ? [{ field: "a" }, { field: "b" }, { field: "c" }] : [{ field: "b" }];
    const axes = { primary: { max: 100 } };
    const props = { dataLabels: true, x: "a", size: "c", series, axes };
    return draw("scatter", props, { rows }, palette ? { palette } : {});
  };

  test("the largest bubble at the top edge is labelled above itself", async () => {
    const el = await bubble();
    const top = Math.min(...symbolCenters(el).map((s) => s.cy));
    const y = num(labelOf(el, "$100"), "y");
    expect(y).toBeLessThanOrEqual(top - 16 - 3);
    expect(y - 9).toBeGreaterThanOrEqual(0);
  });

  test("a marker bubble: the label clears the shape's reach", async () => {
    const el = await bubble("colorblind");
    // the triangle's top vertex, from the path of the biggest one
    const tips = symbolCenters(el)
      .filter((s) => s.d.startsWith("M0,-"))
      .map((s) => ({ cy: s.cy, up: -Number(/^M0,(-[\d.]+)/.exec(s.d)![1]) }));
    const biggest = tips.reduce((a, b) => (b.up > a.up ? b : a));
    expect(biggest.up).toBeGreaterThan(16);
    const y = num(labelOf(el, "$100"), "y");
    expect(y).toBeLessThanOrEqual(biggest.cy - biggest.up - 3);
    expect(y - 9).toBeGreaterThanOrEqual(0);
  });
});

describe("legend none: the names the legend would have said", () => {
  const one = { legend: "none", series: [{ field: "a" }] };

  test("a name inside another word does not count as listed", async () => {
    const el = await draw("bar", { ...one, alt: "Annual revenue" });
    expect(figureName(el)).toBe("Annual revenue (A)");
  });

  test("print without a title lists the series once", async () => {
    const el = await draw("bar", { legend: "none" }, { title: null }, { target: "print" });
    expect(figureName(el)).toBe("A, B, C");
  });

  test.each(["pie", "donut"])("%s: the slices are named", async (type) => {
    const written = figureName(await draw(type, { ...one, alt: "Sales." }));
    expect(written).toBe("Sales. (East, West, North)");
    expect(figureName(await draw(type, one))).toEndWith(" (East, West, North)");
    const printed = await draw(type, one, {}, { target: "print" });
    expect(figureName(printed)).toBe("Sales (East, West, North)");
  });
});
