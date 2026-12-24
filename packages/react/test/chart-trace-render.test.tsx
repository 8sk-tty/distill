// Where the keyboard trace of a chart is placed (docs/design/v1/m8.md 3.8): one input beside the figure of a chart
// with no operable marks, decided by what the drawing says, never in the server HTML or in print. Test adapters stand
// for the built-in one, whose paint check needs a browser; keys and focus are e2e's (e2e/tests/m8-chart-trace.spec.ts).
import { afterAll, afterEach, beforeAll, describe, expect, test } from "bun:test";
import { act, useEffect, useRef } from "react";
import type { Root } from "react-dom/client";
import { renderToString } from "react-dom/server";
import type { ChartAdapter, ChartAdapterProps } from "../src/blocks/chart/adapter.ts";
import { MarkLayer } from "../src/blocks/chart/mark-layer.tsx";
import { DistillRenderer } from "../src/renderer/distill-renderer.tsx";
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
    getElementsByClassName: { configurable: true, value: () => [] },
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

const doc = (props: Record<string, unknown> = {}, rows = [{ day: "d1", a: 1 }]) => ({
  version: "1",
  meta: { title: "Trace", locale: "en-US" },
  datasets: {
    d: {
      type: "inline",
      columns: [
        { key: "day", label: "Day", type: "string" },
        { key: "a", label: "Sales", type: "number" },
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
        title: "T",
        dataset: "d",
        props: { chartType: "bar", x: "day", series: [{ field: "a" }], ...props },
      },
    ],
  },
});

let mounts = 0;
function useDrawn(p: ChartAdapterProps) {
  useEffect(() => {
    mounts++;
    p.onSettled("success");
  }, []);
}
/** Draws its marks as the built-in adapter does: in the layer that makes them operable. */
function Layered(p: ChartAdapterProps) {
  const box = useRef<HTMLDivElement>(null);
  useDrawn(p);
  return (
    <MarkLayer props={p} boxRef={box} style={{}}>
      <svg />
    </MarkLayer>
  );
}
function Bare(p: ChartAdapterProps) {
  useDrawn(p);
  return <svg />;
}
const adapter = (component: ChartAdapter["component"]): ChartAdapter => ({
  name: "fake",
  supports: () => true,
  component,
});
const layered = [adapter(Layered)];
const bare = [adapter(Bare)];

async function mount(props: Record<string, unknown> = {}) {
  dom.resize(900, 240);
  const element = dom.document.createElement("div");
  dom.document.body.appendChild(element);
  const root = createRoot(element as unknown as Element);
  roots.push(root);
  const view = {
    element,
    async render(more: Record<string, unknown> = {}) {
      await act(async () => {
        root.render(
          <DistillRenderer document={doc()} chartAdapters={layered} {...props} {...more} />,
        );
        await tick(32);
      });
      for (let i = 0; i < 2; i++)
        await act(async () => {
          await new Promise((resolve) => setTimeout(resolve, 150));
          await tick(32);
        });
    },
  };
  await view.render();
  return view;
}

const traces = (el: FakeElement) => el.find((e) => e.hasAttribute("data-distill-chart-trace"));

describe("the trace input of a chart", () => {
  test("one input beside the figure, not inside it, named by the chart's title", async () => {
    const { element } = await mount();
    const [input, ...more] = traces(element);
    expect(more).toHaveLength(0);
    // React writes the type of an input as a property, which the fake DOM keeps apart from attributes
    expect((input as unknown as { type: string }).type).toBe("range");
    expect(input!.getAttribute("dir")).toBe("ltr");
    expect(input!.getAttribute("aria-label")).toBe("T");
    expect(input!.getAttribute("aria-valuetext")).toBe("d1, Sales 1");
    const [figure] = element.find((e) => e.hasAttribute("data-distill-chart-plot"));
    expect(traces(figure!)).toHaveLength(0);
  });

  test("not in the server HTML, in print, without rows, or with every series hidden", async () => {
    expect(renderToString(<DistillRenderer document={doc()} />)).not.toContain(
      "data-distill-chart-trace",
    );
    for (const props of [
      { target: "print" },
      { document: doc({}, []) },
      { defaultState: { hiddenSeries: { c: ["a"] } } },
    ]) {
      const { element } = await mount(props);
      expect(traces(element)).toHaveLength(0);
    }
  });

  test("comes and goes with onBlockClick, without drawing the adapter anew", async () => {
    mounts = 0;
    const view = await mount();
    const [plot] = view.element.find((e) => e.hasAttribute("data-distill-chart-plot"));
    await view.render({ onBlockClick: () => {} });
    expect(traces(view.element)).toHaveLength(0);
    await view.render({ onBlockClick: undefined });
    expect(traces(view.element)).toHaveLength(1);
    expect(view.element.find((e) => e.hasAttribute("data-distill-chart-plot"))[0]).toBe(plot!);
    expect(mounts).toBe(1);
  });

  test("an adapter without operable marks of the library's keeps it with onBlockClick", async () => {
    const { element } = await mount({ chartAdapters: bare, onBlockClick: () => {} });
    expect(traces(element)).toHaveLength(1);
  });

  test("a key with Ctrl, Meta or Alt is left to the browser", async () => {
    const { element } = await mount({
      document: doc({}, [
        { day: "d1", a: 1 },
        { day: "d2", a: 2 },
      ]),
    });
    const [input] = traces(element);
    // the fake DOM dispatches no events: the handler React was given
    const [, given] = Object.entries(input!).find(([key]) => key.startsWith("__reactProps"))!;
    const press = async (held: Record<string, boolean>) => {
      let prevented = false;
      await act(async () => {
        (given as { onKeyDown(event: object): void }).onKeyDown({
          key: "PageUp",
          ...held,
          preventDefault: () => (prevented = true),
        });
        await tick(32);
      });
      return { prevented, reads: input!.getAttribute("aria-valuetext") };
    };
    for (const held of ["ctrlKey", "metaKey", "altKey"])
      expect(await press({ [held]: true })).toEqual({ prevented: false, reads: "d1, Sales 1" });
    expect(await press({})).toEqual({ prevented: true, reads: "d2, Sales 2" });
  });
});
