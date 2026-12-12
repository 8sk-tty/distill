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
  /**
   * Gets every failure nobody else reported: what `toCsv` or `save` threw, and a rejection of
   * `collectRows` that it did not report itself (an unknown dataset, no provider). A failure of the
   * resolver is not passed on: `collectRows` has sent it to `onResolverError` or the diagnostics.
   */
  onError?: ((error: unknown) => void) | undefined;
}): Promise<RefExportOutcome> {
  let collected: Awaited<ReturnType<CollectRows>>;
  let reported = false;
  try {
    collected = await collectRows(block.dataset, {
      cap: CSV_REF_MAX_ROWS,
      blockId: block.id,
      sort,
      filters,
      signal,
      onReported: () => {
        reported = true;
      },
    });
  } catch (error) {
    if (signal.aborted) return "aborted";
    if (!reported) report(onError, error);
    return "failed";
  }
  // The abort can come after the last page has arrived.
  if (signal.aborted) return "aborted";
  try {
    save({ filename: csvFileName(block.title, block.id), text: toCsv(columns, collected.rows) });
  } catch (error) {
    // Nobody else knows: e.g. a sandboxed iframe that blocks the download.
    report(onError, error);
    return "failed";
  }
  return collected.truncated ? "truncated" : "done";
}

function report(onError: ((error: unknown) => void) | undefined, error: unknown): void {
  try {
    onError?.(error);
  } catch {
    // a throwing callback must not replace the cause: the function still returns
  }
}
