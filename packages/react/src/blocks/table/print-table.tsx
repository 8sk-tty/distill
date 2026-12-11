// Print variant: a native <table> (repeated <thead>, whole rows). No virtualiser, no sort UI, no inner scroll.
import { interpolate } from "../../i18n/index.ts";
import type { Messages } from "../../internal/contracts.ts";
import type { Column, Formatters, PrintDatasetState } from "../../types.ts";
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
}: {
  data: PrintDatasetState;
  columns: Column[];
  format: Formatters;
  messages: Messages;
  totalRow?: TotalRowSpec | undefined;
  dataset?: string | undefined;
}) {
  const state = displayState(data);
  if (state === "error") return <Message>{messages.error}</Message>;
  if (state === "empty") return <Message>{messages.empty}</Message>;
  return (
    <div>
      <TableElement columns={columns}>
        <tbody>
          {data.rows.map((row, index) => (
            <DataRow key={index} row={row} columns={columns} format={format} print />
          ))}
        </tbody>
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
