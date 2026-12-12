// CSV export of a ref dataset (ADR 0002 D-6): the rows come through the resolver, page by page.
// Pure: no DOM, no React.
import type { CollectRows } from "../../internal/contracts.ts";
import type { Column, ResolvedFilter, SortSpec } from "../../types.ts";
import { CSV_REF_MAX_ROWS } from "./constants.ts";
import { csvFileName, toCsv, type CsvFile } from "./csv.ts";

/** "truncated": the file stops at the row limit. "failed" and "aborted": there is no file. */
export type RefExportOutcome = "done" | "truncated" | "failed" | "aborted";

/** Collects the rows of the dataset and hands `save` the file. Never rejects. */
export async function exportRefCsv({
  collectRows,
  block,
  columns,
  sort,
  filters,
  signal,
  save,
  onError,
}: {
  collectRows: CollectRows;
  block: { id: string; title?: string | undefined; dataset: string };
  columns: readonly Column[];
  sort: SortSpec[];
  filters: ResolvedFilter[];
  signal: AbortSignal;
  save: (file: CsvFile) => void;
  /** Gets what `toCsv` or `save` threw. `collectRows` reports its own failures. */
  onError?: ((error: unknown) => void) | undefined;
}): Promise<RefExportOutcome> {
  let collected: Awaited<ReturnType<CollectRows>>;
  try {
    collected = await collectRows(block.dataset, {
      cap: CSV_REF_MAX_ROWS,
      blockId: block.id,
      sort,
      filters,
      signal,
    });
  } catch {
    // `collectRows` has told the developer why.
    return signal.aborted ? "aborted" : "failed";
  }
  // The abort can come after the last page has arrived.
  if (signal.aborted) return "aborted";
  try {
    save({ filename: csvFileName(block.title, block.id), text: toCsv(columns, collected.rows) });
  } catch (error) {
    // Nobody else knows: e.g. a sandboxed iframe that blocks the download.
    try {
      onError?.(error);
    } catch {
      // a throwing callback must not replace the cause: the function still returns
    }
    return "failed";
  }
  return collected.truncated ? "truncated" : "done";
}
