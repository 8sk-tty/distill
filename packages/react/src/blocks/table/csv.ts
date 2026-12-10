// CSV export of a table (ADR 0002 D-6). Pure: no DOM, no React.
import { isCellValueValid } from "@8sk-tty/distill-schema";
import type { Column, Row } from "../../types.ts";

const BOM = "\uFEFF";
// A spreadsheet may run a text that starts like this as a formula.
const FORMULA_START = /^[=+\-@\t\r\n]/;
const NEEDS_QUOTES = /[",\r\n]/;
// Also the bidi controls and line separators the schema keeps out of header text: with them a name
// can read as another file type. Not all format characters: emoji and Persian text need ZWJ / ZWNJ.
const NOT_IN_FILE_NAMES = /[\p{Cc}\u061C\u200E\u200F\u2028-\u202E\u2066-\u2069<>:"/\\|?*]/gu;
const FILE_NAME_MAX_CODE_POINTS = 100;

/** One field: strings (never numbers) get the formula guard, then RFC 4180 quoting. */
function field(value: string | number | boolean): string {
  const text = typeof value === "string" && FORMULA_START.test(value) ? `'${value}` : String(value);
  return NEEDS_QUOTES.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
}

/** The raw value, or empty where the table shows the cell as missing. */
function cell(value: unknown, column: Column): string {
  if (typeof value !== "string" && typeof value !== "number" && typeof value !== "boolean") {
    return "";
  }
  // The rule behind `format.cell`: the schema judges. Compared with `false` because it gives no
  // answer for a column type of a later schema, whose primitive values the table shows as text.
  if (isCellValueValid(column.type, value) === false) return "";
  return field(value);
}

/** The whole file: BOM, the column labels, one line per row in the given order, CRLF line ends. */
export function toCsv(columns: readonly Column[], rows: readonly Row[]): string {
  const records = [
    columns.map((column) => field(column.label ?? column.key)),
    ...rows.map((row) => columns.map((column) => cell(row[column.key], column))),
  ];
  return BOM + records.map((record) => `${record.join(",")}\r\n`).join("");
}

function fileNamePart(text: string): string {
  // `Array.from` splits by code point, so a surrogate pair is never cut in half.
  return Array.from(text.replace(NOT_IN_FILE_NAMES, ""))
    .slice(0, FILE_NAME_MAX_CODE_POINTS)
    .join("");
}

export function csvFileName(title: string | undefined, id: string): string {
  return `${fileNamePart(title ?? "") || fileNamePart(id) || "table"}.csv`;
}
