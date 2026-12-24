// Value labels of one series that do not fit are thinned out to every k-th category (docs/design/v1/m8.md 3.9):
// the rule as a pure function, then real Recharts SVG in the fake DOM.
import { afterAll, afterEach, beforeAll, describe, expect, test } from "bun:test";
import { act } from "react";
import type { Root } from "react-dom/client";
import { shownWidth } from "../src/blocks/chart/adapters/heatmap-logic.ts";
import { labelStep } from "../src/blocks/chart/label-thinning.ts";
import { DistillRenderer } from "../src/renderer/distill-renderer.tsx";
import { tick } from "./data-helpers.ts";
import { FakeElement, installFakeDom, type FakeDom } from "./fake-dom.ts";

describe("labelStep", () => {
  const spaced = (n: number, step: number) => Array.from({ length: n }, (_, i) => 50 + i * step);

  test("all of them fit: 1, down to exactly 4px apart", () => {
    expect(labelStep(spaced(5, 44), 40, 0, 500, 500)).toBe(1);
    expect(labelStep(spaced(5, 43.9), 40, 0, 500, 500)).toBe(2);
  });

  test("the smallest k that fits", () => {
    expect(labelStep(spaced(12, 15), 40, 0, 500, 500)).toBe(3);
  });

  test("a box at an end is moved inward before the gap is measured", () => {
    // 44 apart, but the first and the last box are pushed 10 inward
    const centres = [10, 54, 98, 142, 186];
    expect(labelStep(centres, 40, 0, 200, 200)).toBe(2);
    expect(labelStep([30, 74, 118, 162], 40, 0, 200, 200)).toBe(1);
    // only the last two are too close
    expect(labelStep([20, 64, 108, 152, 196], 40, 0, 216, 216)).toBe(1);
    expect(labelStep([20, 64, 108, 152, 196], 40, 0, 215, 215)).toBe(2);
  });

  test("a text wider than the plot is kept inside the chart, one of them alone always fits", () => {
    expect(labelStep([30, 60], 300, 20, 100, 320)).toBe(2);
    expect(labelStep([30], 300, 20, 100, 320)).toBe(1);
    expect(labelStep([], 40, 0, 100, 100)).toBe(1);
  });
});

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

type Row = Record<string, unknown>;

async function draw(
  chartType: string,
  rows: Row[],
  props: Record<string, unknown> = {},
  width = 900,
) {
  dom.resize(width, 240);
  const element = dom.document.createElement("div");
  dom.document.body.appendChild(element);
  const root = createRoot(element as unknown as Element);
  roots.push(root);
  const fields = Object.keys(rows[0]!).filter((k) => k !== "day");
  const document = {
    version: "1",
    meta: { title: "Thinning", locale: "en-US" },
    datasets: {
      d: {
        type: "inline",
        columns: [
          { key: "day", label: "Day", type: "string" },
          ...fields.map((key) => ({ key, label: key, type: "number" })),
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
          props: {
            chartType,
            x: "day",
            series: fields.map((field) => ({ field })),
            dataLabels: true,
            ...props,
          },
        },
      ],
    },
  };
  await act(async () => {
    root.render(<DistillRenderer document={document} />);
    await tick(32);
  });
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 150));
    await tick(32);
  });
  return element;
}

const tag = (el: FakeElement) => el.tagName.toLowerCase();
const num = (e: FakeElement, name: string) => Number(e.getAttribute(name));
const labels = (el: FakeElement) => el.find((e) => e.hasAttribute("data-distill-data-label"));
const day = (i: number) => `d${String(i).padStart(2, "0")}`;

/** The labels of the series whose values are `base + index`: which categories are written, and where. */
const seriesLabels = (el: FakeElement, base: number) =>
  labels(el)
    .map((e) => ({ at: Number(e.textContent.replaceAll(",", "")) - base, x: num(e, "x"), e }))
    .filter((l) => l.at >= 0 && l.at < 1000);

const expectEveryKth = (el: FakeElement, base: number, count: number, skip: number[] = []) => {
  const seen = seriesLabels(el, base);
  // the smallest step between two written labels: one of them may be missing for want of a value
  const k = seen.length > 1 ? Math.min(...seen.slice(1).map((l, i) => l.at - seen[i]!.at)) : count;
  expect(seen.map((l) => l.at)).toEqual(
    Array.from({ length: count }, (_, i) => i).filter((i) => i % k === 0 && !skip.includes(i)),
  );
  const size = shownWidth(seen[0]!.e.textContent, 11);
  for (let i = 1; i < seen.length; i++) {
    expect(seen[i]!.x - seen[i - 1]!.x).toBeGreaterThanOrEqual(size + 4 - 0.001);
  }
  return k;
};

const month = (fields: Record<string, number>, count = 31): Row[] =>
  Array.from({ length: count }, (_, i) => ({
    day: day(i),
    ...Object.fromEntries(Object.entries(fields).map(([k, base]) => [k, base + i])),
  }));

describe("thinned value labels", () => {
  test.each(["line", "area", "bar"])("%s: every k-th category, none overlapping", async (type) => {
    const el = await draw(type, month({ a: 100000 }));
    expect(expectEveryKth(el, 100000, 31)).toBeGreaterThan(1);
  });

  test("few points: every label is written", async () => {
    const el = await draw("line", month({ a: 100 }, 6));
    expect(labels(el)).toHaveLength(6);
  });

  test("the widest value decides for the whole series", async () => {
    const rows = month({ a: 10 }).map((r, i) => (i === 7 ? { ...r, a: 123456789 } : r));
    const el = await draw("line", rows);
    const xs = labels(el).map((e) => num(e, "x"));
    for (let i = 1; i < xs.length; i++) {
      expect(xs[i]! - xs[i - 1]!).toBeGreaterThanOrEqual(shownWidth("123,456,789", 11) + 4 - 0.001);
    }
  });

  test("each series has its own k", async () => {
    const el = await draw("line", month({ a: 100, b: 1000000000 }));
    expect(expectEveryKth(el, 100, 31)).toBeLessThan(expectEveryKth(el, 1000000000, 31));
  });

  test("grouped bars: the k of each series goes by the bars' own centres", async () => {
    const el = await draw("bar", month({ a: 1000, b: 500000 }, 12));
    expectEveryKth(el, 1000, 12);
    expectEveryKth(el, 500000, 12);
  });

  test.each([
    ["line", {}],
    ["bar", {}],
    ["area", {}],
    ["bar", { combo: true }],
    ["area", { stacked: true }],
  ])("%s %o: only the points that have a value are counted", async (type, extra) => {
    const series =
      "combo" in extra
        ? [
            { field: "a", type: "bar" },
            { field: "b", type: "line" },
          ]
        : type === "bar" // two grouped bars over a month are too thin for any label
          ? [{ field: "a" }]
          : [{ field: "a" }, { field: "b" }];
    /** The places (0 to 30) where `a` is written when it has a value only at `places`; `b` is full. */
    const written = async (places: number[]) => {
      const rows = month({ a: 100000, b: 500000 }).map((r, i) =>
        places.includes(i) ? r : { ...r, a: null },
      );
      const el = await draw(type, rows, { ...("stacked" in extra ? extra : {}), series });
      return seriesLabels(el, 100000).map((l) => l.at);
    };
    // a lone value is written wherever it is
    expect(await written([29])).toEqual([29]);
    // the first two are too close: the first and the third
    expect(await written([1, 2, 29])).toEqual([1, 29]);
    // all of them have room, however the places fall
    expect(await written([1, 11, 29])).toEqual([1, 11, 29]);
  });

  test("a low bar does not change which labels are written", async () => {
    const full = await draw("bar", month({ a: 100000 }));
    const k = expectEveryKth(full, 100000, 31);
    const rows = month({ a: 100000 }).map((r, i) => (i === k ? { ...r, a: 1 } : r));
    expect(expectEveryKth(await draw("bar", rows), 100000, 31, [k])).toBe(k);
  });

  test("a row without a category takes no place", async () => {
    const rows = month({ a: 100000 });
    rows.splice(1, 0, { day: null, a: 999999 });
    const el = await draw("line", rows);
    expectEveryKth(el, 100000, 31);
  });

  test("stacked areas are thinned too", async () => {
    const el = await draw("area", month({ a: 100000, b: 200000 }), { stacked: true });
    expect(expectEveryKth(el, 100000, 31)).toBeGreaterThan(1);
    expect(expectEveryKth(el, 200000, 31)).toBeGreaterThan(1);
  });

  test.each(["line", "bar"])(
    "%s: a note is raised whether or not the label under it is written",
    async (type) => {
      const rows = month({ a: 100000 });
      const k = expectEveryKth(await draw(type, rows), 100000, 31);
      expect(k).toBeGreaterThan(1);
      const note = async (x: string, series?: string) => {
        const el = await draw(type, rows, {
          annotations: [{ x, text: "Note", ...(series ? { series } : {}) }],
        });
        const mark = el.find((e) => e.hasAttribute("data-distill-chart-annotation"))[0]!;
        const text = mark.find((e) => tag(e) === "text")[0]!;
        const shape = mark.find((e) => tag(e) === (series ? "circle" : "line"))[0]!;
        const from = series
          ? num(shape, "cy") - 10
          : Math.min(num(shape, "y1"), num(shape, "y2")) + 12;
        return { lifted: num(text, "y") < from, plot: el };
      };
      for (const series of ["a", undefined]) {
        expect((await note(day(k), series)).lifted).toBe(true);
        expect((await note(day(k + 1), series)).lifted).toBe(true);
      }
    },
  );

  test("thinning leaves the plot's size and top margin as they were", async () => {
    const props = { annotations: [{ x: day(1), series: "a", text: "Note" }] };
    const top = async (rows: Row[]) => {
      const el = await draw("line", rows, props);
      const grid = el.find((e) => tag(e) === "clippath")[0] ?? undefined;
      const rect = grid?.find((e) => tag(e) === "rect")[0];
      return rect && [num(rect, "y"), num(rect, "height")];
    };
    const thinned = await top(month({ a: 100000 }));
    expect(thinned).toBeDefined();
    expect(thinned).toEqual(await top(month({ a: 100000 }, 3)));
  });
});
