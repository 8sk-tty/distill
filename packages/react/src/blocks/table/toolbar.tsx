// Table toolbar, above the rows or cards: the CSV export button (ADR 0002 D-6).
import type { TableBlock } from "@8sk-tty/distill-schema";
import { useContext, useEffect, useRef, useState } from "react";
import { resolveDatasetFilters } from "../../data/filtered.ts";
import { useCollectRows } from "../../data/index.tsx";
import { interpolate } from "../../i18n/index.ts";
import { MIN_TOUCH_TARGET_PX } from "../../internal/constants.ts";
import { filtersKey, type Messages, type RenderContextValue } from "../../internal/contracts.ts";
import { RenderContext } from "../../renderer/context.ts";
import type {
  BlockComponentProps,
  Column,
  DatasetState,
  DistillErrorEvent,
  Formatters,
  InlineDatasetState,
  RefDatasetState,
} from "../../types.ts";
import { presentText } from "../present-text.ts";
import { CSV_REF_MAX_ROWS } from "./constants.ts";
import { exportRefCsv } from "./csv-ref.ts";
import { csvFileName, toCsv, type CsvFile } from "./csv.ts";

const BUTTON =
  "ds:inline-flex ds:min-w-[44px] ds:cursor-pointer ds:appearance-none ds:items-center ds:justify-center ds:rounded-(--ds-radius) ds:border ds:border-solid ds:border-(color:--ds-border) ds:bg-(--ds-card) ds:px-4 ds:py-0 ds:text-sm ds:text-(color:--ds-fg) ds:[font-family:inherit] ds:hover:bg-(--ds-muted) ds:focus-visible:outline-2 ds:focus-visible:outline-offset-2 ds:focus-visible:outline-(color:--ds-ring) ds:aria-disabled:cursor-not-allowed ds:aria-disabled:opacity-50 ds:aria-disabled:hover:bg-(--ds-card)";

type TableBlockOf = BlockComponentProps<TableBlock["props"]>["block"];

/** What `onError` gets when building or saving the CSV file fails (the table stays). */
export function csvExportErrorEvent(blockId: string, error: unknown): DistillErrorEvent {
  return { kind: "export", blockId, error };
}

/**
 * The file of a table with inline data: the displayed columns and the rows exactly as the row view
 * gets them (the data layer has sorted and filtered them). The total row is not part of the rows.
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

function ExportButton({
  block,
  messages,
  busy = false,
  onClick,
}: {
  block: TableBlockOf;
  messages: Messages;
  busy?: boolean;
  onClick: () => void;
}) {
  // The title tells the buttons of several tables apart. The visible label stays first in the name,
  // so voice control still finds the button by what it shows.
  const title = presentText(block.title);
  return (
    <button
      type="button"
      aria-label={title === undefined ? undefined : interpolate(messages.csvExportNamed, { title })}
      // Not `disabled`, which would drop the keyboard focus.
      aria-disabled={busy || undefined}
      onClick={onClick}
      className={BUTTON}
      style={{ minHeight: MIN_TOUCH_TARGET_PX }}
    >
      {messages.csvExport}
    </button>
  );
}

/** The button of a ref table, with what became of the last export next to it. */
function RefExport({
  context,
  block,
  datasetId,
  columns,
  messages,
  format,
  data,
}: {
  context: RenderContextValue;
  block: TableBlockOf;
  datasetId: string;
  columns: readonly Column[];
  messages: Messages;
  format: Formatters;
  data: RefDatasetState;
}) {
  const collectRows = useCollectRows();
  const [status, setStatus] = useState<"idle" | "exporting" | "done" | "truncated" | "failed">(
    "idle",
  );
  const running = useRef<AbortController | null>(null);
  // The table left the screen: the export stops and makes no file.
  useEffect(() => () => running.current?.abort(), []);
  // A note is about the rows of one query: another sort or other filters clear it. A running export
  // goes on. Set while rendering, so the old note is never drawn beside the new rows.
  const filters = resolveDatasetFilters(datasetId, context);
  const query = JSON.stringify([data.sort, filtersKey(filters)]);
  const [noteQuery, setNoteQuery] = useState(query);
  if (noteQuery !== query) {
    setNoteQuery(query);
    if (status !== "exporting") setStatus("idle");
  }
  // The query on screen when an export ends, which may not be the one it started with.
  const latestQuery = useRef(query);
  useEffect(() => {
    latestQuery.current = query;
  });

  async function start() {
    if (running.current !== null) return;
    const controller = new AbortController();
    running.current = controller;
    setStatus("exporting");
    // The sort and the filters on screen at the time of the click.
    const started = query;
    const outcome = await exportRefCsv({
      collectRows,
      block: { id: block.id, title: block.title, dataset: datasetId },
      columns,
      sort: data.sort,
      filters,
      signal: controller.signal,
      save: download,
      // Building or saving the file failed: reported as kind "export" (see DistillErrorEvent);
      // the table stays and the note says the export failed.
      onError: (error) => context.emit(csvExportErrorEvent(block.id, error)),
    });
    running.current = null;
    // After another sort or other filters the note would be about rows no longer on screen.
    if (outcome !== "aborted") setStatus(latestQuery.current === started ? outcome : "idle");
  }

  const note = {
    idle: "",
    exporting: messages.csvExporting,
    done: messages.csvExported,
    truncated: interpolate(messages.csvTruncated, { count: format.number(CSV_REF_MAX_ROWS) }),
    failed: messages.csvFailed,
  }[status];

  return (
    <div className="ds:flex ds:flex-wrap ds:items-center ds:justify-end ds:gap-2 ds:pb-2">
      <span aria-live="polite" className="ds:text-sm ds:text-muted-fg">
        {note}
      </span>
      <ExportButton
        block={block}
        messages={messages}
        busy={status === "exporting"}
        onClick={() => void start()}
      />
    </div>
  );
}

export function TableToolbar({
  block,
  target,
  columns,
  messages,
  format,
  data,
}: {
  block: TableBlockOf;
  target: string;
  columns: readonly Column[];
  messages: Messages;
  format: Formatters;
  data: DatasetState | undefined;
}) {
  // Not `useRenderContext()`: without a renderer there is simply no export.
  const context = useContext(RenderContext);
  // The developer turns export on (`csvExport`); a document can only turn it off.
  if (context?.csvExport !== true || block.props?.csv === false || target !== "screen") {
    return null;
  }
  if (data?.kind === "inline") {
    return (
      <div className="ds:flex ds:justify-end ds:pb-2">
        <ExportButton
          block={block}
          messages={messages}
          onClick={() => {
            // Reported as kind "export"; the table stays. There is no note on screen for inline tables.
            try {
              download(csvFile({ block, columns, data }));
            } catch (error) {
              context.emit(csvExportErrorEvent(block.id, error));
            }
          }}
        />
      </div>
    );
  }
  if (data?.kind !== "ref" || block.dataset === undefined) return null;
  return (
    // Keyed: another dataset starts over, and the export of the old one stops.
    <RefExport
      key={block.dataset}
      context={context}
      block={block}
      datasetId={block.dataset}
      columns={columns}
      messages={messages}
      format={format}
      data={data}
    />
  );
}
