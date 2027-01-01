// m9.md 3.1, 3.4 and 3.7 through the Renderer: the rows of a `url` dataset are cut to the limits, a
// chart with too many points is replaced by a notice, and the reader is told what is missing.
// The parser fills `ParsedDocument.truncated`; here it is hand-built at that seam (`parsedAs`).
import * as schema from "@8sk-tty/distill-schema";
import { fakeAdapters } from "../../../apps/playground/src/e2e/chart-adapter-fixture.tsx";
import { afterAll, afterEach, beforeAll, describe, expect, spyOn, test } from "bun:test";
import { act, useEffect } from "react";
import type { Root } from "react-dom/client";
import { z } from "zod";
import { type ChartAdapter, type ChartAdapterProps, defineBlock } from "../src/index.ts";
import { animatedPoints } from "../src/blocks/chart/logic.ts";
import { getMessages, interpolate } from "../src/i18n/index.ts";
import { datasetsOf } from "../src/renderer/dataset-notices.ts";
import { followTarget } from "../src/slides/follow-slide.ts";
import { cellHeight } from "../src/slides/plan/rows.ts";
import { md, section } from "./slides-plan-helpers.ts";
import { DistillRenderer } from "../src/renderer/distill-renderer.tsx";
import type {
  DatasetState,
  DistillErrorEvent,
  DistillRendererProps,
  UrlResult,
} from "../src/types.ts";
import { tick } from "./data-helpers.ts";
import { FakeElement, installFakeDom, type FakeDom } from "./fake-dom.ts";

let dom: FakeDom;
let createRoot: typeof import("react-dom/client").createRoot;
const roots: Root[] = [];

/** What charts and the slides measuring stage read, beyond the fake DOM. */
const LAYOUT: PropertyDescriptorMap = {
  children: {
    configurable: true,
    get(this: FakeElement) {
      return this.childNodes.filter((c) => c instanceof FakeElement);
    },
  },
  options: {
    configurable: true,
    get(this: FakeElement) {
      return this.find((el) => el.tagName === "OPTION");
    },
  },
  getElementsByClassName: {
    configurable: true,
    value(this: FakeElement, name: string) {
      return this.find((el) => (el.getAttribute("class") ?? "").split(" ").includes(name));
    },
  },
  offsetWidth: {
    configurable: true,
    get(this: FakeElement) {
      return this.box.width;
    },
  },
  getClientRects: { configurable: true, value: () => [] },
  focus: { configurable: true, value: () => {} },
};

beforeAll(async () => {
  dom = installFakeDom();
  Object.defineProperties(FakeElement.prototype, LAYOUT);
  Object.assign(globalThis.ResizeObserver.prototype, { unobserve() {} });
  Object.assign(globalThis, { CSS: { escape: (text: string) => text } });
  createRoot = (await import("react-dom/client")).createRoot;
});
afterAll(() => {
  for (const key of Object.keys(LAYOUT)) Reflect.deleteProperty(FakeElement.prototype, key);
  Reflect.deleteProperty(globalThis, "CSS");
  dom.restore();
});
afterEach(() => {
  for (const root of roots.splice(0)) act(() => root.unmount());
});

const MESSAGES = getMessages("en");
const URL_ = "https://example.com/api/sales.json";
const ALLOWED = ["https://example.com/api/"];
const COLUMNS = [
  { key: "region", label: "Region", type: "string" },
  { key: "sales", label: "Sales", type: "number" },
  { key: "cost", label: "Cost", type: "number" },
];
const ROWS = ["East", "West", "North", "South", "Mid"].map((region, i) => ({
  region,
  sales: i + 1,
  cost: i,
}));

const sleep = (ms: number) =>
  act(async () => {
    await new Promise((resolve) => setTimeout(resolve, ms));
    await tick(32);
  });

async function mount(props: DistillRendererProps) {
  const ready: number[] = [];
  const events: DistillErrorEvent[] = [];
  const element = dom.document.createElement("div");
  dom.document.body.appendChild(element);
  const root = createRoot(element as unknown as Element);
  roots.push(root);
  const render = async (next: DistillRendererProps) => {
    await act(async () => {
      root.render(
        <DistillRenderer
          onReady={({ errors }) => ready.push(errors)}
          onError={(event) => events.push(event)}
          {...next}
        />,
      );
      await tick(32);
    });
    await sleep(150);
  };
  await render(props);
  const codes = () =>
    events.flatMap((e) => (e.kind === "diagnostics" ? e.diagnostics.map((d) => d.code) : []));
  const count = (attribute: string) => element.find((el) => el.hasAttribute(attribute)).length;
  return { element, ready, codes, count, render, text: () => element.textContent };
}

const seen: (DatasetState | undefined)[] = [];
const Probe = defineBlock({
  name: "x:probe",
  props: z.object({}),
  component: ({ data }) => {
    seen.push(data);
    return null;
  },
});
const rowsSeen = () => {
  const data = seen.at(-1);
  return data && "rows" in data ? data.rows : undefined;
};

const probe = { id: "probe", type: "custom", name: "x:probe", dataset: "api", props: {} };
const chart = (series: string[]) => ({
  id: "chart",
  type: "chart",
  title: "Sales chart",
  dataset: "api",
  props: { chartType: "bar", x: "region", series: series.map((field) => ({ field })) },
});
const doc = (children: object[], dataset: object, extra: object = {}) => ({
  version: "1",
  meta: { title: "Limits", locale: "en-US" },
  datasets: { api: dataset },
  root: { id: "root", type: "grid", children },
  ...extra,
});
const urlDataset = { type: "url", url: URL_, columns: COLUMNS };
const inlineDataset = { type: "inline", columns: COLUMNS, rows: ROWS };
const notice = (count: number) => interpolate(MESSAGES.rowsTruncated, { count: String(count) });

/** What the parser will hand over once it cuts: its own result, with `truncated` and `root` replaced. */
function parsedAs(change: (document: schema.ParsedDocument) => Partial<schema.ParsedDocument>) {
  const real = schema.safeParseDocument;
  const spy = spyOn(schema, "safeParseDocument").mockImplementation((input, options) => {
    const result = real(input, options);
    return result.success
      ? { ...result, document: { ...result.document, ...change(result.document) } }
      : result;
  });
  return () => spy.mockRestore();
}

describe("a url dataset over the limits", () => {
  const view = (props: Partial<DistillRendererProps>, rows: object[] = ROWS) =>
    mount({
      document: doc([probe], urlDataset),
      blocks: [Probe],
      allowedUrls: ALLOWED,
      urlHandler: async () => ({ rows }) as UrlResult,
      ...props,
    });

  test("rows are cut before any block reads them, with a notice below the block", async () => {
    seen.length = 0;
    const v = await view({ limits: { maxRowsPerDataset: 3 } });
    expect(rowsSeen()).toEqual(ROWS.slice(0, 3));
    expect(v.text()).toContain(notice(3));
    expect(v.text()).not.toContain(MESSAGES.valuesTruncated);
    expect(v.codes().filter((c) => c === "dataset_rows_truncated")).toHaveLength(1);
  });

  test("rows at the limit are all used, without a notice", async () => {
    seen.length = 0;
    const v = await view({ limits: { maxRowsPerDataset: 5 } });
    expect(rowsSeen()).toHaveLength(5);
    expect(v.text()).not.toContain(notice(5));
    expect(v.codes()).not.toContain("dataset_rows_truncated");
  });

  test("the cell limit cuts rows", async () => {
    seen.length = 0;
    const v = await view({ limits: { maxCellsPerDataset: 7 } });
    expect(rowsSeen()).toHaveLength(2);
    expect(v.text()).toContain(notice(2));
  });

  test("an over-long string cell is blanked", async () => {
    seen.length = 0;
    // The limit is on every string of the document, so it has to leave the url of the dataset.
    const atLimit = "r".repeat(URL_.length);
    const regions = ["East", atLimit, `${atLimit}r`, "Mid"];
    const v = await view(
      { limits: { maxStringLength: URL_.length } },
      regions.map((region, i) => ({ region, sales: i, cost: i })),
    );
    expect(rowsSeen()?.map((r) => r.region)).toEqual(["East", atLimit, null, "Mid"]);
    expect(v.text()).toContain(MESSAGES.valuesTruncated);
    expect(v.codes().filter((c) => c === "string_too_long")).toHaveLength(1);
  });

  test("a changed limits prop takes effect; an equal literal does not refetch", async () => {
    seen.length = 0;
    let calls = 0;
    const props = (max: number): DistillRendererProps => ({
      document: document_,
      blocks,
      allowedUrls: ALLOWED,
      urlHandler: handler,
      limits: { maxRowsPerDataset: max },
    });
    const document_ = doc([probe], urlDataset);
    const blocks = [Probe];
    const handler = async () => {
      calls++;
      return { rows: ROWS } as UrlResult;
    };
    const v = await mount(props(3));
    await v.render(props(3));
    expect(calls).toBe(1);
    await v.render(props(2));
    expect(rowsSeen()).toHaveLength(2);
    expect(v.text()).toContain(notice(2));
    expect(calls).toBe(2);
  });
});

describe("maxPointsPerChart", () => {
  const view = (max: number, extra: object = {}) =>
    mount({
      document: doc([chart(["sales", "cost"])], inlineDataset, extra),
      limits: { maxPointsPerChart: max },
    });
  const drawn = (v: Awaited<ReturnType<typeof view>>) =>
    v.element.find((el) => (el.getAttribute("class") ?? "").includes("recharts")).length > 0;

  test("rows x series over the limit: a notice instead of the chart, ready at once", async () => {
    const v = await view(9);
    expect(v.text()).toContain(MESSAGES.chartTooManyPoints);
    expect(drawn(v)).toBe(false);
    expect(v.ready).toEqual([0]);
    expect(v.codes().filter((c) => c === "chart_points_limit_exceeded")).toHaveLength(1);
  });

  test("at the limit the chart is drawn", async () => {
    const v = await view(10);
    expect(v.text()).not.toContain(MESSAGES.chartTooManyPoints);
    expect(drawn(v)).toBe(true);
  });

  test("a filter that reduces the rows brings the chart back", async () => {
    const filters = [
      {
        id: "region",
        label: "Region",
        type: "select",
        bindings: [{ dataset: "api", field: "region" }],
      },
    ];
    const document_ = doc([chart(["sales", "cost"])], inlineDataset, { filters });
    const limits = { maxPointsPerChart: 9 };
    const v = await mount({ document: document_, limits });
    expect(v.text()).toContain(MESSAGES.chartTooManyPoints);
    await v.render({
      document: document_,
      limits,
      state: { switch: {}, sort: {}, filters: { region: "East" } },
    });
    expect(v.text()).not.toContain(MESSAGES.chartTooManyPoints);
    expect(drawn(v)).toBe(true);
  });
});

describe("entrance animation", () => {
  const draws: ChartAdapterProps[] = [];
  const [fake] = fakeAdapters("svg") as [ChartAdapter];
  const Svg = fake.component;
  const recorded: ChartAdapter = {
    name: "svg",
    supports: fake.supports,
    component: (props) => {
      draws.push(props);
      return <Svg {...props} />;
    },
  };
  // The fake DOM asks for reduced motion, which already stops every animation.
  let matchMedia: typeof globalThis.matchMedia;
  beforeAll(() => {
    matchMedia = globalThis.matchMedia;
    globalThis.matchMedia = () =>
      ({ matches: false, addEventListener() {}, removeEventListener() {} }) as never;
  });
  afterAll(() => {
    globalThis.matchMedia = matchMedia;
  });
  const animations = async (children: object[], rows: number) => {
    draws.length = 0;
    const data = {
      ...inlineDataset,
      rows: Array.from({ length: rows }, (_, i) => ({ region: `r${i}`, sales: 1, cost: 1 })),
    };
    await mount({ document: doc(children, data), chartAdapters: [recorded] });
    return new Set(draws.map((d) => d.animate));
  };
  const charts = (count: number) =>
    Array.from({ length: count }, (_, i) => ({ ...chart(["sales"]), id: `c${i}` }));

  test("1,000 points animate, more do not", async () => {
    expect(await animations([chart(["sales", "cost"])], 500)).toEqual(new Set([true]));
    expect(await animations([chart(["sales", "cost"])], 501)).toEqual(new Set([false]));
  });

  test("20 charts animate, more do not", async () => {
    expect(await animations(charts(20), 2)).toEqual(new Set([true]));
    expect(await animations(charts(21), 2)).toEqual(new Set([false]));
  });

  test("the replicas of a repeat count towards the 20 charts", async () => {
    const repeat = {
      id: "each",
      type: "repeat",
      dataset: "api",
      props: { by: "region", template: { ...chart(["sales"]), id: "t", dataset: undefined } },
    };
    // the chart outside the repeat and one replica for each of the 20 regions
    expect(await animations([chart(["sales"]), repeat], 20)).toEqual(new Set([false]));
  });

  test("1,500 points in all animate, one more does not", async () => {
    expect(await animations(charts(3), 500)).toEqual(new Set([true]));
    expect(await animations([...charts(2), chart(["sales"])], 501)).toEqual(new Set([false]));
  });

  const size = { charts: 1, points: 0, unknownCharts: 0, tableCells: 0 };
  const none = { known: -1, fetched: -1 };

  test("charts whose rows are fetched share what the others leave of the 1,500", () => {
    expect(animatedPoints(size)).toEqual({ known: 1000, fetched: 1000 });
    expect(animatedPoints({ ...size, points: 300, unknownCharts: 4 }).fetched).toBe(300);
    expect(animatedPoints({ ...size, points: 1500, unknownCharts: 1 })).toEqual({
      known: 1000,
      fetched: 0,
    });
    expect(animatedPoints({ ...size, points: 1501, unknownCharts: 1 })).toEqual(none);
    expect(animatedPoints({ ...size, charts: 21 })).toEqual(none);
  });

  /** `count` charts on a dataset whose rows arrive later, and one on 2 rows of the document. */
  const late = async (
    dataset: object,
    count: number,
    rows: number,
    props: Partial<DistillRendererProps> = {},
  ) => {
    draws.length = 0;
    const answer = Array.from({ length: rows }, (_, i) => ({ region: `r${i}`, sales: 1, cost: 1 }));
    const own = { ...chart(["sales"]), id: "own", dataset: "own" };
    const input = {
      ...doc([...charts(count), own], dataset, {
        filters: [
          {
            id: "q",
            label: "Region",
            type: "search",
            bindings: [{ dataset: "api", field: "region" }],
          },
        ],
      }),
      datasets: { api: dataset, own: { ...inlineDataset, rows: ROWS.slice(0, 2) } },
    };
    await mount({
      document: input,
      chartAdapters: [recorded],
      urlHandler: async () => ({ rows: answer }) as UrlResult,
      allowedUrls: ALLOWED,
      rowsResolvers: { all: async () => ({ rows: answer }) },
      ...props,
    });
    const of = (own_: boolean) =>
      new Set(draws.filter((d) => (d.blockId === "own") === own_).map((d) => d.animate));
    return { late: of(false), own: of(true) };
  };
  const yes = new Set([true]);
  const no = new Set([false]);

  test.each([
    ["url", urlDataset],
    ["ref", { type: "ref", sourceKey: "all", paging: "none", columns: COLUMNS }],
  ])("%s charts animate up to their share and do not stop the others", async (_, dataset) => {
    // (1,500 - 2) / 4 = 374.5
    expect(await late(dataset, 4, 374)).toEqual({ late: yes, own: yes });
    expect(await late(dataset, 4, 375)).toEqual({ late: no, own: yes });
  });

  test("a reader's filter does not bring the animation back", async () => {
    const state = { switch: {}, sort: {}, filters: { q: "r37" } };
    expect(await late(urlDataset, 4, 375, { state })).toEqual({ late: no, own: yes });
    expect(await late(urlDataset, 4, 374, { state })).toEqual({ late: yes, own: yes });
  });
});

describe("what the parser cut", () => {
  test("rows and values notices below each block of the dataset, also inside repeat", async () => {
    const restore = parsedAs(() => ({
      truncated: { blocks: 0, filters: 0, datasets: [{ id: "api", rows: true, values: true }] },
    }));
    const repeat = {
      id: "each",
      type: "repeat",
      dataset: "api",
      props: {
        by: "region",
        values: ["East", "West"],
        template: { id: "t", type: "table", props: {} },
      },
    };
    const v = await mount({
      document: doc([chart(["sales"]), repeat], inlineDataset),
    });
    restore();
    const times = (text: string) => v.text().split(text).length - 1;
    expect(times(notice(5))).toBe(3);
    expect(times(MESSAGES.valuesTruncated)).toBe(3);
  });

  test("dropped filters at the top, dropped blocks at the end", async () => {
    const restore = parsedAs(() => ({ truncated: { blocks: 4, filters: 2, datasets: [] } }));
    const v = await mount({
      document: doc([{ id: "m", type: "markdown", props: { content: "BODY" } }], inlineDataset),
    });
    restore();
    const top = interpolate(MESSAGES.filtersDropped, { count: "2" });
    const end = interpolate(MESSAGES.blocksTruncated, { count: "4" });
    const at = (text: string) => v.text().indexOf(text);
    expect(at(top)).toBeGreaterThanOrEqual(0);
    expect(at("BODY")).toBeGreaterThan(at(top));
    expect(at(end)).toBeGreaterThan(at("BODY"));
  });

  test("a count of blocks that stopped at its cap is shown as 100,000+", async () => {
    for (const [blocks, count] of [
      [99_999, "99,999"],
      [100_000, "100,000+"],
    ] as const) {
      const restore = parsedAs(() => ({ truncated: { blocks, filters: 0, datasets: [] } }));
      const v = await mount({
        document: doc([{ id: "m", type: "markdown", props: { content: "BODY" } }], inlineDataset),
      });
      restore();
      expect(v.text()).toContain(interpolate(MESSAGES.blocksTruncated, { count }));
    }
  });

  test.each([
    ["charts_limit_exceeded", "chartLimit"],
    ["chart_series_limit_exceeded", "chartTooManySeries"],
    ["table_cells_limit_exceeded", "tableLimit"],
    ["markdown_cells_limit_exceeded", "markdownTableLimit"],
    ["replicas_limit_exceeded", "repeatLimit"],
  ] as const)("a block that fell back for %s says so", async (reason, message) => {
    const restore = parsedAs((d) => ({
      root: {
        ...(d.root as schema.OkBlockNode),
        children: [
          {
            status: "invalid",
            path: "root.children.0",
            reason,
            message: "",
            id: "chart",
            type: "chart",
          },
        ],
      } as schema.BlockNode,
    }));
    const v = await mount({ document: doc([chart(["sales"])], inlineDataset) });
    restore();
    expect(v.text()).toContain(MESSAGES[message]);
    expect(v.text()).not.toContain(MESSAGES.invalidBlock);
  });
});

describe("a ref or url dataset that lost columns", () => {
  const cutColumns = () =>
    parsedAs(() => ({
      truncated: { blocks: 0, filters: 0, datasets: [{ id: "api", rows: false, values: true }] },
    }));
  const refDataset = { type: "ref", sourceKey: "s", columns: COLUMNS };
  const table = { id: "table", type: "table", dataset: "api", props: {} };
  const resolvers = { s: async () => ({ rows: ROWS, total: ROWS.length }) };
  const times = (all: string, text: string) => all.split(text).length - 1;

  for (const [where, props] of [
    ["on screen", {}],
    ["in print", { target: "print" }],
    ["on slides", { mode: "slides" }],
  ] as const) {
    test(`a ref table says so ${where}`, async () => {
      const restore = cutColumns();
      const v = await mount({ document: doc([table], refDataset), resolvers, ...props });
      restore();
      expect(times(v.text(), MESSAGES.valuesTruncated)).toBeGreaterThan(0);
      expect(v.text()).not.toContain(MESSAGES.rowsTruncated.split("{")[0]!);
    });
  }

  test("a url dataset keeps the parser's notice beside the one for the fetched rows", async () => {
    const restore = cutColumns();
    const v = await mount({
      document: doc([table], urlDataset),
      urlHandler: async () => ({ rows: ROWS }) as UrlResult,
      allowedUrls: ALLOWED,
      limits: { maxRowsPerDataset: 3 },
    });
    restore();
    expect(times(v.text(), MESSAGES.valuesTruncated)).toBe(1);
    expect(times(v.text(), notice(3))).toBe(1);
  });

  const repeat = {
    id: "each",
    type: "repeat",
    dataset: "api",
    props: {
      by: "region",
      values: ["East", "West"],
      template: { id: "t", type: "table", props: {} },
    },
  };

  test("the replicas of a ref repeat say so", async () => {
    const restore = cutColumns();
    const v = await mount({ document: doc([repeat], refDataset), resolvers });
    restore();
    expect(times(v.text(), MESSAGES.valuesTruncated)).toBe(2);
  });

  test("the placeholders of a ref repeat keep room for it", async () => {
    Object.assign(globalThis, {
      IntersectionObserver: class {
        observe() {}
        disconnect() {}
      },
    });
    const restore = cutColumns();
    const v = await mount({ document: doc([repeat], refDataset), resolvers });
    restore();
    Reflect.deleteProperty(globalThis, "IntersectionObserver");
    expect(v.element.find((el) => el.tagName === "TABLE").length).toBe(0);
    expect(times(v.text(), MESSAGES.valuesTruncated)).toBe(2);
  });
});

// A block type is either drawn from its `dataset` or not; a new one has to be put in one list.
describe("which blocks say their dataset was cut", () => {
  const DRAWN = ["chart", "table", "custom"];
  const NOT_DRAWN = [
    "grid",
    "switch",
    "stack",
    "section",
    "kpi_grid",
    "insight",
    "markdown",
    "page_break",
    "callout",
    "image",
    "divider",
    "repeat",
  ];

  test("every block type is classified", () => {
    expect([...DRAWN, ...NOT_DRAWN].sort()).toEqual([...schema.BLOCK_TYPES].sort());
  });

  test.each([...schema.BLOCK_TYPES])("%s", (type) => {
    expect(datasetsOf({ type, dataset: "d", props: {} })).toEqual(
      DRAWN.includes(type) ? ["d"] : [],
    );
  });

  test("an insight says it for the datasets of its claims, not for its own", () => {
    const props = { claims: [{ dataset: "c" }, { dataset: "c" }] };
    expect(datasetsOf({ type: "insight", dataset: "d", props })).toEqual(["c"]);
  });
});

/** A url dataset whose rows are not answered before `answer()`. */
function gated(rows: object[] = ROWS) {
  let answer = () => {};
  const gate = new Promise<void>((resolve) => {
    answer = resolve;
  });
  const urlHandler = async () => {
    await gate;
    return { rows } as UrlResult;
  };
  return { answer: () => answer(), urlHandler };
}

const attributeOf = (el: FakeElement, name: string) => el.getAttribute(name);
/** The one slide on screen: its number, title and blocks. */
function onScreen(v: { element: FakeElement }) {
  const [slide] = v.element.find((el) => el.hasAttribute("data-distill-slide"));
  return {
    index: Number(attributeOf(slide!, "data-distill-slide")),
    title: attributeOf(slide!, "data-distill-slide-title"),
    blocks: slide!
      .find((el) => el.hasAttribute("data-distill-block"))
      .map((el) => attributeOf(el, "data-distill-block")),
  };
}
const slideCount = (v: { element: FakeElement }) =>
  Number(
    attributeOf(
      v.element.find((el) => el.hasAttribute("data-distill-slides"))[0]!,
      "data-distill-slides",
    ),
  );

const picture = (id: string, height = 200) => ({
  id,
  type: "image",
  props: { src: "https://example.com/api/picture.png", alt: "", width: 100, height },
});
/** A chart and an image that fills the rest of its slide: the notice a cut adds takes them apart. */
const pair = (i: number, extra: object = {}) => [
  { ...chart(["sales"]), id: `c${i}`, ...extra },
  picture(`i${i}`),
];
const pairs = (children: object[]) => ({ id: "pairs", type: "stack", children });
const CUT = { allowedUrls: ALLOWED, limits: { maxRowsPerDataset: 3 }, mode: "slides" } as const;
const SEARCH = { id: "f", type: "search", label: "Search" };

describe("slides: cut rows that arrive move the blocks", () => {
  test("another document keeps the slide number", async () => {
    const first = doc([pairs([1, 2, 3, 4].flatMap((i) => pair(i)))], urlDataset);
    // Three slides of its own come first, so the paths of the first document are elsewhere in it.
    const tall = (name: string, count: number) =>
      Array.from({ length: count }, (_, i) => picture(`${name}${i}`, 600));
    const second = doc(
      [pairs([{ ...pairs(tall("q", 3)), id: "lead" }, ...tall("p", 10)])],
      urlDataset,
    );
    const asked: (number | undefined)[] = [];
    const props = {
      ...CUT,
      urlHandler: async () => ({ rows: ROWS }) as UrlResult,
      defaultState: { slide: 3 },
      onStateChange: (s: { slide?: number }) => asked.push(s.slide),
    };
    const v = await mount({ document: first, ...props });
    // The host takes no report: the number it keeps is its own, followed only for this document.
    const before = onScreen(v).index;
    asked.length = 0;
    await v.render({ document: second, ...props });
    expect(asked).toEqual([]);
    expect(onScreen(v).index).toBe(before);
  });

  /**
   * Four slides of two blocks, the reader on the fourth: a picture, then a chart. A filter hides the
   * picture and shows a table that is still loading, which holds the new plan until `loaded()`. The
   * chart stays on screen meanwhile: without a block that reads them, the rows' request is aborted.
   */
  async function heldPlan() {
    const [c4, i4] = pair(4);
    const first = { ...i4!, when: [{ filter: "f", op: "unset" }] };
    const table = {
      id: "table",
      type: "table",
      dataset: "ref",
      props: {},
      when: [{ filter: "f", op: "set" }],
    };
    const document = {
      ...doc([pairs([...[1, 2, 3].flatMap((i) => pair(i)), first, c4!]), table], urlDataset),
      datasets: {
        api: urlDataset,
        other: inlineDataset,
        ref: { type: "ref", sourceKey: "s", columns: COLUMNS },
      },
      filters: [{ ...SEARCH, bindings: [{ dataset: "other", field: "region" }] }],
    };
    const g = gated();
    let loaded = () => {};
    const resolvers = {
      s: async () => {
        await new Promise<void>((resolve) => {
          loaded = resolve;
        });
        return { rows: ROWS, total: ROWS.length };
      },
    };
    const asked: (number | undefined)[] = [];
    const props = (slide: number, filters: Record<string, string>) => ({
      document,
      ...CUT,
      urlHandler: g.urlHandler,
      resolvers,
      state: { slide, filters, switch: {}, sort: {} },
      onStateChange: (s: { slide?: number }) => asked.push(s.slide),
    });
    const v = await mount(props(3, {}));
    expect(onScreen(v).blocks).toEqual(["i4", "c4"]);
    const arrive = async () => {
      g.answer();
      await sleep(100);
      loaded();
      await sleep(300);
    };
    return { v, asked, props, arrive };
  }

  test("the reader keeps their place when a filter hides their block in the same replan", async () => {
    const { v, asked, props, arrive } = await heldPlan();
    await v.render(props(3, { f: "East" }));
    await arrive();
    const moved = asked.at(-1);
    expect(moved).toBeDefined();
    await v.render(props(moved!, { f: "East" }));
    expect(onScreen(v).blocks).toContain("c4");
  });

  test("a host that sets its own slide as it hides blocks wins over the cut rows", async () => {
    const { v, asked, props, arrive } = await heldPlan();
    await v.render(props(1, { f: "East" }));
    await arrive();
    expect(asked).toEqual([]);
    expect(onScreen(v).index).toBe(1);
  });

  test("a followed block that is gone falls back to the next survivor", () => {
    const slide = (path: string) => ({ items: [{ node: { path } }] });
    const before = [slide("a"), slide("b")] as never;
    const after = [slide("x"), slide("y"), slide("b")] as never;
    const gone = { path: "a", asked: 0 };
    expect(followTarget(after, 0, 0, undefined, gone, { before, at: 0 })).toBe(2);
  });

  test("a custom block that reads nothing changed is not mounted again", async () => {
    let mounts = 0;
    function CountedProbe() {
      useEffect(() => void (mounts += 1), []);
      return null;
    }
    const Counter = defineBlock({
      name: "x:counter",
      props: z.object({}),
      component: CountedProbe,
    });
    const custom = { id: "counter", type: "custom", name: "x:counter", props: {} };
    const g = gated();
    const v = await mount({
      document: doc([pairs([...[1, 2, 3, 4].flatMap((i) => pair(i)), custom])], urlDataset),
      ...CUT,
      urlHandler: g.urlHandler,
      blocks: [Counter],
    });
    const before = mounts;
    const count = slideCount(v);
    expect(before).toBeGreaterThan(0);
    g.answer();
    await sleep(300);
    expect(slideCount(v)).toBeGreaterThan(count);
    expect(mounts).toBe(before);
  });
});

describe("slides in print with no slide", () => {
  test("the document notices are still printed, and the deck is ready", async () => {
    const restore = parsedAs(() => ({ truncated: { blocks: 4, filters: 2, datasets: [] } }));
    const v = await mount({
      document: {
        ...doc([], inlineDataset),
        filters: [{ ...SEARCH, bindings: [] }],
        root: { id: "root", type: "grid", when: [{ filter: "f", op: "set" }], children: [] },
      },
      mode: "slides",
      target: "print",
    });
    restore();
    expect(slideCount(v)).toBe(0);
    expect(v.count("data-distill-slide-notices")).toBe(1);
    expect(v.text()).toContain(interpolate(MESSAGES.filtersDropped, { count: "2" }));
    expect(v.text()).toContain(interpolate(MESSAGES.blocksTruncated, { count: "4" }));
    expect(v.ready).toEqual([0]);
  });
});

describe("a repeat the limits left without replicas", () => {
  const repeat = {
    id: "each",
    type: "repeat",
    dataset: "api",
    props: { by: "region", template: { id: "t", type: "table", props: {} } },
  };
  const long = ROWS.map((row) => ({ ...row, region: "x".repeat(200) }));
  // The pending template asks where the focus is as it leaves; the fake DOM cannot say.
  let element: { getRootNode?: () => unknown; contains?: () => boolean };
  beforeAll(() => {
    element = Object.getPrototypeOf(dom.document.createElement("div")) as typeof element;
    element.getRootNode = () => dom.document;
    element.contains = () => false;
  });
  afterAll(() => {
    delete element.getRootNode;
    delete element.contains;
  });

  for (const mode of ["dashboard", "report", "slides"] as const) {
    test(`says once what was cut (${mode})`, async () => {
      const v = await mount({
        document: doc([repeat], urlDataset),
        mode,
        urlHandler: async () => ({ rows: long }) as UrlResult,
        allowedUrls: ALLOWED,
        limits: { maxStringLength: 100 },
      });
      expect(v.text().split(MESSAGES.valuesTruncated)).toHaveLength(2);
    });
  }

  test("the fetched rows are not read again when only the frame is drawn again", async () => {
    let reads = 0;
    const row = {
      get region() {
        reads++;
        return null;
      },
      sales: 1,
      cost: 1,
    };
    const props: DistillRendererProps = {
      document: doc([repeat], urlDataset),
      urlHandler: async () => ({ rows: [row] }) as UrlResult,
      allowedUrls: ALLOWED,
    };
    const v = await mount(props);
    const before = reads;
    expect(before).toBeGreaterThan(0);
    await v.render({ ...props, messages: { empty: "NONE" } });
    expect(v.text()).toContain("NONE");
    expect(reads).toBe(before);
  });

  test("the slide plan leaves room for it", () => {
    const parsed = schema.parseDocument(doc([repeat], inlineDataset) as never);
    const node = (parsed.root as schema.OkBlockNode).children[0]!;
    const datasets = {
      api: { status: "ok", dataset: { type: "inline", columns: COLUMNS, rows: [] } },
    };
    const height = (lines: string[]) =>
      cellHeight(node, 600, { datasets, selection: {}, notices: () => lines } as never);
    expect(height([MESSAGES.valuesTruncated])).toBeGreaterThan(height([]));
  });
});

describe("a chart over maxPointsPerChart does no work on its rows", () => {
  const over = (props: object, rows: object[] = ROWS, extra: Partial<DistillRendererProps> = {}) =>
    mount({
      document: doc([{ id: "chart", type: "chart", title: "Sales chart", dataset: "api", props }], {
        type: "inline",
        columns: COLUMNS,
        rows,
      }),
      limits: { maxPointsPerChart: 4 },
      ...extra,
    });
  const bar = { chartType: "bar", x: "region", series: [{ field: "sales" }] };

  const expectNoticeOnly = (v: Awaited<ReturnType<typeof over>>) => {
    expect(v.text()).toContain(MESSAGES.chartTooManyPoints);
    expect(v.codes()).toEqual(["chart_points_limit_exceeded"]);
    expect(v.ready).toEqual([0]);
  };

  test("an annotation that matches nothing is not looked for", async () => {
    expectNoticeOnly(await over({ ...bar, annotations: [{ x: "Nowhere", text: "note" }] }));
  });

  test("funnel rows that are no stage are not reported", async () => {
    const rows = ROWS.map((row, i) => ({ ...row, sales: i === 0 ? -1 : row.sales }));
    expectNoticeOnly(await over({ ...bar, chartType: "funnel" }, rows));
  });

  test("a pie with no slice still says it has too many points", async () => {
    const rows = ROWS.map((row) => ({ ...row, sales: 0 }));
    expectNoticeOnly(await over({ ...bar, chartType: "pie" }, rows));
  });

  test("the host's chart adapter is not called", async () => {
    let calls = 0;
    const adapter: ChartAdapter = {
      name: "counting",
      supports: () => true,
      component: () => {
        calls++;
        return null;
      },
    };
    for (const chartType of ["bar", "heatmap"]) {
      const props = { ...bar, chartType, ...(chartType === "heatmap" ? { y: "region" } : {}) };
      expectNoticeOnly(await over(props, ROWS, { chartAdapters: [adapter] }));
    }
    expect(calls).toBe(0);
  });
});

describe("maxSlides", () => {
  const sections = doc(
    [1, 2, 3].map((i) => section(`s${i}`, [md(`m${i}`)])),
    inlineDataset,
  );
  const cut = (count: number) => interpolate(MESSAGES.slidesTruncated, { count: String(count) });

  test("on screen: exactly at the limit says nothing; one over says so and stops there", async () => {
    const v = await mount({ document: sections, mode: "slides", limits: { maxSlides: 3 } });
    expect(slideCount(v)).toBe(3);
    expect(v.text()).not.toContain(cut(3));
    expect(v.codes()).toEqual([]);

    // A new limit alone replans; a slide the host asks for past the end is the last one.
    await v.render({
      document: sections,
      mode: "slides",
      limits: { maxSlides: 2 },
      state: { slide: 2, switch: {}, sort: {} },
    });
    expect(slideCount(v)).toBe(2);
    expect(onScreen(v).blocks).toEqual(["m2"]);
    expect(v.text()).toContain(cut(2));
    expect(v.codes()).toEqual(["slides_limit_exceeded"]);
  });

  test("in print: the notice is on the extra last page", async () => {
    const v = await mount({
      document: sections,
      mode: "slides",
      target: "print",
      limits: { maxSlides: 2 },
    });
    expect(v.count("data-distill-slide")).toBe(2);
    expect(v.count("data-distill-slide-notices")).toBe(1);
    expect(v.text()).toContain(cut(2));
  });
});

// Already what the table blocks do with `print.maxRows`; kept so a lowered one stays visible.
describe("print.maxRows lowered by maxTableCells", () => {
  const rows = Array.from({ length: 300 }, (_, i) => ({ region: `r${i}`, sales: i, cost: i }));
  const long = doc([{ id: "t", type: "table", dataset: "api", props: {} }], {
    ...inlineDataset,
    rows,
  });
  // Three columns: the header and the 200 rows on screen take 603 cells; 10 more rows print.
  const limits = { maxTableCells: 633 };
  const omitted = interpolate(MESSAGES.omittedRows, { count: "90" });

  test.each([
    { target: "print" },
    { mode: "slides", state: { slide: 99, switch: {}, sort: {} } }, // the last slide
    { mode: "slides", target: "print" },
  ] as const)("says how many rows are left out: %j", async (view) => {
    const v = await mount({ document: long, limits, ...view });
    expect(v.text()).toContain(omitted);
    expect(v.text()).toContain("r209");
    expect(v.text()).not.toContain("r210");
  });
});

describe("maxInsightItems", () => {
  const long = (texts: string) =>
    doc(
      [
        {
          id: "i",
          type: "insight",
          props: {
            summary: "s",
            highlights: Array.from({ length: 5 }, (_, i) => ({ text: `${texts}${i}` })),
          },
        },
      ],
      inlineDataset,
    );
  const omitted = interpolate(MESSAGES.omittedItems, { count: "3" });

  test.each([{ mode: "report" }, { mode: "report", target: "print" }] as const)(
    "draws the first items and says how many are left out: %j",
    async (view) => {
      const v = await mount({ document: long("h"), limits: { maxInsightItems: 2 }, ...view });
      expect(v.text()).toContain("h1");
      expect(v.text()).not.toContain("h2");
      expect(v.text()).toContain(omitted);
      expect(v.codes()).toEqual(["insight_items_limit_exceeded"]);
    },
  );

  test("draws every item, and no such line, at the limit", async () => {
    const v = await mount({
      document: long("h"),
      limits: { maxInsightItems: 5 },
      mode: "report",
    });
    expect(v.text()).toContain("h4");
    expect(v.count("data-distill-omitted")).toBe(0);
  });
});
