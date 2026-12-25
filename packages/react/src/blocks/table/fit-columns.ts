// Column widths of a table that cannot be scrolled: print and slides (design v1/m8.md 3.10). Such a table splits
// its width equally; where that would cut a number or a date with "…", the number, date and datetime columns get
// the width their longest printed value and their header need, and the text columns share the rest. Widths are
// estimated from the formatted values, without layout, so the server and the client agree.
import type { Column, Formatters, Row } from "../../types.ts";
import {
  CELL_PADDING_PX,
  labelOf,
  MIN_DATA_COLUMN_PX,
  MIN_WRAP_TEXT_PX,
  SPARKLINE_CELL_PX,
  sparklineColumnsCrowded,
  textColumnsCanWrap,
  textColumnWidth,
} from "./parts.tsx";
import { sparklineOf } from "./sparkline/column.ts";

/** Both sides of a tight cell (`ds:px-1`). */
const TIGHT_PADDING_PX = 8;
/** The font of a tight table against the usual one (`ds:text-xs` against `ds:text-sm`). */
const TIGHT_SCALE = 12 / 14;
/** Room for a font a little wider than the estimate. */
const SLACK_PX = 2;
/** Headers, totals and subtotals are semibold. */
const BOLD_SCALE = 1.08;

export interface ColumnFit {
  /** One width per column: a percentage, or px for a sparkline column. */
  cols: (number | string)[];
  /** The same widths, px. */
  widths: number[];
  /** Cells give up padding and the table uses 12 px text (A4 only). */
  tight: boolean;
}

/** The width of a text in a 14 px cell, px: an estimate on the generous side, with tabular digits. */
export function textWidthPx(text: string): number {
  let width = 0;
  for (const char of text) {
    if (".,:;'| \u00a0\u202f".includes(char)) width += 4.5;
    else if ("abcdefghijklnopqrstuvxyz".includes(char)) width += 8;
    else if ("%+\u2212MWmw@".includes(char)) width += 13;
    else width += char.codePointAt(0)! < 0x100 ? 9 : 14;
  }
  return width;
}

const measured = (column: Column) =>
  !sparklineOf(column) &&
  (column.type === "number" || column.type === "date" || column.type === "datetime");

/** The rows drawn semibold: the written subtotals of the headings and the total row. */
export function strongRows(
  entries: readonly object[],
  total: { values: Readonly<Record<string, unknown>> } | undefined,
): Readonly<Record<string, unknown>>[] {
  const rows = entries.flatMap((entry) => {
    const { subtotal } = entry as { subtotal?: { values: Readonly<Record<string, unknown>> } };
    return subtotal ? [subtotal.values] : [];
  });
  return total ? [...rows, total.values] : rows;
}

/**
 * The longest printed value of each number and date column, px (0 for other columns). `strong` are the rows drawn
 * semibold (subtotals, total).
 */
export function valueWidthsPx(
  columns: readonly Column[],
  rows: readonly (Row | undefined)[],
  strong: readonly Readonly<Record<string, unknown>>[],
  format: Formatters,
): number[] {
  return columns.map((column) => {
    if (!measured(column)) return 0;
    let longest = 0;
    const read = (value: unknown, scale: number) => {
      longest = Math.max(longest, textWidthPx(format.cell(value as Row[string], column)) * scale);
    };
    for (const row of rows) if (row) read(row[column.key], 1);
    for (const row of strong) if (Object.hasOwn(row, column.key)) read(row[column.key], BOLD_SCALE);
    return longest;
  });
}

/** The widths to write, or undefined: the table keeps its equal widths (nothing is cut, or nothing would help). */
export function fitColumns({
  columns,
  valueWidths,
  availableWidth,
  a4,
}: {
  columns: readonly Column[];
  /** `valueWidthsPx` of these columns. */
  valueWidths: readonly number[];
  availableWidth: number;
  /** A4 paper, not a slide: dates wrap where there is room, and the table may tighten. */
  a4: boolean;
}): ColumnFit | undefined {
  const equal = textColumnWidth(columns, availableWidth);
  const dateWraps = a4 && textColumnsCanWrap(columns, availableWidth);
  const cut = columns.some(
    (column, i) =>
      measured(column) &&
      !(dateWraps && column.type !== "number") &&
      valueWidths[i]! + CELL_PADDING_PX > equal,
  );
  if (!cut) return undefined;
  const crowded = sparklineColumnsCrowded(columns, availableWidth);
  const layout = (scale: number, padding: number): ColumnFit | undefined => {
    const fixed = (column: Column) => sparklineOf(column) !== undefined && !crowded;
    const widths = columns.map((column, i) => {
      if (fixed(column)) return SPARKLINE_CELL_PX;
      if (sparklineOf(column)) return MIN_DATA_COLUMN_PX;
      if (!measured(column)) return MIN_WRAP_TEXT_PX + padding;
      const header = textWidthPx(labelOf(column)) * BOLD_SCALE;
      return Math.max(valueWidths[i]!, header) * scale + padding + SLACK_PX;
    });
    const rest = availableWidth - widths.reduce((sum, width) => sum + width, 0);
    if (rest < 0) return undefined;
    // What is left goes to the text columns; a table of numbers and dates only shares it among those.
    let takers = columns.map((column) => !fixed(column) && !measured(column));
    if (!takers.includes(true)) takers = columns.map((column) => !fixed(column));
    const each = rest / takers.filter(Boolean).length;
    const shared = widths.map((width, i) => (takers[i] ? width + each : width));
    return {
      widths: shared,
      cols: shared.map((width, i) =>
        fixed(columns[i]!) ? width : `${(width / availableWidth) * 100}%`,
      ),
      tight: padding === TIGHT_PADDING_PX,
    };
  };
  return layout(1, CELL_PADDING_PX) ?? (a4 ? layout(TIGHT_SCALE, TIGHT_PADDING_PX) : undefined);
}
