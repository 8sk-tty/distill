// Pure rules of pie / donut (m3.md 3.10): which rows become slices, their texts, and which are switched off.
// No React and no Recharts, so every rule is tested with `bun test`.
import type { Column, Format, Row } from "@8sk-tty/distill-schema";
import type { Formatters } from "../../types.ts";
import type { BlockDiagnosticInput } from "../diagnostic-path.ts";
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
  /** `rows[rowIndex]` is the row of this slice (rows that cannot be slices are skipped). */
  rowIndex: number;
  /**
   * Which colour (0-based, over the colour count) the slice takes: see `pieColorIndices`. Legend and plot both use it.
   * It follows `index`, except that the last drawn slice may move when slices are hidden (the closing seam).
   */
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
  /** How many colours (grayscale: gray x pattern looks) the slices cycle over; the default preset's 8 without it. */
  colorCount?: number;
}

/**
 * The colour index of each of `count` slices over `colors` colours: 0, 1, 2 ... cycling by position among ALL slices
 * (so a colour does not move when another slice is toggled). A pie closes on itself: when the first and the last slice
 * that are DRAWN (`shown`, every slice without it) would have the same colour, they touch at the start angle and read
 * as one wedge, so the last drawn one takes the lowest colour that is neither the first's nor its drawn predecessor's.
 * That check runs over the drawn slices, so hiding slices cannot bring the two ends together. With fewer than 3 colours
 * there is no such colour and the plain cycle stays. Other neighbours that hiding brings together are not corrected.
 */
export function pieColorIndices(
  count: number,
  colors: number,
  shown?: readonly boolean[],
): number[] {
  const n = Math.max(1, Math.floor(colors));
  const indices = Array.from({ length: Math.max(0, count) }, (_, i) => i % n);
  const drawn = indices.flatMap((_, i) => (shown?.[i] === false ? [] : [i]));
  const first = drawn[0];
  const last = drawn.at(-1);
  if (n >= 3 && first !== undefined && last !== undefined && first !== last) {
    if (indices[last] === indices[first]) {
      const previous = indices[drawn.at(-2) ?? first];
      let replacement = 0;
      while (replacement === indices[first] || replacement === previous) replacement += 1;
      indices[last] = replacement;
    }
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
  /** The key of EVERY row (skipped ones too), in row order: the values `hiddenSeries[blockId]` may name. */
  rowKeys: string[];
} {
  const { columns, rows, x, field, percentField, hidden, format } = input;
  const xColumn = columns.find((c) => c.key === x);
  const valueFormat = input.valueFormat ?? columns.find((c) => c.key === field)?.format;
  const percentColumn =
    percentField === undefined ? undefined : columns.find((c) => c.key === percentField);
  const slices: PieSlice[] = [];
  const rowKeys: string[] = [];
  const usedKeys = new Set<string>();
  let skipped = 0;
  for (const [rowIndex, row] of rows.entries()) {
    const category = row[x];
    const text = category === null || category === undefined ? "" : String(category);
    let key = text;
    while (usedKeys.has(key)) key = `${key}#${rowIndex}`;
    usedKeys.add(key);
    rowKeys.push(key);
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
      rowIndex,
      colorIndex: 0, // set once the slices and which are drawn are known (below)
      hidden: hidden.includes(key),
    });
  }
  const colorIndices = pieColorIndices(
    slices.length,
    input.colorCount ?? DEFAULT_SERIES_COLOR_COUNT,
    slices.map((slice) => !slice.hidden),
  );
  for (const slice of slices) slice.colorIndex = colorIndices[slice.index] ?? 0;
  return { slices, skipped, rowKeys };
}

/**
 * The `chart_value_skipped` warning for a pie / donut whose rows were left out (null, 0, negative, not a number;
 * m3.md 3.10), or undefined when every row is drawn. It is the input of `useBlockDiagnostic`, which puts the
 * block's node path in front of `field` (the parser's shape, `["root", "children", 0, "props", ...]`; a block does
 * not know its own document path), so two charts do not collapse into one in the renderer's dedupe by code + path.
 */
export function pieSkippedDiagnostic(
  blockId: string,
  skipped: number,
): BlockDiagnosticInput | undefined {
  if (skipped <= 0) return undefined;
  return {
    code: "chart_value_skipped",
    field: ["props", "series", 0, "field"],
    message: `Chart "${blockId}": ${skipped} row${skipped === 1 ? "" : "s"} left out of the pie (a value that is null, 0, negative or not a number cannot be a slice).`,
  };
}

/**
 * `series_state_invalid` for a pie / donut: one per value of `state.hiddenSeries[blockId]` that is no row's key.
 * `renderer/state.ts` cannot tell (the keys come from the rows), so the chart reports it once its rows are known; a
 * name that only matches a row left out of the pie (value <= 0) is a key and is not reported. Each value gets its own
 * `field` (`["props", "x", value]`) because the reporter drops repeats by code + path; the value is the message's, and
 * no `["state", ...]` path is built (a block does not know where the state sits in the host's document).
 * Nothing is reported without keys (no rows known).
 */
export function pieStateDiagnostics(
  blockId: string,
  hidden: readonly string[],
  rowKeys: readonly string[],
): BlockDiagnosticInput[] {
  if (rowKeys.length === 0) return [];
  const known = new Set(rowKeys);
  const seen = new Set<string>();
  const out: BlockDiagnosticInput[] = [];
  for (const value of hidden) {
    if (known.has(value) || seen.has(value)) continue;
    seen.add(value);
    out.push({
      code: "series_state_invalid",
      field: ["props", "x", value],
      message: `Chart "${blockId}": state.hiddenSeries["${blockId}"] names "${value}", which is no row of the pie; it is ignored.`,
    });
  }
  return out;
}

/** The lines of a pie / donut tooltip: the category, the value, and the percent when there is one. */
export function pieTooltipLines(
  slice: Pick<PieSlice, "label" | "valueText"> & { percentText?: string | undefined },
): string[] {
  return slice.percentText === undefined
    ? [slice.label, slice.valueText]
    : [slice.label, slice.valueText, slice.percentText];
}
