// Screen variant of the table: inline and ref data, plain rows or virtual rows, two scroll paths
// (the block's own inner scroller, or the host's `scrollElement`). What is drawn is an entry list
// (`display-rows.ts`): data rows, plus group headings and the open row detail, which count as rows too.
import { useMemo, useRef, type Ref } from "react";
import type { Messages } from "../../internal/contracts.ts";
import type { Column, Formatters, SortSpec, Tier } from "../../types.ts";
import { compileFormats, type CompiledFormats, type FormatRule } from "./conditional.ts";
import { rowHeightPx } from "../../internal/constants.ts";
import { HEADER_HEIGHT_PX, scrollerMaxHeightPx } from "./constants.ts";
import { detailId, detailItems, DetailRow } from "./detail.tsx";
import { groupCellBlank, type EntryList, type GroupBySpec } from "./display-rows.ts";
import { HeadingRow } from "./group.tsx";
import { useDisplayModel, type DetailState, type EntrySource } from "./model.ts";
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
import {
  FocusHandOver,
  useHostScrollRows,
  useInnerScrollRows,
  useRangeRequest,
  type VirtualWindow,
} from "./virtual-rows.ts";
import { useRowActivation } from "./row-click.ts";
import { useBlockClick } from "../../renderer/block-click.ts";

// The header never leaves the view, but it sits inside the scroll padding, so focusing one of its
// buttons would make the browser scroll to get it out: the padding goes while such a button has the
// focus. Not `scroll-margin` on the buttons, which would change how the page scrolls to them too.
const NO_TOP_PADDING_FOR_HEADER_FOCUS = "ds:has-[thead_:focus]:scroll-pt-0!";
const NO_START_PADDING_FOR_FROZEN_FOCUS = "ds:has-[th[data-distill-frozen]_:focus]:scroll-ps-0!";

/** A scroll region's classes: `base`, plus what frozen columns need. */
const regionClass = (base: string, frozen: readonly number[]) =>
  frozen.length ? `${base} ${NO_START_PADDING_FOR_FROZEN_FOCUS}` : base;

/** What the screen table reads rows from: inline rows or a ref dataset behind `getRow`. */
export interface RowSource extends EntrySource {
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
  /** Dataset id: filtering it hides the total row and the subtotals. */
  dataset?: string | undefined;
  /** `block.props.frozenColumns` as written (not clamped yet). */
  frozenColumns?: number | undefined;
  /** The density's row height, or the one `--distill-row-height` sets (row-height.tsx). Comfortable when absent. */
  rowHeight?: number | undefined;
  /** Every column of the dataset: the group column and the row detail's columns need not be displayed. */
  allColumns?: readonly Column[] | undefined;
  /** `block.props.groupBy` as written. */
  groupBy?: GroupBySpec | undefined;
  /** `block.props.conditionalFormats` as written. */
  conditionalFormats?: readonly FormatRule[] | undefined;
  /** `block.props.rowDetail.columns`: present when rows can be expanded. */
  rowDetailColumns?: readonly string[] | undefined;
  /** Block id, for what the table reports. */
  blockId?: string | undefined;
  /** The block's dom id (`BlockEnvironment.domId`): the detail row's id derives from it. */
  domId?: string | undefined;
}

/** What the row layouts get on top of the table's props. */
type LayoutProps = ScreenTableProps & {
  /** The total row to draw now (undefined: none, or hidden). */
  total: TotalRowSpec | undefined;
  /** Inline-start offsets of the frozen columns. */
  frozen: readonly number[];
  /** See `ScreenTableProps.rowHeight`. */
  rowHeight: number;
  /** The inner scroller's max height at that row height. */
  scrollerMaxHeight: number;
  /** What is drawn, in order. */
  list: EntryList;
  formats: CompiledFormats | undefined;
  groupColumn: Column | undefined;
  detail: DetailState | undefined;
};

export function ScreenTable(props: ScreenTableProps) {
  const rowHeight = props.rowHeight ?? rowHeightPx("comfortable");
  const { source, groupBy, dataset } = props;
  // Nothing is frozen on the narrow tier: the frozen columns can be wider than a phone screen, and
  // the other columns would be out of reach.
  const frozen = frozenOffsets(
    props.columns,
    props.tier === "narrow" ? undefined : props.frozenColumns,
  );
  // A hook, not a wrapper element: a table gaining or losing its total row must not remount
  // (the scroll position would be lost).
  const total = useShownTotalRow(props.totalRow, dataset);
  const allColumns = props.allColumns ?? props.columns;
  const formats = useMemo(
    () => compileFormats(props.conditionalFormats, allColumns),
    [props.conditionalFormats, allColumns],
  );
  const groupColumn = groupBy ? allColumns.find((c) => c.key === groupBy.field) : undefined;
  const { list, detail } = useDisplayModel({
    source,
    columns: props.columns,
    allColumns,
    groupBy,
    dataset,
    rowDetailColumns: props.rowDetailColumns,
    requestKey: props.requestKey,
    sort: props.sort,
    blockId: props.blockId,
  });

  return (
    <TableLayout
      {...props}
      frozen={frozen}
      total={total}
      rowHeight={rowHeight}
      scrollerMaxHeight={scrollerMaxHeightPx(rowHeight)}
      list={list}
      formats={formats}
      groupColumn={groupColumn}
      detail={detail}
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

type EntryViewProps = Pick<
  LayoutProps,
  | "source"
  | "columns"
  | "format"
  | "messages"
  | "frozen"
  | "rowHeight"
  | "list"
  | "formats"
  | "groupBy"
  | "groupColumn"
  | "allColumns"
  | "detail"
  | "domId"
  | "blockId"
>;

/** One entry of the list: a group heading, a data row (loaded, failed or pending), or the open row's detail. */
function EntryView({
  entryIndex,
  virtual,
  measure,
  ...props
}: EntryViewProps & {
  entryIndex: number;
  virtual: boolean;
  measure?: VirtualWindow["measure"];
}) {
  const { source, columns, format, messages, frozen, rowHeight, list, formats, groupBy, detail } =
    props;
  const rowActivation = useRowActivation(props.blockId);
  const entry = list.at(entryIndex);
  const rowIndex = virtual ? entryIndex + 2 : undefined; // aria-rowindex: the header row is 1
  if (entry.kind === "heading")
    return (
      <HeadingRow
        entry={entry}
        columns={columns}
        groupColumn={props.groupColumn}
        format={format}
        rowIndex={rowIndex}
        frozen={frozen}
        rowHeight={rowHeight}
      />
    );
  const state = source.getRow(entry.dataIndex);
  if (entry.kind === "detail") {
    if (state.state !== "loaded" || !detail) return null;
    return (
      <DetailRow
        id={detailId(props.domId, entry.dataIndex)}
        items={detailItems(state.row, detail.keys, props.allColumns ?? columns, format)}
        columnCount={columns.length}
        rowIndex={rowIndex}
        messages={messages}
        measureIndex={virtual ? entryIndex : undefined}
        measureRef={virtual ? measure : undefined}
      />
    );
  }
  if (state.state === "loaded") {
    const opened = detail?.openIndex === entry.dataIndex;
    return (
      <DataRow
        activate={rowActivation?.(state.row, entry.dataIndex)}
        row={state.row}
        columns={columns}
        format={format}
        rowIndex={rowIndex}
        frozen={frozen}
        rowHeight={rowHeight}
        formats={formats}
        blankColumn={
          groupBy &&
          source.kind === "ref" &&
          groupCellBlank(
            groupBy.field,
            props.groupColumn?.type ?? "string",
            entry.dataIndex,
            source.getRow,
          )
            ? groupBy.field
            : undefined
        }
        toggle={
          detail && {
            expanded: opened,
            controls: detailId(props.domId, entry.dataIndex),
            label: opened ? messages.collapseRow : messages.expandRow,
            onToggle: () => detail.toggle(entry.dataIndex),
          }
        }
      />
    );
  }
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
  win,
  bodyRef,
  ...props
}: EntryViewProps & {
  win: VirtualWindow;
  bodyRef?: Ref<HTMLTableSectionElement>;
}) {
  const { columns, list } = props;
  return (
    <tbody ref={bodyRef}>
      <Spacer height={win.before} columnCount={columns.length} />
      {win.indexes.map((entryIndex) => (
        <EntryView
          key={list.keyAt(entryIndex)}
          {...props}
          entryIndex={entryIndex}
          virtual
          measure={win.measure}
        />
      ))}
      <Spacer height={win.after} columnCount={columns.length} />
    </tbody>
  );
}

/** The data rows the drawn entries stand for, for the data layer (headings and details are not rows). */
function dataIndexesOf(list: EntryList, win: VirtualWindow): number[] {
  return win.indexes.map((entryIndex) => list.dataIndexAt(entryIndex));
}

// ---------------------------------------------------------------------------------------
// Plain rows (inline, total <= VIRTUALIZE_ABOVE_ROWS). No virtualiser, no inner vertical scroll.
// ---------------------------------------------------------------------------------------

function PlainTable(props: LayoutProps) {
  const { columns, sort, setSort, messages, format, total, frozen, rowHeight, list } = props;
  const label = presentText(props.label) ?? messages.tableRegion;
  const entries: number[] = [];
  for (let i = 0; i < list.count; i++) entries.push(i);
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
          {entries.map((entryIndex) => (
            <EntryView
              key={list.keyAt(entryIndex)}
              {...props}
              entryIndex={entryIndex}
              virtual={false}
            />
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
  const { columns, sort, setSort, messages, format, total, frozen, rowHeight, list } = props;
  const label = presentText(props.label) ?? messages.tableRegion;
  const maxHeight = props.scrollerMaxHeight;
  const scrollerRef = useRef<HTMLDivElement>(null);
  const win = useInnerScrollRows({
    list,
    rowHeight,
    scrollerRef,
    // The sticky header sits above row 0 inside the same scroll element.
    scrollMargin: HEADER_HEIGHT_PX,
    initialHeight: maxHeight,
    keepPosition: true,
  });
  useRangeRequest(props, dataIndexesOf(list, win));
  const clickable = useBlockClick() !== undefined;
  return (
    <FocusHandOver within={scrollerRef} enabled={clickable} rowHeight={rowHeight}>
      <ScrollRegion
        label={label}
        className={regionClass(
          `ds:relative ds:overflow-auto ds:[overflow-anchor:none] ${NO_TOP_PADDING_FOR_HEADER_FOCUS}`,
          frozen,
        )}
        // Scrolling something into view (keyboard focus) must stop clear of what stays put: the
        // sticky header, the pinned total row and the frozen columns.
        style={{
          maxHeight,
          // 1px more than the header row: its collapsed bottom border lies over the rows as well.
          scrollPaddingTop: HEADER_HEIGHT_PX + 1,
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
          rowCount={list.count + (total ? 1 : 0)}
          frozen={frozen}
        >
          <VirtualBody win={win} {...props} />
          {total && (
            <TotalBody
              totalRow={total}
              columns={columns}
              format={format}
              messages={messages}
              rowIndex={list.count + 2}
              pinned
              frozen={frozen}
              rowHeight={rowHeight}
            />
          )}
        </TableElement>
      </ScrollRegion>
    </FocusHandOver>
  );
}

// ---------------------------------------------------------------------------------------
// Virtual rows, narrow tier with a host `scrollElement`: no inner vertical scroll. The host element
// scrolls; the table scrolls horizontally inside its own wrapper.
// ---------------------------------------------------------------------------------------

function PagedTable({
  win,
  bodyRef,
  ...props
}: LayoutProps & { win: VirtualWindow; bodyRef: Ref<HTMLTableSectionElement> }) {
  const { columns, sort, setSort, messages, format, total, frozen, rowHeight, list } = props;
  const label = presentText(props.label) ?? messages.tableRegion;
  useRangeRequest(props, dataIndexesOf(list, win));
  return (
    <ScrollRegion label={label} className="ds:overflow-x-auto">
      <TableElement
        columns={columns}
        sort={sort}
        onSort={(field) => setSort(nextSort(sort, field))}
        sortByLabel={messages.sortBy}
        rowCount={list.count + (total ? 1 : 0)}
        frozen={frozen}
      >
        <VirtualBody win={win} bodyRef={bodyRef} {...props} />
        {/* Not pinned: the horizontal scroll wrapper is the sticky container, and it never scrolls down. */}
        {total && (
          <TotalBody
            totalRow={total}
            columns={columns}
            format={format}
            messages={messages}
            rowIndex={list.count + 2}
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
  const win = useHostScrollRows({
    list: props.list,
    rowHeight: props.rowHeight,
    scrollElement: props.scrollElement,
    bodyRef,
    keepPosition: true,
  });
  const clickable = useBlockClick() !== undefined;
  return (
    <FocusHandOver within={bodyRef} enabled={clickable} rowHeight={props.rowHeight}>
      <PagedTable {...props} win={win} bodyRef={bodyRef} />
    </FocusHandOver>
  );
}
