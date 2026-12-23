// A `chartAdapters` that changes or throws (docs/design/v1/m6.md 3.1): a failed chart is tried again, readiness
// starts over, a throw from `supports` / `supportsOption` or a missing `component` never costs more than its chart,
// and what is said of an adapter is said once per adapter.
import { afterAll, afterEach, beforeAll, describe, expect, test } from "bun:test";
import { act, useEffect } from "react";
import type { Root } from "react-dom/client";
import { z } from "zod";
import {
  type ChartAdapter,
  type ChartAdapterProps,
  defineBlock,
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

const roots: Root[] = [];
let consoleError: typeof console.error;
beforeAll(() => {
  // React logs every error a boundary catches
  consoleError = console.error;
  console.error = () => {};
});
afterAll(() => {
  console.error = consoleError;
});
afterEach(() => {
  for (const root of roots.splice(0)) act(() => root.unmount());
});

/** Draws and settles. */
function Good({ onSettled, width, height }: ChartAdapterProps) {
  useEffect(() => onSettled("success"), [onSettled]);
  return <svg width={width} height={height} data-good="" />;
}
/** Draws and settles only when the test says so. */
let finishSlow: (() => void)[] = [];
function Slow({ onSettled }: ChartAdapterProps) {
  useEffect(() => {
    finishSlow.push(() => onSettled("success"));
  }, [onSettled]);
  return <svg data-slow="" />;
}
function Broken(): never {
  throw new Error("cannot draw");
}
function BrokenToo(): never {
  throw new Error("cannot draw either");
}

const adapter = (name: string, component: ChartAdapter["component"]): ChartAdapter => ({
  name,
  supports: () => true,
  component,
});
const good = adapter("good", Good);
const slow = adapter("slow", Slow);
const broken = adapter("broken", Broken);
const brokenToo = adapter("broken-too", BrokenToo);

const dataset = {
  type: "inline",
  columns: [
    { key: "a", label: "A", type: "string" },
    { key: "b", label: "B", type: "number" },
  ],
  rows: [
    { a: "x", b: 2 },
    { a: "y", b: 3 },
  ],
};
const chart = (id: string) => ({
  id,
  type: "chart",
  dataset: "d",
  props: { chartType: "bar", x: "a", series: [{ field: "b" }] },
});
const documentOf = (...children: object[]) => ({
  version: "1",
  meta: { title: "t" },
  datasets: { d: dataset },
  root: { id: "root", type: "grid", children },
});
const one = documentOf(chart("c1"));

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
  const count = (attribute: string) => element.find((el) => el.hasAttribute(attribute)).length;
  return {
    render,
    ready,
    count,
    isReady: () => count("data-distill-ready") === 1,
    diagnostics: () => events.flatMap((e) => (e.kind === "diagnostics" ? e.diagnostics : [])),
    renderErrors: () => events.filter((e) => e.kind === "render").length,
    adapterErrors: () =>
      events
        .flatMap((e) => (e.kind === "diagnostics" ? e.diagnostics : []))
        .filter((d) => d.code === "chart_adapter_error")
        .map((d) => d.message),
  };
}

describe("a chart that fell back and another chartAdapters", () => {
  test("it is tried again; an array literal with the same elements tries nothing", async () => {
    const view = await mount({ document: one, chartAdapters: [broken] });
    expect(view.count("data-good")).toBe(0);
    expect(view.renderErrors()).toBe(1);
    expect(view.adapterErrors()).toHaveLength(1);
    await view.render({ chartAdapters: [broken] });
    expect(view.renderErrors()).toBe(1);
    await view.render({ chartAdapters: [good] });
    expect(view.count("data-good")).toBe(1);
    expect(view.ready.at(-1)).toBe(0);
  });

  test("a second adapter that throws is reported too, and the first one not again", async () => {
    const view = await mount({ document: one, chartAdapters: [broken] });
    await view.render({ chartAdapters: [brokenToo] });
    expect(view.renderErrors()).toBe(2);
    expect(view.adapterErrors().map((m) => m.split('"')[1])).toEqual(["broken", "broken-too"]);
    await view.render({ chartAdapters: [broken] });
    expect(view.renderErrors()).toBe(2);
    expect(view.adapterErrors()).toHaveLength(2);
  });

  test("a chart in a replica of a repeat is tried again too", async () => {
    const repeat = {
      id: "rep",
      type: "repeat",
      dataset: "d",
      props: { by: "a", template: chart("cell") },
    };
    const view = await mount({ document: documentOf(repeat), chartAdapters: [broken] });
    expect(view.renderErrors()).toBe(2);
    await view.render({ chartAdapters: [good] });
    expect(view.count("data-good")).toBe(2);
  });

  test("blocks that are not charts are neither remounted nor tried again", async () => {
    let mounts = 0;
    let throws = 0;
    const Probe = defineBlock({
      name: "x:probe",
      props: z.object({}),
      component: function Probe() {
        useEffect(() => void mounts++, []);
        return null;
      },
    });
    const Thrower = defineBlock({
      name: "x:thrower",
      props: z.object({}),
      component: () => {
        throws++;
        throw new Error("block");
      },
    });
    const custom = (name: string) => ({ id: name.slice(2), type: "custom", name, props: {} });
    const view = await mount({
      document: documentOf(chart("c1"), custom("x:probe"), custom("x:thrower")),
      blocks: [Probe, Thrower],
      chartAdapters: [good],
    });
    const before = throws;
    await view.render({ chartAdapters: [adapter("other", Good)] });
    expect(mounts).toBe(1);
    expect(throws).toBe(before);
  });
});

describe("readiness and another chartAdapters", () => {
  test("starts over, and onReady fires again once the new draw settled", async () => {
    finishSlow = [];
    const view = await mount({ document: one, chartAdapters: [good] });
    expect(view.ready).toEqual([0]);
    await view.render({ chartAdapters: [slow] });
    expect(view.isReady()).toBe(false);
    expect(view.ready).toEqual([0]);
    await act(async () => finishSlow.at(-1)!());
    await wait();
    expect(view.isReady()).toBe(true);
    expect(view.ready).toEqual([0, 0]);
  });

  test("starts over too when the component is the same, and ends", async () => {
    const view = await mount({ document: one, chartAdapters: [good] });
    await view.render({ chartAdapters: [adapter("same-component", Good)] });
    expect(view.ready).toEqual([0, 0]);
  });

  test("in slides it starts over as well", async () => {
    const view = await mount({ document: one, mode: "slides", chartAdapters: [good] });
    const before = view.ready.length;
    await view.render({ chartAdapters: [adapter("other", Good)] });
    expect(view.ready.length).toBe(before + 1);
    expect(view.ready.at(-1)).toBe(0);
  });

  test("a chart with nothing to draw is ready again", async () => {
    const empty = { ...documentOf(chart("c1")), datasets: { d: { ...dataset, rows: [] } } };
    const view = await mount({ document: empty, chartAdapters: [good] });
    await view.render({ chartAdapters: [adapter("other", Good)] });
    expect(view.ready).toEqual([0, 0]);
  });

  test("an array literal with the same elements starts nothing", async () => {
    const view = await mount({ document: one, chartAdapters: [good] });
    await view.render({ chartAdapters: [good] });
    await view.render({ chartAdapters: [good] });
    expect(view.ready).toEqual([0]);
  });
});

describe("an adapter that throws outside its component", () => {
  const unsure: ChartAdapter = {
    name: "unsure",
    supports: () => {
      throw new Error("no idea");
    },
    component: Good,
  };

  for (const mode of ["dashboard", "slides"] as const)
    test(`supports: the next adapter draws, and it is reported once (${mode})`, async () => {
      const view = await mount({ document: one, mode, chartAdapters: [unsure, good] });
      expect(view.count("data-good")).toBeGreaterThan(0);
      await view.render({ chartAdapters: [unsure, good] });
      await view.render({ chartAdapters: [unsure, slow] });
      expect(view.adapterErrors()).toHaveLength(1);
      expect(view.adapterErrors()[0]).toContain('"unsure"');
      expect(view.renderErrors()).toBe(0);
    });

  test("supports: the built-in adapter draws when there is no other", async () => {
    const view = await mount({ document: one, chartAdapters: [unsure] });
    // no `onReady` here: the built-in adapter needs a real layout to settle
    expect(view.count("data-distill-chart")).toBe(1);
    expect(view.adapterErrors()[0]).toContain('"unsure"');
    expect(view.renderErrors()).toBe(0);
  });

  test("supportsOption: only its chart falls back", async () => {
    const picky: ChartAdapter = {
      ...adapter("picky", Good),
      supportsOption: () => {
        throw new Error("no idea");
      },
    };
    const asked = { ...chart("c2"), props: { ...chart("c2").props, stacked: true } };
    const view = await mount({ document: documentOf(chart("c1"), asked), chartAdapters: [picky] });
    expect(view.count("data-good")).toBe(1);
    expect(view.renderErrors()).toBe(1);
  });
});

/** Draws, but not the `stacked` option. */
const without = (name: string): ChartAdapter => ({
  ...adapter(name, Good),
  supportsOption: (option) => option !== "stacked",
});
const stacked = (id: string) => ({ ...chart(id), props: { ...chart(id).props, stacked: true } });

describe("an option that a second adapter cannot draw either", () => {
  const unsupported = (view: Awaited<ReturnType<typeof mount>>) =>
    view
      .diagnostics()
      .filter((d) => d.code === "chart_option_unsupported")
      .map((d) => `${d.message.split('"')[1]} ${d.path.join(".")}`);
  const first = without("first");
  const second = without("second");

  test("is reported once per adapter, at the option", async () => {
    const view = await mount({ document: documentOf(stacked("c1")), chartAdapters: [first] });
    await view.render({ chartAdapters: [second] });
    await view.render({ chartAdapters: [first] });
    expect(unsupported(view)).toEqual([
      "first root.children.0.props.stacked",
      "second root.children.0.props.stacked",
    ]);
  });

  test("keeps the path of each replica", async () => {
    const repeat = {
      id: "rep",
      type: "repeat",
      dataset: "d",
      props: { by: "a", template: stacked("cell") },
    };
    const view = await mount({ document: documentOf(repeat), chartAdapters: [first] });
    await view.render({ chartAdapters: [second] });
    const reported = unsupported(view);
    expect(reported).toHaveLength(4);
    expect(new Set(reported).size).toBe(4);
  });

  test("is reported once by the screen tree and the print copy together", async () => {
    const view = await mount({ document: documentOf(stacked("c1")), chartAdapters: [first] });
    for (const event of ["beforeprint", "afterprint"]) {
      await act(async () => void globalThis.dispatchEvent(new Event(event)));
      await wait();
    }
    expect(unsupported(view)).toHaveLength(1);
  });
});

describe("a supports that throws for one chart type", () => {
  const heatmap = {
    ...chart("h"),
    props: { chartType: "heatmap", x: "a", y: "a", series: [{ field: "b" }] },
  };
  const make = (): ChartAdapter => ({
    ...adapter("no-heatmap", Good),
    supports: (type) => {
      if (type === "heatmap") throw new Error("no idea");
      return true;
    },
  });

  test("the document that asks for the type reports it once, with the type", async () => {
    const view = await mount({
      document: documentOf(heatmap, chart("c1")),
      chartAdapters: [make()],
    });
    await view.render();
    expect(view.adapterErrors()).toHaveLength(1);
    expect(view.adapterErrors()[0]).toContain('"no-heatmap"');
    expect(view.adapterErrors()[0]).toContain('"heatmap"');
  });

  test("a repeat template asks for its type too", async () => {
    const repeat = {
      id: "rep",
      type: "repeat",
      dataset: "d",
      props: { by: "a", template: heatmap },
    };
    const view = await mount({ document: documentOf(repeat), chartAdapters: [make()] });
    expect(view.adapterErrors()).toHaveLength(1);
  });

  test("a later document and another renderer without the type report nothing", async () => {
    const picky = make();
    const view = await mount({ document: documentOf(heatmap), chartAdapters: [picky] });
    await view.render({ document: documentOf(chart("c1")) });
    expect(view.adapterErrors()).toHaveLength(1);
    const other = await mount({ document: one, chartAdapters: [picky] });
    expect(other.adapterErrors()).toEqual([]);
    expect(other.count("data-good")).toBe(1);
  });

  test("a throw is forgotten once a call for the type returns", async () => {
    let calls = 0;
    const flaky: ChartAdapter = {
      ...adapter("flaky", Good),
      supports: () => {
        if (calls++ === 0) throw new Error("not yet");
        return true;
      },
    };
    await mount({ document: one, chartAdapters: [flaky] });
    const other = await mount({ document: one, chartAdapters: [flaky] });
    expect(other.adapterErrors()).toEqual([]);
  });
});

describe("an adapter object that is not what the type says", () => {
  const Still = defineBlock({
    name: "x:still",
    props: z.object({}),
    component: () => <p data-still="" />,
  });
  const document = documentOf(chart("c1"), {
    id: "still",
    type: "custom",
    name: "x:still",
    props: {},
  });

  for (const component of [undefined, null])
    test(`a component that is ${component}: only the chart falls back`, async () => {
      const view = await mount({
        document,
        blocks: [Still],
        chartAdapters: [adapter("nothing", component as unknown as ChartAdapter["component"])],
      });
      expect(view.count("data-still")).toBe(1);
      expect(view.renderErrors()).toBe(1);
      expect(view.adapterErrors()).toHaveLength(1);
    });

  for (const element of [undefined, null])
    test(`${element} in the array is ignored`, async () => {
      const view = await mount({
        document,
        blocks: [Still],
        chartAdapters: [element as unknown as ChartAdapter, good],
      });
      expect(view.count("data-good")).toBe(1);
      expect(view.count("data-still")).toBe(1);
      expect(view.renderErrors()).toBe(0);
      expect(view.adapterErrors()).toEqual([]);
    });
});
