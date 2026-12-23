// The Playground's `url` datasets: nothing is fetched. A url under MOCK_URL_PREFIX gets rows generated from the
// columns of the requested dataset; the Renderer refuses every other url.
import type { Row, UrlRequest, UrlResult } from "@8sk-tty/distill";
import { safeParseDocument } from "@8sk-tty/distill-schema";
import { boundDataset, filtersWithOptions } from "@8sk-tty/distill-schema/internal";
import { mockRows } from "./mock-rows.ts";

export const MOCK_URL_PREFIX = "https://example.com/";
const MOCK_URL_ROWS = 12;
const ALLOWED_URLS: readonly string[] = [MOCK_URL_PREFIX];

/**
 * Rows for the url dataset `key`. A column bound to a select / multi_select filter repeats the choices the filter
 * offers, so that choosing one, or clicking a mark that writes the filter, finds rows.
 */
function rowsFor(doc: unknown, key: string): Row[] | undefined {
  const parsed = safeParseDocument(doc);
  if (!parsed.success) return undefined;
  const { document } = parsed;
  const dataset = boundDataset(document.datasets, { dataset: key, field: "" });
  if (dataset?.type !== "url") return undefined;
  const choices = new Map<string, (string | number)[]>();
  for (const { bindings, options = [] } of filtersWithOptions(document) ?? []) {
    for (const { dataset: bound, field } of bindings) {
      const type = dataset.columns.find((c) => c.key === field)?.type;
      if (bound !== key || type === undefined || options.length === 0) continue;
      choices.set(field, type === "number" ? options.map(Number) : [...options]);
    }
  }
  const total = Math.max(MOCK_URL_ROWS, ...[...choices.values()].map((values) => values.length));
  return mockRows(dataset.columns, total).map((row, i) => ({
    ...row,
    ...Object.fromEntries([...choices].map(([field, v]) => [field, v[i % v.length]!])),
  }));
}

/** The Renderer props that serve `doc`'s url datasets. */
export function mockUrlProps(doc: unknown) {
  return {
    allowedUrls: ALLOWED_URLS,
    urlHandler: async ({ url, datasetKey }: UrlRequest): Promise<UrlResult> => {
      const rows = rowsFor(doc, datasetKey);
      if (!rows) throw new Error(`no mock rows for ${url}`);
      return { rows };
    },
  };
}
