// What the scatter, funnel and waterfall plots draw and write (docs/design/v1/m4.md 3.9): pure functions from the
// rows and the fields the Renderer resolved, so that positions and texts can be tested without a chart library.
// Every text is a cell through its format, or a waterfall increment (R1). The keys of what goes to Recharts are ours,
// never a document column name (a data row key `fill` would override the paint).
import type { Cell, Format, Row } from "@8sk-tty/distill-schema";
import type { BlockDiagnosticInput } from "../../diagnostic-path.ts";
import type { ResolvedField } from "../adapter.ts";
import { bubbleRadius, waterfallSteps, type WaterfallStep } from "../derived.ts";
import { textWidth } from "./heatmap-logic.ts";

export type Rows = readonly Readonly<Row>[];
type FormatNumber = (value: number | null, spec?: Format) => string;

const numberOf = (v: Cell | undefined): number | null =>
  typeof v === "number" && Number.isFinite(v) ? v : null;

/** The text of a cell, or nothing for an empty one. */
const textOf = (row: Readonly<Row>, field: ResolvedField | undefined): string | undefined => {
  const v = field === undefined ? undefined : row[field.key];
  return v === null || v === undefined ? undefined : field?.format(v);
};

const line = (field: ResolvedField, text: string | undefined): string[] =>
  text === undefined ? [] : [`${field.label}: ${text}`];

export interface WaterfallBar {
  name: string;
  /** The invisible bar under the drawn one, and the drawn bar's length (0: none). */
  base: number;
  delta: number;
  kind: WaterfallStep["kind"] | undefined;
  /** The increment, or a total's own value. */
  valueText: string | undefined;
  cumulativeText: string | undefined;
  tip: string[];
}

export function waterfallBars(input: {
  rows: Rows;
  x: ResolvedField;
  series: ResolvedField;
  totalFlag?: ResolvedField | undefined;
  cumulative?: ResolvedField | undefined;
  formatNumber: FormatNumber;
}): WaterfallBar[] {
  const { rows, x, series, totalFlag, cumulative } = input;
  const values = rows.map((row) => numberOf(row[series.key]));
  const steps = waterfallSteps(
    values,
    rows.map((row) => totalFlag !== undefined && row[totalFlag.key] === true),
  );
  return rows.map((row, i) => {
    const step = steps[i];
    const value = values[i] ?? null;
    const name = textOf(row, x) ?? "";
    const valueText =
      step === undefined || value === null
        ? undefined
        : step.kind === "total"
          ? series.format(value)
          : input.formatNumber(value, { ...series.formatSpec, signDisplay: "exceptZero" });
    const cumulativeText = textOf(row, cumulative);
    return {
      name,
      base: step === undefined ? 0 : Math.min(step.start, step.end),
      delta: step === undefined ? 0 : Math.abs(step.end - step.start),
      kind: step?.kind,
      valueText,
      cumulativeText,
      tip: [
        name,
        ...line(series, valueText),
        ...(cumulative === undefined ? [] : line(cumulative, cumulativeText)),
      ],
    };
  });
}

/** The size of the numbers written above a waterfall bar. */
export const WATERFALL_FONT_SIZE = 11;
/** How far an annotation is lifted to clear the increment alone, and the cumulative value above it. */
const LIFT_VALUE = 20;
const LIFT_CUMULATIVE = 34;

/**
 * What is written above one bar. `at`: the value the labels stand on, the bar's top, or the axis max when the max cuts
 * the bar (print has no tooltip, so the numbers stay); undefined, with no labels, when no part of the bar is inside the
 * bounds. A label wider than the bar's category slot is not written. `lift`: px an annotation on this bar goes up.
 */
export function waterfallPlacement(
  bar: Pick<WaterfallBar, "base" | "delta" | "valueText" | "cumulativeText">,
  bounds: { min?: number | undefined; max?: number | undefined },
  slot: number,
): {
  at: number | undefined;
  value: string | undefined;
  cumulative: string | undefined;
  lift: number;
} {
  const top = bar.base + bar.delta;
  const { min = -Infinity, max = Infinity } = bounds;
  if (bar.base > max || top < min)
    return { at: undefined, value: undefined, cumulative: undefined, lift: 0 };
  const fitting = (text: string | undefined) =>
    text !== undefined && textWidth(text, WATERFALL_FONT_SIZE) <= slot ? text : undefined;
  const value = fitting(bar.valueText);
  const cumulative = fitting(bar.cumulativeText);
  const lift = cumulative !== undefined ? LIFT_CUMULATIVE : value !== undefined ? LIFT_VALUE : 0;
  return { at: Math.min(top, max), value, cumulative, lift };
}

/**
 * `waterfallPlacement` of every row that has a bar. A row without a value has none: nothing is written for it, its
 * cumulative value included, and it lifts no annotation.
 */
export function waterfallPlacements(
  bars: readonly Pick<WaterfallBar, "kind" | "base" | "delta" | "valueText" | "cumulativeText">[],
  bounds: { min?: number | undefined; max?: number | undefined },
  slot: number,
) {
  return bars.map((bar) =>
    bar.kind === undefined ? undefined : waterfallPlacement(bar, bounds, slot),
  );
}

export interface FunnelStage {
  /** The stage's place in the rows. */
  rowIndex: number;
  name: string;
  value: number;
  valueText: string;
  /** The conversion into this stage from the one above. */
  conversionText: string | undefined;
  tip: string[];
}

export function funnelStages(input: {
  rows: Rows;
  x: ResolvedField;
  series: ResolvedField;
  conversion?: ResolvedField | undefined;
}): FunnelStage[] {
  const { rows, x, series, conversion } = input;
  return rows.flatMap((row, rowIndex) => {
    const value = numberOf(row[series.key]);
    if (value === null || value < 0) return [];
    const name = textOf(row, x) ?? "";
    const valueText = series.format(value);
    const conversionText = textOf(row, conversion);
    return [
      {
        rowIndex,
        name,
        value,
        valueText,
        conversionText,
        tip: [
          name,
          ...line(series, valueText),
          ...(conversion === undefined ? [] : line(conversion, conversionText)),
        ],
      },
    ];
  });
}

/** `chart_value_skipped` for the rows that are no stage (null, negative, not a number); zero is a stage. */
export function funnelSkippedDiagnostic(
  blockId: string,
  rows: Rows,
  key: string,
): BlockDiagnosticInput | undefined {
  const skipped = rows.filter((row) => {
    const value = numberOf(row[key]);
    return value === null || value < 0;
  }).length;
  if (skipped === 0) return undefined;
  return {
    code: "chart_value_skipped",
    field: ["props", "series", 0, "field"],
    message: `Chart "${blockId}": ${skipped} row${skipped === 1 ? "" : "s"} left out of the funnel (a value that is null, negative or not a number cannot be a stage).`,
  };
}

export interface ScatterPoint {
  /** The point's place in the rows. */
  rowIndex: number;
  x: number;
  y: number;
  /** px², for a bubble chart. */
  area: number | undefined;
  tip: string[];
}

export function scatterSeries(input: {
  rows: Rows;
  x: ResolvedField;
  series: readonly { field: ResolvedField; hidden: boolean }[];
  size?: ResolvedField | undefined;
  pointLabel?: ResolvedField | undefined;
}): { index: number; points: ScatterPoint[] }[] {
  const { rows, x, size, pointLabel } = input;
  // Over every loaded row, so that switching a series off does not resize the others' bubbles.
  const sizes =
    size === undefined ? [] : rows.flatMap((row) => numberOf(row[size.key]) ?? ([] as number[]));
  const min = sizes.reduce((a, b) => Math.min(a, b), Infinity);
  const max = sizes.reduce((a, b) => Math.max(a, b), -Infinity);
  return input.series.flatMap(({ field, hidden }, index) => {
    if (hidden) return [];
    const points = rows.flatMap((row, rowIndex): ScatterPoint[] => {
      const px = numberOf(row[x.key]);
      const py = numberOf(row[field.key]);
      if (px === null || py === null) return [];
      // A row without a size is still a point: the smallest bubble.
      const radius =
        size === undefined ? undefined : (bubbleRadius(numberOf(row[size.key]), min, max) ?? 4);
      const label = textOf(row, pointLabel);
      return [
        {
          rowIndex,
          x: px,
          y: py,
          area: radius === undefined ? undefined : Math.PI * radius * radius,
          tip: [
            ...(label === undefined ? [] : [label]),
            ...line(x, textOf(row, x)),
            ...line(field, textOf(row, field)),
            ...(size === undefined ? [] : line(size, textOf(row, size))),
          ],
        },
      ];
    });
    return [{ index, points }];
  });
}
