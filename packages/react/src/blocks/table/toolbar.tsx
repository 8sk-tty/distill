// Table toolbar, above the rows or cards: the CSV export button of an inline dataset (ADR 0002 D-6).
import type { TableBlock } from "@8sk-tty/distill-schema";
import { useContext } from "react";
import { interpolate } from "../../i18n/index.ts";
import { MIN_TOUCH_TARGET_PX } from "../../internal/constants.ts";
import type { Messages } from "../../internal/contracts.ts";
import { RenderContext } from "../../renderer/context.ts";
import type { BlockComponentProps, Column, DatasetState, InlineDatasetState } from "../../types.ts";
import { presentText } from "../present-text.ts";
import { csvFileName, toCsv } from "./csv.ts";

const BUTTON =
  "ds:inline-flex ds:min-w-[44px] ds:cursor-pointer ds:appearance-none ds:items-center ds:justify-center ds:rounded-(--ds-radius) ds:border ds:border-solid ds:border-(color:--ds-border) ds:bg-(--ds-card) ds:px-4 ds:py-0 ds:text-sm ds:text-(color:--ds-fg) ds:[font-family:inherit] ds:hover:bg-(--ds-muted) ds:focus-visible:outline-2 ds:focus-visible:outline-offset-2 ds:focus-visible:outline-(color:--ds-ring)";

interface CsvFile {
  filename: string;
  text: string;
}

/**
 * The file of a table: the displayed columns and the rows exactly as the row view gets them (the data
 * layer has sorted and filtered them). The total row is not part of the rows.
 */
export function csvFile({
  block,
  columns,
  data,
}: {
  block: { id: string; title?: string | undefined };
  columns: readonly Column[];
  data: InlineDatasetState;
}): CsvFile {
  return { filename: csvFileName(block.title, block.id), text: toCsv(columns, data.rows) };
}

function download({ filename, text }: CsvFile): void {
  const url = URL.createObjectURL(new Blob([text], { type: "text/csv;charset=utf-8" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.append(link);
  link.click();
  link.remove();
  // Not at once: a browser may read the URL only after the click has returned.
  setTimeout(() => URL.revokeObjectURL(url), 0);
}

export function TableToolbar({
  block,
  target,
  columns,
  messages,
  data,
}: {
  block: BlockComponentProps<TableBlock["props"]>["block"];
  target: string;
  columns: readonly Column[];
  messages: Messages;
  data: DatasetState | undefined;
}) {
  // Not `useRenderContext()`: without a renderer there is simply no export.
  const context = useContext(RenderContext);
  // The developer turns export on (`csvExport`); a document can only turn it off.
  if (
    data?.kind !== "inline" ||
    context?.csvExport !== true ||
    block.props?.csv === false ||
    target !== "screen"
  ) {
    return null;
  }
  // The title tells the buttons of several tables apart. The visible label stays first in the name,
  // so voice control still finds the button by what it shows.
  const title = presentText(block.title);
  return (
    <div className="ds:flex ds:justify-end ds:pb-2">
      <button
        type="button"
        aria-label={
          title === undefined ? undefined : interpolate(messages.csvExportNamed, { title })
        }
        onClick={() => download(csvFile({ block, columns, data }))}
        className={BUTTON}
        style={{ minHeight: MIN_TOUCH_TARGET_PX }}
      >
        {messages.csvExport}
      </button>
    </div>
  );
}
