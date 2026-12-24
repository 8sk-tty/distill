// What the keyboard trace of a chart reads (docs/design/v1/m8.md 3.8): one unit per point, in the order of the figure,
// with the text of each. Pure, from what the Renderer hands the adapter and the models the drawings use, so that the
// trace says what the marks and the tooltip say and computes nothing of its own.
import type { Cell } from "@8sk-tty/distill-schema";
import type { ChartAdapterProps } from "./adapter.ts";
import { heatmapAxisWidth, heatmapGrid, heatmapTip } from "./adapters/heatmap-logic.ts";
import { funnelStages, scatterSeries, waterfallBars } from "./adapters/models.ts";
import { categoryPlaces } from "./logic.ts";
import { pieTooltipLines } from "./pie-logic.ts";

export interface TraceUnit {
  /** What makes it the same unit after the data changed; units with one key are told apart by their order. */
  key: string;
  /** Categories and heatmap cells make it when it is read: a chart may have many, and most are never traced. */
  readonly text: string;
  /** Heatmap: where the cell is in the grid, and what its drawing needs to be scrolled to it. */
  cell?: { column: number; row: number; columns: number; axisWidth: number };
}

/** What the adapter is handed to draw. */
export type Drawing = Omit<ChartAdapterProps, "onSettled">;

export interface TraceWords {
  /** `messages.heatmapNoValue`. */
  noValue: string;
  /** `messages.chartAltSeriesSeparator`. */
  separator: string;
}

const isNumber = (v: Cell | undefined): v is number => typeof v === "number" && Number.isFinite(v);

/** One text of the parts; an empty one (a mark without a name) leaves no bare separator. */
const joined = (parts: readonly string[], words: TraceWords): string =>
  parts.filter((part) => part !== "").join(words.separator);

/**
 * Which rows have a place on the category axis: with a repeated category the axis goes by row, a row without one
 * included (`categoryPlaces`).
 */
function placedRows(p: Drawing): (index: number) => boolean {
  const { positions } = categoryPlaces(p.rows.map((row) => row[p.x.key] ?? null));
  return (index) => positions[index]! >= 0;
}

/** Bar, line, area and combo: one category that has a place on the axis, with every visible series. */
function categoryUnits(p: Drawing, words: TraceWords): TraceUnit[] {
  const shown = p.series.filter((s) => !s.hidden);
  const placed = placedRows(p);
  const rows = p.rows.filter((_, i) => placed(i));
  if (!rows.some((row) => shown.some((s) => isNumber(row[s.key])))) return [];
  return rows.map((row) => {
    const at = row[p.x.key] ?? null;
    return {
      key: String(at),
      get text() {
        const values = shown.map((s) => {
          const v = row[s.key];
          return `${s.label} ${isNumber(v) ? s.format(v) : words.noValue}`;
        });
        return joined([p.x.format(at), ...values], words);
      },
    };
  });
}

function scatterUnits(p: Drawing, words: TraceWords): TraceUnit[] {
  const sets = scatterSeries({
    rows: p.rows,
    x: p.x,
    series: p.series.map((field) => ({ field, hidden: field.hidden })),
    size: p.extra["size"],
    pointLabel: p.extra["pointLabel"],
  });
  const label = p.extra["pointLabel"];
  return sets.flatMap(({ index, points }) => {
    const series = p.series[index]!;
    return points.map((point, i): TraceUnit => {
      const value = label && p.rows[point.rowIndex]?.[label.key];
      const name = value === null || value === undefined ? undefined : label?.format(value);
      // the tooltip's lines, with the series named after the point
      const lines = name === undefined ? point.tip : point.tip.slice(1);
      return {
        key: JSON.stringify([series.key, name ?? i]),
        text: joined([name ?? "", series.label, ...lines], words),
      };
    });
  });
}

function heatmapUnits(p: Drawing, words: TraceWords): TraceUnit[] {
  const y = p.extra["y"];
  const series = p.series[0];
  if (y === undefined || series === undefined) return [];
  const grid = heatmapGrid(p.rows, p.x.key, y.key, series.key);
  const places = (names: readonly string[]) => new Map(names.map((name, i) => [name, i] as const));
  const columns = places(grid.xs);
  const lines = places(grid.ys);
  const axisWidth = heatmapAxisWidth(grid.ys.map((v) => y.format(v)));
  return grid.cells
    .map((cell) => ({
      key: JSON.stringify([cell.x, cell.y]),
      get text() {
        return joined(
          heatmapTip(
            { label: p.x.label, text: p.x.format(cell.x) },
            { label: y.label, text: y.format(cell.y) },
            {
              label: series.label,
              text: cell.value === null ? words.noValue : series.format(cell.value),
            },
          ),
          words,
        );
      },
      cell: {
        column: columns.get(cell.x) ?? 0,
        row: lines.get(cell.y) ?? 0,
        columns: grid.xs.length,
        axisWidth,
      },
    }))
    .sort((a, b) => a.cell.row - b.cell.row || a.cell.column - b.cell.column);
}

function waterfallUnits(p: Drawing, words: TraceWords): TraceUnit[] {
  const series = p.series[0];
  if (series === undefined) return [];
  const placed = placedRows(p);
  const bars = waterfallBars({
    rows: p.rows,
    x: p.x,
    series,
    totalFlag: p.extra["totalFlag"],
    cumulative: p.extra["cumulative"],
    formatNumber: p.formatNumber,
  }).filter((_, i) => placed(i));
  if (bars.every((bar) => bar.valueText === undefined)) return [];
  return bars.map((bar) => {
    const [name = "", ...rest] = bar.tip;
    const missing = bar.valueText === undefined ? [`${series.label}: ${words.noValue}`] : [];
    return { key: bar.name, text: joined([name, ...missing, ...rest], words) };
  });
}

/** The units of the chart, in the order the keys go through them; none: there is nothing to trace. */
export function traceUnits(p: Drawing, words: TraceWords): TraceUnit[] {
  switch (p.chartType) {
    case "pie":
    case "donut":
      return (p.slices ?? [])
        .filter((slice) => !slice.hidden)
        .map((slice) => ({
          key: slice.label,
          text: joined(pieTooltipLines(slice), words),
        }));
    case "scatter":
      return scatterUnits(p, words);
    case "heatmap":
      return heatmapUnits(p, words);
    case "waterfall":
      return waterfallUnits(p, words);
    case "funnel": {
      const series = p.series[0];
      if (series === undefined) return [];
      return funnelStages({
        rows: p.rows,
        x: p.x,
        series,
        conversion: p.extra["conversion"],
      }).map((stage) => ({ key: stage.name, text: joined(stage.tip, words) }));
    }
    default:
      return categoryUnits(p, words);
  }
}

/** Where the trace stands after the units changed: on the same unit, or, when it is gone, within the new range. */
export function keptPosition(
  before: readonly TraceUnit[],
  index: number,
  after: readonly TraceUnit[],
): number {
  const key = before[index]?.key;
  // which of the units with this key it was
  let nth = before.slice(0, index).filter((unit) => unit.key === key).length;
  const found = after.findIndex((unit) => unit.key === key && nth-- === 0);
  return found >= 0 ? found : Math.max(0, Math.min(index, after.length - 1));
}

/** How far PageUp / PageDown go: about a tenth of the units, at least one. */
export const pageStep = (count: number): number => Math.max(1, Math.round(count / 10));
