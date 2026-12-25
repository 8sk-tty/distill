import { z } from "zod";
import { extensible } from "./extensible.ts";
import { formatSchema } from "./format.ts";
import { limitedText } from "./header-text.ts";

export const columnTypeSchema = z.enum(["string", "number", "boolean", "date", "datetime"]);

export const columnSchema = extensible({
  key: z.string().min(1),
  label: z.string().optional(),
  type: columnTypeSchema,
  format: formatSchema.optional(),
  align: z.enum(["left", "center", "right"]).optional(),
  unit: z.string().optional(),
  /** `false` takes away the sort control of the column (default true). A written sort still applies. */
  sortable: z.boolean().optional(),
});

export const cellSchema = z.union([z.string(), z.number(), z.boolean(), z.null()]);
export const rowSchema = z.record(z.string(), cellSchema);

export const inlineDatasetSchema = extensible({
  type: z.literal("inline"),
  columns: z.array(columnSchema),
  rows: z.array(rowSchema),
});

export const refDatasetSchema = extensible({
  type: z.literal("ref"),
  sourceKey: z.string().min(1),
  columns: z.array(columnSchema),
  /**
   * How the rows are read: by page number (default), by a cursor the source returns (m3.md §3.19), or
   * all at once (`"none"`, m10-rc2.md §3.1).
   */
  paging: z.enum(["page", "cursor", "none"]).optional(),
});

/** An absolute `http:` or `https:` URL with a host, without spaces or control characters. */
const DATASET_URL_PATTERN =
  // oxlint-disable-next-line eslint/no-control-regex -- control characters are what this rejects
  /^https?:\/\/[^\s\u0000-\u001F\u007F-\u009F/?#][^\s\u0000-\u001F\u007F-\u009F]*$/;

/** Rows the host reads from a URL (m5.md §3.6). The library itself never fetches (ADR 0001). */
export const urlDatasetSchema = extensible({
  type: z.literal("url"),
  url: limitedText({
    min: 1,
    max: 2048,
    pattern: { regex: DATASET_URL_PATTERN, message: "Expected an absolute http or https URL" },
  }),
  /** How the response is read (default "json"). */
  format: z.enum(["json", "csv"]).optional(),
  columns: z.array(columnSchema),
});

export const datasetSchema = z.discriminatedUnion("type", [
  inlineDatasetSchema,
  refDatasetSchema,
  urlDatasetSchema,
]);

export const DATASET_TYPES = ["inline", "ref", "url"] as const;

export type ColumnType = z.output<typeof columnTypeSchema>;
export type Column = z.output<typeof columnSchema>;
export type Cell = z.output<typeof cellSchema>;
export type Row = z.output<typeof rowSchema>;
export type InlineDataset = z.output<typeof inlineDatasetSchema>;
export type RefDataset = z.output<typeof refDatasetSchema>;
export type UrlDataset = z.output<typeof urlDatasetSchema>;
export type Dataset = z.output<typeof datasetSchema>;

/**
 * Whether the renderer has every row of the dataset (now, or once they arrive): inline, url, and a ref
 * with `paging: "none"` (m10-rc2.md §3.1). The other ref datasets are read a page at a time.
 */
export function holdsAllRows(dataset: Dataset): boolean {
  return dataset.type !== "ref" || dataset.paging === "none";
}

const dateValue = z.iso.date();
const datetimeValue = z.iso.datetime({ offset: true });

/**
 * Whether a cell value matches its column type (ADR 0002 "行の扱い").
 * `null` is the missing value and is valid for every type. Renderers treat invalid cells as missing.
 */
export function isCellValueValid(type: ColumnType, value: unknown): boolean {
  if (value === null) return true;
  switch (type) {
    case "string":
      return typeof value === "string";
    case "number":
      return typeof value === "number" && Number.isFinite(value);
    case "boolean":
      return typeof value === "boolean";
    case "date":
      return dateValue.safeParse(value).success;
    case "datetime":
      return datetimeValue.safeParse(value).success;
  }
}

const distinct = new WeakMap<object, Map<string, readonly unknown[]>>();

/** The distinct valid values of a column, in the order they first appear, without missing cells. */
export function scanDistinct(
  rows: readonly Record<string, unknown>[],
  column: string,
  type: ColumnType,
): readonly unknown[] {
  const found = new Set<unknown>();
  for (const row of rows) {
    const cell = Object.hasOwn(row, column) ? row[column] : undefined;
    if (cell !== null && cell !== undefined && isCellValueValid(type, cell)) found.add(cell);
  }
  return [...found];
}

/**
 * `scanDistinct`, remembered for the rows array, so that many blocks and filters on one column read
 * it once. Only for the rows of a parsed inline dataset, which nothing changes after parsing.
 */
export function distinctValues(
  rows: readonly Record<string, unknown>[],
  column: string,
  type: ColumnType,
): readonly unknown[] {
  let byColumn = distinct.get(rows);
  if (!byColumn) distinct.set(rows, (byColumn = new Map()));
  const key = JSON.stringify([type, column]);
  let values = byColumn.get(key);
  if (!values) byColumn.set(key, (values = scanDistinct(rows, column, type)));
  return values;
}
