// Print variant: a native <table> (repeated <thead>, whole rows). No virtualiser, no sort UI, no inner scroll.
import { interpolate } from "../../i18n/index.ts";
import type { Messages } from "../../internal/contracts.ts";
import type { Column, Formatters, PrintDatasetState } from "../../types.ts";
import { DataRow, Message, TableElement } from "./parts.tsx";

export function PrintTable({
  data,
  columns,
  format,
  messages,
}: {
  data: PrintDatasetState;
  columns: Column[];
  format: Formatters;
  messages: Messages;
}) {
  if (data.status === "error") return <Message>{messages.error}</Message>;
  if (data.status === "empty" || (data.total === 0 && data.rows.length === 0)) return <Message>{messages.empty}</Message>;
  return (
    <div>
      <TableElement columns={columns}>
        <tbody>
          {data.rows.map((row, index) => (
            <DataRow key={index} row={row} columns={columns} format={format} print />
          ))}
        </tbody>
      </TableElement>
      {data.omitted > 0 && <p className="ds:pt-2 ds:text-sm ds:opacity-70">{interpolate(messages.omittedRows, { count: data.omitted })}</p>}
      {!data.complete && <p className="ds:pt-2 ds:text-sm ds:opacity-70">{messages.printLoadedRowsOnly}</p>}
    </div>
  );
}
