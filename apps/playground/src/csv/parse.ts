// CSV bytes → rows of text (m5.md 3.7): UTF-8 first, then Shift_JIS; RFC 4180 with CRLF or LF records.

export const MAX_BYTES = 5 * 1024 * 1024;
/** Data rows; the header row is not counted. */
export const MAX_ROWS = 50_000;
export const MAX_COLUMNS = 500;
/** Data rows times columns: every cell is written into the document, a missing one as null. */
export const MAX_CELLS = 500_000;

export interface Decoded {
  text: string;
  encoding: "UTF-8" | "Shift_JIS";
}

/** A leading UTF-8 BOM is dropped by the decoder. */
export function decodeCsv(bytes: Uint8Array): Decoded {
  try {
    return { text: new TextDecoder("utf-8", { fatal: true }).decode(bytes), encoding: "UTF-8" };
  } catch {
    return { text: new TextDecoder("shift_jis").decode(bytes), encoding: "Shift_JIS" };
  }
}

export type CsvError =
  /** `line`: 1-based line of the text on which the unclosed quote opens */
  | { code: "unclosed_quote"; line: number }
  | { code: "too_many_rows" | "too_many_columns" | "too_many_cells" };

export type CsvResult = { ok: true; rows: string[][] } | { ok: false; error: CsvError };

/**
 * A quote opens a quoted value only at the start of a value; elsewhere it is ordinary text. Blank lines (no characters
 * at all, so not `""`) are skipped before the header, and after it when the header has two or more columns.
 */
export function parseCsv(text: string): CsvResult {
  const rows: string[][] = [];
  let row: string[] = [];
  let value = "";
  let line = 1;
  /** Line of the opening quote while inside a quoted value, otherwise 0. */
  let quotedSince = 0;
  let atStart = true;

  const endValue = () => {
    row.push(value);
    value = "";
    atStart = true;
    return row.length <= MAX_COLUMNS;
  };
  const endRow = () => {
    rows.push(row);
    row = [];
    // The first row is the header.
    return rows.length <= MAX_ROWS + 1;
  };

  for (let i = 0; i < text.length; i++) {
    const c = text[i] as string;
    if (c === "\n") line++;
    if (quotedSince > 0) {
      if (c !== '"') value += c;
      else if (text[i + 1] === '"') {
        value += '"';
        i++;
      } else quotedSince = 0;
    } else if (c === '"' && atStart) {
      quotedSince = line;
      atStart = false;
    } else if (c === ",") {
      if (!endValue()) return { ok: false, error: { code: "too_many_columns" } };
    } else if (c === "\n" || (c === "\r" && text[i + 1] === "\n")) {
      if (c === "\r") {
        line++;
        i++;
      }
      const blank = atStart && row.length === 0;
      if (blank && rows[0]?.length !== 1) continue;
      if (!endValue()) return { ok: false, error: { code: "too_many_columns" } };
      if (!endRow()) return { ok: false, error: { code: "too_many_rows" } };
    } else {
      value += c;
      atStart = false;
    }
  }

  if (quotedSince > 0) return { ok: false, error: { code: "unclosed_quote", line: quotedSince } };
  // The last record needs no line break.
  if (!atStart || row.length > 0) {
    if (!endValue()) return { ok: false, error: { code: "too_many_columns" } };
    if (!endRow()) return { ok: false, error: { code: "too_many_rows" } };
  }
  // A row longer than the header adds columns, so the width is that of the widest record.
  const width = rows.reduce((max, r) => Math.max(max, r.length), 0);
  if ((rows.length - 1) * width > MAX_CELLS)
    return { ok: false, error: { code: "too_many_cells" } };
  return { ok: true, rows };
}
