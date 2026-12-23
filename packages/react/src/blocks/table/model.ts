// What the table draws, as one entry list, shared by the row view and the card view: data rows, the
// group headings of an inline dataset, and the detail of the one open row (m3.md 3.11).
import { useContext, useMemo, useState } from "react";
import { RenderContext } from "../../renderer/context.ts";
import { useReplica } from "../../renderer/replica.tsx";
import type { Column, Row, RowState, SortSpec } from "../../types.ts";
import { groupDiagnostics, useReportDiagnostics } from "./diagnostics.ts";
import {
  buildInlineEntries,
  inlineList,
  keepOpenDetail,
  refList,
  type EntryList,
  type GroupBySpec,
  type UnmatchedSubtotal,
} from "./display-rows.ts";
import { useSubtotalsShown } from "./group.tsx";

/** What the views read rows from: inline rows or a ref dataset behind `getRow`. */
export interface EntrySource {
  kind: "inline" | "ref";
  total: number;
  getRow(index: number): RowState;
  /** Inline data: the rows themselves (grouping reads the group values of all of them). */
  rows?: readonly Row[] | undefined;
}

/** The row detail: which data row is open and how to toggle it. */
export interface DetailState {
  keys: readonly string[];
  openIndex: number | null;
  toggle(index: number): void;
}

export interface DisplayModelInput {
  source: EntrySource;
  /** The displayed columns. */
  columns: readonly Column[];
  /** Every column of the dataset (the group column and the detail's columns need not be displayed). */
  allColumns: readonly Column[] | undefined;
  groupBy: GroupBySpec | undefined;
  dataset: string | undefined;
  /** `rowDetail.columns`. */
  rowDetailColumns: readonly string[] | undefined;
  /** Changes when the rows at an index are other rows (status, sort): the open detail closes. */
  requestKey: string;
  sort: readonly SortSpec[];
  blockId: string | undefined;
}

/** Inline rows as an array, for grouping (a source may only offer `getRow`). */
function inlineRows(source: EntrySource): readonly Row[] {
  if (source.rows) return source.rows;
  const rows: Row[] = [];
  for (let i = 0; i < source.total; i++) {
    const state = source.getRow(i);
    if (state.state === "loaded") rows.push(state.row);
  }
  return rows;
}

export function useDisplayModel(input: DisplayModelInput): {
  list: EntryList;
  detail: DetailState | undefined;
} {
  const { source, groupBy, dataset, rowDetailColumns, requestKey, sort } = input;
  const allColumns = input.allColumns ?? input.columns;
  const showSubtotals = useSubtotalsShown(groupBy, dataset);

  // The open detail is keyed by row index, and only valid for the request it was opened in: a new sort or
  // status closes it (the row at that index is another row now), and so does a row that is not loaded
  // or, on inline data, other rows (a filter).
  const detailKey = `${requestKey}|${JSON.stringify(sort)}`;
  // An inline dataset has no request: its rows array is what changes with a filter or an update.
  const [open, setOpen] = useState<{
    index: number;
    key: string;
    rows: readonly Row[] | undefined;
  } | null>(null);
  const openIndex = rowDetailColumns
    ? keepOpenDetail(open, detailKey, source.total, source.getRow, source.rows)
    : null;
  // Forget a detail that closed for good (adjusting state while rendering, so it cannot reopen when the
  // same row comes back loaded): React re-renders at once with the new state.
  if (open !== null && openIndex === null) setOpen(null);
  const detail: DetailState | undefined = rowDetailColumns && {
    keys: rowDetailColumns,
    openIndex,
    toggle: (index) =>
      setOpen((prev) =>
        prev?.index === index ? null : { index, key: detailKey, rows: source.rows },
      ),
  };

  // Inline rows with a group get heading rows; everything else is one entry per row.
  const grouped = groupBy !== undefined && source.kind === "inline";
  const rows = source.rows;
  const built = useMemo(() => {
    if (!grouped)
      return { list: refList(source.total, openIndex), unmatched: [] as UnmatchedSubtotal[] };
    const { entries, unmatched } = buildInlineEntries({
      rows: rows ?? inlineRows(source),
      columns: allColumns,
      groupBy,
      showSubtotals,
      openDetail: openIndex,
    });
    return { list: inlineList(entries), unmatched };
    // `source` is rebuilt on every render of its view: what it was built from is in the deps
    // oxlint-disable-next-line react/exhaustive-deps
  }, [grouped, source.total, rows, allColumns, groupBy, showSubtotals, openIndex]);

  // optional: a table rendered on its own has no document to look in (and nobody to report to)
  const root = useContext(RenderContext)?.document.root;
  const replicaPath = useReplica()?.path;
  useReportDiagnostics(
    groupDiagnostics({
      blockId: input.blockId ?? "",
      root,
      replicaPath,
      kind: source.kind,
      grouped: groupBy !== undefined,
      unmatched: built.unmatched,
    }),
  );
  return { list: built.list, detail };
}
