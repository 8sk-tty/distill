import { safeParseDocument } from "@8sk-tty/distill-schema";
// The contract of the chart adapter seam (docs/design/v1/m6.md 3.1), with a plain-SVG adapter that is not Recharts
// (test-only). The real chart block is mounted with `react-dom/client` on the small DOM of fake-dom.ts: it does no
// layout and paints nothing, so what Recharts draws stays in e2e/tests/charts*.spec.ts and print*.spec.ts.
import { hideScatter } from "./helpers/undrawn-scatter.ts";
import { afterAll, afterEach, beforeEach, beforeAll, describe, expect, test } from "bun:test";
import { act, useEffect, type ReactNode } from "react";
import type { Root } from "react-dom/client";
import type { ChartAdapter, ChartAdapterProps } from "../src/blocks/chart/adapter.ts";
import { Chart } from "../src/blocks/chart/index.tsx";
import { ChartAdaptersContext } from "../src/blocks/chart/registry.ts";
import { createFormatters, getMessages } from "../src/i18n/index.ts";
import { BlockBoundary } from "../src/renderer/block-boundary.tsx";
import { RenderContext } from "../src/renderer/context.ts";
import { DistillRenderer } from "../src/renderer/distill-renderer.tsx";
import { BlockEnvironmentContext } from "../src/renderer/environment.ts";
import { InternalsContext } from "../src/renderer/internals.ts";
import type { Cell } from "@8sk-tty/distill-schema";
import type { BlockComponentProps, DatasetState, SettleStatus, Target } from "../src/types.ts";
import { ENV_V03_DEFAULTS } from "./block-env-defaults.ts";
import { monthColumns, monthRows } from "./chart-render-helper.tsx";
import { installFakeDom, type FakeDom } from "./fake-dom.ts";

let dom: FakeDom;
let createRoot: typeof import("react-dom/client").createRoot;

beforeAll(async () => {
  dom = installFakeDom();
  createRoot = (await import("react-dom/client")).createRoot;
});
afterAll(() => dom.restore());

/** Every draw the fake adapter was given: its props, once per `onSettled`. */
let draws: ChartAdapterProps[] = [];
/** false: the adapter keeps its `onSettled` for the test to call. */
let settlesItself = true;
let reports: SettleStatus[] = [];
/** Each report with the size of the last draw at that moment. */
let reportedSizes: string[] = [];
let diagnostics: { code: string; message: string }[] = [];
let caught: unknown[] = [];
const roots: Root[] = [];
/** A browser that resolves every variable to one colour and takes a hex as it is. */
const defaultPaint = (css: string) => (css.startsWith("#") ? css : "#336699");

afterEach(() => {
  for (const root of roots.splice(0)) act(() => root.unmount());
  draws = [];
  renders = 0;
  settlesItself = true;
  reports = [];
  reportedSizes = [];
  diagnostics = [];
  caught = [];
  dom.computed.colorScheme = "light";
  dom.paint = defaultPaint;
});

let renders = 0;
const countRender = () => {
  renders += 1;
};

function FakeChart(props: ChartAdapterProps) {
  countRender();
  const { onSettled } = props;
  // one draw = one `onSettled`, so the effect is keyed on it
  useEffect(() => {
    draws.push(props);
    if (settlesItself) onSettled(props.rows.length === 0 ? "empty" : "success");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [onSettled]);
  return (
    <svg width={props.width} height={props.height} data-fake-chart="">
      {props.series.map((s) => (
        <text key={s.key}>{s.label}</text>
      ))}
    </svg>
  );
}

const fake = (more: Partial<ChartAdapter> = {}): ChartAdapter => ({
  name: "fake-svg",
  supports: () => true,
  component: FakeChart,
  ...more,
});

interface Options {
  adapter?: ChartAdapter;
  props?: Record<string, unknown>;
  locale?: string;
  target?: Target;
  rows?: typeof monthRows;
  snapshot?: boolean;
  colorScheme?: "light" | "dark";
  timeZone?: string;
  palette?: string[];
  /** A different value mounts the chart anew. */
  instance?: number;
  columns?: typeof monthColumns;
  /** `BlockEnvironment.slide`. */
  slide?: { last: boolean; width?: number; height?: number };
  hiddenSeries?: readonly string[];
  /** The grid span the frame gives the block. */
  span?: number;
}

const report = (d: { code: string; message: string }) => {
  diagnostics.push(d);
};
const documentNode = {
  meta: { title: "t" },
  root: { status: "ok", block: { id: "c1" }, path: "root", children: [] },
};
const data = (rows: typeof monthRows, print: boolean, columns = monthColumns) =>
  ({
    kind: print ? "print" : "inline",
    status: rows.length === 0 ? "empty" : "ready",
    columns,
    rows,
    total: rows.length,
    ...(print ? { omitted: 0, complete: true } : { sort: [], setSort: () => {} }),
  }) as unknown as DatasetState;
const datasets = new Map<string, DatasetState>();
const blockProps = new Map<string, Record<string, unknown>>();
const metas = new Map<string, Record<string, unknown>>();

const contexts = new Map<object, never>();
function contextOf(meta: object): never {
  if (!contexts.has(meta))
    contexts.set(meta, {
      document: { ...documentNode, meta },
      report,
      // the adapter errors are emitted directly (adapter-report.ts)
      emit: (e: { diagnostics: { code: string; message: string }[] }) =>
        e.diagnostics.forEach(report),
    } as never);
  return contexts.get(meta)!;
}

function tree(o: Options): ReactNode {
  const locale = o.locale ?? "en-US";
  const target = o.target ?? "screen";
  const rows = o.rows ?? monthRows;
  // the frame keeps these objects between renders that change nothing; so does this
  const dataKey = JSON.stringify([rows, target, o.columns]);
  if (!datasets.has(dataKey)) datasets.set(dataKey, data(rows, target === "print", o.columns));
  const given = { chartType: "bar", x: "month", series: [{ field: "sales" }], ...o.props };
  const propsKey = JSON.stringify(given);
  if (!blockProps.has(propsKey)) blockProps.set(propsKey, given);
  const metaKey = o.timeZone ?? "";
  if (!metas.has(metaKey))
    metas.set(metaKey, { ...documentNode.meta, ...(o.timeZone ? { timezone: o.timeZone } : {}) });
  const meta = metas.get(metaKey)!;
  const props: BlockComponentProps<unknown> = {
    block: { id: "c1", type: "chart", dataset: "d", props: blockProps.get(propsKey)! },
    data: datasets.get(dataKey)!,
    mode: "report",
    target,
    tier: target === "print" ? "print" : "wide",
    format: createFormatters({ locale, meta: meta as never }),
    reportSettled: (status) => {
      reports.push(status);
      reportedSizes.push(`${status} ${draws.at(-1)?.width}x${draws.at(-1)?.height}`);
    },
  };
  const internals = {
    themeInput: { allowDocumentTheme: true, colorScheme: o.colorScheme },
    dataPurpose: o.snapshot ? "snapshot" : target === "print" ? "print" : "screen",
    documentVersion: 1,
    claimRenderEvent: () => true,
  } as never;
  return (
    <RenderContext.Provider value={contextOf(meta)}>
      <InternalsContext.Provider value={internals}>
        <BlockEnvironmentContext.Provider
          value={{
            width: { kind: "grid", span: o.span ?? 12 },
            scrollElement: undefined,
            messages: getMessages(locale),
            ...ENV_V03_DEFAULTS,
            palette: o.palette ?? ENV_V03_DEFAULTS.palette,
            hiddenSeries: o.hiddenSeries ?? ENV_V03_DEFAULTS.hiddenSeries,
            ...(o.slide ? { slide: o.slide } : {}),
          }}
        >
          <ChartAdaptersContext.Provider value={adapters(o.adapter)}>
            <BlockBoundary
              resetKey={0}
              onCatch={(error) => caught.push(error)}
              fallback={<p data-block-fallback="">fallback</p>}
            >
              <Chart key={o.instance ?? 0} {...props} />
            </BlockBoundary>
            <p data-sibling="">sibling</p>
          </ChartAdaptersContext.Provider>
        </BlockEnvironmentContext.Provider>
      </InternalsContext.Provider>
    </RenderContext.Provider>
  );
}

const lists = new Map<ChartAdapter, ChartAdapter[]>();
const defaultAdapter = fake();
function adapters(adapter: ChartAdapter = defaultAdapter): ChartAdapter[] {
  if (!lists.has(adapter)) lists.set(adapter, [adapter]);
  return lists.get(adapter)!;
}

/** A render root of its own, or, with `sharedRoot`, one that several charts are mounted under. */
function renderRoot(parent = dom.document.body) {
  const element = dom.document.createElement("div");
  element.setAttribute("class", "ds-root");
  parent.appendChild(element);
  return element;
}

function mount(o: Options = {}, sharedRoot?: ReturnType<typeof renderRoot>) {
  const container = sharedRoot ? dom.document.createElement("div") : renderRoot();
  sharedRoot?.appendChild(container);
  // React logs every caught error; the tests assert on `caught` instead
  const root = createRoot(container as unknown as Element, { onCaughtError: () => {} });
  roots.push(root);
  act(() => root.render(tree(o)));
  return {
    update: (next: Options) => act(() => root.render(tree(next))),
    has: (attribute: string) => container.find((el) => el.hasAttribute(attribute)).length > 0,
    settled: () =>
      container
        .find((el) => el.hasAttribute("data-distill-chart"))[0]
        ?.getAttribute("data-distill-settled") ?? undefined,
    text: () => container.textContent,
    /** The `.ds-root` the chart is mounted under (without `sharedRoot`). */
    element: container,
  };
}

const last = () => draws.at(-1)!;

describe("one draw, one settle", () => {
  test("a draw settles once; a re-render that changes nothing starts no new one", () => {
    const view = mount();
    expect(view.has("data-fake-chart")).toBe(true);
    view.update({});
    view.update({});
    expect(draws).toHaveLength(1);
    expect(view.settled()).toBe("success");
    expect(new Set(reports)).toEqual(new Set(["success"]));
  });

  test("a locale change starts a new draw with new format functions and number text", () => {
    const view = mount({ locale: "en-US" });
    view.update({ locale: "de-DE" });
    expect(draws).toHaveLength(2);
    const [first, second] = draws as [ChartAdapterProps, ChartAdapterProps];
    expect(second.onSettled).not.toBe(first.onSettled);
    expect(second.formatNumber).not.toBe(first.formatNumber);
    expect([first.formatNumber(1234.5), second.formatNumber(1234.5)]).toEqual([
      "1,234.5",
      "1.234,5",
    ]);
    expect(second.x.format("2026-01-01" as Cell)).not.toBe(first.x.format("2026-01-01" as Cell));
    expect(view.settled()).toBe("success");
  });

  test("a change of the document meta alone starts a new draw with new format functions", () => {
    const view = mount();
    view.update({ timeZone: "Asia/Tokyo" });
    expect(draws).toHaveLength(2);
    const [first, second] = draws as [ChartAdapterProps, ChartAdapterProps];
    expect(second.onSettled).not.toBe(first.onSettled);
    expect(second.formatNumber).not.toBe(first.formatNumber);
    expect(second.x.format).not.toBe(first.x.format);
  });

  test("a late settle of draw 1 does not mark draw 2 settled", () => {
    settlesItself = false;
    const view = mount({ locale: "en-US" });
    view.update({ locale: "de-DE" });
    expect(draws).toHaveLength(2);
    act(() => draws[0]!.onSettled("success"));
    expect(view.settled()).toBeUndefined();
    expect(reports).toEqual([]);
    act(() => draws[1]!.onSettled("success"));
    expect(view.settled()).toBe("success");
    act(() => draws[0]!.onSettled("error"));
    expect(view.settled()).toBe("success");
  });

  test("print always settles: a drawn chart, and no rows (nothing to mount)", () => {
    expect(mount({ target: "print" }).settled()).toBe("success");
    expect(last().animate).toBe(false);
    expect(last().colorScheme).toBe("light");
    expect(mount({ target: "print", rows: [] }).settled()).toBe("empty");
  });
});

describe("size on a slide", () => {
  test("print: the adapter gets the size the slide gives", () => {
    mount({ target: "print", slide: { last: true, width: 500, height: 333 } });
    expect([last().width, last().height]).toEqual([500, 333]);
  });
});

describe("the assigned size changes on screen", () => {
  const slide = (height: number) => ({ last: true, height });
  /** The fake DOM does no layout: the box the next commit reads. No `ResizeObserver` runs. */
  const layout = (width: number, height: number) => {
    dom.document.box = { width, height };
  };
  let initialBox: { width: number; height: number };
  beforeEach(() => {
    initialBox = dom.document.box;
    layout(600, 240);
  });
  afterEach(() => {
    dom.document.box = initialBox;
  });

  test("a new slide height: nothing is reported until the chart is redrawn at it", () => {
    const view = mount({ slide: slide(240) });
    expect(reportedSizes.at(-1)).toBe("success 600x240");
    reportedSizes = [];
    layout(600, 400);
    view.update({ slide: slide(400) });
    expect(new Set(reportedSizes)).toEqual(new Set(["success 600x400"]));
    expect(view.settled()).toBe("success");
  });

  test("a new grid span: nothing is reported until the chart is redrawn at it", () => {
    const view = mount();
    reportedSizes = [];
    layout(300, 240);
    view.update({ span: 6 });
    expect(new Set(reportedSizes)).toEqual(new Set(["success 300x240"]));
  });

  test("the box keeps its size: the chart still settles again, on a new draw", () => {
    const view = mount();
    view.update({ span: 6 });
    expect(draws).toHaveLength(2);
    expect(view.settled()).toBe("success");
  });

  test("the box is collapsed during the change: the chart still settles", () => {
    const view = mount();
    layout(0, 0);
    view.update({ span: 6 });
    expect(view.settled()).toBe("success");
    expect(last().width).toBe(600);
  });
});

describe("a failing adapter", () => {
  test("a throw shows the block fallback, reports chart_adapter_error and leaves the document", () => {
    const boom = new Error("boom");
    const adapter = fake({
      component: () => {
        throw boom;
      },
    });
    const view = mount({ adapter });
    expect(view.has("data-block-fallback")).toBe(true);
    expect(view.has("data-sibling")).toBe(true);
    expect(caught).toEqual([boom]);
    expect(diagnostics.map((d) => d.code)).toContain("chart_adapter_error");
    expect(diagnostics[0]?.message).toContain('"fake-svg"');
  });

  test("a written field option the adapter rejects is reported; what the Renderer draws is not asked", () => {
    const asked: string[] = [];
    mount({
      adapter: fake({
        supportsOption: (name) => {
          asked.push(name);
          return false;
        },
      }),
      props: { chartType: "waterfall", cumulative: "sales", stacked: false, alt: "text" },
    });
    expect([...new Set(asked)]).toEqual(["cumulative"]);
    expect(diagnostics.map((d) => d.code)).toEqual(["chart_option_unsupported"]);
  });

  test("an option the adapter cannot draw is reported by name, and the chart is still drawn", () => {
    const view = mount({
      adapter: fake({ supportsOption: (name) => name !== "referenceLines" }),
      props: { referenceLines: [{ value: 11 }] },
    });
    expect(view.settled()).toBe("success");
    expect(diagnostics.map((d) => d.code)).toEqual(["chart_option_unsupported"]);
    expect(diagnostics[0]?.message).toContain('"referenceLines"');
    expect(diagnostics[0]?.message).toContain('"fake-svg"');
  });
});

describe("colours and colour scheme", () => {
  test("theme colours are always passed, without resolvedColor for an adapter that reads variables", () => {
    mount({ props: { chartType: "pie", series: [{ field: "sales" }] } });
    expect(last().themeColors.positive).toEqual({ color: "var(--ds-positive)" });
    expect(last().themeColors.negative).toEqual({ color: "var(--ds-negative)" });
    expect(last().series[0]?.resolvedColor).toBeUndefined();
    expect(last().slices?.map((s) => s.style)).toEqual([{}, {}, {}]);
  });

  test("waterfall: each series carries its Format, and each kind of bar a style besides colour", () => {
    const format = { type: "number", signDisplay: "exceptZero" };
    mount({ props: { chartType: "waterfall", series: [{ field: "sales", format }] } });
    expect(last().series[0]?.formatSpec).toEqual(format as never);
    expect(last().toneStyles).toEqual({ increase: {}, decrease: {}, total: {} });
  });

  test("needsResolvedColor: series, reference lines and theme colours carry #rrggbb", () => {
    mount({
      adapter: fake({ needsResolvedColor: true }),
      props: { referenceLines: [{ value: 11 }] },
    });
    expect(draws).toHaveLength(1);
    expect(last().series[0]?.resolvedColor).toBe("#336699");
    expect(last().marks.referenceLines[0]?.resolvedColor).toBe("#336699");
    expect(last().themeColors.mutedFg.resolvedColor).toBe("#336699");
  });

  test("needsResolvedColor: a colour that cannot be resolved → not mounted, fallback, error, chart_adapter_error", () => {
    // the series variable is missing: the probe takes its parent's colour
    dom.paint = (css) => (css === "var(--ds-series-1)" ? null : defaultPaint(css));
    const view = mount({ adapter: fake({ needsResolvedColor: true }) });
    expect(draws).toEqual([]);
    expect(view.has("data-fake-chart")).toBe(false);
    expect(view.settled()).toBe("error");
    expect(reports).toContain("error");
    expect(diagnostics.map((d) => d.code)).toContain("chart_adapter_error");
  });

  test("heatmap: fg, bg and the first series colour are resolved for every adapter", () => {
    mount({ props: { chartType: "heatmap" } });
    expect(last().themeColors.fg.resolvedColor).toBe("#336699");
    expect(last().themeColors.bg.resolvedColor).toBe("#336699");
    expect(last().series[0]?.resolvedColor).toBe("#336699");
    expect(last().themeColors.card.resolvedColor).toBeUndefined();
  });

  test("without a colorScheme prop the root's computed color-scheme is followed, for every adapter", () => {
    const view = mount();
    expect(last().colorScheme).toBe("light");
    dom.computed.colorScheme = "dark";
    act(() => dom.mutate());
    expect(last().colorScheme).toBe("dark");
    expect(draws).toHaveLength(2);
    expect(view.settled()).toBe("success");
  });

  test("the prop wins over the computed value", () => {
    dom.computed.colorScheme = "dark";
    mount({ colorScheme: "light" });
    expect(last().colorScheme).toBe("light");
  });

  test("needsResolvedColor: an ancestor change re-reads; the same colours start no new draw", () => {
    mount({ adapter: fake({ needsResolvedColor: true }) });
    act(() => dom.mutate());
    expect(draws).toHaveLength(1);
    dom.paint = () => "#000001";
    act(() => dom.mutate());
    expect(draws).toHaveLength(2);
    expect(last().series[0]?.resolvedColor).toBe("#000001");
  });

  test("beforeprint: the light reading taken on screen is passed, nothing is read again", () => {
    dom.computed.colorScheme = "dark";
    dom.paint = () => "#102030";
    const adapter = fake({ needsResolvedColor: true });
    const view = mount({ adapter });
    expect(last().colorScheme).toBe("dark");
    dom.paint = () => "#ffffff";
    view.update({ adapter, target: "print", snapshot: true });
    expect(last().target).toBe("print");
    expect(last().colorScheme).toBe("light");
    expect(last().series[0]?.resolvedColor).toBe("#102030");
    expect(view.settled()).toBe("success");
  });

  test("beforeprint: a chart the print tree mounts anew gets the prepared reading too", () => {
    dom.paint = () => "#102030";
    const adapter = fake({ needsResolvedColor: true });
    const view = mount({ adapter });
    dom.paint = () => "#ffffff";
    view.update({ adapter, target: "print", snapshot: true, instance: 1 });
    expect(last().target).toBe("print");
    expect(last().series[0]?.resolvedColor).toBe("#102030");
    expect(view.settled()).toBe("success");
    expect(diagnostics).toEqual([]);
  });

  test("beforeprint: colours the screen did not use (more slices) are prepared", () => {
    dom.paint = () => "#102030";
    const adapter = fake({ needsResolvedColor: true });
    const pie = { chartType: "pie", series: [{ field: "sales" }] };
    const palette = ["#111111", "#222222", "#333333", "#444444"];
    const view = mount({ adapter, props: pie, palette, rows: monthRows.slice(0, 1) });
    view.update({ adapter, props: pie, palette, target: "print", snapshot: true, instance: 1 });
    expect(last().slices).toHaveLength(3);
    expect(last().slices?.map((s) => s.resolvedColor)).toEqual(["#102030", "#102030", "#102030"]);
    expect(diagnostics).toEqual([]);
  });

  test("beforeprint: a chart that needs fewer colours does not erase another chart's reading", () => {
    dom.paint = () => "#102030";
    const shared = renderRoot();
    const adapter = fake({ needsResolvedColor: true });
    const view = mount({ adapter }, shared);
    mount({ props: { chartType: "heatmap" } }, shared);
    view.update({ adapter, target: "print", snapshot: true, instance: 1 });
    expect(last().target).toBe("print");
    expect(last().series[0]?.resolvedColor).toBe("#102030");
    expect(last().themeColors.mutedFg.resolvedColor).toBe("#102030");
    expect(view.settled()).toBe("success");
    expect(diagnostics).toEqual([]);
  });

  test("beforeprint with no prepared reading → fallback, chart_adapter_error", () => {
    const view = mount({
      adapter: fake({ needsResolvedColor: true }),
      target: "print",
      snapshot: true,
    });
    expect(draws).toEqual([]);
    expect(view.settled()).toBe("error");
    expect(diagnostics.map((d) => d.code)).toContain("chart_adapter_error");
  });
});

describe("series-less annotation", () => {
  test("hangs on an axis that is drawn (the plan's anchorAxis)", () => {
    mount({
      props: {
        series: [{ field: "sales", axis: "secondary" }],
        annotations: [{ x: "2026-02-01", text: "note" }],
      },
    });
    expect(last().marks.anchorAxis).toBe("secondary");
    expect(last().marks.annotations[0]?.axis).toBe("secondary");
  });
});

describe("field formats", () => {
  const columns = [
    { key: "store", label: "Store", type: "string" },
    { key: "opened", label: "Opened", type: "date" },
    { key: "isTotal", label: "Total", type: "boolean" },
    { key: "price", label: "Price", type: "number" },
  ] as unknown as typeof monthColumns;
  const rows = [
    { store: "Shibuya", opened: "2026-01-05", isTotal: true, price: 1200 },
  ] as unknown as typeof monthRows;

  test("extra fields are formatted by their column's type, not as numbers", () => {
    mount({
      columns,
      rows,
      props: {
        chartType: "scatter",
        x: "price",
        series: [{ field: "price" }],
        pointLabel: "store",
        y: "opened",
        totalFlag: "isTotal",
      },
    });
    const { extra } = last();
    expect(extra.pointLabel?.format("Shibuya" as Cell)).toBe("Shibuya");
    expect(extra.totalFlag?.format(true as Cell)).toBe("true");
    expect(extra.y?.format("2026-01-05" as Cell)).toContain("2026");
    expect(extra.pointLabel?.format(null)).toBe(last().labels.noValue);
  });

  test("a series on the x column keeps its own format", () => {
    const currency = { style: "currency", currency: "USD" };
    mount({ columns, rows, props: { x: "price", series: [{ field: "price", format: currency }] } });
    expect(last().series[0]?.format(1200 as Cell)).toBe("$1,200.00");
    expect(last().x.format(1200 as Cell)).toBe("1,200");
  });
});

/** Dark while the page is in screen media, light under the off-screen light root (theme.css). */
const darkHost: FakeDom["paint"] = (css, el) => {
  if (css.startsWith("#")) return css;
  for (let e: typeof el | null = el; e; e = e.parentElement)
    if (e.getAttribute("data-ds-scheme") === "light") return "#111111";
  return "#eeeeee";
};

describe("print under a dark host", () => {
  test("needsResolvedColor: a print tree (not the beforeprint one) gets the light colours", () => {
    dom.computed.colorScheme = "dark";
    dom.paint = darkHost;
    mount({ adapter: fake({ needsResolvedColor: true }), target: "print" });
    expect(last().colorScheme).toBe("light");
    expect(last().series[0]?.resolvedColor).toBe("#111111");
    expect(last().themeColors.fg.resolvedColor).toBe("#111111");
  });
});

describe("an ancestor attribute changes and nothing to draw with does", () => {
  for (const needsResolvedColor of [false, true]) {
    test(`no re-render (needsResolvedColor: ${needsResolvedColor}); a new scheme still draws`, () => {
      mount({ adapter: fake({ needsResolvedColor }) });
      const before = renders;
      act(() => dom.mutate());
      act(() => dom.mutate());
      act(() => dom.mutate());
      expect(renders).toBe(before);
      dom.computed.colorScheme = "dark";
      act(() => dom.mutate());
      expect(renders).toBeGreaterThan(before);
      expect(last().colorScheme).toBe("dark");
    });
  }
});

describe("the host switches the renderer's theme", () => {
  test("needsResolvedColor: a data-ds-theme change reads the colours again", () => {
    let themed = "#111111";
    dom.paint = (css) => (css.startsWith("#") ? css : themed);
    const chart = mount({ adapter: fake({ needsResolvedColor: true }) });
    themed = "#222222";
    chart.element.setAttribute("data-ds-theme", "shadcn");
    act(() => dom.mutate("data-ds-theme"));
    expect(last().series[0]?.resolvedColor).toBe("#222222");
    expect(last().themeColors.fg.resolvedColor).toBe("#222222");
  });
});

describe("the set of colours changes under a needsResolvedColor adapter", () => {
  let mounts = 0;
  let unmounts = 0;
  function Kept(props: ChartAdapterProps) {
    useEffect(() => {
      mounts += 1;
      return () => {
        unmounts += 1;
      };
    }, []);
    return <FakeChart {...props} />;
  }
  const kept = fake({ needsResolvedColor: true, component: Kept });
  const twoAxes = {
    series: [{ field: "sales" }, { field: "cost", axis: "secondary" }],
    referenceLines: [{ value: 5, axis: "secondary", tone: "warning" }],
  };
  const cases: [string, Options, Options, string][] = [
    [
      "the only secondary series, with its warning line, is hidden",
      { props: twoAxes },
      { props: twoAxes, hiddenSeries: ["cost"] },
      "#111111",
    ],
    [
      "colorScheme goes from light to dark",
      { colorScheme: "light" },
      { colorScheme: "dark" },
      "#222222",
    ],
  ];
  for (const [name, before, after, hex] of cases) {
    test(`${name}: the adapter stays mounted and settles only the new draw`, () => {
      mounts = 0;
      unmounts = 0;
      let themed = "#111111";
      dom.paint = (css) => (css.startsWith("#") ? css : themed);
      const chart = mount({ adapter: kept, ...before });
      expect(chart.settled()).toBe("success");
      settlesItself = false;
      reports = [];
      themed = hex;
      chart.update({ adapter: kept, ...after });
      expect([mounts, unmounts]).toEqual([1, 0]);
      expect(last().series[0]?.resolvedColor).toBe(hex);
      expect(reports).toEqual([]);
      expect(chart.settled()).toBeUndefined();
      act(() => last().onSettled("success"));
      expect(chart.settled()).toBe("success");
    });
  }
});

describe("a chart type only a custom adapter draws, through the renderer", () => {
  const scatter = {
    version: "1",
    meta: { title: "t" },
    datasets: {
      d: {
        type: "inline",
        columns: [
          { key: "a", label: "A", type: "number" },
          { key: "b", label: "B", type: "number" },
        ],
        rows: [{ a: 1, b: 2 }],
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
          props: { chartType: "scatter", x: "a", series: [{ field: "b" }] },
        },
      ],
    },
  };
  // The built-in adapter draws scatter too: take it out, so that only the custom adapter does.
  let restore: () => void;
  beforeEach(() => {
    restore = hideScatter();
  });
  afterEach(() => restore());
  const render = (custom: ChartAdapter[]) => {
    const errors: string[] = [];
    const element = dom.document.createElement("div");
    dom.document.body.appendChild(element);
    const root = createRoot(element as unknown as Element);
    roots.push(root);
    act(() =>
      root.render(
        <DistillRenderer
          document={scatter}
          chartAdapters={custom}
          onError={(event) => {
            if (event.kind === "diagnostics") errors.push(...event.diagnostics.map((d) => d.code));
          }}
        />,
      ),
    );
    return errors;
  };

  test("the frame asks the adapters: it is mounted and nothing is reported", () => {
    const errors = render(adapters());
    expect(draws.at(-1)?.chartType).toBe("scatter");
    expect(errors).not.toContain("unsupported_chart_type");
  });

  test("without that adapter the unsupported fallback and its diagnostic stay", () => {
    const errors = render([]);
    expect(draws).toEqual([]);
    expect(errors).toContain("unsupported_chart_type");
  });
});

describe("the chart types that draw one series", () => {
  const two = [{ field: "sales" }, { field: "cost" }];
  for (const chartType of ["heatmap", "funnel", "waterfall"]) {
    test(`${chartType}: the adapter gets the first series only, no legend, a switched-off name is ignored`, () => {
      const view = mount({
        props: { chartType, series: two, y: "cost" },
        hiddenSeries: ["sales"],
      });
      expect(last().series.map((s) => [s.key, s.hidden])).toEqual([["sales", false]]);
      expect(view.text()).not.toContain("原価");
      expect(view.element.find((el) => el.tagName === "BUTTON")).toHaveLength(0);
      const names = view.element.find((el) => el.hasAttribute("aria-label"));
      expect(names.length).toBeGreaterThan(0);
      expect(names.map((el) => el.getAttribute("aria-label")).join(" ")).not.toContain("原価");
    });

    test(`${chartType}: the parser says the second series is ignored`, () => {
      const parsed = safeParseDocument(
        {
          version: "1",
          meta: { title: "t" },
          datasets: {
            d: {
              type: "inline",
              columns: ["x", "y", "a", "b"].map((key) => ({
                key,
                label: key,
                type: key === "a" || key === "b" ? "number" : "string",
              })),
              rows: [{ x: "1", y: "1", a: 1, b: 2 }],
            },
          },
          root: {
            id: "r",
            type: "grid",
            children: [
              {
                id: "c",
                type: "chart",
                dataset: "d",
                props: {
                  chartType,
                  x: "x",
                  ...(chartType === "heatmap" ? { y: "y" } : {}),
                  series: [{ field: "a" }, { field: "b" }],
                },
              },
            ],
          },
        },
        { rendererVersion: "0.4.0" },
      );
      expect(parsed.diagnostics.map((d) => d.code)).toContain("chart_option_ignored");
    });
  }

  test("a heatmap says 値なし for an empty cell", () => {
    mount({ props: { chartType: "heatmap", y: "cost" }, locale: "ja-JP" });
    expect(last().labels.noValue).toBe("値なし");
  });
});

describe("a heatmap with more columns than the frame has room for", () => {
  const columns = [
    { key: "month", label: "月", type: "string" },
    { key: "sales", label: "売上", type: "number" },
    { key: "cost", label: "原価", type: "string" },
  ] as unknown as typeof monthColumns;
  const rowsOf = (n: number) =>
    Array.from({ length: n }, (_, i) => ({
      month: `c${i}`,
      sales: i,
      cost: "r",
    })) as unknown as typeof monthRows;
  const heatmap = (n: number): Options => ({
    props: { chartType: "heatmap", y: "cost" },
    rows: rowsOf(n),
    columns,
  });
  type View = ReturnType<typeof mount>;
  const plot = (view: View) => view.element.find((el) => el.getAttribute("role") === "img")[0]!;
  const minWidthOf = (view: View) => parseFloat(String(plot(view).style["minWidth"]));
  const scroller = (view: View) =>
    view.element.find((el) => el.hasAttribute("data-distill-chart-scroller"))[0];

  test("the figure is as wide as its cells need, in a scroll container that takes the focus", () => {
    const view = mount(heatmap(40));
    expect(minWidthOf(view)).toBeGreaterThan(40 * 24);
    const wrapper = scroller(view)!;
    expect(wrapper.getAttribute("tabindex")).toBe("0");
    expect(wrapper.getAttribute("aria-label")).toBe(plot(view).getAttribute("aria-label"));
    expect(wrapper.getAttribute("role")).toBe("group");
    // the focusable element is around the picture, not inside it
    expect(plot(view).parentNode).toBe(wrapper);
    expect(view.settled()).toBe("success");
  });

  test("with room for every column nothing takes the focus", () => {
    const view = mount(heatmap(3));
    expect(scroller(view)!.hasAttribute("tabindex")).toBe(false);
    expect(scroller(view)!.hasAttribute("role")).toBe(false);
  });

  test("another number of columns is another width and a new draw", () => {
    settlesItself = false;
    const view = mount(heatmap(40));
    const first = draws.at(-1)!;
    const before = minWidthOf(view);
    view.update(heatmap(50));
    expect(minWidthOf(view)).toBeGreaterThan(before);
    act(() => first.onSettled("success"));
    expect(view.settled()).toBeUndefined();
  });

  test("print has no scroll container and keeps the placement width", () => {
    const view = mount({ ...heatmap(40), target: "print" });
    expect(scroller(view)).toBeUndefined();
    expect(plot(view).style["minWidth"]).toBeUndefined();
    expect(last().width).toBeLessThan(40 * 24);
  });

  test("a colour strip without numbers", () => {
    const view = mount(heatmap(3));
    const strip = view.element.find((el) => el.hasAttribute("data-distill-heatmap-scale"))[0]!;
    expect(strip.getAttribute("aria-hidden")).toBe("true");
    expect(strip.textContent).toBe("");
  });
});
