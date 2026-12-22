// Markup-level checks of the chart block with react-dom/server (A2: no DOM library).
// Effects do not run on the server, so nothing here can be "settled"; the asserted
// contract is: no throw, no `window` in render, the right markup per state and size.
import { describe, expect, spyOn, test } from "bun:test";
import { renderToString } from "react-dom/server";
import { Chart } from "../src/blocks/chart/index.tsx";
import { getMessages } from "../src/i18n/index.ts";
import { PRINT_CHART } from "../src/internal/geometry.ts";
import type { BlockEnvironment, SpanWidth } from "../src/internal/contracts.ts";
import { BlockEnvironmentContext } from "../src/renderer/environment.ts";
import { ENV_V03_DEFAULTS } from "./block-env-defaults.ts";
import { createFormatters } from "../src/i18n/index.ts";
import type { BlockComponentProps, DatasetState, Mode, Target, Tier } from "../src/types.ts";

const columns = [
  { key: "month", label: "月", type: "date" as const },
  { key: "sales", label: "売上", type: "number" as const },
  { key: "mrr", type: "number" as const },
];
const rows = [
  { month: "2026-01-01", sales: 10, mrr: 3 },
  { month: "2026-02-01", sales: 12, mrr: 4 },
  { month: "2026-03-01", sales: 9, mrr: 5 },
];
const format = createFormatters({ locale: "ja-JP", meta: { title: "t" } as never });
const messages = getMessages("ja-JP");

function render(opts: {
  chartType?: string;
  stacked?: boolean;
  title?: string | undefined;
  description?: string;
  data?: DatasetState | undefined;
  mode?: Mode;
  target?: Target;
  tier?: Tier;
  width?: SpanWidth;
  series?: { field: string; label?: string }[];
}) {
  const env: BlockEnvironment = {
    width: opts.width ?? { kind: "grid", span: 12 },
    scrollElement: undefined,
    messages,
    ...ENV_V03_DEFAULTS,
  };
  const data: DatasetState | undefined =
    "data" in opts
      ? opts.data
      : ({
          kind: opts.target === "print" ? "print" : "inline",
          status: "ready",
          columns,
          rows,
          total: rows.length,
          ...(opts.target === "print"
            ? { omitted: 0, complete: true }
            : { sort: [], setSort: () => {} }),
        } as DatasetState);
  const props: BlockComponentProps<unknown> = {
    block: {
      id: "c1",
      type: "chart",
      ...(opts.title === undefined && "title" in opts ? {} : { title: opts.title ?? "月次売上" }),
      ...(opts.description === undefined ? {} : { description: opts.description }),
      dataset: "d",
      props: {
        chartType: opts.chartType ?? "bar",
        x: "month",
        series: opts.series ?? [{ field: "sales" }],
        stacked: opts.stacked,
      },
    },
    data,
    mode: opts.mode ?? "report",
    target: opts.target ?? "screen",
    tier: opts.tier ?? "wide",
    format,
    reportSettled: () => {},
  };
  return renderToString(
    <BlockEnvironmentContext.Provider value={env}>
      <Chart {...props} />
    </BlockEnvironmentContext.Provider>,
  );
}

describe("chart block markup (server render)", () => {
  // React 18 logs this for `useLayoutEffect` in a server render; React 19, used here, no longer does.
  test("logs no useLayoutEffect warning", () => {
    const error = spyOn(console, "error").mockImplementation(() => {});
    try {
      render({ target: "print", mode: "report" });
      render({ target: "screen" });
      expect(error.mock.calls.flat().join("\n")).not.toContain("useLayoutEffect");
    } finally {
      error.mockRestore();
    }
  });
  test("bar / line / area render without throwing, role=img named by the title", () => {
    for (const chartType of ["bar", "line", "area"]) {
      const html = render({
        chartType,
        mode: "report",
        target: "print",
        width: { kind: "flow", width: "full" },
      });
      expect(html).toContain('role="img"');
      expect(html).toContain('aria-label="月次売上"');
      // Recharts draws nothing on the server: the sized wrapper is there, the SVG comes after mount.
      expect(html).toContain("recharts-wrapper");
    }
  });
  test("print target: the plot box has exactly the PRINT_CHART size for full and half", () => {
    const full = render({
      target: "print",
      mode: "report",
      width: { kind: "flow", width: "full" },
    });
    expect(full).toContain(`width:${PRINT_CHART.full.width}px;height:${PRINT_CHART.full.height}px`);
    const half = render({
      target: "print",
      mode: "report",
      width: { kind: "flow", width: "half" },
    });
    expect(half).toContain(`width:${PRINT_CHART.half.width}px;height:${PRINT_CHART.half.height}px`);
    const grid = render({ target: "print", mode: "report", width: { kind: "grid", span: 6 } });
    expect(grid).toContain(`width:${PRINT_CHART.half.width}px;height:${PRINT_CHART.half.height}px`);
  });
  test("legend is real text, one item per series, with chart colour variables and no hex", () => {
    const html = render({
      target: "print",
      mode: "report",
      series: [{ field: "sales" }, { field: "mrr", label: "MRR" }],
      stacked: true,
    });
    expect(html).toContain("売上");
    expect(html).toContain("MRR");
    expect(html).toContain("var(--ds-series-1)");
    expect(html).toContain("var(--ds-series-2)");
    expect(html).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
  });
  test("dashboard on screen waits for the motion preference: placeholder, no series yet, not settled", () => {
    const html = render({ mode: "dashboard", target: "screen" });
    expect(html).not.toContain("recharts-bar");
    expect(html).not.toContain('data-distill-settled="success"');
  });
  // The adapter is mounted only once the Renderer has measured the drawing region (m6.md 3.1), so the server sends the
  // figure, its name and the legend, and no chart. What is drawn is checked in print markup and in e2e.
  test("screen report renders on the server without window access: the named figure and the legend, no chart, not settled", () => {
    const html = render({ mode: "report", target: "screen", tier: "narrow" });
    expect(html).toContain("data-distill-chart-plot");
    expect(html).toContain('role="img"');
    expect(html).toContain("aria-label=");
    expect(html).toContain("min-height:240px");
    expect(html).toContain("売上");
    expect(html).not.toContain("recharts");
    expect(html).not.toContain("data-distill-settled");
  });
  test("empty data → empty message and data-distill-settled=empty", () => {
    const data: DatasetState = {
      kind: "inline",
      status: "empty",
      columns,
      rows: [],
      total: 0,
      sort: [],
      setSort: () => {},
    };
    const html = render({ data });
    expect(html).toContain(messages.empty);
    expect(html).toContain('data-distill-settled="empty"');
    expect(html).not.toContain("recharts");
  });
  test("unsupported chartType → nothing chart-like, settled=error, no throw", () => {
    for (const chartType of ["scatter", "heatmap", "funnel", "waterfall", "nonsense"]) {
      const html = render({ chartType });
      expect(html).toContain('data-distill-settled="error"');
      expect(html).not.toContain("recharts");
      expect(html).not.toContain('role="img"');
      // the Card shows the title once; the fallback inside it must not repeat it
      expect(html.split("月次売上").length - 1).toBe(1);
    }
  });
  test("undefined data → skeleton, not settled", () => {
    const html = render({ data: undefined });
    expect(html).not.toContain("data-distill-settled");
    expect(html).not.toContain("recharts");
  });
  test("data error → error message, settled=error", () => {
    const data: DatasetState = {
      kind: "print",
      status: "error",
      columns,
      rows: [],
      total: 0,
      omitted: 0,
      complete: true,
    };
    const html = render({ data, target: "print", mode: "report" });
    expect(html).toContain(messages.error);
    expect(html).toContain('data-distill-settled="error"');
  });
  test("ref data that slipped through → settled=error", () => {
    const ref: DatasetState = {
      kind: "ref",
      status: "ready",
      columns,
      total: 3,
      sort: [],
      setSort: () => {},
      getRow: () => ({ state: "pending" }),
      ensureRange: () => {},
      retry: () => {},
    };
    expect(render({ data: ref })).toContain('data-distill-settled="error"');
  });
  test("stacked line renders (stacking applies to line too) and an empty title falls back to the series labels", () => {
    const html = render({
      chartType: "line",
      stacked: true,
      title: "",
      target: "print",
      mode: "report",
      series: [{ field: "sales" }, { field: "mrr", label: "MRR" }],
    });
    expect(html).toContain("recharts-wrapper");
    expect(html).toContain('aria-label="売上, MRR"');
  });
  test("a whitespace-only title or description is absent: no empty header, and the name falls back to the series labels", () => {
    const html = render({
      title: "  ",
      description: "   ",
      target: "print",
      mode: "report",
      series: [{ field: "sales" }, { field: "mrr", label: "MRR" }],
    });
    expect(html).toContain('aria-label="売上, MRR"');
    expect(html).not.toContain("<header");
    expect(html).not.toMatch(/aria-label="\s+"/);
  });
  test("chart without a title still gets an accessible name (series labels)", () => {
    const html = render({
      title: undefined,
      target: "print",
      mode: "report",
      series: [{ field: "sales" }, { field: "mrr", label: "MRR" }],
    });
    expect(html).toContain('aria-label="売上, MRR"');
  });
});
