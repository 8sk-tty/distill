// m9.md 3.1, 3.4 and 3.7 through the Renderer: the rows of a `url` dataset are cut to the limits, a
// chart with too many points is replaced by a notice, and the reader is told what is missing.
// The parser fills `ParsedDocument.truncated`; here it is hand-built at that seam (`parsedAs`).
import * as schema from "@8sk-tty/distill-schema";
import { fakeAdapters } from "../../../apps/playground/src/e2e/chart-adapter-fixture.tsx";
import { afterAll, afterEach, beforeAll, describe, expect, spyOn, test } from "bun:test";
import { act } from "react";
import type { Root } from "react-dom/client";
import { z } from "zod";
import { type ChartAdapter, type ChartAdapterProps, defineBlock } from "../src/index.ts";
import { getMessages, interpolate } from "../src/i18n/index.ts";
import { datasetsOf } from "../src/renderer/dataset-notices.ts";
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
    const v = await view({ limits: { maxStringLength: 4 } });
    expect(rowsSeen()?.map((r) => r.region)).toEqual(["East", "West", null, null, "Mid"]);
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

  test("a chart over maxCharts says so", async () => {
    const restore = parsedAs((d) => ({
      root: {
        ...(d.root as schema.OkBlockNode),
        children: [
          {
            status: "invalid",
            path: "root.children.0",
            reason: "charts_limit_exceeded",
            message: "",
            id: "chart",
            type: "chart",
          },
        ],
      } as schema.BlockNode,
    }));
    const v = await mount({ document: doc([chart(["sales"])], inlineDataset) });
    restore();
    expect(v.text()).toContain(MESSAGES.chartLimit);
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
