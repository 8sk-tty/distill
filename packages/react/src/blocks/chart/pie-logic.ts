// Pure rules of pie / donut (m3.md 3.10): which rows become slices, their texts, and which are switched off.
// No React and no Recharts, so every rule is tested with `bun test`.
import type { Column, Format, Row } from "@8sk-tty/distill-schema";
import type { Formatters } from "../../types.ts";
import { DEFAULT_SERIES_COLOR_COUNT } from "./logic.ts";

export interface PieSlice {
  /**
   * The value that `hiddenSeries[blockId]` holds for this slice: the category as a string, unique among the rows.
   * The first row of a category keeps the plain text (a null category is ""); a later row of the same text gets
   * "#<row index>" appended, so a duplicate category (or null and "") is toggled on its own.
   */
  key: string;
  /** The category formatted with the x column's format (legend, tooltip). */
  label: string;
  value: number;
  /** `value` formatted with the series format, else the column's. */
  valueText: string;
  /**
   * The percent exactly as the document gave it, formatted with the percent column's format. Only from
   * `percentField` (R1: the library never computes value / total). Absent without it or without a number. Shown in the
   * tooltip and in the legend entry (print has no tooltip).
   */
  percentText: string | undefined;
  /** Position among the slices that can be drawn, hidden ones included (stable while slices are toggled). */
  index: number;
  /** Which colour (0-based, over the colour count) the slice takes: see `pieColorIndices`. Legend and plot both use it. */
  colorIndex: number;
  hidden: boolean;
}

export interface BuildPieSlicesInput {
  columns: readonly Column[];
  rows: readonly Row[];
  x: string;
  field: string;
  percentField: string | undefined;
  hidden: readonly string[];
  format: Formatters;
  /** The series' own format; the column's is used without it. */
  valueFormat?: Format | undefined;
  /** How many colours the slices cycle over (the palette length); the default preset's 8 without it. */
  colorCount?: number;
}

/**
 * The colour index of each of `count` slices over `colors` colours: 0, 1, 2 ... cycling. A pie closes on itself,
 * so when the cycle has wrapped and the last slice would take the first slice's colour (the two touch at the
 * start angle and read as one wedge), the last one takes the lowest other colour that is not its predecessor's.
 * With fewer than 3 colours there is no such colour, and the plain cycle stays.
 */
export function pieColorIndices(count: number, colors: number): number[] {
  const n = Math.max(1, Math.floor(colors));
  const indices = Array.from({ length: Math.max(0, count) }, (_, i) => i % n);
  const last = indices.length - 1;
  if (count > n && n >= 3 && indices[last] === indices[0]) {
    const previous = indices[last - 1];
    let replacement = 1;
    while (replacement === previous) replacement += 1;
    indices[last] = replacement;
  }
  return indices;
}

/**
 * One slice per row whose value is a finite number above 0, in row order. Null, 0, negative and non-numeric
 * values are not drawn (counted in `skipped`). Keys are unique (see `PieSlice.key`) and are decided over all rows,
 * skipped ones included, so a row's key does not depend on which earlier rows are drawn. A hidden name that is
 * no key is ignored. Never sorts or slices, and never changes a value.
 */
export function buildPieSlices(input: BuildPieSlicesInput): {
  slices: PieSlice[];
  skipped: number;
} {
  const { columns, rows, x, field, percentField, hidden, format } = input;
  const xColumn = columns.find((c) => c.key === x);
  const valueFormat = input.valueFormat ?? columns.find((c) => c.key === field)?.format;
  const percentColumn =
    percentField === undefined ? undefined : columns.find((c) => c.key === percentField);
  const slices: PieSlice[] = [];
  const usedKeys = new Set<string>();
  let skipped = 0;
  for (const [rowIndex, row] of rows.entries()) {
    const category = row[x];
    const text = category === null || category === undefined ? "" : String(category);
    let key = text;
    while (usedKeys.has(key)) key = `${key}#${rowIndex}`;
    usedKeys.add(key);
    const value = row[field];
    if (typeof value !== "number" || !Number.isFinite(value) || value <= 0) {
      skipped += 1;
      continue;
    }
    const raw = percentField === undefined ? undefined : row[percentField];
    slices.push({
      key,
      label: xColumn !== undefined ? format.cell(category, xColumn) : text,
      value,
      valueText: format.number(value, valueFormat),
      percentText:
        typeof raw === "number" && Number.isFinite(raw)
          ? format.number(raw, percentColumn?.format)
          : undefined,
      index: slices.length,
      colorIndex: 0, // set once the slice count is known (below)
      hidden: hidden.includes(key),
    });
  }
  const colorIndices = pieColorIndices(
    slices.length,
    input.colorCount ?? DEFAULT_SERIES_COLOR_COUNT,
  );
  for (const slice of slices) slice.colorIndex = colorIndices[slice.index] ?? 0;
  return { slices, skipped };
}

/** The lines of a pie / donut tooltip: the category, the value, and the percent when there is one. */
export function pieTooltipLines(slice: PieSlice): string[] {
  return slice.percentText === undefined
    ? [slice.label, slice.valueText]
    : [slice.label, slice.valueText, slice.percentText];
}
