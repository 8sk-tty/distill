// Print variant: a native <table> (repeated <thead>, whole rows). No virtualiser, no sort UI, no inner scroll.
// A group of the rows of an inline dataset gets a heading row that stays with its first row; a paged ref dataset
// has none (as on screen): the group value shows on the first row of a group only. `rowDetail.print: "expanded"`
// puts each row's detail right under it, the two kept on one page (`rowDetail.print: "hide"` draws none).
// Print reports no diagnostics (the screen does).
import { holdsAllRows } from "@8sk-tty/distill-schema/internal";
import { useContext, useMemo, type ReactNode } from "react";
import { omittedUnknownOf } from "../../data/columns.ts";
import { interpolate } from "../../i18n/index.ts";
import type { Messages } from "../../internal/contracts.ts";
import { RenderContext } from "../../renderer/context.ts";
import type { Column, Formatters, PrintDatasetState } from "../../types.ts";
import { compileFormats, type FormatRule } from "./conditional.ts";
import { detailItems, DetailRow } from "./detail.tsx";
import { buildInlineEntries, groupCellBlank, type GroupBySpec } from "./display-rows.ts";
import { HeadingRow, useSubtotalsShown } from "./group.tsx";
import { displayState } from "./logic.ts";
import {
  DataRow,
  Message,
  SparklineColgroup,
  sparklineColumnsCrowded,
  tableClass,
  TableElement,
  textColumnsCanWrap,
} from "./parts.tsx";
import { fitColumns, strongRows, valueWidthsPx, wrapWidthsPx } from "./fit-columns.ts";
import { CONTENT_WIDTH_PX } from "../../internal/geometry.ts";
import { TotalBody, type TotalRowSpec, useShownTotalRow } from "./total.tsx";
import { EmptySlot, ErrorSlot } from "../../ui/block-slots.tsx";

/** Whether the block's dataset is a paged ref dataset; reads the context without requiring it. */
function useIsRefDataset(dataset: string | undefined): boolean {
  const document = useContext(RenderContext)?.document;
  if (dataset === undefined || !document || !Object.hasOwn(document.datasets, dataset))
    return false;
  const entry = document.datasets[dataset];
  return entry?.status === "ok" && !holdsAllRows(entry.dataset);
}

export function PrintTable({
  data,
  columns,
  format,
  messages,
  totalRow,
  dataset,
  allColumns,
  groupBy,
  conditionalFormats,
  rowDetail,
  availableWidth,
}: {
  data: PrintDatasetState;
  columns: Column[];
  format: Formatters;
  messages: Messages;
  totalRow?: TotalRowSpec | undefined;
  dataset?: string | undefined;
  /** Every column of the dataset: the group column and the detail's columns need not be displayed. */
  allColumns?: readonly Column[] | undefined;
  groupBy?: GroupBySpec | undefined;
  conditionalFormats?: readonly FormatRule[] | undefined;
  rowDetail?: { columns: readonly string[]; print?: "hide" | "expanded" | undefined } | undefined;
  /** The width the table gets, px; a sparkline column keeps its full width only if it fits. */
  availableWidth?: number | undefined;
}) {
  const everyColumn = allColumns ?? columns;
  const showSubtotals = useSubtotalsShown(groupBy, dataset);
  const refData = useIsRefDataset(dataset);
  const formats = useMemo(
    () => compileFormats(conditionalFormats, everyColumn),
    [conditionalFormats, everyColumn],
  );
  const groupColumn = groupBy ? everyColumn.find((c) => c.key === groupBy.field) : undefined;
  const expanded = rowDetail?.print === "expanded";
  const tightSparklines = sparklineColumnsCrowded(columns, availableWidth);
  const shownTotal = useShownTotalRow(totalRow, dataset);
  const state = displayState(data);
  if (state === "error")
    return (
      <ErrorSlot>
        <Message>{messages.error}</Message>
      </ErrorSlot>
    );
  // A Ctrl+P snapshot taken before the first page arrived has no rows to show (a complete print that
  // is still loading never gets here: the view shows the skeleton while it waits).
  if (state === "loading") return <Message>{messages.printNotLoaded}</Message>;
  if (state === "empty")
    return (
      <EmptySlot>
        <Message>{messages.empty}</Message>
      </EmptySlot>
    );
  // Headings are entries of their own, so a heading is drawn with the row that follows it.
  // A paged ref dataset has no heading rows and no subtotals (m3.md 3.11): its rows are not grouped here.
  const { entries } = buildInlineEntries({
    rows: data.rows,
    columns: everyColumn,
    groupBy: refData ? undefined : groupBy,
    showSubtotals: showSubtotals && !refData,
    openDetail: null,
  });
  // The rows of a complete print are all there is, so a row that repeats its predecessor's group is
  // blank; a Ctrl+P snapshot has gaps (only the loaded rows), which cannot be compared.
  const blankRepeats = refData && groupBy !== undefined && data.complete;
  const getRow = (index: number) => {
    const row = data.rows[index];
    return row ? ({ state: "loaded", row } as const) : ({ state: "pending" } as const);
  };
  // Decided once: the header, the rows and the total table (a table of its own) must agree.
  const width = availableWidth ?? CONTENT_WIDTH_PX;
  const fit = fitColumns({
    columns,
    valueWidths: valueWidthsPx(columns, data.rows, strongRows(entries, shownTotal), format),
    wrapWidths: wrapWidthsPx(columns, data.rows, strongRows(entries, shownTotal), format),
    availableWidth: width,
    a4: true,
  });
  const wrap = fit !== undefined || textColumnsCanWrap(columns, availableWidth);
  const groups: ReactNode[][] = [];
  let pending: ReactNode[] = [];
  for (const entry of entries) {
    if (entry.kind === "heading") {
      pending.push(
        <HeadingRow
          key={entry.key}
          entry={entry}
          columns={columns}
          groupColumn={groupColumn}
          format={format}
          print
          // Without subtotals the heading spans the table, which is wide enough for it.
          wrap={wrap || entry.subtotal === undefined}
        />,
      );
      continue;
    }
    if (entry.kind === "detail") continue;
    const row = data.rows[entry.dataIndex];
    if (!row) continue;
    pending.push(
      <DataRow
        key={"r:" + entry.dataIndex}
        row={row}
        columns={columns}
        format={format}
        formats={formats}
        blankColumn={
          blankRepeats &&
          groupCellBlank(groupBy.field, groupColumn?.type ?? "string", entry.dataIndex, getRow)
            ? groupBy.field
            : undefined
        }
        print
        wrap={wrap}
        tightSparklines={tightSparklines}
      />,
    );
    if (expanded && rowDetail)
      pending.push(
        <DetailRow
          key={"d:" + entry.dataIndex}
          id={undefined}
          items={detailItems(row, rowDetail.columns, everyColumn, format)}
          columnCount={columns.length}
          messages={messages}
          print
        />,
      );
    groups.push(pending);
    pending = [];
  }
  // `groups` are the units a page break may fall between: a row, with its detail (expanded) and with the heading before
  // it (a heading row is `break-after: avoid`). One unit is a body that cannot split; the table then cannot leave its
  // title behind on the page before, unless the card is kept whole (the print CSS does that for what is marked here).
  return (
    <div>
      <TableElement
        columns={columns}
        unsplittable={groups.length === 1}
        availableWidth={availableWidth}
        wrap={wrap}
        fit={fit}
      >
        {expanded ? (
          // A row, its detail (and the heading before the first row of a group) never split across pages.
          groups.map((rows, index) => (
            <tbody key={index} className="ds:break-inside-avoid">
              {rows}
            </tbody>
          ))
        ) : (
          <tbody>{groups.flat()}</tbody>
        )}
      </TableElement>
      {data.omitted > 0 && (
        <p
          className={`ds:m-0 ds:pt-2 ds:text-sm ds:text-muted-fg${totalRow ? " ds:break-before-avoid" : ""}`}
        >
          {
            // A cursor dataset without a total only knows there is more: no count to show.
            omittedUnknownOf(data)
              ? messages.rowsOmittedUnknown
              : interpolate(messages.omittedRows, { count: format.number(data.omitted) })
          }
        </p>
      )}
      {/* After the omitted line, because it covers every row. A table of its own: both tables split
          the width the same way (equally, or with the same sparkline widths), so the columns line up. No page break
          before it (nor before the omitted line), so it never starts a page without rows. */}
      {shownTotal && (
        <table className={`${tableClass(fit?.tight)} ds:break-before-avoid`}>
          <SparklineColgroup columns={columns} availableWidth={availableWidth} fit={fit} />
          <TotalBody
            totalRow={shownTotal}
            columns={columns}
            format={format}
            messages={messages}
            wrap={wrap}
          />
        </table>
      )}
      {!data.complete && (
        <p className="ds:m-0 ds:pt-2 ds:text-sm ds:text-muted-fg">{messages.printLoadedRowsOnly}</p>
      )}
    </div>
  );
}
