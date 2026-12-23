// The Playground's `url` datasets: nothing is fetched. A url under MOCK_URL_PREFIX gets rows generated from the
// columns of the requested dataset; the Renderer refuses every other url.
import type { Row, UrlRequest, UrlResult } from "@8sk-tty/distill";
import type { Column } from "@8sk-tty/distill-schema";
import { mockRows } from "./mock-rows.ts";

export const MOCK_URL_PREFIX = "https://example.com/";
const MOCK_URL_ROWS = 12;
const ALLOWED_URLS: readonly string[] = [MOCK_URL_PREFIX];

type Fields = Record<string, unknown>;
const fields = (value: unknown): Fields =>
  typeof value === "object" && value !== null ? (value as Fields) : {};

/** Distinct non-empty strings the document's inline datasets hold under `key`. Tolerates any shape. */
function inlineValues(datasets: Fields, key: string): string[] {
  const out = new Set<string>();
  for (const ds of Object.values(datasets).map(fields)) {
    if (ds.type !== "inline" || !Array.isArray(ds.rows)) continue;
    for (const row of ds.rows) {
      const value = fields(row)[key];
      if (typeof value === "string" && value !== "") out.add(value);
    }
  }
  return [...out];
}

/**
 * Rows for `columns`. A string column takes the values the inline datasets hold under the same key, so that a
 * filter bound to both finds its options in the generated rows. The first such column has each value once.
 */
function rowsFor(datasets: Fields, columns: Column[]): Row[] {
  const known = columns
    .filter((c) => c.type === "string")
    .map((c) => ({ key: c.key, values: inlineValues(datasets, c.key) }))
    .filter((k) => k.values.length > 0);
  const total = Math.min(known[0]?.values.length ?? MOCK_URL_ROWS, MOCK_URL_ROWS);
  return mockRows(columns, total).map((row, i) => ({
    ...row,
    ...Object.fromEntries(known.map(({ key, values }) => [key, values[i % values.length]!])),
  }));
}

/** The Renderer props that serve `doc`'s url datasets. */
export function mockUrlProps(doc: unknown) {
  return {
    allowedUrls: ALLOWED_URLS,
    urlHandler: async ({ url, datasetKey }: UrlRequest): Promise<UrlResult> => {
      const datasets = fields(fields(doc).datasets);
      const { type, columns } = fields(datasets[datasetKey]);
      if (type !== "url" || !Array.isArray(columns)) throw new Error(`no mock rows for ${url}`);
      return { rows: rowsFor(datasets, columns as Column[]) };
    },
  };
}
