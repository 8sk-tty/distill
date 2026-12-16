// Shared by the T3a chart tests (pie, legend toggle, alt text): a server render of the chart block
// with the v0.3 environment (hidden series, palette) and any chart props. react-dom/server only
// (A2: no DOM library), so Recharts draws its wrapper but no SVG; the legend, the alt text and the
// centre value are plain markup and can be asserted on.
import { renderToString } from "react-dom/server";
import { Chart } from "../src/blocks/chart/index.tsx";
import { createFormatters, getMessages } from "../src/i18n/index.ts";
import type { BlockEnvironment, SpanWidth } from "../src/internal/contracts.ts";
import { BlockEnvironmentContext } from "../src/renderer/environment.ts";
import type { BlockComponentProps, DatasetState, Mode, Target, Tier } from "../src/types.ts";
import { ENV_V03_DEFAULTS } from "./block-env-defaults.ts";
import { withRenderContext } from "./render-context-helper.tsx";

export const regionColumns = [
  { key: "region", label: "地域", type: "string" as const },
  { key: "sales", label: "売上", type: "number" as const },
  { key: "share", label: "構成比", type: "number" as const, format: { style: "percent" as const } },
];
export const regionRows = [
  { region: "東", sales: 400, share: 0.4 },
  { region: "西", sales: 300, share: 0.3 },
  { region: "北", sales: 180, share: 0.18 },
  { region: "南", sales: 120, share: 0.12 },
];

export const monthColumns = [
  { key: "month", label: "月", type: "date" as const },
  { key: "sales", label: "売上", type: "number" as const },
  { key: "cost", label: "原価", type: "number" as const },
];
export const monthRows = [
  { month: "2026-01-01", sales: 10, cost: 4 },
  { month: "2026-02-01", sales: 12, cost: 5 },
  { month: "2026-03-01", sales: 9, cost: 6 },
];

export interface RenderChartOptions {
  props: Record<string, unknown>;
  columns?: readonly Record<string, unknown>[];
  rows?: readonly Record<string, unknown>[];
  title?: string;
  description?: string;
  hiddenSeries?: readonly string[];
  setHiddenSeries?: (names: readonly string[]) => void;
  palette?: readonly string[];
  locale?: string;
  mode?: Mode;
  target?: Target;
  tier?: Tier;
  width?: SpanWidth;
}

export function renderChart(opts: RenderChartOptions): string {
  const locale = opts.locale ?? "ja-JP";
  const env: BlockEnvironment = {
    width: opts.width ?? { kind: "grid", span: 12 },
    scrollElement: undefined,
    messages: getMessages(locale),
    ...ENV_V03_DEFAULTS,
    hiddenSeries: opts.hiddenSeries ?? [],
    setHiddenSeries: opts.setHiddenSeries ?? (() => {}),
    palette: opts.palette,
  };
  const columns = opts.columns ?? monthColumns;
  const rows = opts.rows ?? monthRows;
  const target = opts.target ?? "screen";
  const data = {
    kind: target === "print" ? "print" : "inline",
    status: "ready",
    columns,
    rows,
    total: rows.length,
    ...(target === "print" ? { omitted: 0, complete: true } : { sort: [], setSort: () => {} }),
  } as unknown as DatasetState;
  const props: BlockComponentProps<unknown> = {
    block: {
      id: "c1",
      type: "chart",
      ...(opts.title === undefined ? {} : { title: opts.title }),
      ...(opts.description === undefined ? {} : { description: opts.description }),
      dataset: "d",
      props: opts.props,
    },
    data,
    mode: opts.mode ?? "report",
    target,
    tier: opts.tier ?? "wide",
    format: createFormatters({ locale, meta: { title: "t" } as never }),
    reportSettled: () => {},
  };
  return renderToString(
    withRenderContext(
      <BlockEnvironmentContext.Provider value={env}>
        <Chart {...props} />
      </BlockEnvironmentContext.Provider>,
    ),
  );
}

/** The `aria-label` of the `role="img"` plot wrapper, or undefined. */
export function plotLabel(html: string): string | undefined {
  const m = /<div[^>]*role="img"[^>]*>/.exec(html);
  if (!m) return undefined;
  const label = /aria-label="([^"]*)"/.exec(m[0]);
  return label?.[1]?.replaceAll("&quot;", '"').replaceAll("&amp;", "&");
}

/** Legend buttons in document order: `{ label, pressed }`. */
export function legendButtons(html: string): { name: string; pressed: string | undefined }[] {
  const out: { name: string; pressed: string | undefined }[] = [];
  for (const m of html.matchAll(/<button\b[^>]*data-distill-legend-item[^>]*>/g)) {
    const tag = m[0];
    out.push({
      name: /aria-label="([^"]*)"/.exec(tag)?.[1] ?? "",
      pressed: /aria-pressed="([^"]*)"/.exec(tag)?.[1],
    });
  }
  return out;
}
