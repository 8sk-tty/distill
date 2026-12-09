// Print variant: a native <table> (repeated <thead>, whole rows). No virtualiser, no sort UI, no inner scroll.
import { interpolate } from "../../i18n/index.ts";
import type { Messages } from "../../internal/contracts.ts";
import type { Column, Formatters, PrintDatasetState } from "../../types.ts";
import { displayState } from "./logic.ts";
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
        <p className="ds:m-0 ds:pt-2 ds:text-sm ds:text-muted-fg">
          {interpolate(messages.omittedRows, { count: format.number(data.omitted) })}
        </p>
      )}
      {!data.complete && (
        <p className="ds:m-0 ds:pt-2 ds:text-sm ds:text-muted-fg">{messages.printLoadedRowsOnly}</p>
      )}
    </div>
  );
}
