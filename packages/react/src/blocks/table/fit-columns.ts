// Column widths of a table that cannot be scrolled: print and slides (design v1/m8.md 3.10). Such a table splits
// its width equally; where that would cut a number or a date with "…", the number, date and datetime columns get
// the width their longest printed value needs, and the text columns share the rest, each first up to what its
// values need (never more than its equal width). A value wins over a label: where not everything fits, headers
// wrap (A4) or are cut (slides), then text values are cut down to a minimum (slides), and last the total label
// and group names in the first column of numbers or dates are cut. Widths are estimated from the formatted
// values, without layout, so the server and the client agree.
import { extentOf } from "../../extent.ts";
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
  wrappedHeaderWidthPx,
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

/** A column whose values are never cut if it can be helped. The others hold text. */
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

/** The longest of each column's printed values, px by `measure` (0 for a sparkline column). */
function longestPx(
  columns: readonly Column[],
  rows: readonly (Row | undefined)[],
  strong: readonly Readonly<Record<string, unknown>>[],
  format: Formatters,
  measure: (text: string, column: Column) => number,
): number[] {
  return columns.map((column) => {
    if (sparklineOf(column)) return 0;
    let longest = 0;
    const read = (value: unknown, scale: number) => {
      longest = Math.max(
        longest,
        measure(format.cell(value as Row[string], column), column) * scale,
      );
    };
    for (const row of rows) if (row) read(row[column.key], 1);
    for (const row of strong) if (Object.hasOwn(row, column.key)) read(row[column.key], BOLD_SCALE);
    return longest;
  });
}

/**
 * The longest printed value of each column, px (0 for a sparkline column). `strong` are the rows drawn semibold
 * (subtotals, total).
 */
export function valueWidthsPx(
  columns: readonly Column[],
  rows: readonly (Row | undefined)[],
  strong: readonly Readonly<Record<string, unknown>>[],
  format: Formatters,
): number[] {
  return longestPx(columns, rows, strong, format, textWidthPx);
}

/** The width a date or datetime column needs when its values wrap: the longest part between two spaces. */
export function wrapWidthsPx(
  columns: readonly Column[],
  rows: readonly (Row | undefined)[],
  strong: readonly Readonly<Record<string, unknown>>[],
  format: Formatters,
): number[] {
  // A no-break space does not wrap, so only the breaking ones split.
  return longestPx(columns, rows, strong, format, (text, column) =>
    column.type === "date" || column.type === "datetime"
      ? extentOf(text.split(/[ \u2009]+/).map(textWidthPx)).max
      : 0,
  );
}

/**
 * The width of what the first column says besides its values, px: the total label, and the group names of the
 * headings with subtotals (a heading without them spans the row).
 */
export function leadWidthPx(texts: readonly string[]): number {
  return Math.max(0, extentOf(texts.map((text) => textWidthPx(text) * BOLD_SCALE)).max);
}

interface Layout {
  tight: boolean;
  /** A text column must hold its wish, not only the minimum (slides, where text does not wrap). */
  text: boolean;
  /** What a header must have: its one line, its wrapped lines, or only a few characters. */
  header: "line" | "wrapped" | "small";
  /** Dates and datetimes take more than one line. */
  wrapDates: boolean;
  /** The first column must hold its total label and group names. */
  lead: boolean;
}

const layoutOf = (
  tight: boolean,
  header: Layout["header"],
  { text = false, wrapDates = false, lead = true } = {},
): Layout => ({ tight, header, text, wrapDates, lead });

/** What is tried, in order; the first that fits is taken. */
const SLIDE_LAYOUTS = [
  layoutOf(false, "line", { text: true }),
  // Slide headers do not wrap: here they are cut.
  layoutOf(false, "small", { text: true }),
  layoutOf(false, "small"),
  layoutOf(false, "small", { lead: false }),
];
const A4_LAYOUTS = [
  layoutOf(false, "line"),
  layoutOf(false, "wrapped"),
  layoutOf(true, "wrapped"),
  layoutOf(false, "wrapped", { wrapDates: true }),
  layoutOf(true, "wrapped", { wrapDates: true }),
  layoutOf(true, "small", { wrapDates: true, lead: false }),
];

/** The widths to write, or undefined: the table keeps its equal widths (nothing is cut, or nothing would help). */
export function fitColumns({
  columns,
  valueWidths,
  wrapWidths,
  leadWidth = 0,
  availableWidth,
  a4,
}: {
  columns: readonly Column[];
  /** `valueWidthsPx` of these columns. */
  valueWidths: readonly number[];
  /** `wrapWidthsPx` of these columns (A4). */
  wrapWidths?: readonly number[] | undefined;
  /** `leadWidthPx` (slides; A4 wraps those texts). */
  leadWidth?: number | undefined;
  availableWidth: number;
  /** A4 paper, not a slide: headers and dates can wrap, and the table may tighten. */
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
  const fixed = (column: Column) => sparklineOf(column) !== undefined && !crowded;
  const attempt = ({ tight, header, text, wrapDates, lead }: Layout): ColumnFit | undefined => {
    const scale = tight ? TIGHT_SCALE : 1;
    const padding = tight ? TIGHT_PADDING_PX : CELL_PADDING_PX;
    const cellPx = (content: number) => content * scale + padding + SLACK_PX;
    // `wishes`: for a measured column the width that shows its header, label and values on one line; for a text
    // column the one that shows its values and label, up to its equal width (its header is not a value).
    const wishes: number[] = [];
    const widths = columns.map((column, i) => {
      if (fixed(column)) return SPARKLINE_CELL_PX;
      if (sparklineOf(column)) return MIN_DATA_COLUMN_PX;
      const first = i === 0 ? leadWidth : 0;
      if (!measured(column)) {
        const least = MIN_WRAP_TEXT_PX + padding;
        const wish = Math.max(least, Math.min(equal, cellPx(Math.max(valueWidths[i]!, first))));
        wishes[i] = wish;
        return text ? wish : least;
      }
      const label = labelOf(column);
      const line = textWidthPx(label) * BOLD_SCALE;
      wishes[i] = cellPx(Math.max(line, valueWidths[i]!, first));
      const value = wrapDates && column.type !== "number" ? wrapWidths?.[i] : undefined;
      const least = Math.max(value ?? valueWidths[i]!, lead ? first : 0);
      if (header === "line") return cellPx(Math.max(least, line));
      const small = cellPx(Math.max(least, MIN_DATA_COLUMN_PX - CELL_PADDING_PX));
      return header === "wrapped" ? Math.max(small, wrappedHeaderWidthPx(label)) : small;
    });
    let rest = availableWidth - widths.reduce((sum, width) => sum + width, 0);
    if (rest < 0) return undefined;
    // Text gets its wish before headers do; of each, the columns that miss the least come first, so a short
    // header stays whole beside a long one.
    const short = widths
      .map((width, i) => ({ i, deficit: (wishes[i] ?? width) - width }))
      .filter(({ deficit }) => deficit > 0)
      .sort(
        (a, b) =>
          Number(measured(columns[a.i]!)) - Number(measured(columns[b.i]!)) ||
          a.deficit - b.deficit,
      );
    for (const { i, deficit } of short) {
      const given = Math.min(deficit, rest);
      widths[i]! += given;
      rest -= given;
    }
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
      tight,
    };
  };
  for (const layout of a4 ? A4_LAYOUTS : SLIDE_LAYOUTS) {
    const fit = attempt(layout);
    if (fit) return fit;
  }
  return undefined;
}
