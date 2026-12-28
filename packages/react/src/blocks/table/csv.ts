// CSV export of a table (ADR 0002 D-6). Pure: no DOM, no React.
import { isCellValueValid } from "@8sk-tty/distill-schema";
import type { Column, Row } from "../../types.ts";

const BOM = "\uFEFF";
// A spreadsheet may run a text that starts like this as a formula. Besides the ASCII ones: the
// full-width ＝ ＋ － ＠, the small ﹦ ﹢ ﹣ ﹫ and the minus sign −, because Japanese spreadsheet input
// can treat them as formulas. Blanks and invisible characters before the sign may be skipped.
const SIGNS = "=+\\-@\\uFF1D\\uFF0B\\uFF0D\\uFF20\\uFE66\\uFE62\\uFE63\\uFE6B\\u2212";
const SKIPPED = "\\s\\p{Cc}\\u200B-\\u200D\\u2060";
export const FORMULA_START = new RegExp(`^(?:[\\t\\r\\n]|[${SKIPPED}]*[${SIGNS}])`, "u");
// A reader that splits on `;`, tab or line breaks only does not see the quote of a later field, so
// there a new cell can start inside the value. The same is skipped before a sign, and `""=1` reads as `=1`.
// The first group is a delimiter and the blanks after it (more delimiters among them), the second a
// formula sign if one follows. Each run is matched once, so a long one takes linear time.
export const INNER_RUN = new RegExp(`([;\\t\\r\\n][${SKIPPED}"]*)([${SIGNS}])?`, "gu");
const DELIMITERS = [";", "\t", "\r", "\n"];
// `;` and tab too: some spreadsheet locales and imports split on them, and `a;=1+1` would give a cell
// that starts with `=`.
const NEEDS_QUOTES = /[",;\t\r\n]/;
// Also the bidi controls and line separators the schema keeps out of header text: with them a name
// can read as another file type. Not all format characters: emoji and Persian text need ZWJ / ZWNJ.
const NOT_IN_FILE_NAMES = /[\p{Cc}\u061C\u200E\u200F\u2028-\u202E\u2066-\u2069<>:"/\\|?*]/gu;
const FILE_NAME_MAX_CODE_POINTS = 100;
// Whitespace and dots at either end. The lookbehind lets the end match start only where such a run
// starts; without it a long run of spaces inside a title takes quadratic time.
const LEADING_BLANKS = /^[\s.]+/;
const TRAILING_BLANKS = /(?<![\s.])[\s.]+$/;
// A name of only these shows nothing: zero-width spaces and joiners, soft hyphens and the like, and
// the Braille blank U+2800. Deliberately not every character that can look empty.
const NOTHING_VISIBLE = /^[\p{Default_Ignorable_Code_Point}\s.\u2800]*$/u;

export interface CsvFile {
  filename: string;
  text: string;
}

/**
 * `run` with a `'` after its last delimiter. One is enough: a cell that starts earlier in the run
 * still meets it before the sign. It never splits a CRLF.
 */
function guarded(run: string): string {
  const at = Math.max(...DELIMITERS.map((delimiter) => run.lastIndexOf(delimiter))) + 1;
  return `${run.slice(0, at)}'${run.slice(at)}`;
}

/**
 * One field: strings (never numbers) get the formula guard, then RFC 4180 quoting. The first field of
 * a line is no exception: a quote that such a reader left open in the line before ends at its quote.
 */
function field(value: string | number | boolean): string {
  let text = String(value);
  if (typeof value === "string") {
    text = text.replace(INNER_RUN, (all, run: string, sign: string | undefined) =>
      sign === undefined ? all : guarded(run) + sign,
    );
    if (FORMULA_START.test(value)) text = `'${text}`;
  }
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

/** What a title or an id gives to the file name; empty when nothing usable is left. */
function fileNamePart(text: string): string {
  const trimmed = text
    .replace(NOT_IN_FILE_NAMES, "")
    .replace(LEADING_BLANKS, "")
    .replace(TRAILING_BLANKS, "");
  // `Array.from` splits by code point, so a surrogate pair is never cut in half.
  const cut = Array.from(trimmed).slice(0, FILE_NAME_MAX_CODE_POINTS).join("");
  // The cut can leave a space or a dot at the end.
  const part = cut.replace(TRAILING_BLANKS, "");
  // Tested, not removed: a name with visible text keeps its joiners.
  return NOTHING_VISIBLE.test(part) ? "" : part;
}

export function csvFileName(title: string | undefined, id: string): string {
  return `${fileNamePart(title ?? "") || fileNamePart(id) || "table"}.csv`;
}
