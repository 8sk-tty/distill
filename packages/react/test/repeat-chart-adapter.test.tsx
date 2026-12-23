// A chart template of a `repeat` drawn by a host adapter (docs/design/v1/m6.md 3.1 and 3.2): the fake SVG adapter of
// the e2e page, wrapped so that the props of every draw can be read.
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test } from "bun:test";
import { act } from "react";
import type { Root } from "react-dom/client";
import { fakeAdapters } from "../../../apps/playground/src/e2e/chart-adapter-fixture.tsx";
import {
  type BlockClickEvent,
  type ChartAdapter,
  type ChartAdapterProps,
  DistillRenderer,
  type DistillErrorEvent,
  type DistillRendererProps,
} from "../src/index.ts";
import { tick } from "./data-helpers.ts";
import { FakeElement, installFakeDom, type FakeDom } from "./fake-dom.ts";

let dom: FakeDom;
let createRoot: typeof import("react-dom/client").createRoot;
const LAYOUT: PropertyDescriptorMap = {
  children: {
    configurable: true,
    get(this: FakeElement) {
      return this.childNodes.filter((c) => c instanceof FakeElement);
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

const roots: Root[] = [];
let consoleError: typeof console.error;
beforeAll(async () => {
  dom = installFakeDom();
  Object.defineProperties(FakeElement.prototype, LAYOUT);
  Object.assign(globalThis.ResizeObserver.prototype, { unobserve() {} });
  Object.assign(globalThis, { CSS: { escape: (text: string) => text } });
  createRoot = (await import("react-dom/client")).createRoot;
  // React logs every error a boundary catches
  consoleError = console.error;
  console.error = () => {};
});
afterAll(() => {
  console.error = consoleError;
  for (const key of Object.keys(LAYOUT)) Reflect.deleteProperty(FakeElement.prototype, key);
  Reflect.deleteProperty(globalThis, "CSS");
  dom.restore();
});
afterEach(() => {
  for (const root of roots.splice(0)) act(() => root.unmount());
});

const [fake] = fakeAdapters("svg") as [ChartAdapter];
const Svg = fake.component;

/** The props of every draw, newest last. */
let draws: ChartAdapterProps[] = [];
beforeEach(() => {
  draws = [];
});
function recorded(
  name: string,
  extra: Partial<ChartAdapter> = {},
  fails?: (props: ChartAdapterProps) => boolean,
): ChartAdapter {
  return {
    name,
    supports: fake.supports,
    component: function Recorded(props: ChartAdapterProps) {
      if (fails?.(props)) throw new Error("cannot draw this one");
      draws.push(props);
      return <Svg {...props} />;
    },
    ...extra,
  };
}
const svg = recorded("svg");
const other = recorded("other");

/** The newest draw of each block id. */
const newest = () => new Map(draws.map((d) => [d.blockId, d]));

const REGIONS = ["East", "West", "North"];
const dataset = {
  type: "inline",
  columns: [
    { key: "region", label: "Region", type: "string" },
    { key: "month", label: "Month", type: "string" },
    { key: "sales", label: "Sales", type: "number" },
  ],
  rows: REGIONS.flatMap((region, r) =>
    ["Jan", "Feb"].map((month, m) => ({ region, month, sales: (r + 1) * 10 + m })),
  ),
};
const template = {
  id: "cell",
  type: "chart",
  props: {
    chartType: "bar",
    x: "month",
    series: [{ field: "sales" }],
    referenceLines: [{ value: 5 }],
  },
};
const repeat = {
  id: "rep",
  type: "repeat",
  dataset: "d",
  props: { by: "region", columns: 1, template },
};
const documentOf = (...children: object[]) => ({
  version: "1",
  meta: { title: "t", locale: "en-US" },
  datasets: { d: dataset },
  root: { id: "root", type: "grid", children },
});
const document = documentOf(repeat);

const wait = () =>
  act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 80));
    await tick(32);
  });

async function mount(props: DistillRendererProps) {
  const element = dom.document.createElement("div");
  dom.document.body.appendChild(element);
  const root = createRoot(element as unknown as Element);
  roots.push(root);
  const ready: number[] = [];
  const events: DistillErrorEvent[] = [];
  let current = props;
  const render = async (more: Partial<DistillRendererProps> = {}) => {
    current = { ...current, ...more };
    await act(async () => {
      root.render(
        <DistillRenderer
          onReady={({ errors }) => ready.push(errors)}
          onError={(event) => events.push(event)}
          {...current}
        />,
      );
    });
    await wait();
  };
  await render();
  const find = (attribute: string) => element.find((el) => el.hasAttribute(attribute));
  return {
    render,
    ready,
    events,
    isReady: () => find("data-distill-ready").length === 1,
    drawn: () => find("data-fake-adapter").length,
    charts: () => find("data-distill-chart").length,
    diagnostics: () => events.flatMap((e) => (e.kind === "diagnostics" ? e.diagnostics : [])),
  };
}

/** What the replicas are asked to draw: their own rows, without motion, under ids of their own. */
function expectReplicaDraws() {
  const byId = newest();
  expect([...byId.keys()].sort()).toEqual(["rep#1", "rep#2", "rep#3"]);
  [...byId.keys()].sort().forEach((id, i) => {
    const props = byId.get(id)!;
    expect(props.rows.map((row) => row.region)).toEqual([REGIONS[i], REGIONS[i]]);
    expect(props.rows.map((row) => row.sales)).toEqual([(i + 1) * 10, (i + 1) * 10 + 1]);
  });
  expect(draws.every((d) => d.animate === false)).toBe(true);
}

describe("every replica of a chart template is drawn by the host adapter", () => {
  test("on screen", async () => {
    const view = await mount({ document, chartAdapters: [svg] });
    expect(view.drawn()).toBe(3);
    expectReplicaDraws();
    expect(draws.every((d) => d.target === "screen")).toBe(true);
    expect(view.ready).toEqual([0]);
    expect(view.diagnostics()).toEqual([]);
  });

  for (const mode of ["dashboard", "report"] as const)
    test(`in print (${mode})`, async () => {
      const view = await mount({ document, mode, target: "print", chartAdapters: [svg] });
      expect(view.drawn()).toBe(3);
      expectReplicaDraws();
      expect(draws.every((d) => d.target === "print")).toBe(true);
      expect(view.ready).toEqual([0]);
    });
});

test("`onMarkClick` in a replica names the repeat and the replica", async () => {
  const clicks: BlockClickEvent[] = [];
  await mount({ document, chartAdapters: [svg], onBlockClick: (event) => clicks.push(event) });
  const second = newest().get("rep#2")!;
  // the fake DOM has no `MouseEvent`: a native event is given, as a real adapter does
  const native = { type: "click" } as MouseEvent;
  await act(async () => second.onMarkClick!({ row: second.rows[0]!, field: "sales", native }));
  expect(clicks).toHaveLength(1);
  expect(clicks[0]!.blockId).toBe("rep");
  expect(clicks[0]!.repeat).toEqual({ index: 2, value: "West" });
});

test("an adapter that throws for one replica: that one falls back, and the repeat is named", async () => {
  const picky = recorded("picky", {}, (props) => props.rows[0]?.region === "West");
  const view = await mount({ document, chartAdapters: [picky] });
  expect(view.drawn()).toBe(2);
  expect([...newest().keys()].sort()).toEqual(["rep#1", "rep#3"]);
  expect(view.events.filter((e) => e.kind === "render").map((e) => e.blockId)).toEqual(["rep"]);
  const failed = view.diagnostics().filter((d) => d.code === "chart_adapter_error");
  expect(failed.map((d) => d.blockId)).toEqual(["rep"]);
  expect(view.ready).toEqual([1]);
});

test("`chart_option_unsupported` in a replica names the repeat", async () => {
  const plain = recorded("plain", { supportsOption: (name) => name !== "referenceLines" });
  const view = await mount({ document, chartAdapters: [plain] });
  const reported = view.diagnostics().filter((d) => d.code === "chart_option_unsupported");
  expect(reported.map((d) => d.blockId)).toEqual(["rep", "rep", "rep"]);
  expect(new Set(reported.map((d) => d.path.join("."))).size).toBe(3);
});

test("a skipped value of a pie in a replica names the repeat", async () => {
  const pie = {
    ...template,
    props: { chartType: "pie", x: "month", series: [{ field: "sales" }] },
  };
  const rows = dataset.rows.map((row) => (row.month === "Jan" ? { ...row, sales: null } : row));
  const view = await mount({
    document: {
      ...documentOf({ ...repeat, props: { ...repeat.props, template: pie } }),
      datasets: { d: { ...dataset, rows } },
    },
    chartAdapters: [svg],
  });
  const reported = view.diagnostics().filter((d) => d.code === "chart_value_skipped");
  expect(reported.length).toBeGreaterThan(0);
  expect(new Set(reported.map((d) => d.blockId))).toEqual(new Set(["rep"]));
});

describe("another `chartAdapters`", () => {
  /** The replica numbers inside the window. */
  const inView = new Set<number>();
  class Observer {
    constructor(private readonly callback: (entries: { isIntersecting: boolean }[]) => void) {}
    observe(target: FakeElement) {
      const n = Number(target.getAttribute("data-ds-replica"));
      queueMicrotask(() => this.callback([{ isIntersecting: inView.has(n) }]));
    }
    disconnect() {}
  }
  beforeEach(() => {
    inView.clear();
    inView.add(1);
    Object.assign(globalThis, { IntersectionObserver: Observer });
  });
  afterEach(() => {
    Reflect.deleteProperty(globalThis, "IntersectionObserver");
  });

  test("redraws the replicas already drawn, leaves the others, and is ready again", async () => {
    const view = await mount({ document, chartAdapters: [svg] });
    // one column: the first is seen and the second is its neighbour
    expect([...newest().keys()].sort()).toEqual(["rep#1", "rep#2"]);
    expect(view.ready).toEqual([0]);
    draws = [];
    await view.render({ chartAdapters: [other] });
    expect([...newest().keys()].sort()).toEqual(["rep#1", "rep#2"]);
    expect(view.drawn()).toBe(2);
    expect(view.charts()).toBe(2);
    expect(view.isReady()).toBe(true);
    expect(view.ready).toEqual([0, 0]);
  });
});
