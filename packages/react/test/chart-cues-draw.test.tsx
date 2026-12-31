// The cues besides colour as the built-in adapter and the legend draw them (docs/design/v1/m7.md 3.1): real
// Recharts SVG in the fake DOM. What the Renderer hands an adapter is in chart-cues-render.test.tsx.
import { afterAll, afterEach, beforeAll, describe, expect, test } from "bun:test";
import { act, useEffect } from "react";
import type { Root } from "react-dom/client";
import type { ChartAdapter, ChartAdapterProps } from "../src/blocks/chart/adapter.ts";
import { rechartsAdapter } from "../src/blocks/chart/recharts-adapter.tsx";
import { drawingKey } from "../src/blocks/chart/recharts-chart.tsx";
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

const FIELDS = ["a", "b", "c", "d", "e"];
const chart = (chartType: string, props: Record<string, unknown> = {}) => ({
  id: "c",
  type: "chart",
  title: "c",
  dataset: "d",
  props: { chartType, x: "region", series: FIELDS.map((field) => ({ field })), ...props },
});
const documentOf = (block: ReturnType<typeof chart>, rows?: Record<string, unknown>[]) => ({
  version: "1",
  meta: { title: "Cues", locale: "en-US" },
  datasets: {
    d: {
      type: "inline",
      columns: [
        { key: "region", label: "Region", type: "string" },
        ...FIELDS.map((key) => ({ key, label: key, type: "number" })),
      ],
      rows:
        rows ??
        ["East", "West", "North"].map((region, i) => ({
          region,
          a: 10 + i,
          b: 8 - i,
          c: 3,
          d: 4,
          e: 5,
        })),
    },
  },
  root: { id: "root", type: "grid", children: [block] },
});

const settle = () =>
  act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 150));
    await tick(32);
  });

async function render(node: React.ReactNode) {
  const element = dom.document.createElement("div");
  dom.document.body.appendChild(element);
  const root = createRoot(element as unknown as Element);
  roots.push(root);
  const show = async (next: React.ReactNode) => {
    await act(async () => {
      root.render(next);
      await tick(32);
    });
    await settle();
  };
  await show(node);
  return { element, show };
}

const mount = (props: Partial<DistillRendererProps> & Pick<DistillRendererProps, "document">) =>
  render(<DistillRenderer {...props} />);

/** What the Renderer hands an adapter for this document, and the built-in adapter's drawing of it. */
async function handed(
  document: DistillRendererProps["document"],
  palette?: DistillRendererProps["palette"],
) {
  let given: ChartAdapterProps | undefined;
  const capture: ChartAdapter = {
    name: "capture",
    supports: () => true,
    component: function Capture(p) {
      const { onSettled } = p;
      useEffect(() => {
        given = p;
        onSettled("success");
      }, [onSettled]);
      return <svg />;
    },
  };
  await mount({ document, chartAdapters: [capture], ...(palette ? { palette } : {}) });
  const view = await render(<rechartsAdapter.component {...given!} />);
  return { props: given!, element: view.element };
}

const tag = (el: FakeElement) => el.tagName.toLowerCase();
const attr = (el: FakeElement, name: string) => el.getAttribute(name);
const hasClass = (el: FakeElement, name: string) =>
  (attr(el, "class") ?? "").split(" ").includes(name);
const all = (el: FakeElement, match: (e: FakeElement) => boolean) => el.find(match);
/** Elements under the elements of this class, itself included. */
const within = (el: FakeElement, name: string, match: (e: FakeElement) => boolean) =>
  all(el, (e) => hasClass(e, name)).flatMap((outer) => outer.find(match));

const lineDashes = (el: FakeElement) =>
  all(el, (e) => hasClass(e, "recharts-line-curve")).map((e) => attr(e, "stroke-dasharray"));

/** The shape of a d3 symbol path. */
function shapeOf(d: string): string {
  if (d.includes("A")) return "circle";
  if (d.includes("h")) return "square";
  const lines = d.split("L").length - 1;
  return lines === 2 ? "triangle" : lines === 3 ? "diamond" : "cross";
}
const symbols = (el: FakeElement) => all(el, (e) => hasClass(e, "recharts-symbols"));
const shapes = (el: FakeElement) => symbols(el).map((e) => shapeOf(attr(e, "d")!));
const circles = (el: FakeElement, r: string) =>
  all(el, (e) => tag(e) === "circle" && attr(e, "r") === r);

const barFills = (el: FakeElement) =>
  within(el, "recharts-bar", (e) => tag(e) === "path" && hasClass(e, "recharts-rectangle")).map(
    (e) => attr(e, "fill")!,
  );
const patternIds = (el: FakeElement) =>
  all(el, (e) => tag(e) === "pattern").map((e) => attr(e, "id")!);

const EACH = ["circle", "square", "triangle", "diamond", "cross"];
const thrice = EACH.flatMap((shape) => [shape, shape, shape]);
// the fifth series repeats the first gray one step further on
const DASHES = [null, "6 3", "2 3", "8 3 2 3", "6 3"];

describe("line", () => {
  test("the default preset: no dashes, the dots are circles of radius 3", async () => {
    const view = await mount({ document: documentOf(chart("line")) });
    expect(lineDashes(view.element)).toEqual([null, null, null, null, null]);
    expect(symbols(view.element)).toHaveLength(0);
    expect(circles(view.element, "3")).toHaveLength(15);
  });

  test("grayscale: the four dashes and five marker shapes", async () => {
    const view = await mount({ document: documentOf(chart("line")), palette: "grayscale" });
    expect(lineDashes(view.element)).toEqual(DASHES);
    expect(shapes(view.element)).toEqual(thrice);
    expect(circles(view.element, "3")).toHaveLength(0);
  });

  test("colorblind: marker shapes, no dashes", async () => {
    const view = await mount({ document: documentOf(chart("line")), palette: "colorblind" });
    expect(lineDashes(view.element)).toEqual([null, null, null, null, null]);
    expect(shapes(view.element)).toEqual(thrice);
  });

  test("wrapped marks: the shapes, and every point keeps its target", async () => {
    const view = await mount({
      document: documentOf(chart("line")),
      palette: "grayscale",
      onBlockClick: () => {},
    });
    expect(shapes(view.element)).toEqual(thrice);
    expect(all(view.element, (e) => e.hasAttribute("data-distill-point-hit"))).toHaveLength(15);
  });

  test("print draws them too", async () => {
    const view = await mount({
      document: documentOf(chart("line")),
      palette: "grayscale",
      target: "print",
    });
    expect(lineDashes(view.element)).toEqual(DASHES);
    expect(shapes(view.element)).toEqual(thrice);
  });

  test("a combo's line has its dash, its bar its pattern", async () => {
    const view = await mount({
      document: documentOf(
        chart("bar", {
          series: [
            { field: "a", type: "bar" },
            { field: "b", type: "line" },
          ],
        }),
      ),
      palette: "grayscale",
    });
    expect(lineDashes(view.element)).toEqual(["6 3"]);
    expect(shapes(view.element)).toEqual(["square", "square", "square"]);
  });
});

describe("dense lines (A-12)", () => {
  const dense = (count: number, gap: (i: number) => boolean = () => false) =>
    documentOf(
      chart("line", { series: [{ field: "a" }] }),
      Array.from({ length: count }, (_, i) => ({
        region: `r${i}`,
        a: gap(i) ? null : 10 + (i % 7),
        b: 1,
        c: 1,
        d: 1,
        e: 1,
      })),
    );

  for (const count of [20, 21, 41, 250]) {
    test(`${count} points carry 10 to 20 markers`, async () => {
      const view = await mount({ document: dense(count), palette: "grayscale" });
      expect(symbols(view.element).length).toBeGreaterThanOrEqual(10);
      expect(symbols(view.element).length).toBeLessThanOrEqual(20);
    });
  }

  test("every point keeps its target when the marks are wrapped", async () => {
    const view = await mount({
      document: dense(250),
      palette: "colorblind",
      onBlockClick: () => {},
    });
    expect(all(view.element, (e) => e.hasAttribute("data-distill-point-hit"))).toHaveLength(250);
    expect(symbols(view.element).length).toBeLessThanOrEqual(20);
  });

  test("a point alone between two gaps keeps its marker", async () => {
    const alone = 101;
    const gap = (i: number) => i === alone - 1 || i === alone + 1;
    const view = await mount({ document: dense(250, gap), palette: "colorblind" });
    const without = await mount({ document: dense(250), palette: "colorblind" });
    expect(symbols(view.element)).toHaveLength(symbols(without.element).length + 1);
  });

  test("a selected point always has its marker", async () => {
    const { props, element } = await handed(dense(250), "colorblind");
    const count = symbols(element).length;
    const view = await render(
      <rechartsAdapter.component {...props} selectedValues={["r101"]} selectedField="region" />,
    );
    expect(symbols(view.element)).toHaveLength(count + 1);
  });

  test("the default preset keeps every dot", async () => {
    const view = await mount({ document: dense(250) });
    expect(circles(view.element, "3")).toHaveLength(250);
  });
});

describe("scatter", () => {
  const points = chart("scatter", { x: "a", series: [{ field: "b" }, { field: "c" }] });

  for (const wrapped of [false, true]) {
    test(`colorblind shapes${wrapped ? ", wrapped marks" : ""}`, async () => {
      const view = await mount({
        document: documentOf(points),
        palette: "colorblind",
        ...(wrapped ? { onBlockClick: () => {} } : {}),
      });
      expect(shapes(view.element)).toEqual([
        "circle",
        "circle",
        "circle",
        "square",
        "square",
        "square",
      ]);
    });
  }
});

describe("patterns", () => {
  test("grayscale bars: the first is solid, the others point at this chart's patterns", async () => {
    for (const onBlockClick of [undefined, () => {}]) {
      const view = await mount({
        document: documentOf(chart("bar")),
        palette: "grayscale",
        ...(onBlockClick ? { onBlockClick } : {}),
      });
      const fills = barFills(view.element);
      expect(fills).toHaveLength(15);
      expect(fills.slice(0, 3).every((fill) => !fill.startsWith("url("))).toBe(true);
      const ids = patternIds(view.element);
      expect(ids).toHaveLength(4);
      expect(fills.slice(3)).toEqual(ids.flatMap((id) => Array(3).fill(`url(#${id})`)));
    }
  });

  test("grayscale areas: a dashed edge and a patterned fill", async () => {
    const view = await mount({ document: documentOf(chart("area")), palette: "grayscale" });
    const fills = all(view.element, (e) => hasClass(e, "recharts-area-area"));
    expect(fills.map((e) => attr(e, "fill")!.startsWith("url("))).toEqual([
      false,
      true,
      true,
      true,
      true,
    ]);
    const edges = all(view.element, (e) => hasClass(e, "recharts-area-curve"));
    expect(edges.map((e) => attr(e, "stroke-dasharray"))).toEqual(DASHES);
    for (const edge of edges) expect(attr(edge, "stroke")!.startsWith("url(")).toBe(false);
    expect(symbols(view.element)).toHaveLength(0);
  });

  // an opaque tile would hide the areas drawn before it; a bar or a slice covers nothing
  test("grayscale: an area's pattern has no background, a bar's has one", async () => {
    const view = await mount({
      document: documentOf(
        chart("bar", {
          series: [
            { field: "a", type: "bar" },
            { field: "b", type: "bar" },
            { field: "c", type: "area" },
          ],
        }),
      ),
      palette: "grayscale",
    });
    const backgrounds = new Map(
      all(view.element, (e) => tag(e) === "pattern").map((e) => [
        `url(#${attr(e, "id")})`,
        all(e, (c) => tag(c) === "rect").length,
      ]),
    );
    const area = all(view.element, (e) => hasClass(e, "recharts-area-area"))[0]!;
    expect(backgrounds.get(attr(area, "fill")!)).toBe(0);
    expect(backgrounds.get(barFills(view.element)[3]!)).toBe(1);
  });

  for (const chartType of ["pie", "donut"]) {
    test(`grayscale ${chartType}: the slices point at their patterns`, async () => {
      const view = await mount({
        document: documentOf(chart(chartType, { series: [{ field: "a" }] })),
        palette: "grayscale",
      });
      const fills = within(view.element, "recharts-pie-sector", (e) => tag(e) === "path").map((e) =>
        attr(e, "fill")!,
      );
      expect(fills).toHaveLength(3);
      expect(fills.filter((f) => f.startsWith("url(#"))).toHaveLength(2);
    });
  }

  // the tile and the usual outline are both card-coloured: a thin patterned slice would be a white gap
  test("grayscale pie: a patterned slice is outlined in its colour, a solid one in the card's", async () => {
    for (const onBlockClick of [undefined, () => {}]) {
      const { props, element } = await handed(
        documentOf(chart("pie", { series: [{ field: "a" }] })),
        "grayscale",
      );
      const view = onBlockClick
        ? await render(<rechartsAdapter.component {...props} onMarkClick={onBlockClick} />)
        : { element };
      const paths = within(view.element, "recharts-pie-sector", (e) => tag(e) === "path");
      expect(paths.map((e) => attr(e, "stroke"))).toEqual([
        props.themeColors.card.color,
        props.slices![1]!.color,
        props.slices![2]!.color,
      ]);
    }
  });

  test("a patterned waterfall step is outlined in its colour and keeps a dashed one's dash", async () => {
    const { props } = await handed(
      documentOf(
        chart("waterfall", { series: [{ field: "a" }] }),
        [5, -2, 3].map((a, i) => ({ region: `r${i}`, a, b: 0, c: 0, d: 0, e: 0 })),
      ),
    );
    const view = await render(
      <rechartsAdapter.component
        {...props}
        toneStyles={{ increase: { patternId: "p1" }, decrease: { dash: "4 2" }, total: {} }}
      />,
    );
    const rects = within(view.element, "recharts-bar", (e) => tag(e) === "rect").filter(
      (e) => attr(e, "fill") !== "transparent",
    );
    const looks = new Set(
      rects.map((e) =>
        JSON.stringify([
          attr(e, "fill") === "url(#p1)",
          attr(e, "stroke"),
          attr(e, "stroke-dasharray"),
        ]),
      ),
    );
    expect(looks).toContain(JSON.stringify([true, props.themeColors.positive.color, null]));
    expect(looks).toContain(JSON.stringify([false, props.themeColors.negative.color, "4 2"]));
  });

  for (const palette of ["grayscale", "colorblind"] as const) {
    for (const onBlockClick of [undefined, () => {}]) {
      test(`${palette} area of one row${onBlockClick ? ", wrapped" : ""}: solid dots without a dash`, async () => {
        const view = await mount({
          document: documentOf(chart("area"), [{ region: "East", a: 1, b: 2, c: 3, d: 4, e: 5 }]),
          palette,
          ...(onBlockClick ? { onBlockClick } : {}),
        });
        // a pattern's own dots have another radius, and the targets of a click are unseen
        const dots = circles(view.element, "3").filter((e) => attr(e, "fill") !== "transparent");
        expect(dots).toHaveLength(5);
        for (const dot of dots) {
          expect(attr(dot, "fill")!.startsWith("url(")).toBe(false);
          expect(attr(dot, "stroke-dasharray")).toBeNull();
        }
      });
    }
  }

  test("grayscale area of one row: a series without a value draws no dot", async () => {
    const view = await mount({
      document: documentOf(chart("area"), [{ region: "East", a: 1, b: null, c: 3, d: 4, e: 5 }]),
      palette: "grayscale",
    });
    const dots = circles(view.element, "3");
    expect(dots).toHaveLength(4);
    for (const dot of dots) expect(attr(dot, "cy")).not.toBeNull();
  });

  test("grayscale areas of more rows draw no dots", async () => {
    const view = await mount({ document: documentOf(chart("area")), palette: "grayscale" });
    expect(circles(view.element, "3")).toHaveLength(0);
    expect(symbols(view.element)).toHaveLength(0);
  });

  test("grayscale lines: no dot takes the dash", async () => {
    for (const onBlockClick of [undefined, () => {}]) {
      const view = await mount({
        document: documentOf(chart("line")),
        palette: "grayscale",
        ...(onBlockClick ? { onBlockClick } : {}),
      });
      expect(symbols(view.element).map((e) => attr(e, "stroke-dasharray"))).toEqual(
        Array(15).fill(null),
      );
    }
  });

  test("a funnel fills its stages with the pattern its series' style holds", async () => {
    const patterned: ChartAdapter = {
      ...rechartsAdapter,
      component: (p: ChartAdapterProps) => (
        <rechartsAdapter.component
          {...p}
          series={p.series.map((s) => ({ ...s, style: { patternId: "p1" } }))}
        />
      ),
    };
    const view = await mount({
      document: documentOf(chart("funnel", { series: [{ field: "a" }] })),
      chartAdapters: [patterned],
    });
    expect(all(view.element, (e) => attr(e, "fill") === "url(#p1)")).toHaveLength(3);
  });
});

// The presets also change the colours; the cues have to count by themselves, for a palette of the same colours.
test("a change of the cues alone is a new drawing (it animates like a change of the values)", async () => {
  const { props } = await handed(documentOf(chart("waterfall", { series: [{ field: "a" }] })));
  const key = (changed: Partial<ChartAdapterProps>) => drawingKey({ ...props, ...changed }, "wide");
  const before = key({});
  expect(key({ series: props.series.map((s) => ({ ...s, style: { dash: "6 3" } })) })).not.toBe(
    before,
  );
  expect(key({ toneStyles: { ...props.toneStyles!, total: { patternId: "p1" } } })).not.toBe(
    before,
  );
  expect(key({ width: props.width + 1 })).toBe(before);
});

describe("legend marks", () => {
  const entries = (el: FakeElement) => all(el, (e) => tag(e) === "li");
  const inEntry = (li: FakeElement, name: string) => all(li, (e) => tag(e) === name);

  test("the default preset keeps the square swatch", async () => {
    const view = await mount({ document: documentOf(chart("bar")) });
    const items = entries(view.element);
    expect(items).toHaveLength(5);
    for (const li of items) {
      expect(inEntry(li, "svg")).toHaveLength(0);
      expect(inEntry(li, "span")[0]!.style.width).toBe("10px");
    }
  });

  test("grayscale lines show their dash and shape", async () => {
    const view = await mount({ document: documentOf(chart("line")), palette: "grayscale" });
    const items = entries(view.element);
    expect(items.map((li) => attr(inEntry(li, "line")[0]!, "stroke-dasharray"))).toEqual(DASHES);
    expect(items.map((li) => shapeOfMark(li))).toEqual(EACH);
  });

  test("grayscale bars show their pattern", async () => {
    const view = await mount({ document: documentOf(chart("bar")), palette: "grayscale" });
    const ids = patternIds(view.element);
    const fills = entries(view.element).map((li) =>
      inEntry(li, "rect").map((r) => attr(r, "fill")),
    );
    expect(fills.slice(1)).toEqual(ids.map((id) => [`url(#${id})`]));
  });

  test("grayscale pie entries show their slice's pattern", async () => {
    const view = await mount({
      document: documentOf(chart("pie", { series: [{ field: "a" }] })),
      palette: "grayscale",
    });
    const ids = patternIds(view.element);
    const fills = entries(view.element)
      .flatMap((li) => inEntry(li, "rect"))
      .map((r) => attr(r, "fill"));
    expect(fills).toEqual(ids.map((id) => `url(#${id})`));
  });

  test("colorblind lines show a shape and no dash", async () => {
    const view = await mount({ document: documentOf(chart("line")), palette: "colorblind" });
    const items = entries(view.element);
    expect(items.map((li) => shapeOfMark(li))).toEqual(EACH);
    for (const li of items) expect(attr(inEntry(li, "line")[0]!, "stroke-dasharray")).toBeNull();
  });

  test("a switched-off entry is hollow", async () => {
    const view = await mount({
      document: documentOf(chart("bar")),
      palette: "grayscale",
      defaultState: { hiddenSeries: { c: ["b"] } },
    });
    const rect = inEntry(entries(view.element)[1]!, "rect")[0]!;
    expect(attr(rect, "fill")).toBe("none");
    expect(attr(rect, "stroke")).toBeString();
  });

  function shapeOfMark(li: FakeElement): string {
    return shapeOf(attr(inEntry(li, "path")[0]!, "d")!);
  }
});
