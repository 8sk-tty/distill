// Table toolbar, above the rows or cards: the CSV export button (ADR 0002 D-6).
import type { TableBlock } from "@8sk-tty/distill-schema";
import { Fragment, useContext, useEffect, useRef, useState } from "react";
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
  Formatters,
  InlineDatasetState,
  PrintDatasetState,
  RefDatasetState,
} from "../../types.ts";
import { presentText } from "../present-text.ts";
import { CSV_REF_MAX_ROWS } from "./constants.ts";
import { exportRefCsv, refExportOrder } from "./csv-ref.ts";
import {
  csvExportReporter,
  downloadCsv,
  exportInlineCsv,
  inlineFailureOn,
  nextInlineFailure,
  type DownloadEnv,
  type InlineFailure,
} from "./csv-export.ts";
import { csvFileName, toCsv, type CsvFile } from "./csv.ts";
import { useSlideTableData } from "./slide-table.tsx";

const BUTTON =
  "ds:inline-flex ds:min-w-[44px] ds:cursor-pointer ds:appearance-none ds:items-center ds:justify-center ds:rounded-(--ds-radius) ds:border ds:border-solid ds:border-(color:--ds-border) ds:bg-(--ds-card) ds:px-4 ds:py-0 ds:text-sm ds:text-(color:--ds-fg) ds:[font-family:inherit] ds:hover:bg-(--ds-muted) ds:focus-visible:outline-2 ds:focus-visible:outline-offset-2 ds:focus-visible:outline-(color:--ds-ring) ds:aria-disabled:cursor-not-allowed ds:aria-disabled:opacity-50 ds:aria-disabled:hover:bg-(--ds-card)";

type TableBlockOf = BlockComponentProps<TableBlock["props"]>["block"];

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

const browser: DownloadEnv = {
  createObjectURL: (blob) => URL.createObjectURL(blob),
  revokeObjectURL: (url) => URL.revokeObjectURL(url),
  createLink: () => document.createElement("a"),
  append: (link) => document.body.append(link as HTMLAnchorElement),
  defer: (fn) => void setTimeout(fn, 0),
};

function download(file: CsvFile): void {
  downloadCsv(file, browser);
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

/**
 * The button with a place for what became of the last export (inline and ref tables alike). The
 * place is on screen before there is anything to say, or the first message is not announced.
 */
function ExportBar({
  block,
  messages,
  note,
  noteKey,
  busy,
  onClick,
}: {
  block: TableBlockOf;
  messages: Messages;
  note: string;
  /** A new key inserts the note again, so the live region announces a repeat of the same text. */
  noteKey?: number;
  busy?: boolean;
  onClick: () => void;
}) {
  return (
    <div className="ds:flex ds:flex-wrap ds:items-center ds:justify-end ds:gap-2 ds:pb-2">
      <span aria-live="polite" className="ds:text-sm ds:text-muted-fg">
        <Fragment key={noteKey}>{note}</Fragment>
      </span>
      <ExportButton block={block} messages={messages} busy={busy} onClick={onClick} />
    </div>
  );
}

/**
 * The button of an inline table. A failed export (building or saving the file) says so next to the
 * button even when the host passes no `onError`; the cause goes to `onError` as kind "export".
 */
function InlineExport({
  context,
  block,
  columns,
  messages,
  data,
}: {
  context: RenderContextValue;
  block: TableBlockOf;
  columns: readonly Column[];
  messages: Messages;
  data: InlineDatasetState;
}) {
  const [held, setHeld] = useState<InlineFailure | null>(null);
  // A note is about the rows of one click: other data, sort or filters (so other rows) clear it.
  // Set while rendering, so the old note is never drawn beside the new rows.
  const failure = inlineFailureOn(held, data.rows);
  if (failure !== held) setHeld(failure);
  return (
    <ExportBar
      block={block}
      messages={messages}
      note={failure ? messages.csvFailed : ""}
      {...(failure ? { noteKey: failure.attempt } : {})}
      onClick={() => {
        // The next click starts over: the note is about the last one. A failure is a new attempt,
        // which the live region announces again even though the text is the same.
        const outcome = exportInlineCsv({
          build: () => csvFile({ block, columns, data }),
          save: download,
          onError: csvExportReporter(context.emit, block.id),
        });
        setHeld((previous) =>
          nextInlineFailure(inlineFailureOn(previous, data.rows), data.rows, outcome),
        );
      }}
    />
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
  /** The sort on screen and the dataset's columns. */
  data: Pick<RefDatasetState, "sort" | "columns">;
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
      // The order on screen: the group key first, then the user's sort.
      sort: refExportOrder(block, data.columns, data.sort),
      filters,
      signal: controller.signal,
      save: download,
      // Building or saving the file failed, or collectRows rejected without reporting (unknown
      // dataset, no provider): reported as kind "export" (see DistillErrorEvent). A resolver
      // failure is not: collectRows has sent it to onResolverError. The table stays and the note
      // says the export failed.
      onError: csvExportReporter(context.emit, block.id),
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
    <ExportBar
      block={block}
      messages={messages}
      note={note}
      busy={status === "exporting"}
      onClick={() => void start()}
    />
  );
}

/**
 * The button of a slide table on screen. Its own data is read like print and cut at `print.maxRows`,
 * so the file is made from what the same table would have in another mode.
 */
function SlideExport({
  datasetId,
  ...props
}: {
  context: RenderContextValue;
  block: TableBlockOf;
  datasetId: string;
  columns: readonly Column[];
  messages: Messages;
  format: Formatters;
  data: PrintDatasetState;
}) {
  const { context, block, columns, messages, format, data } = props;
  const { request, isRef, rows } = useSlideTableData(context, block.id);
  if (!isRef) {
    return rows ? (
      <InlineExport
        context={context}
        block={block}
        columns={columns}
        messages={messages}
        data={rows}
      />
    ) : null;
  }
  return request ? (
    <RefExport
      key={datasetId}
      context={context}
      block={block}
      datasetId={datasetId}
      columns={columns}
      messages={messages}
      format={format}
      data={{ sort: request.sort, columns: data.columns }}
    />
  ) : null;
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
      <InlineExport
        context={context}
        block={block}
        columns={columns}
        messages={messages}
        data={data}
      />
    );
  }
  if (data?.kind === "print" && context.mode === "slides" && block.dataset !== undefined) {
    return (
      <SlideExport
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
