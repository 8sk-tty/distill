// What the Renderer hands a chart adapter for the palette presets and the M7 options (docs/design/v1/m7.md 3.1,
// 3.2): the cues in `style` / `toneStyles`, the `<pattern>` they point at, the print palette, and `dataLabels` /
// `legend` / `grid`. The adapter here only records its props; drawing them is the adapters' own job.
import { afterAll, afterEach, beforeAll, describe, expect, test } from "bun:test";
import { act, useEffect } from "react";
import type { Root } from "react-dom/client";
import type { ChartAdapter, ChartAdapterProps } from "../src/blocks/chart/adapter.ts";
import { DistillRenderer } from "../src/renderer/distill-renderer.tsx";
import type { DistillRendererProps } from "../src/types.ts";
import { tick } from "./data-helpers.ts";
import { FakeElement, installFakeDom, type FakeDom } from "./fake-dom.ts";

let dom: FakeDom;
let createRoot: typeof import("react-dom/client").createRoot;
const roots: Root[] = [];
let draws: ChartAdapterProps[] = [];

function FakeChart(props: ChartAdapterProps) {
  const { onSettled } = props;
  useEffect(() => {
    draws.push(props);
    onSettled("success");
    // one draw = one `onSettled`
  }, [onSettled]);
  return <svg data-fake-chart="" />;
}
const fake: ChartAdapter = { name: "fake-svg", supports: () => true, component: FakeChart };
const adapters = [fake];
const resolving = [{ ...fake, needsResolvedColor: true }];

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
  });
  Object.assign(globalThis.ResizeObserver.prototype, { unobserve() {} });
  createRoot = (await import("react-dom/client")).createRoot;
});
afterAll(() => {
  for (const key of ["offsetWidth", "getClientRects"])
    Reflect.deleteProperty(FakeElement.prototype, key);
  dom.restore();
});
afterEach(() => {
  for (const root of roots.splice(0)) act(() => root.unmount());
  draws = [];
});

const FIELDS = ["a", "b", "c", "d", "e"];
const chart = (id: string, props: Record<string, unknown>) => ({
  id,
  type: "chart",
  title: id,
  dataset: "d",
  props: { x: "region", series: FIELDS.map((field) => ({ field })), ...props },
});
const documentOf = (...charts: ReturnType<typeof chart>[]) => ({
  version: "1",
  meta: { title: "Cues", locale: "en-US" },
  datasets: {
    d: {
      type: "inline",
      columns: [
        { key: "region", label: "Region", type: "string" },
        ...FIELDS.map((key) => ({ key, label: key, type: "number" })),
      ],
      rows: ["East", "West", "North", "South", "Center"].map((region, i) => ({
        region,
        a: 10 + i,
        b: 8 - i,
        c: 3,
        d: 4,
        e: 5,
      })),
    },
  },
  root: { id: "root", type: "grid", children: charts },
});

const settle = () =>
  act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 150));
    await tick(32);
  });

async function mount(
  props: Partial<DistillRendererProps> & Pick<DistillRendererProps, "document">,
) {
  const element = dom.document.createElement("div");
  dom.document.body.appendChild(element);
  const root = createRoot(element as unknown as Element);
  roots.push(root);
  await act(async () => {
    root.render(<DistillRenderer chartAdapters={adapters} {...props} />);
    await tick(32);
  });
  await settle();
  return {
    element,
    patterns: () => element.find((el) => el.tagName.toLowerCase() === "pattern"),
  };
}

const drawOf = (blockId: string) => draws.filter((d) => d.blockId === blockId).at(-1)!;
const patternIds = (items: readonly { style?: { patternId?: string } }[]) =>
  items.flatMap((item) => item.style?.patternId ?? []);

describe("series cues", () => {
  test("the default preset: every style stays empty and no `<defs>` is written", async () => {
    const view = await mount({
      document: documentOf(chart("bar", { chartType: "bar" }), chart("pie", { chartType: "pie" })),
    });
    expect(drawOf("bar").series.map((s) => s.style)).toEqual([{}, {}, {}, {}, {}]);
    expect(drawOf("pie").slices!.map((s) => s.style)).toEqual([{}, {}, {}, {}, {}]);
    expect(view.element.find((el) => el.tagName.toLowerCase() === "defs")).toHaveLength(0);
  });

  test("grayscale bars: each patterned series points at a pattern of its chart", async () => {
    const view = await mount({
      document: documentOf(chart("one", { chartType: "bar" }), chart("two", { chartType: "bar" })),
      palette: "grayscale",
    });
    const one = drawOf("one").series;
    expect(one[0]!.style).toEqual({});
    const ids = patternIds(one);
    expect(ids).toHaveLength(4);
    expect(new Set([...ids, ...patternIds(drawOf("two").series)]).size).toBe(8);
    for (const id of ids) expect(id).toMatch(/^[\w-]+$/);
    const written = view.patterns().map((p) => p.getAttribute("id"));
    for (const id of [...ids, ...patternIds(drawOf("two").series)]) expect(written).toContain(id);
  });

  test("grayscale lines and a combo: dash and marker by the series' own kind", async () => {
    await mount({
      document: documentOf(
        chart("line", { chartType: "line" }),
        chart("combo", {
          chartType: "bar",
          series: [
            { field: "a", type: "bar" },
            { field: "b", type: "line" },
          ],
        }),
      ),
      palette: "grayscale",
    });
    expect(drawOf("line").series[1]!.style).toEqual({ dash: "6 3", marker: "square" });
    expect(drawOf("combo").series.map((s) => s.style)).toEqual([
      {},
      { dash: "6 3", marker: "square" },
    ]);
  });

  test("colorblind: markers on a scatter, nothing on bars", async () => {
    await mount({
      document: documentOf(
        chart("points", { chartType: "scatter", x: "a", series: [{ field: "b" }, { field: "c" }] }),
        chart("bar", { chartType: "bar" }),
      ),
      palette: "colorblind",
    });
    expect(drawOf("points").series.map((s) => s.style)).toEqual([
      { marker: "circle" },
      { marker: "square" },
    ]);
    expect(drawOf("bar").series.map((s) => s.style)).toEqual([{}, {}, {}, {}, {}]);
  });

  test("grayscale pie slices and waterfall tones", async () => {
    const view = await mount({
      document: documentOf(
        chart("pie", { chartType: "pie" }),
        chart("fall", { chartType: "waterfall", series: [{ field: "a" }] }),
      ),
      palette: "grayscale",
    });
    expect(patternIds(drawOf("pie").slices!)).toHaveLength(4);
    const tones = drawOf("fall").toneStyles!;
    expect(tones.increase).toEqual({});
    expect(tones.decrease.patternId).toBeString();
    expect(tones.total.patternId).toBeString();
    expect(tones.total.patternId).not.toBe(tones.decrease.patternId);
    const written = view.patterns().map((p) => p.getAttribute("id"));
    expect(written).toContain(tones.decrease.patternId!);
    expect(written).toContain(tones.total.patternId!);
  });
});

describe("grayscale pie: no two drawn slices look the same", () => {
  const looks = (count: number, hidden: string[]) => {
    const doc = documentOf(chart("pie", { chartType: "pie" }));
    doc.datasets.d.rows = Array.from({ length: count }, (_, i) => ({
      region: `r${i}`,
      a: 10 + i,
      b: 1,
      c: 1,
      d: 1,
      e: 1,
    }));
    return mount({
      document: doc,
      palette: "grayscale",
      defaultState: { hiddenSeries: { pie: hidden } },
    }).then(() =>
      drawOf("pie")
        .slices!.filter((s) => !s.hidden)
        .map((s) => `${s.color} ${s.style.patternId ?? "plain"}`),
    );
  };

  // the closing seam is corrected over gray x pattern, not over the four grays alone
  test("7 slices with the first two hidden", async () => {
    const drawn = await looks(7, ["r0", "r1"]);
    expect(drawn).toHaveLength(5);
    expect(new Set(drawn).size).toBe(5);
  });

  test("17 slices: the last one, back at the first look, does not touch it", async () => {
    const drawn = await looks(17, []);
    expect(new Set(drawn.slice(0, 16)).size).toBe(16);
    expect(drawn[16]).not.toBe(drawn[0]);
    expect(drawn[16]).not.toBe(drawn[15]);
  });
});

describe("printPalette", () => {
  const five = documentOf(chart("bar", { chartType: "bar" }));

  test('target="print" takes its colour count and cues from it', async () => {
    await mount({
      document: five,
      target: "print",
      palette: "default",
      printPalette: "grayscale",
    });
    const draw = drawOf("bar");
    expect(draw.colorCount).toBe(4);
    expect(draw.series[1]!.style?.patternId).toBeString();
  });

  test("Ctrl+P: a grayscale screen prints the default preset, its colours already resolved", async () => {
    await mount({
      document: five,
      chartAdapters: resolving,
      palette: "grayscale",
      printPalette: "default",
    });
    expect(drawOf("bar").colorCount).toBe(4);
    draws = [];
    await act(async () => {
      globalThis.dispatchEvent(new Event("beforeprint"));
      await tick(32);
    });
    await settle();
    const printed = drawOf("bar");
    expect(printed.colorCount).toBe(8);
    expect(printed.series.map((s) => s.color)).toEqual(
      [1, 2, 3, 4, 5].map((n) => `var(--ds-series-${n})`),
    );
    for (const series of printed.series) {
      expect(series.resolvedColor).toBeString();
      expect(series.style).toEqual({});
    }
    await act(async () => {
      globalThis.dispatchEvent(new Event("afterprint"));
      await tick(32);
    });
  });
});

describe("dataLabels, legend and grid", () => {
  const options = (id: string) => {
    const { dataLabels, legend, grid } = drawOf(id).options as Record<string, unknown>;
    return { dataLabels, legend, grid };
  };

  test("omitted: labels off, the legend automatic, horizontal grid lines; a scatter keeps grid omitted", async () => {
    await mount({
      document: documentOf(
        chart("bar", { chartType: "bar" }),
        chart("points", { chartType: "scatter", x: "a", series: [{ field: "b" }] }),
      ),
    });
    expect(options("bar")).toEqual({ dataLabels: false, legend: "auto", grid: "horizontal" });
    expect(options("points")).toEqual({ dataLabels: false, legend: "auto", grid: undefined });
  });

  test("written values arrive as written", async () => {
    await mount({
      document: documentOf(
        chart("bar", { chartType: "bar", dataLabels: true, legend: "none", grid: "both" }),
        chart("points", {
          chartType: "scatter",
          x: "a",
          series: [{ field: "b" }],
          grid: "horizontal",
        }),
      ),
    });
    expect(options("bar")).toEqual({ dataLabels: true, legend: "none", grid: "both" });
    expect(options("points").grid).toBe("horizontal");
  });

  test("an adapter is asked about neither `legend` nor, on a type that ignores it, `grid`", async () => {
    const asked = new Set<string>();
    const diagnostics: string[] = [];
    await mount({
      document: documentOf(
        chart("pie", { chartType: "pie", grid: "both", legend: "top" }),
        chart("bar", { chartType: "bar", grid: "both", legend: "top", dataLabels: true }),
      ),
      chartAdapters: [
        {
          ...fake,
          supportsOption: (option: string, type: string) => {
            asked.add(`${type}:${option}`);
            return false;
          },
        },
      ],
      onError: (event) => {
        if (event.kind === "diagnostics")
          diagnostics.push(...event.diagnostics.map((d) => d.message));
      },
    });
    expect([...asked].filter((o) => o.endsWith(":legend"))).toEqual([]);
    expect([...asked].filter((o) => o.endsWith(":grid"))).toEqual(["bar:grid"]);
    expect(asked).toContain("bar:dataLabels");
    expect(diagnostics.filter((m) => m.includes("legend"))).toHaveLength(0);
  });
});
