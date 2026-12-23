// Header and text rows → column keys, guessed column types and an inline dataset (m5.md 3.7).
import {
  isCellValueValid,
  type Cell,
  type ColumnType,
  type InlineDataset,
} from "@8sk-tty/distill-schema";

export const COLUMN_TYPES: readonly ColumnType[] = [
  "string",
  "number",
  "boolean",
  "date",
  "datetime",
];

export interface Table {
  keys: string[];
  /** Guessed type of each column */
  types: ColumnType[];
  /** Data rows (without the header); a row may be shorter than `keys` */
  rows: string[][];
}

/** The JSON number grammar: no grouping separators, leading zeros, "+" or surrounding spaces. */
const JSON_NUMBER = /^-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?$/;

const PLAIN_INTEGER = /^-?\d+$/;

/** The cell a non-empty text stands for in a column of `type`, or null when it does not fit. */
function convert(type: ColumnType, text: string): Cell {
  switch (type) {
    case "string":
      return text;
    case "number": {
      const n = Number(text);
      // Plain integer text beyond the safe range would be rounded, so that distinct IDs could become equal. A fraction
      // or an exponent says the value is a measurement, such as 6.02e23.
      const rounded = PLAIN_INTEGER.test(text) && !Number.isSafeInteger(n);
      return JSON_NUMBER.test(text) && Number.isFinite(n) && !rounded ? n : null;
    }
    case "boolean":
      return text === "true" ? true : text === "false" ? false : null;
    case "date":
    case "datetime":
      return isCellValueValid(type, text) ? text : null;
  }
}

/** The first type every non-empty value fits; a column without values is a string column. */
export function inferType(values: Iterable<string>): ColumnType {
  let candidates: ColumnType[] = ["number", "boolean", "date", "datetime"];
  let seen = false;
  for (const value of values) {
    if (value === "") continue;
    seen = true;
    candidates = candidates.filter((type) => convert(type, value) !== null);
    if (candidates.length === 0) break;
  }
  return (seen && candidates[0]) || "string";
}

/** Headers as column keys; an empty or repeated header becomes `column_<position>`. */
export function columnKeys(headers: readonly string[]): string[] {
  const used = new Set<string>();
  return headers.map((header, i) => {
    let key = header;
    if (key.trim() === "" || used.has(key)) {
      key = `column_${i + 1}`;
      // A header may already use that name.
      for (let n = 2; used.has(key) || headers.includes(key); n++) key = `column_${i + 1}_${n}`;
    }
    used.add(key);
    return key;
  });
}

/** The first row is the header. A row longer than the header adds columns, so no value is dropped. */
export function readTable(csv: readonly string[][]): Table {
  const [header = [], ...rows] = csv;
  const width = rows.reduce((max, row) => Math.max(max, row.length), header.length);
  const keys = columnKeys(Array.from({ length: width }, (_, i) => header[i] ?? ""));
  const types = keys.map((_, i) => inferType(rows.map((row) => row[i] ?? "")));
  return { keys, types, rows };
}

/** Empty values and values that do not fit the column's type are null. */
export function toDataset(table: Table, types: readonly ColumnType[]): InlineDataset {
  const columns = table.keys.map((key, i) => ({ key, type: types[i] ?? "string" }));
  return {
    type: "inline",
    columns,
    rows: table.rows.map((row) =>
      // fromEntries defines own properties, so a key like "__proto__" is a column, not the prototype setter.
      Object.fromEntries(
        columns.map(({ key, type }, i) => {
          const text = row[i] ?? "";
          return [key, text === "" ? null : convert(type, text)];
        }),
      ),
    ),
  };
}
