// Table block (design ch.4 / ch.5 / ch.7 / ch.9). Screen: inline and ref data, sort, virtual rows.
// Print: native table with a repeated header. Sorting and row loading belong to the data layer:
// this block only calls `setSort`, `ensureRange` and `retry`, and never sorts or slices rows.
import type { TableBlock } from "@8sk-tty/distill-schema";
import { useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { useBlockEnvironment } from "../../renderer/environment.ts";
import type { Messages, SpanWidth } from "../../internal/contracts.ts";
import type {
  BlockComponentProps,
  Column,
  DatasetState,
  Formatters,
  InlineDatasetState,
  PrintDatasetState,
  RefDatasetState,
  SettleStatus,
  Tier,
} from "../../types.ts";
import { Card } from "../../ui/index.tsx";
import { LoadingStatus } from "../../ui/loading-status.tsx";
import { retryName } from "../../ui/retry-name.ts";
import { allColumnsOf } from "../../data/columns.ts";
import { PrintColumnWidth } from "../../internal/print-width.ts";
import { presentText } from "../present-text.ts";
import { SCROLL_ELEMENT_GRACE_MS, skeletonHeightPx, scrollerMaxHeightPx } from "./constants.ts";
import {
  printWidthPx,
  awaitsScrollElement,
  cardListFits,
  knownRowCount,
  decideSettle,
  displayedColumns,
  displayState,
  effectiveScrollElement,
  initialRange,
  rowsToJudge,
  runsScrollElementGrace,
  settleResetKey,
  type TableView,
} from "./logic.ts";
import { Message, RetryButton } from "./parts.tsx";
import { PrintTable } from "./print-table.tsx";
import { ScreenTable, type RowSource } from "./screen-table.tsx";
import { SlideGroupDiagnostics } from "./slide-table.tsx";
import { RetryHandoffContext, TableRoot, type RetryHandoff } from "./settle.tsx";
import { sparklineOf } from "./sparkline/column.ts";
import { CardView } from "./cards.tsx";
import { TableToolbar } from "./toolbar.tsx";
import { useDrawnHeight, type DrawnHeight } from "./drawn-height.tsx";
import { KeepReading, pagedBy } from "./reading-place.tsx";
import { useRowHeightProbe } from "./row-height.tsx";
import { rowHeightPx } from "../../internal/constants.ts";
import { useReplica } from "../../renderer/replica.tsx";
import { EmptySlot, ErrorSlot, LoadingSlot } from "../../ui/block-slots.tsx";

type TableProps = NonNullable<TableBlock["props"]>;

interface ViewProps {
  block: BlockComponentProps<TableProps | undefined>["block"];
  mode: string;
  target: string;
  tier: Tier;
  tableView: TableView;
  format: Formatters;
  messages: Messages;
  columns: Column[];
  /** Every column of the dataset: the group column and the row detail's columns need not be displayed. */
  allColumns?: readonly Column[] | undefined;
  /** `BlockEnvironment.domId`: the row detail's id derives from it. */
  domId?: string | undefined;
  scrollElement: HTMLElement | null | undefined;
  width: SpanWidth;
  /** Row density of the block environment (print copies always get comfortable). */
  density?: "comfortable" | "compact";
  reportSettled(status: SettleStatus): void;
  /** The height of the drawn body, kept while a `ref` table loads again. */
  drawn?: DrawnHeight;
}

type SlotProps = ViewProps & { data: DatasetState | undefined };

/** What the group, the conditional formats and the row detail need from the block and the dataset. */
function rowFeatures(view: ViewProps) {
  const props = view.block.props;
  return {
    allColumns: view.allColumns,
    groupBy: props?.groupBy,
    conditionalFormats: props?.conditionalFormats,
    rowDetailColumns: props?.rowDetail?.columns,
    blockId: view.block.id,
    domId: view.domId,
  };
}

/**
 * Mount point of the table toolbar (CSV export, view toggle), above the rows. The mobile sort select
 * is not here: it renders inside `TableCardViewSlot`.
 */
export function TableToolbarSlot(props: SlotProps): ReactNode {
  return <TableToolbar {...props} />;
}

/**
 * Mount point of the card view, which replaces the rows when the view is "cards". The mobile sort
 * select renders inside it. It also reports the settled status (`reportSettled`), as the row views
 * do.
 */
export function TableCardViewSlot({ data, ...view }: SlotProps): ReactNode {
  // `tableViewOf` never picks cards without data or for print: `Table()` draws those itself.
  if (data === undefined || data.kind === "print") return null;
  return (
    <CardView
      data={data}
      columns={view.columns}
      tier={view.tier}
      format={view.format}
      messages={view.messages}
      label={view.block.title}
      scrollElement={view.scrollElement}
      width={view.width}
      reportSettled={view.reportSettled}
      resetKey={resetKeyOf(view, data)}
      loading={
        <CardsLoading
          title={view.block.title}
          messages={view.messages}
          rowHeight={rowHeightPx(view.density ?? "comfortable")}
          drawnHeight={view.drawn?.height}
        />
      }
      drawn={view.drawn}
      totalRow={view.block.props?.totalRow}
      dataset={view.block.dataset}
      {...rowFeatures(view)}
    />
  );
}

/**
 * Which view the table draws: cards only on a narrow screen, for a `mobile: "cards"` table with data
 * whose cards can all be scrolled to. While the row count is unknown (a first load), rows: the table
 * may turn out too long for cards.
 */
function tableViewOf(
  data: DatasetState | undefined,
  tier: Tier,
  target: string,
  mobile: TableProps["mobile"],
  rowCount: number | undefined,
  columnCount: number,
): TableView {
  const cards =
    data !== undefined &&
    data.kind !== "print" &&
    tier === "narrow" &&
    target === "screen" &&
    mobile === "cards" &&
    rowCount !== undefined &&
    cardListFits(rowCount, columnCount);
  return cards ? "cards" : "rows";
}

/** Rows of the dataset, as far as known (`knownRowCount`). */
function useKnownRowCount(
  dataset: string | undefined,
  data: DatasetState | undefined,
): number | undefined {
  let current: number | undefined;
  if (data?.kind === "inline") current = data.rows.length;
  else if (data?.kind === "ref") current = data.total;
  const [last, setLast] = useState(() => knownRowCount(undefined, dataset, current));
  const next = knownRowCount(last, dataset, current);
  if (next.dataset !== last.dataset || next.count !== last.count) setLast(next);
  return next.count;
}

/**
 * A host scroll container that is `null` is "not attached yet": the table waits for it, showing its unsettled
 * placeholder and holding the ready signal for up to SCROLL_ELEMENT_GRACE_MS. If it is still `null` after the
 * grace, the table scrolls inside its own block instead and keeps doing so for the life of the mount,
 * even if the element attaches later (no remount).
 * The grace only runs while the block really waits for the element: narrow tier, virtual rows on screen.
 */
function useScrollElementWithGrace(
  tier: Tier,
  scrollElement: HTMLElement | null | undefined,
  data: DatasetState | undefined,
): HTMLElement | null | undefined {
  const [fellBack, setFellBack] = useState(false);
  const runs = runsScrollElementGrace(tier, scrollElement, fellBack, data);
  useEffect(() => {
    if (!runs) return;
    const timer = setTimeout(() => setFellBack(true), SCROLL_ELEMENT_GRACE_MS);
    return () => clearTimeout(timer);
  }, [runs]);
  return effectiveScrollElement(scrollElement, fellBack);
}

export function Table({
  block,
  data,
  mode,
  target,
  tier,
  format,
  reportSettled,
}: BlockComponentProps<TableProps | undefined>) {
  const env = useBlockEnvironment();
  const { messages, width } = env;
  const scrollElement = useScrollElementWithGrace(tier, env.scrollElement, data);
  // A retry press outlives the view it was made in (see `RetryHandoffContext`).
  const handoffRef = useRef<RetryHandoff | null>(null);
  // `data.columns` is what a transform's `pick` leaves; the group column, conditional formats, row
  // detail, subtotals and sparklines still read every column of the dataset.
  const allColumns = allColumnsOf(data);
  const columns = displayedColumns(
    block.props?.columns,
    data?.columns ?? [],
    block.props?.sparklines,
    allColumns ?? data?.columns,
  );
  const drawn = useDrawnHeight();
  const rowCount = useKnownRowCount(block.dataset, data);
  const tableView = tableViewOf(data, tier, target, block.props?.mobile, rowCount, columns.length);
  const view: ViewProps = {
    block,
    mode,
    target,
    tier,
    tableView,
    format,
    messages,
    columns,
    allColumns,
    domId: env.domId,
    scrollElement,
    width,
    density: env.density,
    reportSettled,
    drawn,
  };
  let content;
  if (data === undefined) {
    // Unusable data (the frame normally shows its own fallback): still settle.
    content = (
      <TableRoot
        next={decideSettle(undefined)}
        resetKey="no-data"
        data={data}
        width={width}
        reportSettled={reportSettled}
      >
        <ErrorSlot>
          <Message>{messages.error}</Message>
        </ErrorSlot>
      </TableRoot>
    );
  } else if (data.kind === "print") {
    content = <PrintView {...view} data={data} />;
  } else if (data.kind === "ref") {
    content = <RefView {...view} data={data} />;
  } else {
    content = <InlineView {...view} data={data} />;
  }
  // The CSV has no sparkline columns (m4.md §3.10): they are pictures of other columns.
  const csvColumns = view.columns.filter((column) => !sparklineOf(column));
  // With nothing but sparklines the file would be empty, so there is no button. (No columns at all is a
  // dataset still loading: the toolbar stays, or a running export would be dropped.)
  const onlySparklines = view.columns.length > 0 && csvColumns.length === 0;
  return (
    <Card title={block.title} description={presentText(block.description)}>
      {!onlySparklines && <TableToolbarSlot {...view} columns={csvColumns} data={data} />}
      <RetryHandoffContext.Provider value={handoffRef}>
        {tableView === "cards" ? <TableCardViewSlot {...view} data={data} /> : content}
      </RetryHandoffContext.Provider>
    </Card>
  );
}

function resetKeyOf(view: ViewProps, data: DatasetState): string {
  return settleResetKey({
    dataset: view.block.dataset,
    sort: data.kind === "print" ? [] : data.sort,
    mode: view.mode,
    target: view.target,
    tier: view.tier,
    view: view.tableView,
    kind: data.kind,
    // what is shown, not only the data status: ready -> empty (no rows) starts a new latch too
    status: `${data.status}|${displayState(data)}`,
  });
}

function Loading({
  title,
  messages,
  rowHeight = rowHeightPx("comfortable"),
  drawnHeight,
}: {
  title: string | undefined;
  messages: Messages;
  /** Absent where the height is fixed (print and slides). */
  rowHeight?: number | undefined;
  /** What the body measured when it was last drawn: a later load keeps it. */
  drawnHeight?: number | undefined;
}) {
  // A replica loads beside others: it takes the drawn height, so that nothing moves (S21).
  const inReplica = useReplica() !== undefined;
  const first = inReplica ? scrollerMaxHeightPx(rowHeight) : skeletonHeightPx(rowHeight);
  const height = drawnHeight ?? first;
  return (
    <LoadingSlot>
      <LoadingStatus title={title} messages={messages} height={height} />
    </LoadingSlot>
  );
}

/**
 * The skeleton of a `mobile: "cards"` table. While the row count is unknown the table is drawn as rows,
 * so this skeleton takes over from theirs and follows the variable like it; the cards do not.
 */
function CardsLoading(props: Parameters<typeof Loading>[0]) {
  const { height, probe } = useRowHeightProbe();
  return (
    // One box: the probe beside the skeleton would take a gap of its own in the cards' column.
    <div>
      <Loading {...props} rowHeight={height ?? props.rowHeight} />
      {probe}
    </div>
  );
}

// ---------------------------------------------------------------------------------------
// Print
// ---------------------------------------------------------------------------------------

function PrintView(view: ViewProps & { data: PrintDatasetState }) {
  const { data, messages, columns, format, width, reportSettled } = view;
  const groupBy = view.block.props?.groupBy;
  // A stack's column may be narrower than the block's width says (containers/stack.tsx).
  const column = useContext(PrintColumnWidth);
  return (
    <TableRoot
      next={decideSettle(data)}
      resetKey={resetKeyOf(view, data)}
      data={data}
      width={width}
      reportSettled={reportSettled}
      messages={messages}
    >
      {groupBy !== undefined && view.mode === "slides" && view.target === "screen" && (
        <SlideGroupDiagnostics
          blockId={view.block.id}
          dataset={view.block.dataset}
          columns={view.allColumns ?? columns}
          groupBy={groupBy}
        />
      )}
      {displayState(data) === "loading" && data.complete ? (
        <Loading title={view.block.title} messages={messages} />
      ) : (
        <PrintTable
          data={data}
          columns={columns}
          format={format}
          messages={messages}
          totalRow={view.block.props?.totalRow}
          dataset={view.block.dataset}
          allColumns={view.allColumns}
          groupBy={view.block.props?.groupBy}
          conditionalFormats={view.block.props?.conditionalFormats}
          rowDetail={view.block.props?.rowDetail}
          // A printed slide page may be wider: taking A4 portrait is then on the safe side.
          availableWidth={
            view.target === "print"
              ? Math.min(printWidthPx(width), column ?? Number.POSITIVE_INFINITY)
              : undefined
          }
        />
      )}
    </TableRoot>
  );
}

// ---------------------------------------------------------------------------------------
// Screen: inline
// ---------------------------------------------------------------------------------------

function InlineView(view: ViewProps & { data: InlineDatasetState }) {
  const { data, messages, columns, format, tier, scrollElement, width, reportSettled, block } =
    view;
  const { height, atMount, probe } = useRowHeightProbe();
  const rowHeight = height ?? rowHeightPx(view.density ?? "comfortable");
  const source: RowSource = {
    kind: "inline",
    total: data.rows.length,
    rows: data.rows,
    getRow: (index) => {
      const row = data.rows[index];
      return row ? { state: "loaded", row } : { state: "pending" };
    },
    ensureRange: () => {},
    retry: () => {},
  };
  // Host scroll container not attached yet: wait without settling.
  const waiting =
    displayState(data) === "table" &&
    awaitsScrollElement(tier, scrollElement, "inline", source.total);
  return (
    <TableRoot
      next={waiting ? undefined : decideSettle(data)}
      resetKey={resetKeyOf(view, data)}
      data={data}
      width={width}
      reportSettled={reportSettled}
      messages={messages}
    >
      <KeepReading rowHeight={rowHeight} atMount={atMount} scroller={pagedBy(tier, scrollElement)}>
        {waiting ? (
          <Loading title={view.block.title} messages={messages} rowHeight={rowHeight} />
        ) : displayState(data) === "empty" ? (
          <EmptySlot>
            <Message>{messages.empty}</Message>
          </EmptySlot>
        ) : (
          <ScreenTable
            source={source}
            columns={columns}
            sort={data.sort}
            setSort={data.setSort}
            tier={tier}
            format={format}
            messages={messages}
            label={block.title}
            scrollElement={scrollElement}
            requestKey=""
            totalRow={block.props?.totalRow}
            dataset={block.dataset}
            frozenColumns={block.props?.frozenColumns}
            rowHeight={rowHeight}
            {...rowFeatures(view)}
          />
        )}
      </KeepReading>
      {probe}
    </TableRoot>
  );
}

// ---------------------------------------------------------------------------------------
// Screen: ref
// ---------------------------------------------------------------------------------------

function RefView(view: ViewProps & { data: RefDatasetState }) {
  const { data, messages, columns, format, tier, scrollElement, width, reportSettled, block } =
    view;
  const resetKey = resetKeyOf(view, data);
  // The table judges the range it renders NOW (a far scroll may evict the first rows); the latch in
  // TableRoot is final. Without a rendered range (the virtualiser measured a size of 0) the range
  // requested while loading is judged, so the block never waits for a range that will not come.
  const [shown, setShown] = useState<{ key: string; range: [number, number] } | null>(null);
  const range = shown && shown.key === resetKey ? shown.range : undefined;
  const hasRange = range !== undefined;
  const visibleRows = rowsToJudge(range, data.total, data.getRow);

  // The data layer does not fetch by itself: ask for the first rows while the status is "loading".
  const latestEnsure = useRef(data.ensureRange);
  useEffect(() => {
    latestEnsure.current = data.ensureRange;
  });
  // oxlint-disable react/exhaustive-deps -- `data.total` only seeds the first range; asking again on every change of total would refetch
  useEffect(() => {
    // Also when ready without a rendered range: the first rows must be requested by someone.
    if (data.status === "loading" || (data.status === "ready" && !hasRange))
      latestEnsure.current(...initialRange(data.total));
  }, [data.status, resetKey, hasRange]);
  // oxlint-enable react/exhaustive-deps

  const source: RowSource = {
    kind: "ref",
    total: data.total ?? 0,
    getRow: data.getRow,
    ensureRange: data.ensureRange,
    retry: data.retry,
  };
  const state = displayState(data);
  const waiting =
    state === "table" && awaitsScrollElement(tier, scrollElement, "ref", source.total);
  const loading = state === "loading" || waiting;
  const { height, atMount, probe } = useRowHeightProbe();
  const rowHeight = height ?? rowHeightPx(view.density ?? "comfortable");
  // The row height of the rows last drawn: their measured height does not serve another one.
  const [drawnAt, setDrawnAt] = useState<number>();
  if (state === "table" && !waiting && drawnAt !== rowHeight) setDrawnAt(rowHeight);
  let body;
  if (loading)
    body = (
      <Loading
        title={view.block.title}
        messages={messages}
        rowHeight={rowHeight}
        drawnHeight={
          drawnAt === undefined || drawnAt === rowHeight ? view.drawn?.height : undefined
        }
      />
    );
  else if (state === "error")
    body = (
      <ErrorSlot retry={data.retry}>
        <Message>{messages.error}</Message>
        <RetryButton onClick={data.retry} label={retryName(view.block.title, messages)}>
          {messages.retry}
        </RetryButton>
      </ErrorSlot>
    );
  else if (state === "empty")
    body = (
      <EmptySlot>
        <Message>{messages.empty}</Message>
      </EmptySlot>
    );
  else
    body = (
      <ScreenTable
        source={source}
        columns={columns}
        sort={data.sort}
        setSort={data.setSort}
        tier={tier}
        format={format}
        messages={messages}
        label={block.title}
        scrollElement={scrollElement}
        requestKey={`${data.status}|${resetKey}`}
        totalRow={block.props?.totalRow}
        dataset={block.dataset}
        frozenColumns={block.props?.frozenColumns}
        rowHeight={rowHeight}
        {...rowFeatures(view)}
        onRange={(next) =>
          setShown((prev) =>
            prev && prev.key === resetKey && prev.range[0] === next[0] && prev.range[1] === next[1]
              ? prev
              : { key: resetKey, range: next },
          )
        }
      />
    );
  return (
    <TableRoot
      next={waiting ? undefined : decideSettle(data, visibleRows)}
      resetKey={resetKey}
      data={data}
      width={width}
      reportSettled={reportSettled}
      messages={messages}
      // Only rows are measured: a skeleton, an error or an empty text would be taken as their height.
      bodyRef={state === "table" && !waiting ? view.drawn?.ref : undefined}
    >
      <KeepReading rowHeight={rowHeight} atMount={atMount} scroller={pagedBy(tier, scrollElement)}>
        {body}
      </KeepReading>
      {probe}
    </TableRoot>
  );
}
