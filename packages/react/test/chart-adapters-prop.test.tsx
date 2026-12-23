// The public `chartAdapters` prop (docs/design/v1/m6.md 3.1), through `<DistillRenderer>` and the root exports only.
// The seam itself (what an adapter is given) is pinned in blocks-chart-adapter.test.tsx; drawing and print are in
// e2e/tests/m6-chart-adapter.spec.ts.
import { afterAll, afterEach, beforeAll, describe, expect, test } from "bun:test";
import { act, useEffect } from "react";
import type { Root } from "react-dom/client";
import {
  type ChartAdapter,
  type ChartAdapterProps,
  DistillRenderer,
  rechartsAdapter,
} from "../src/index.ts";
import { installFakeDom, type FakeDom } from "./fake-dom.ts";
import { hideScatter } from "./helpers/undrawn-scatter.ts";

let dom: FakeDom;
let createRoot: typeof import("react-dom/client").createRoot;
beforeAll(async () => {
  dom = installFakeDom();
  createRoot = (await import("react-dom/client")).createRoot;
});
afterAll(() => dom.restore());

let draws: ChartAdapterProps[] = [];
let codes: string[] = [];
let messages: string[] = [];
const roots: Root[] = [];
afterEach(() => {
  for (const root of roots.splice(0)) act(() => root.unmount());
  draws = [];
  codes = [];
  messages = [];
});

function FakeChart(props: ChartAdapterProps) {
  const { onSettled } = props;
  useEffect(() => {
    draws.push(props);
    onSettled("success");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [onSettled]);
  return <svg width={props.width} height={props.height} data-fake-chart="" />;
}

const fake: ChartAdapter = { name: "fake-svg", supports: () => true, component: FakeChart };

const documentOf = (chartType: string, more: Record<string, unknown> = {}) => ({
  version: "1",
  meta: { title: "t" },
  datasets: {
    d: {
      type: "inline",
      columns: [
        { key: "a", label: "A", type: "string" },
        { key: "r", label: "R", type: "string" },
        { key: "b", label: "B", type: "number" },
      ],
      rows: [{ a: "x", r: "y", b: 2 }],
    },
  },
  root: {
    id: "s1",
    type: "grid",
    children: [
      {
        id: "c1",
        type: "chart",
        dataset: "d",
        props: { chartType, x: "a", series: [{ field: "b" }], ...more },
      },
    ],
  },
});

const bar = documentOf("bar");

function mount(document: unknown, adapters?: readonly ChartAdapter[]) {
  const element = dom.document.createElement("div");
  dom.document.body.appendChild(element);
  const root = createRoot(element as unknown as Element);
  roots.push(root);
  const render = (next: readonly ChartAdapter[] | undefined) =>
    act(() =>
      root.render(
        <DistillRenderer
          document={document}
          {...(next === undefined ? {} : { chartAdapters: next })}
          onError={(event) => {
            if (event.kind !== "diagnostics") return;
            for (const d of event.diagnostics) {
              codes.push(d.code);
              messages.push(d.message);
            }
          }}
        />,
      ),
    );
  render(adapters);
  return {
    render,
    has: (a: string) => element.find((el) => el.hasAttribute(a)).length > 0,
    settled: () =>
      element
        .find((el) => el.hasAttribute("data-distill-chart"))[0]
        ?.getAttribute("data-distill-settled") ?? undefined,
  };
}

describe("the chartAdapters prop", () => {
  test("an adapter given by the prop draws the chart", () => {
    const view = mount(bar, [fake]);
    expect(view.has("data-fake-chart")).toBe(true);
    expect(draws.map((d) => d.chartType)).toEqual(["bar"]);
  });

  test("an array literal made anew on every render does not redraw the chart", () => {
    const view = mount(bar, [fake]);
    view.render([fake]);
    view.render([fake]);
    expect(draws).toHaveLength(1);
  });

  test("a swap to another component is a new draw: the status of the old one does not count", () => {
    const silent: ChartAdapter = {
      name: "silent",
      supports: () => true,
      component: () => <svg data-silent-chart="" />,
    };
    const view = mount(bar, [fake]);
    expect(view.settled()).toBe("success");
    view.render([silent]);
    expect(view.has("data-silent-chart")).toBe(true);
    expect(view.settled()).toBeUndefined();
  });

  test("an adapter given later draws the chart, without a remount of the document", () => {
    // the built-in adapter draws scatter too: hide it, so that nothing draws until the prop is given
    const restore = hideScatter();
    try {
      const view = mount(documentOf("scatter", { x: "b" }));
      expect(view.has("data-fake-chart")).toBe(false);
      expect(codes).toContain("unsupported_chart_type");
      view.render([fake]);
      expect(view.has("data-fake-chart")).toBe(true);
      expect(draws).toHaveLength(1);
    } finally {
      restore();
    }
  });

});

describe("what the built-in adapter cannot draw is said by the adapter itself", () => {
  const marked = documentOf("heatmap", { y: "r", referenceLines: [{ value: 1 }] });

  test("a copy of rechartsAdapter reports the reference line of a heatmap too", () => {
    // its own component: Recharts paints nothing on the fake DOM
    mount(marked, [{ ...rechartsAdapter, name: "copy", component: FakeChart }]);
    expect(codes).toEqual(["chart_option_unsupported"]);
    expect(messages[0]).toContain('"copy"');
  });

  test("rechartsAdapter itself answers by chart type", () => {
    expect(rechartsAdapter.supportsOption?.("referenceLines", "heatmap")).toBe(false);
    expect(rechartsAdapter.supportsOption?.("annotations", "funnel")).toBe(false);
    expect(rechartsAdapter.supportsOption?.("annotations", "bar")).toBe(true);
    expect(rechartsAdapter.supportsOption?.("totalFlag", "heatmap")).toBe(true);
  });

  test("another adapter that draws marks on a heatmap is given them, with no diagnostic", () => {
    mount(marked, [fake]);
    expect(codes).toEqual([]);
    expect(draws[0]?.marks.referenceLines).toHaveLength(1);
  });
});
