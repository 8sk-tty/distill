// Screen variant of the table: inline and ref data, plain rows or virtual rows, two scroll paths
// (the block's own inner scroller, or the host's `scrollElement`).
import { useRef, type Ref } from "react";
import { rowHeightPx } from "../../internal/constants.ts";
import type { Messages } from "../../internal/contracts.ts";
import type { Column, Formatters, RowState, SortSpec, Tier } from "../../types.ts";
import { HEADER_HEIGHT_PX, scrollerMaxHeightPx } from "./constants.ts";
import { nextSort, shouldVirtualize } from "./logic.ts";
import { presentText } from "../present-text.ts";
import {
  DataRow,
  FailedRow,
  frozenOffsets,
  frozenWidthPx,
  PendingRow,
  ScrollRegion,
  Spacer,
  TableElement,
} from "./parts.tsx";
import { TotalBody, useShownTotalRow, type TotalRowSpec } from "./total.tsx";
import { useHostScrollRows, useInnerScrollRows, useRangeRequest } from "./virtual-rows.ts";

// The header never leaves the view, but it sits inside the scroll padding, so focusing one of its
// buttons would make the browser scroll to get it out: the padding goes while such a button has the
// focus. Not `scroll-margin` on the buttons, which would change how the page scrolls to them too.
const NO_TOP_PADDING_FOR_HEADER_FOCUS = "ds:has-[thead_:focus]:scroll-pt-0!";
const NO_START_PADDING_FOR_FROZEN_FOCUS = "ds:has-[th[data-distill-frozen]_:focus]:scroll-ps-0!";

/** A scroll region's classes: `base`, plus what frozen columns need. */
const regionClass = (base: string, frozen: readonly number[]) =>
  frozen.length ? `${base} ${NO_START_PADDING_FOR_FROZEN_FOCUS}` : base;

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
  /** `block.props.totalRow` as written. */
  totalRow?: TotalRowSpec | undefined;
  /** Dataset id: filtering it hides the total row. */
  dataset?: string | undefined;
  /** `block.props.frozenColumns` as written (not clamped yet). */
  frozenColumns?: number | undefined;
  /** Row density of the block environment (`comfortable` when absent). */
  density?: "comfortable" | "compact" | undefined;
}

/** What the row layouts get on top of the table's props. */
type LayoutProps = ScreenTableProps & {
  /** The total row to draw now (undefined: none, or hidden). */
  total: TotalRowSpec | undefined;
  /** Inline-start offsets of the frozen columns. */
  frozen: readonly number[];
  /** The density's row height (`rowHeightPx`). */
  rowHeight: number;
  /** The inner scroller's max height at that density. */
  scrollerMaxHeight: number;
};

export function ScreenTable(props: ScreenTableProps) {
  // Nothing is frozen on the narrow tier: the frozen columns can be wider than a phone screen, and
  // the other columns would be out of reach.
  const frozen = frozenOffsets(
    props.columns,
    props.tier === "narrow" ? undefined : props.frozenColumns,
  );
  // A hook, not a wrapper element: a table gaining or losing its total row must not remount
  // (the scroll position would be lost).
  const total = useShownTotalRow(props.totalRow, props.dataset);
  const density = props.density ?? "comfortable";
  return (
    <TableLayout
      {...props}
      frozen={frozen}
      total={total}
      rowHeight={rowHeightPx(density)}
      scrollerMaxHeight={scrollerMaxHeightPx(density)}
    />
  );
}

function TableLayout(props: LayoutProps) {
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
  frozen,
  rowHeight,
  virtual,
}: Pick<LayoutProps, "source" | "columns" | "format" | "messages" | "frozen" | "rowHeight"> & {
  index: number;
  virtual: boolean;
}) {
  const rowIndex = virtual ? index + 2 : undefined; // aria-rowindex: the header row is 1
  const state = source.getRow(index);
  if (state.state === "loaded")
    return (
      <DataRow
        row={state.row}
        columns={columns}
        format={format}
        rowIndex={rowIndex}
        frozen={frozen}
        rowHeight={rowHeight}
      />
    );
  if (state.state === "failed")
    return (
      <FailedRow
        columnCount={columns.length}
        rowIndex={rowIndex}
        messages={messages}
        onRetry={source.retry}
        rowHeight={rowHeight}
      />
    );
  return <PendingRow columns={columns} rowIndex={rowIndex} frozen={frozen} rowHeight={rowHeight} />;
}

function VirtualBody({
  indexes,
  bodyRef,
  ...props
}: Pick<LayoutProps, "source" | "columns" | "format" | "messages" | "frozen" | "rowHeight"> & {
  indexes: readonly number[];
  bodyRef?: Ref<HTMLTableSectionElement>;
}) {
  const { source, columns, rowHeight } = props;
  const first = indexes[0] ?? 0;
  const last = indexes.at(-1) ?? -1;
  return (
    <tbody ref={bodyRef}>
      <Spacer height={first * rowHeight} columnCount={columns.length} />
      {indexes.map((index) => (
        <RowView key={index} {...props} index={index} virtual />
      ))}
      <Spacer
        height={Math.max(0, source.total - 1 - last) * rowHeight}
        columnCount={columns.length}
      />
    </tbody>
  );
}

// ---------------------------------------------------------------------------------------
// Plain rows (inline, total <= VIRTUALIZE_ABOVE_ROWS). No virtualiser, no inner vertical scroll.
// ---------------------------------------------------------------------------------------

function PlainTable(props: LayoutProps) {
  const { source, columns, sort, setSort, messages, format, total, frozen, rowHeight } = props;
  const label = presentText(props.label) ?? messages.tableRegion;
  const rows: number[] = [];
  for (let i = 0; i < source.total; i++) rows.push(i);
  return (
    <ScrollRegion
      label={label}
      className={regionClass("ds:overflow-x-auto", frozen)}
      // Scrolling something into view (keyboard focus) must stop clear of the frozen columns.
      style={{ scrollPaddingInlineStart: frozenWidthPx(columns, frozen) }}
    >
      <TableElement
        columns={columns}
        sort={sort}
        onSort={(field) => setSort(nextSort(sort, field))}
        sortByLabel={messages.sortBy}
        frozen={frozen}
      >
        <tbody>
          {rows.map((index) => (
            <RowView key={index} {...props} index={index} virtual={false} />
          ))}
        </tbody>
        {total && (
          <TotalBody
            totalRow={total}
            columns={columns}
            format={format}
            messages={messages}
            frozen={frozen}
            rowHeight={rowHeight}
          />
        )}
      </TableElement>
    </ScrollRegion>
  );
}

// ---------------------------------------------------------------------------------------
// Virtual rows without a host scroll container (every tier): the body is an inner vertical scroller of a fixed max height.
// ---------------------------------------------------------------------------------------

function InnerScrollTable(props: LayoutProps) {
  const { source, columns, sort, setSort, messages, format, total, frozen, rowHeight } = props;
  const label = presentText(props.label) ?? messages.tableRegion;
  const maxHeight = props.scrollerMaxHeight;
  const scrollerRef = useRef<HTMLDivElement>(null);
  const indexes = useInnerScrollRows({
    count: source.total,
    rowHeight,
    scrollerRef,
    // The sticky header sits above row 0 inside the same scroll element.
    scrollMargin: HEADER_HEIGHT_PX,
    initialHeight: maxHeight,
  });
  useRangeRequest(props, indexes);
  return (
    <ScrollRegion
      label={label}
      className={regionClass(
        `ds:relative ds:overflow-auto ${NO_TOP_PADDING_FOR_HEADER_FOCUS}`,
        frozen,
      )}
      // Scrolling something into view (keyboard focus) must stop clear of what stays put: the
      // sticky header, the pinned total row and the frozen columns.
      style={{
        maxHeight,
        scrollPaddingTop: HEADER_HEIGHT_PX,
        scrollPaddingBottom: total ? rowHeight : undefined,
        scrollPaddingInlineStart: frozenWidthPx(columns, frozen),
      }}
      regionRef={scrollerRef}
    >
      <TableElement
        columns={columns}
        sort={sort}
        onSort={(field) => setSort(nextSort(sort, field))}
        sortByLabel={messages.sortBy}
        sticky
        rowCount={source.total + (total ? 1 : 0)}
        frozen={frozen}
      >
        <VirtualBody indexes={indexes} {...props} />
        {total && (
          <TotalBody
            totalRow={total}
            columns={columns}
            format={format}
            messages={messages}
            rowIndex={source.total + 2}
            pinned
            frozen={frozen}
            rowHeight={rowHeight}
          />
        )}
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
}: LayoutProps & { indexes: readonly number[]; bodyRef: Ref<HTMLTableSectionElement> }) {
  const { source, columns, sort, setSort, messages, format, total, frozen, rowHeight } = props;
  const label = presentText(props.label) ?? messages.tableRegion;
  useRangeRequest(props, indexes);
  return (
    <ScrollRegion label={label} className="ds:overflow-x-auto">
      <TableElement
        columns={columns}
        sort={sort}
        onSort={(field) => setSort(nextSort(sort, field))}
        sortByLabel={messages.sortBy}
        rowCount={source.total + (total ? 1 : 0)}
        frozen={frozen}
      >
        <VirtualBody indexes={indexes} bodyRef={bodyRef} {...props} />
        {/* Not pinned: the horizontal scroll wrapper is the sticky container, and it never scrolls down. */}
        {total && (
          <TotalBody
            totalRow={total}
            columns={columns}
            format={format}
            messages={messages}
            rowIndex={source.total + 2}
            frozen={frozen}
            rowHeight={rowHeight}
          />
        )}
      </TableElement>
    </ScrollRegion>
  );
}

function ElementPagedTable(props: LayoutProps & { scrollElement: HTMLElement }) {
  const bodyRef = useRef<HTMLTableSectionElement>(null);
  const indexes = useHostScrollRows({
    count: props.source.total,
    rowHeight: props.rowHeight,
    scrollElement: props.scrollElement,
    bodyRef,
  });
  return <PagedTable {...props} indexes={indexes} bodyRef={bodyRef} />;
}
