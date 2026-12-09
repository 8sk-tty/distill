// Screen variant of the table: inline and ref data, plain rows or virtual rows, two scroll paths
// (the block's own inner scroller, or the host's `scrollElement`).
import { useVirtualizer, type Range } from "@tanstack/react-virtual";
import { useEffect, useLayoutEffect, useRef, useState, type Ref } from "react";
import { OVERSCAN_ROWS, ROW_HEIGHT_PX } from "../../internal/constants.ts";
import type { Messages } from "../../internal/contracts.ts";
import type { Column, Formatters, RowState, SortSpec, Tier } from "../../types.ts";
import { HEADER_HEIGHT_PX, SCROLLER_MAX_HEIGHT_PX } from "./constants.ts";
import {
  extractRowIndexes,
  nextSort,
  requestRangeFor,
  requestRows,
  shouldVirtualize,
} from "./logic.ts";
import { presentText } from "../present-text.ts";
import { DataRow, FailedRow, PendingRow, ScrollRegion, Spacer, TableElement } from "./parts.tsx";

/** What the screen table reads rows from: inline rows or a ref dataset behind `getRow`. */
export interface RowSource {
  kind: "inline" | "ref";
  total: number;
  getRow(index: number): RowState;
  ensureRange(start: number, end: number): void;
  retry(): void;
}

export interface ScreenTableProps {
  source: RowSource;
  columns: Column[];
  sort: readonly SortSpec[];
  setSort(sort: SortSpec[]): void;
  tier: Tier;
  format: Formatters;
  messages: Messages;
  /** Name of the scroll region (the block title). */
  label: string | undefined;
  scrollElement: HTMLElement | null | undefined;
  /** Changes when rows must be asked for again (status, sort). */
  requestKey: string;
  /** Called with every range handed to `ensureRange`. */
  onRange?: ((range: [number, number]) => void) | undefined;
}

const useIsoLayoutEffect = typeof window === "undefined" ? useEffect : useLayoutEffect;

export function ScreenTable(props: ScreenTableProps) {
  const { source, tier } = props;
  if (!shouldVirtualize(source.kind, source.total)) return <PlainTable {...props} />;
  if (tier === "narrow") {
    // `null` = the host's scroll container is not attached yet: the views wait (until their grace is over,
    // after which they pass `undefined`, for good) and never mount this.
    if (props.scrollElement === null) return null;
    // A host scroll container pages the rows; without one the narrow tier scrolls inside the block like wide.
    if (props.scrollElement)
      return <ElementPagedTable {...props} scrollElement={props.scrollElement} />;
  }
  return <InnerScrollTable {...props} />;
}

// ---------------------------------------------------------------------------------------
// Shared pieces
// ---------------------------------------------------------------------------------------

function RowView({
  source,
  index,
  columns,
  format,
  messages,
  virtual,
}: Pick<ScreenTableProps, "source" | "columns" | "format" | "messages"> & {
  index: number;
  virtual: boolean;
}) {
  const rowIndex = virtual ? index + 2 : undefined; // aria-rowindex: the header row is 1
  const state = source.getRow(index);
  if (state.state === "loaded")
    return <DataRow row={state.row} columns={columns} format={format} rowIndex={rowIndex} />;
  if (state.state === "failed")
    return (
      <FailedRow
        columnCount={columns.length}
        rowIndex={rowIndex}
        messages={messages}
        onRetry={source.retry}
      />
    );
  return <PendingRow columns={columns} rowIndex={rowIndex} />;
}

function VirtualBody({
  indexes,
  bodyRef,
  ...props
}: Pick<ScreenTableProps, "source" | "columns" | "format" | "messages"> & {
  indexes: readonly number[];
  bodyRef?: Ref<HTMLTableSectionElement>;
}) {
  const { source, columns } = props;
  const first = indexes[0] ?? 0;
  const last = indexes.at(-1) ?? -1;
  return (
    <tbody ref={bodyRef}>
      <Spacer height={first * ROW_HEIGHT_PX} columnCount={columns.length} />
      {indexes.map((index) => (
        <RowView key={index} {...props} index={index} virtual />
      ))}
      <Spacer
        height={Math.max(0, source.total - 1 - last) * ROW_HEIGHT_PX}
        columnCount={columns.length}
      />
    </tbody>
  );
}

/** Asks the data layer for the rendered rows, from an effect, whenever the range changes. */
function useRangeRequest(
  props: Pick<ScreenTableProps, "source" | "requestKey" | "onRange">,
  indexes: readonly number[],
) {
  const latest = useRef({ props, indexes });
  useEffect(() => {
    latest.current = { props, indexes };
  });
  const range = requestRangeFor(indexes, props.source.total);
  const start = range?.[0];
  const end = range?.[1];
  useEffect(() => {
    if (start === undefined || end === undefined) return;
    const { props: p, indexes: i } = latest.current;
    const asked = requestRows(p.source.ensureRange, i, p.source.total);
    if (asked) p.onRange?.(asked);
  }, [start, end, props.requestKey]);
}

const rangeExtractor = (range: Range) => extractRowIndexes(range);

// ---------------------------------------------------------------------------------------
// Plain rows (inline, total <= VIRTUALIZE_ABOVE_ROWS). No virtualiser, no inner vertical scroll.
// ---------------------------------------------------------------------------------------

function PlainTable(props: ScreenTableProps) {
  const { source, columns, sort, setSort, messages } = props;
  const label = presentText(props.label) ?? messages.tableRegion;
  const rows: number[] = [];
  for (let i = 0; i < source.total; i++) rows.push(i);
  return (
    <ScrollRegion label={label} className="ds:overflow-x-auto">
      <TableElement
        columns={columns}
        sort={sort}
        onSort={(field) => setSort(nextSort(sort, field))}
        sortByLabel={messages.sortBy}
      >
        <tbody>
          {rows.map((index) => (
            <RowView key={index} {...props} index={index} virtual={false} />
          ))}
        </tbody>
      </TableElement>
    </ScrollRegion>
  );
}

// ---------------------------------------------------------------------------------------
// Virtual rows without a host scroll container (every tier): the body is an inner vertical scroller of a fixed max height.
// ---------------------------------------------------------------------------------------

function InnerScrollTable(props: ScreenTableProps) {
  const { source, columns, sort, setSort, messages } = props;
  const label = presentText(props.label) ?? messages.tableRegion;
  const scrollerRef = useRef<HTMLDivElement>(null);
  // oxlint-disable-next-line react/incompatible-library -- TanStack Virtual returns functions that cannot be memoized; React Compiler is not used here
  const virtualizer = useVirtualizer({
    count: source.total,
    getScrollElement: () => scrollerRef.current,
    estimateSize: () => ROW_HEIGHT_PX,
    overscan: OVERSCAN_ROWS,
    rangeExtractor,
    // The sticky header sits above row 0 inside the same scroll element.
    scrollMargin: HEADER_HEIGHT_PX,
    initialRect: { width: 0, height: SCROLLER_MAX_HEIGHT_PX },
  });
  const indexes = virtualizer.getVirtualItems().map((item) => item.index);
  useRangeRequest(props, indexes);
  return (
    <ScrollRegion
      label={label}
      className="ds:relative ds:overflow-auto"
      style={{ maxHeight: SCROLLER_MAX_HEIGHT_PX }}
      regionRef={scrollerRef}
    >
      <TableElement
        columns={columns}
        sort={sort}
        onSort={(field) => setSort(nextSort(sort, field))}
        sortByLabel={messages.sortBy}
        sticky
        rowCount={source.total}
      >
        <VirtualBody indexes={indexes} {...props} />
      </TableElement>
    </ScrollRegion>
  );
}

// ---------------------------------------------------------------------------------------
// Virtual rows, narrow tier with a host `scrollElement`: no inner vertical scroll. The host element
// scrolls; the table scrolls horizontally inside its own wrapper.
// ---------------------------------------------------------------------------------------

/** Offset of the first body row inside the host's `scrollElement`. */
function useScrollMargin(
  bodyRef: { current: HTMLElement | null },
  scrollElement: HTMLElement,
): number {
  const [margin, setMargin] = useState(0);
  const measureRef = useRef<() => void>(() => {});
  // Re-measured after every commit (cheap, guarded: state only changes with the value).
  useIsoLayoutEffect(() => {
    measureRef.current = () => {
      const body = bodyRef.current;
      if (!body) return;
      const top = body.getBoundingClientRect().top;
      const next =
        top -
        scrollElement.getBoundingClientRect().top -
        scrollElement.clientTop +
        scrollElement.scrollTop;
      setMargin((prev) => (Math.abs(prev - next) < 1 ? prev : Math.round(next)));
    };
    measureRef.current();
  });
  // Window resize and layout changes around the table. A scroll element's own scroll never changes
  // the margin (it is measured relative to its content), so there is no scroll listener.
  useEffect(() => {
    const measure = () => measureRef.current();
    window.addEventListener("resize", measure);
    const observer =
      typeof ResizeObserver === "undefined" ? undefined : new ResizeObserver(measure);
    observer?.observe(document.body);
    observer?.observe(scrollElement);
    if (scrollElement.firstElementChild) observer?.observe(scrollElement.firstElementChild);
    return () => {
      window.removeEventListener("resize", measure);
      observer?.disconnect();
    };
  }, [scrollElement]);
  return margin;
}

function PagedTable({
  indexes,
  bodyRef,
  ...props
}: ScreenTableProps & { indexes: readonly number[]; bodyRef: Ref<HTMLTableSectionElement> }) {
  const { source, columns, sort, setSort, messages } = props;
  const label = presentText(props.label) ?? messages.tableRegion;
  useRangeRequest(props, indexes);
  return (
    <ScrollRegion label={label} className="ds:overflow-x-auto">
      <TableElement
        columns={columns}
        sort={sort}
        onSort={(field) => setSort(nextSort(sort, field))}
        sortByLabel={messages.sortBy}
        rowCount={source.total}
      >
        <VirtualBody indexes={indexes} bodyRef={bodyRef} {...props} />
      </TableElement>
    </ScrollRegion>
  );
}

function ElementPagedTable(props: ScreenTableProps & { scrollElement: HTMLElement }) {
  const { scrollElement } = props;
  const bodyRef = useRef<HTMLTableSectionElement>(null);
  const scrollMargin = useScrollMargin(bodyRef, scrollElement);
  // oxlint-disable-next-line react/incompatible-library -- TanStack Virtual returns functions that cannot be memoized; React Compiler is not used here
  const virtualizer = useVirtualizer({
    count: props.source.total,
    getScrollElement: () => scrollElement,
    estimateSize: () => ROW_HEIGHT_PX,
    overscan: OVERSCAN_ROWS,
    rangeExtractor,
    scrollMargin,
  });
  const indexes = virtualizer.getVirtualItems().map((item) => item.index);
  return <PagedTable {...props} indexes={indexes} bodyRef={bodyRef} />;
}
