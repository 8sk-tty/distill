// The Playground's `url` datasets: nothing is fetched. A url under MOCK_URL_PREFIX gets rows generated from the
// columns of the document's url datasets with that url; the Renderer refuses every other url.
import type { UrlRequest, UrlResult } from "@8sk-tty/distill";
import type { Column } from "@8sk-tty/distill-schema";
import { mockRows } from "./mock-rows.ts";

export const MOCK_URL_PREFIX = "https://example.com/";
const MOCK_URL_ROWS = 12;
const ALLOWED_URLS: readonly string[] = [MOCK_URL_PREFIX];

/** Union of the columns (first definition wins) of the url datasets at `url`. Tolerates any shape. */
function columnsFor(doc: unknown, url: string): Column[] {
  const out: Column[] = [];
  const datasets = (doc as { datasets?: unknown } | null)?.datasets;
  if (typeof datasets !== "object" || datasets === null) return out;
  for (const ds of Object.values(datasets)) {
    const { type, url: at, columns } = (ds ?? {}) as Record<string, unknown>;
    // `request.url` is the parsed href, so the document's url is compared in the same form
    if (type !== "url" || typeof at !== "string" || URL.parse(at)?.href !== url) continue;
    if (!Array.isArray(columns)) continue;
    for (const c of columns as (Column | null)[]) {
      if (typeof c?.key === "string" && !out.some((seen) => seen.key === c.key)) out.push(c);
    }
  }
  return out;
}

/** The Renderer props that serve `doc`'s url datasets. */
export function mockUrlProps(doc: unknown) {
  return {
    allowedUrls: ALLOWED_URLS,
    urlHandler: async ({ url }: UrlRequest): Promise<UrlResult> => {
      const columns = columnsFor(doc, url);
      if (columns.length === 0) throw new Error(`no mock rows for ${url}`);
      return { rows: mockRows(columns, MOCK_URL_ROWS) };
    },
  };
}
