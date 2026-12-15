import { z } from "zod";
import { extensible } from "./extensible.ts";
import { formatSchema } from "./format.ts";

export const columnTypeSchema = z.enum(["string", "number", "boolean", "date", "datetime"]);

export const columnSchema = extensible({
  key: z.string().min(1),
  label: z.string().optional(),
  type: columnTypeSchema,
  format: formatSchema.optional(),
  align: z.enum(["left", "center", "right"]).optional(),
  unit: z.string().optional(),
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
  /** How the rows are read: by page number (default) or by a cursor the source returns (m3.md §3.19). */
  paging: z.enum(["page", "cursor"]).optional(),
});

/** Reserved for v0.3. The payload is opaque until then. */
export const urlDatasetSchema = z.looseObject({ type: z.literal("url") });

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
