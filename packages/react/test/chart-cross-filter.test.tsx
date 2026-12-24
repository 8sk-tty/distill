/**
 * Chart cross-filter and chart `onBlockClick` (design v1/m5.md 3.1, 3.4): the value a click writes,
 * the marks a filter value selects, the event the host gets, and what a server render shows. The
 * clicks themselves are in e2e/tests/cross-filter.spec.ts.
 */
import { describe, expect, test } from "bun:test";
import { Children, type ReactElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import type { ChartAdapterProps } from "../src/blocks/chart/adapter.ts";
import { scatterDrawing } from "../src/blocks/chart/adapters/scatter.tsx";
import { Mark, MarkLayer } from "../src/blocks/chart/mark-layer.tsx";
import type { CheckedFilter } from "@8sk-tty/distill-schema/internal";
import {
  chartClickEvent,
  crossFilterWrite,
  selectedValuesIn,
} from "../src/blocks/chart/cross-filter.ts";
import { bandShape, pointShape } from "../src/blocks/chart/marks.tsx";
import { drawKey } from "../src/blocks/chart/draw.ts";
import { Chart } from "../src/blocks/chart/index.tsx";
import { createFormatters, getMessages } from "../src/i18n/index.ts";
import type { RenderContextValue } from "../src/internal/contracts.ts";
import { RenderContext } from "../src/renderer/context.ts";
import { DistillRenderer } from "../src/renderer/distill-renderer.tsx";
import { BlockEnvironmentContext } from "../src/renderer/environment.ts";
import { InternalsContext, type RendererInternals } from "../src/renderer/internals.ts";
import { SlotsContext } from "../src/renderer/slots.tsx";
import { BlockSourceContext } from "../src/ui/block-slots.tsx";
import type { DatasetState, DistillRendererProps } from "../src/types.ts";
import { ENV_V03_DEFAULTS } from "./block-env-defaults.ts";

const select = (options: string[], numeric = false): CheckedFilter =>
  ({ id: "f", type: "select", label: "F", bindings: [], options, numeric }) as CheckedFilter;
const multi = (options: string[]): CheckedFilter =>
  ({ id: "f", type: "multi_select", label: "F", bindings: [], options }) as CheckedFilter;

describe("the value a click writes", () => {
  test("select: set, and the selected value again clears", () => {
    const filters = [select(["A", "B"])];
    expect(crossFilterWrite(filters, "f", undefined, "A")).toEqual({ value: "A", added: "A" });
    expect(crossFilterWrite(filters, "f", "A", "B")).toEqual({ value: "B", added: "B" });
    expect(crossFilterWrite(filters, "f", "B", "B")).toEqual({ value: "" });
  });

  test("select: a numeric value is compared as a number and written as the option spells it", () => {
    const filters = [select(["1.0", "2"], true)];
    expect(crossFilterWrite(filters, "f", undefined, 1)).toEqual({ value: "1.0", added: "1.0" });
    expect(crossFilterWrite(filters, "f", "1.0", 1)).toEqual({ value: "" });
  });

  test("multi_select: add, and an included value again is removed", () => {
    const filters = [multi(["E", "W", "N"])];
    expect(crossFilterWrite(filters, "f", undefined, "E")).toEqual({ value: ["E"], added: "E" });
    expect(crossFilterWrite(filters, "f", ["E"], "W")).toEqual({ value: ["E", "W"], added: "W" });
    expect(crossFilterWrite(filters, "f", ["E", "W"], "E")).toEqual({ value: ["W"] });
    expect(crossFilterWrite(filters, "f", ["W"], "W")).toEqual({ value: [] });
  });

  test("a null or missing value does nothing", () => {
    expect(crossFilterWrite([select(["A"])], "f", undefined, null)).toEqual({});
    expect(crossFilterWrite([multi(["A"])], "f", ["A"], undefined)).toEqual({});
  });

  test("a value that is not an option is discarded with filter_state_invalid", () => {
    for (const [filter, current] of [
      [select(["A"]), "A"],
      [multi(["A"]), ["A"]],
    ] as const) {
      const result = crossFilterWrite([filter], "f", current, "Z");
      expect(result.value).toBeUndefined();
      expect(result.added).toBeUndefined();
      expect(result.diagnostic).toMatchObject({
        code: "filter_state_invalid",
        path: ["state", "filters", "f"],
      });
    }
  });
});

describe("the selected marks", () => {
  const rows = [{ k: "A" }, { k: "B" }, { k: null }, { k: "A" }];

  test("no value selects nothing", () => {
    for (const current of [undefined, "", []])
      expect(selectedValuesIn(rows, "k", select(["A", "B"]), current)).toBeUndefined();
  });

  test("the values are the rows' own spellings", () => {
    expect(selectedValuesIn(rows, "k", select(["A", "B"]), "A")).toEqual(["A"]);
    expect(selectedValuesIn(rows, "k", multi(["A", "B"]), ["B", "A"])).toEqual(["A", "B"]);
    expect(selectedValuesIn([{ k: 1 }], "k", select(["1.0"], true), "1.0")).toEqual(["1"]);
  });

  test("a value no row has still selects, so every mark is dimmed", () => {
    expect(selectedValuesIn(rows, "k", select(["A", "Q"]), "Q")).toEqual(["Q"]);
  });
});

describe("the options of the filter", () => {
  test("are read once, not once per row", () => {
    let reads = 0;
    const filter = {
      ...select([]),
      get options() {
        reads += 1;
        return ["A", "B"];
      },
    } as CheckedFilter;
    const rows = Array.from({ length: 50 }, (_, i) => ({ k: i % 2 ? "A" : "B" }));
    expect(selectedValuesIn(rows, "k", filter, "A")).toEqual(["A"]);
    expect(reads).toBeLessThanOrEqual(2);
  });
});

describe("annotation marks over operable marks", () => {
  const colors = {
    card: { color: "#fff" },
    fg: { color: "#000" },
    mutedFg: { color: "#666" },
    border: { color: "#ccc" },
  } as unknown as Parameters<typeof pointShape>[0]["colors"];
  const shape = (inert: boolean) => ({
    text: "note",
    n: 1,
    anchor: "middle" as const,
    colors,
    inert,
  });

  test("take no pointer", () => {
    const point = (inert: boolean) =>
      renderToStaticMarkup(<svg>{pointShape(shape(inert))({ cx: 1, cy: 1 })}</svg>);
    const band = (inert: boolean) =>
      renderToStaticMarkup(<svg>{bandShape(shape(inert))({ x1: 1, y1: 9, y2: 1 })}</svg>);
    for (const draw of [point, band]) {
      expect(draw(true)).toContain('pointer-events="none"');
      expect(draw(false)).not.toContain("pointer-events");
    }
  });
});

describe("the chart_mark event", () => {
  test("the row is a frozen copy and a __proto__ column stays a column", () => {
    const row = JSON.parse('{"__proto__":"x","k":"A"}');
    const native = {} as MouseEvent;
    const event = chartClickEvent("c1", { row, field: "k", native });
    expect(event).toMatchObject({ kind: "chart_mark", blockId: "c1", blockType: "chart" });
    expect(event.field).toBe("k");
    expect(event.native).toBe(native);
    expect(event.row).not.toBe(row);
    expect(Object.isFrozen(event.row)).toBe(true);
    expect(Object.keys(event.row)).toEqual(["__proto__", "k"]);
  });
});

const doc = (crossFilter: boolean, rows: unknown[] = [{ region: "East", sales: 1 }]) => ({
  version: "1",
  meta: { title: "t" },
  datasets: {
    d: {
      type: "inline",
      columns: [
        { key: "region", label: "Region", type: "string" },
        { key: "sales", label: "Sales", type: "number" },
      ],
      rows,
    },
  },
  filters: [
    {
      id: "region",
      type: "select",
      label: "Region",
      bindings: [{ dataset: "d", field: "region" }],
    },
  ],
  root: {
    id: "g",
    type: "grid",
    children: [
      {
        id: "c1",
        type: "chart",
        title: "Sales by region",
        dataset: "d",
        props: {
          chartType: "bar",
          x: "region",
          series: [{ field: "sales", label: "Sales" }],
          ...(crossFilter ? { crossFilter: { filter: "region" } } : {}),
        },
      },
    ],
  },
});

const render = (props: Partial<DistillRendererProps> & { document: unknown }) =>
  renderToStaticMarkup(<DistillRenderer mode="report" {...props} />);
const plotRole = (html: string) =>
  /<div[^>]*role="(img|group)"[^>]*data-distill-chart-plot/.exec(html)?.[1];

describe("the chart block", () => {
  test("the figure is a group when its marks can be operated, else an image", () => {
    expect(plotRole(render({ document: doc(false) }))).toBe("img");
    expect(plotRole(render({ document: doc(true) }))).toBe("group");
    expect(plotRole(render({ document: doc(false), onBlockClick: () => {} }))).toBe("group");
    expect(plotRole(render({ document: doc(true), target: "print", onBlockClick: () => {} }))).toBe(
      "img",
    );
  });

  test("a cross-filter chart has a polite live region on screen only", () => {
    expect(render({ document: doc(true) })).toContain("data-distill-cross-filter-status");
    expect(render({ document: doc(false) })).not.toContain("data-distill-cross-filter-status");
    expect(render({ document: doc(true), target: "print" })).not.toContain(
      "data-distill-cross-filter-status",
    );
  });

  test("the source chart keeps every row under its own filter", () => {
    const rows = [
      { region: "East", sales: 1 },
      { region: "West", sales: 2 },
    ];
    const state = { switch: {}, sort: {}, filters: { region: "East" } };
    const count = (html: string) => /data-distill-chart-plot/.test(html) && /2 行/.test(html);
    expect(count(render({ document: doc(true, rows), state, locale: "ja-JP" }))).toBe(true);
    expect(count(render({ document: doc(false, rows), state, locale: "ja-JP" }))).toBe(false);
  });

  test("the header and empty slots replace the chart's own", () => {
    const slots: DistillRendererProps["slots"] = {
      blockHeader: ({ headingLevel, children }) => (
        <div data-slot-header={headingLevel}>{children}</div>
      ),
      blockEmpty: ({ title, children }) => <div data-slot-empty={title}>{children}</div>,
    };
    const html = render({ document: doc(false, []), slots });
    expect(html).toContain('data-slot-header="3"');
    expect(html).toContain('data-slot-empty="Sales by region"');
    expect(html).toMatch(/<h3[^>]*>Sales by region<\/h3>/);
    // once, and the section is named although the host draws the header
    expect(html.split("data-slot-header").length).toBe(2);
    expect(html).toMatch(/<section[^>]*aria-label="Sales by region"/);
  });
});

// No document can put a chart into these states yet, so the block is rendered with the contexts a
// slot reads.
describe("the state slots of a chart", () => {
  const slots: DistillRendererProps["slots"] = {
    blockLoading: ({ children }) => <div data-slot-loading="">{children}</div>,
    blockError: ({ retry, children }) => (
      <div data-slot-error={retry === undefined ? "final" : "retry"}>{children}</div>
    ),
  };
  const context = {
    document: { meta: { title: "t" } },
    mode: "dashboard",
    target: "screen",
    tier: "wide",
    state: { switch: {}, sort: {} },
  } as unknown as RenderContextValue;
  const chart = (data: Record<string, unknown>) =>
    renderToStaticMarkup(
      <RenderContext.Provider value={context}>
        <InternalsContext.Provider value={{ documentVersion: 1 } as RendererInternals}>
          <SlotsContext.Provider value={slots}>
            <BlockSourceContext.Provider value={{ id: "c", type: "chart", props: {} } as never}>
              <BlockEnvironmentContext.Provider
                value={{
                  width: { kind: "grid", span: 12 },
                  scrollElement: undefined,
                  messages: getMessages("ja-JP"),
                  ...ENV_V03_DEFAULTS,
                }}
              >
                <Chart
                  block={{
                    id: "c",
                    type: "chart",
                    props: { chartType: "bar", x: "a", series: [] },
                  }}
                  data={data as unknown as DatasetState}
                  mode="dashboard"
                  target="screen"
                  tier="wide"
                  format={createFormatters({ locale: "ja-JP", meta: { title: "t" } })}
                  reportSettled={() => {}}
                />
              </BlockEnvironmentContext.Provider>
            </BlockSourceContext.Provider>
          </SlotsContext.Provider>
        </InternalsContext.Provider>
      </RenderContext.Provider>,
    );
  const failed = { kind: "url", status: "error", columns: [], rows: [] };

  test("loading", () => {
    expect(chart({ ...failed, status: "loading" })).toContain("data-slot-loading");
  });

  test("error, with retry when the data can be asked for again", () => {
    expect(chart(failed)).toContain('data-slot-error="final"');
    expect(chart({ ...failed, retry: () => {} })).toContain('data-slot-error="retry"');
  });
});

describe("the draw key", () => {
  const rows: never[] = [];
  const key = (extra: object) =>
    drawKey({ rows, ...extra } as unknown as Parameters<typeof drawKey>[0]);

  test("another selected value is a new draw, another onMarkClick is not", () => {
    expect(key({ selectedValue: "a" })).not.toBe(key({ selectedValue: "b" }));
    expect(key({ onMarkClick: () => {} })).toBe(key({ onMarkClick: () => {} }));
    expect(key({ onMarkClick: () => {} })).toBe(key({}));
  });
});

describe("two series on one column", () => {
  const twice = {
    blockId: "c",
    x: { key: "k", label: "K", format: (v: unknown) => String(v) },
    series: [
      { key: "sales", label: "Sales", format: (v: unknown) => String(v) },
      { key: "sales", label: "Trend", format: (v: unknown) => String(v) },
    ],
    rows: [{ k: "A", sales: 1 }],
    onMarkClick: () => {},
  } as unknown as ChartAdapterProps;

  const drawn = (marks: ReactNode, props: ChartAdapterProps = twice) =>
    renderToStaticMarkup(
      <MarkLayer props={props} boxRef={{ current: null }} style={{}}>
        <svg>{marks}</svg>
      </MarkLayer>,
    );
  const attr = (html: string, name: string) =>
    [...html.matchAll(new RegExp(`${name}="([^"]*)"`, "g"))].map((m) => m[1]);

  test("each mark has its own id and the name of its own series", () => {
    const html = drawn(
      <>
        <Mark rowIndex={0} field="sales" line={0}>
          <rect />
        </Mark>
        <Mark rowIndex={0} field="sales" line={1}>
          <circle />
        </Mark>
      </>,
    );
    expect(new Set(attr(html, "data-distill-mark")).size).toBe(2);
    expect(attr(html, "aria-label")).toEqual(["A, Sales 1", "A, Trend 1"]);
  });

  test("a scatter's tooltip lines are found by the id of each series' own mark", () => {
    const format = (v: unknown) => String(v);
    const field = (key: string, label: string) => ({ key, label, format, style: {} });
    const rows = [
      { x: 1, y: 2 },
      { x: 3, y: 4 },
    ];
    const props = {
      ...twice,
      x: field("x", "x"),
      series: [field("y", "Sales"), field("y", "Trend")],
      extra: {},
      rows,
      options: {},
      marks: { referenceLines: [], annotations: [], numbered: false },
      themeColors: { border: {}, mutedFg: {}, card: {}, cardFg: {} },
      axisFormat: {},
      width: 400,
      height: 200,
      tier: "wide",
    } as unknown as ChartAdapterProps;
    const drawing = scatterDrawing(props, { axes: {}, series: [] } as unknown as Parameters<
      typeof scatterDrawing
    >[1]);
    type Part = ReactElement<{
      content?: (p: unknown) => ReactElement<{ byMark: ReadonlyMap<string, string[]> }>;
      shape?: (dot: unknown) => ReactNode;
      data?: { tip: string[] }[];
    }>;
    const chart = drawing.render({ animate: false, yAxisWidths: undefined }) as ReactElement<{
      children: ReactNode;
    }>;
    const parts = Children.toArray(chart.props.children) as Part[];
    const tooltip = parts.find((part) => part.props.content !== undefined)!;
    const lines = tooltip.props.content!({ active: true, payload: [{ payload: { tip: [] } }] });
    const points = parts.filter((part) => part.props.shape !== undefined);
    expect(points).toHaveLength(2);
    for (const set of points) {
      for (const point of set.props.data!) {
        const html = drawn(set.props.shape!({ payload: point, cx: 0, cy: 0 }), props);
        expect(lines.props.byMark.get(attr(html, "data-distill-mark")[0]!)).toEqual(point.tip);
      }
    }
  });
});
