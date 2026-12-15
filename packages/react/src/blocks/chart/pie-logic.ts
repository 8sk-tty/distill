// Pure rules of pie / donut (m3.md 3.10): which rows become slices, their texts, and which are switched off.
// No React and no Recharts, so every rule is tested with `bun test`.
import type { Column, Format, Row } from "@8sk-tty/distill-schema";
import type { Formatters } from "../../types.ts";

export interface PieSlice {
  /** The category as a string: the value that `hiddenSeries[blockId]` holds for this slice. */
  key: string;
  /** The category formatted with the x column's format (legend, tooltip). */
  label: string;
  value: number;
  /** `value` formatted with the series format, else the column's. */
  valueText: string;
  /**
   * The percent exactly as the document gave it, formatted with the percent column's format. Only from
   * `percentField` (R1: the library never computes value / total). Absent without it or without a number.
   */
  percentText: string | undefined;
  /** Position among the drawn slices, hidden ones included: the colour index (stable while slices are toggled). */
  index: number;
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
}

/**
 * One slice per row whose value is a finite number above 0, in row order. Null, 0, negative and non-numeric
 * values are not drawn (counted in `skipped`). A hidden name that is no category is ignored. Never sorts or
 * slices, and never changes a value.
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
  let skipped = 0;
  for (const row of rows) {
    const value = row[field];
    if (typeof value !== "number" || !Number.isFinite(value) || value <= 0) {
      skipped += 1;
      continue;
    }
    const category = row[x];
    const raw = percentField === undefined ? undefined : row[percentField];
    const key = category === null || category === undefined ? "" : String(category);
    slices.push({
      key,
      label: xColumn !== undefined ? format.cell(category, xColumn) : key,
      value,
      valueText: format.number(value, valueFormat),
      percentText:
        typeof raw === "number" && Number.isFinite(raw)
          ? format.number(raw, percentColumn?.format)
          : undefined,
      index: slices.length,
      hidden: hidden.includes(key),
    });
  }
  return { slices, skipped };
}

/** The lines of a pie / donut tooltip: the category, the value, and the percent when there is one. */
export function pieTooltipLines(slice: PieSlice): string[] {
  return slice.percentText === undefined
    ? [slice.label, slice.valueText]
    : [slice.label, slice.valueText, slice.percentText];
}
