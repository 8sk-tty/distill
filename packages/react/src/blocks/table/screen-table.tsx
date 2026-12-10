// Screen variant of the table: inline and ref data, plain rows or virtual rows, two scroll paths
// (the block's own inner scroller, or the host's `scrollElement`).
import { useRef, type Ref } from "react";
import { ROW_HEIGHT_PX } from "../../internal/constants.ts";
import type { Messages } from "../../internal/contracts.ts";
import type { Column, Formatters, RowState, SortSpec, Tier } from "../../types.ts";
import { HEADER_HEIGHT_PX, SCROLLER_MAX_HEIGHT_PX } from "./constants.ts";
import { nextSort, shouldVirtualize } from "./logic.ts";
import { presentText } from "../present-text.ts";
import { DataRow, FailedRow, PendingRow, ScrollRegion, Spacer, TableElement } from "./parts.tsx";
import { useHostScrollRows, useInnerScrollRows, useRangeRequest } from "./virtual-rows.ts";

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
  const indexes = useInnerScrollRows({
    count: source.total,
    rowHeight: ROW_HEIGHT_PX,
    scrollerRef,
    // The sticky header sits above row 0 inside the same scroll element.
    scrollMargin: HEADER_HEIGHT_PX,
    initialHeight: SCROLLER_MAX_HEIGHT_PX,
  });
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
  const bodyRef = useRef<HTMLTableSectionElement>(null);
  const indexes = useHostScrollRows({
    count: props.source.total,
    rowHeight: ROW_HEIGHT_PX,
    scrollElement: props.scrollElement,
    bodyRef,
  });
  return <PagedTable {...props} indexes={indexes} bodyRef={bodyRef} />;
}
