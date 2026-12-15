// Print variant: a native <table> (repeated <thead>, whole rows). No virtualiser, no sort UI, no inner scroll.
// A group of the rows gets a heading row that stays with its first row, and `rowDetail.print: "expanded"`
// puts each row's detail right under it, the two kept on one page (`rowDetail.print: "hide"` draws none).
// Print reports no diagnostics (the screen does).
import { useMemo, type ReactNode } from "react";
import { interpolate } from "../../i18n/index.ts";
import type { Messages } from "../../internal/contracts.ts";
import type { Column, Formatters, PrintDatasetState } from "../../types.ts";
import { compileFormats, type FormatRule } from "./conditional.ts";
import { detailItems, DetailRow } from "./detail.tsx";
import { buildInlineEntries, type GroupBySpec } from "./display-rows.ts";
import { HeadingRow, useSubtotalsShown } from "./group.tsx";
import { displayState } from "./logic.ts";
import { DataRow, Message, TABLE_CLASS, TableElement } from "./parts.tsx";
import { TotalBody, TotalRowGate, type TotalRowSpec } from "./total.tsx";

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
}) {
  const everyColumn = allColumns ?? columns;
  const showSubtotals = useSubtotalsShown(groupBy, dataset);
  const formats = useMemo(
    () => compileFormats(conditionalFormats, everyColumn),
    [conditionalFormats, everyColumn],
  );
  const groupColumn = groupBy ? everyColumn.find((c) => c.key === groupBy.field) : undefined;
  const expanded = rowDetail?.print === "expanded";
  const state = displayState(data);
  if (state === "error") return <Message>{messages.error}</Message>;
  if (state === "empty") return <Message>{messages.empty}</Message>;
  // Headings are entries of their own, so a heading is drawn with the row that follows it.
  const { entries } = buildInlineEntries({
    rows: data.rows,
    columns: everyColumn,
    groupBy,
    showSubtotals,
    openDetail: null,
  });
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
        print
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
  return (
    <div>
      <TableElement columns={columns}>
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
          {interpolate(messages.omittedRows, { count: format.number(data.omitted) })}
        </p>
      )}
      {/* After the omitted line, because it covers every row. A table of its own: without a
          <colgroup> both tables split the width equally, so the columns line up. No page break
          before it (nor before the omitted line), so it never starts a page without rows. */}
      {totalRow !== undefined && (
        <TotalRowGate totalRow={totalRow} dataset={dataset}>
          {(total) =>
            total && (
              <table className={`${TABLE_CLASS} ds:break-before-avoid`}>
                <TotalBody totalRow={total} columns={columns} format={format} messages={messages} />
              </table>
            )
          }
        </TotalRowGate>
      )}
      {!data.complete && (
        <p className="ds:m-0 ds:pt-2 ds:text-sm ds:text-muted-fg">{messages.printLoadedRowsOnly}</p>
      )}
    </div>
  );
}
