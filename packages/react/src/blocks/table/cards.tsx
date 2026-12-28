// Card view of the table block (`mobile: "cards"`, narrow tier on screen): one card per row. The list is
// the entry list of the row view (`model.ts`, `display-rows.ts`): the cards, the group headings of an
// inline dataset (the group, then one line per column that has subtotals) and the detail of the one open
// row (one more list item, under its card). A card has a fixed height (one line per column) and so has a
// heading, so virtual cards use the same windowing as virtual rows, and the open detail is measured, as it is there. A line has the
// look of the cell it shows (conditional tone and bar, `conditional.ts`). Like the row
// views it only calls `setSort`, `ensureRange` and `retry`, and never sorts or slices rows. A table with
// too many cards to scroll through shows its rows instead (`cardListFits`). The total row is one more
// card, after the list.
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode, type Ref } from "react";
import { interpolate } from "../../i18n/index.ts";
import { MIN_TOUCH_TARGET_PX, ROW_HEIGHT_PX } from "../../internal/constants.ts";
import type { Messages, SpanWidth } from "../../internal/contracts.ts";
import type {
  Column,
  Formatters,
  InlineDatasetState,
  RefDatasetState,
  Row,
  SettleStatus,
  SortSpec,
  Tier,
} from "../../types.ts";
import { Select } from "../../ui/index.tsx";
import { presentText } from "../present-text.ts";
import {
  compileFormats,
  TONE_CLASS,
  type CellFormat,
  type CompiledFormats,
  type FormatRule,
} from "./conditional.ts";
import { CARD_GAP_PX, CARD_PADDING_PX } from "./constants.ts";
import { detailId, detailItems, DetailList } from "./detail.tsx";
import { Drawn, type DrawnHeight } from "./drawn-height.tsx";
import {
  groupCellBlank,
  type EntryList,
  type GroupBySpec,
  type HeadingEntry,
} from "./display-rows.ts";
import { groupText, useSubtotalsShown } from "./group.tsx";
import { useDisplayModel, type DetailState } from "./model.ts";
import {
  awaitsScrollElement,
  canSortBy,
  cardHeightPx,
  cardSlotHeightPx,
  decideSettle,
  displayState,
  initialRange,
  rowsToJudge,
  shouldVirtualize,
} from "./logic.ts";
import { DataBar, FOCUS_INSET, labelOf, Message, RetryButton, ScrollRegion } from "./parts.tsx";
import type { RowSource } from "./screen-table.tsx";
import { TableRoot } from "./settle.tsx";
import { totalLabel, totalValue, useShownTotalRow, type TotalRowSpec } from "./total.tsx";
import {
  FocusHandOver,
  useHostScrollRows,
  useInnerScrollRows,
  useRangeRequest,
  type VirtualWindow,
} from "./virtual-rows.ts";
import { sparklineOf } from "./sparkline/column.ts";
import { SparklineFigure } from "./sparkline/figure.tsx";
import { ACTIVATABLE } from "../../ui/activation.ts";
import { EmptySlot, ErrorSlot } from "../../ui/block-slots.tsx";
import { retryName } from "../../ui/retry-name.ts";
import { useRowActivation } from "./row-click.ts";
import { useBlockClick } from "../../renderer/block-click.ts";

/** Fixed max height of the cards' own scroller (used without a host `scrollElement`). */
const CARD_SCROLLER_MAX_HEIGHT_PX = 480;

export interface CardViewProps {
  data: InlineDatasetState | RefDatasetState;
  columns: Column[];
  tier: Tier;
  format: Formatters;
  messages: Messages;
  /** Name of the scroll region (the block title). */
  label: string | undefined;
  scrollElement: HTMLElement | null | undefined;
  width: SpanWidth;
  reportSettled(status: SettleStatus): void;
  /** Resets the settle latch, as in the row views. */
  resetKey: string;
  /** The table's loading placeholder. */
  loading: ReactNode;
  /** Measures a `ref` table's cards with rows: a later load keeps their height. */
  drawn?: DrawnHeight;
  /** `block.props.totalRow` as written. */
  totalRow?: TotalRowSpec | undefined;
  /** The block's dataset id: the total and the subtotals are hidden while a filter changes its rows. */
  dataset?: string | undefined;
  /** Every column of the dataset: the group column and the row detail's columns need not be displayed. */
  allColumns?: readonly Column[] | undefined;
  /** `block.props.groupBy` as written. */
  groupBy?: GroupBySpec | undefined;
  /** `block.props.conditionalFormats` as written: a card line looks like the row view's cell (tone, bar). */
  conditionalFormats?: readonly FormatRule[] | undefined;
  /** `block.props.rowDetail.columns`: present when cards can be expanded. */
  rowDetailColumns?: readonly string[] | undefined;
  /** Block id, for what the table reports. */
  blockId?: string | undefined;
  /** The block's dom id: the detail's id derives from it. */
  domId?: string | undefined;
}

export function CardView({ data, ...props }: CardViewProps) {
  return data.kind === "ref" ? (
    <RefCards {...props} data={data} />
  ) : (
    <InlineCards {...props} data={data} />
  );
}

// ---------------------------------------------------------------------------------------
// Data: the same states and settle rules as `InlineView` / `RefView` of the rows
// ---------------------------------------------------------------------------------------

function InlineCards(view: Omit<CardViewProps, "data"> & { data: InlineDatasetState }) {
  const { data, messages, tier, scrollElement, resetKey, loading } = view;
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
  const state = displayState(data);
  // Host scroll container not attached yet: wait without settling.
  const waiting =
    state === "table" && awaitsScrollElement(tier, scrollElement, "inline", source.total);
  return (
    <CardRoot {...view} next={waiting ? undefined : decideSettle(data)}>
      {waiting ? (
        loading
      ) : state === "empty" ? (
        <EmptySlot>
          <Message>{messages.empty}</Message>
        </EmptySlot>
      ) : (
        <div>
          <CardList {...view} source={source} sort={data.sort} requestKey="" resetKey={resetKey} />
          <TotalCard {...view} source={source} />
        </div>
      )}
    </CardRoot>
  );
}

function RefCards(view: Omit<CardViewProps, "data"> & { data: RefDatasetState }) {
  const { data, label, messages, tier, scrollElement, resetKey, loading } = view;
  // The range rendered now is judged (see `RefView`); without one, the range requested while loading.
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
  let body;
  const busy = state === "loading" || waiting;
  if (busy) body = loading;
  else if (state === "error")
    body = (
      <ErrorSlot retry={data.retry}>
        <Message>{messages.error}</Message>
        <RetryButton onClick={data.retry} label={retryName(label, messages)}>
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
      <div>
        <CardList
          {...view}
          source={source}
          sort={data.sort}
          requestKey={`${data.status}|${resetKey}`}
          onRange={(next) =>
            setShown((prev) =>
              prev &&
              prev.key === resetKey &&
              prev.range[0] === next[0] &&
              prev.range[1] === next[1]
                ? prev
                : { key: resetKey, range: next },
            )
          }
        />
        <TotalCard {...view} source={source} />
      </div>
    );
  return (
    <CardRoot {...view} next={waiting ? undefined : decideSettle(data, visibleRows)}>
      {busy ? (
        body
      ) : (
        // only cards with rows are measured, not an error or an empty text
        <Drawn drawn={state === "table" ? view.drawn : undefined}>{body}</Drawn>
      )}
    </CardRoot>
  );
}

/** The settle root, with the sort select above the cards (also while loading, so it keeps focus). */
function CardRoot({
  data,
  columns,
  messages,
  resetKey,
  width,
  reportSettled,
  next,
  children,
}: CardViewProps & { next: SettleStatus | undefined; children: ReactNode }) {
  return (
    <TableRoot
      next={next}
      resetKey={resetKey}
      data={data}
      width={width}
      reportSettled={reportSettled}
      messages={messages}
    >
      <div className="ds:flex ds:min-w-0 ds:flex-col ds:gap-3">
        {displayState(data) !== "empty" && (
          <SortSelect
            columns={columns}
            sort={data.sort}
            setSort={data.setSort}
            messages={messages}
          />
        )}
        {children}
      </div>
    </TableRoot>
  );
}

// ---------------------------------------------------------------------------------------
// Sort: there are no headers to click, so a select
// ---------------------------------------------------------------------------------------

function SortSelect({
  columns,
  sort,
  setSort,
  messages,
}: {
  columns: readonly Column[];
  sort: readonly SortSpec[];
  setSort(sort: SortSpec[]): void;
  messages: Messages;
}) {
  const first = sort[0];
  // Both directions of a column `canSortBy` allows. A `sortable: false` column has only the direction that is
  // applied to it now, so the select says so; once the reader picks another choice it is not offered again.
  const directionsOf = (column: Column): readonly SortSpec["dir"][] => {
    if (canSortBy(column)) return ["asc", "desc"];
    return !sparklineOf(column) && first?.field === column.key ? [first.dir] : [];
  };
  // Ids use the column's position: a column key may contain any character.
  // With no column to sort by, an applied sort is only shown, as in the headers: no default to leave it for.
  // Leaving it would empty the select and take it away from under the reader's focus.
  const choices: { id: string; label: string; sort: SortSpec[] }[] = [
    ...(columns.some(canSortBy) ? [{ id: "default", label: messages.sortDefault, sort: [] }] : []),
    ...columns.flatMap((column, position) =>
      directionsOf(column).map((dir) => ({
        id: `${dir}:${position}`,
        label: interpolate(dir === "asc" ? messages.sortAscending : messages.sortDescending, {
          label: labelOf(column),
        }),
        sort: [{ field: column.key, dir }],
      })),
    ),
  ];
  // No column to sort by and no applied sort to show: no control.
  if (choices.length === 0) return null;
  // A sort on a column without an option (not displayed, or a sparkline) shows the default one.
  const current = choices.find(
    (c) => c.sort[0]?.field === first?.field && c.sort[0]?.dir === first?.dir,
  );
  return (
    <Select
      label={messages.sortSelect}
      items={choices}
      value={current?.id ?? "default"}
      onChange={(id) => setSort(choices.find((c) => c.id === id)?.sort ?? [])}
    />
  );
}

// ---------------------------------------------------------------------------------------
// The list: every card, or a virtual window on one of the two scroll paths
// ---------------------------------------------------------------------------------------

type ListProps = Pick<
  CardViewProps,
  | "columns"
  | "format"
  | "messages"
  | "label"
  | "scrollElement"
  | "resetKey"
  | "allColumns"
  | "groupBy"
  | "conditionalFormats"
  | "rowDetailColumns"
  | "blockId"
  | "domId"
  | "dataset"
> & {
  source: RowSource;
  sort: readonly SortSpec[];
  requestKey: string;
  onRange?: ((range: [number, number]) => void) | undefined;
};

/** What a list's cards are drawn from, on top of the props. */
type CardsModel = {
  list: EntryList;
  detail: DetailState | undefined;
  groupColumn: Column | undefined;
  /** The columns a group heading can have a subtotal line for: none while the subtotals are hidden. */
  subtotalColumns: readonly Column[];
  formats: CompiledFormats | undefined;
};

/** The columns this group has a subtotal of. */
const ownSubtotals = (heading: HeadingEntry, subtotalColumns: readonly Column[]) =>
  subtotalColumns.filter((c) => heading.subtotal && Object.hasOwn(heading.subtotal.values, c.key));

/** A group heading is the group's line and a line per subtotal the group has. */
const headingHeightPx = (lines: readonly Column[]) => (1 + lines.length) * ROW_HEIGHT_PX;

/** The room a heading takes in a virtual list, gap included; stable while `subtotalColumns` is. */
const useHeadingHeight = (subtotalColumns: readonly Column[]) =>
  useCallback(
    (heading: HeadingEntry) =>
      headingHeightPx(ownSubtotals(heading, subtotalColumns)) + CARD_GAP_PX,
    [subtotalColumns],
  );

function CardList(props: ListProps) {
  const { source, scrollElement, columns, groupBy } = props;
  const allColumns = props.allColumns ?? columns;
  const { list, detail } = useDisplayModel({
    source,
    columns,
    allColumns,
    groupBy,
    dataset: props.dataset,
    rowDetailColumns: props.rowDetailColumns,
    requestKey: props.requestKey,
    sort: props.sort,
    blockId: props.blockId,
  });
  const groupColumn = groupBy ? allColumns.find((c) => c.key === groupBy.field) : undefined;
  const formats = useMemo(
    () => compileFormats(props.conditionalFormats, allColumns),
    [props.conditionalFormats, allColumns],
  );
  const subtotalsShown = useSubtotalsShown(groupBy, props.dataset);
  // The first column's subtotal goes on the group's line, as in the row view.
  const subtotalColumns = useMemo(
    () =>
      subtotalsShown && source.kind === "inline"
        ? columns
            .slice(1)
            .filter((c) => groupBy?.subtotals?.some((s) => Object.hasOwn(s.values, c.key)))
        : [],
    [subtotalsShown, source.kind, columns, groupBy],
  );
  const model = { list, detail, groupColumn, subtotalColumns, formats };
  if (!shouldVirtualize(source.kind, source.total))
    return (
      <Cards {...props} {...model} indexes={Array.from({ length: list.count }, (_, i) => i)} />
    );
  // `null` = the host's scroll container is not attached yet: the views wait and never mount this.
  if (scrollElement === null) return null;
  // The virtualiser caches the slot size, so a new card height needs a new instance.
  const key = cardHeightPx(columns.length);
  return scrollElement ? (
    <HostScrollCards key={key} {...props} {...model} scrollElement={scrollElement} />
  ) : (
    <InnerScrollCards key={key} {...props} {...model} />
  );
}

function InnerScrollCards(props: ListProps & CardsModel) {
  const { columns, messages, list } = props;
  const scrollerRef = useRef<HTMLDivElement>(null);
  const win = useInnerScrollRows({
    list,
    rowHeight: cardSlotHeightPx(columns.length),
    headingHeight: useHeadingHeight(props.subtotalColumns),
    scrollerRef,
    scrollMargin: 0, // no header inside the scroller
    initialHeight: CARD_SCROLLER_MAX_HEIGHT_PX,
  });
  useRangeRequest(
    props,
    win.indexes.map((i) => list.dataIndexAt(i)),
  );
  const clickable = useBlockClick() !== undefined;
  return (
    <FocusHandOver within={scrollerRef} enabled={clickable}>
      <ScrollRegion
        label={presentText(props.label) ?? messages.tableRegion}
        className="ds:relative ds:overflow-y-auto ds:overflow-x-hidden"
        style={{ maxHeight: CARD_SCROLLER_MAX_HEIGHT_PX }}
        regionRef={scrollerRef}
      >
        <Cards {...props} indexes={win.indexes} win={win} />
      </ScrollRegion>
    </FocusHandOver>
  );
}

function HostScrollCards(props: ListProps & CardsModel & { scrollElement: HTMLElement }) {
  const listRef = useRef<HTMLUListElement>(null);
  const { list } = props;
  const win = useHostScrollRows({
    list,
    rowHeight: cardSlotHeightPx(props.columns.length),
    headingHeight: useHeadingHeight(props.subtotalColumns),
    scrollElement: props.scrollElement,
    bodyRef: listRef,
  });
  useRangeRequest(
    props,
    win.indexes.map((i) => list.dataIndexAt(i)),
  );
  const clickable = useBlockClick() !== undefined;
  return (
    <FocusHandOver within={listRef} enabled={clickable}>
      <Cards {...props} indexes={win.indexes} listRef={listRef} win={win} />
    </FocusHandOver>
  );
}

/** The list element. When virtual, padding stands in for the cards that are not rendered. */
function Cards({
  indexes,
  listRef,
  win,
  ...props
}: ListProps &
  CardsModel & {
    indexes: readonly number[];
    listRef?: Ref<HTMLUListElement>;
    win?: VirtualWindow;
  }) {
  return (
    <ul
      ref={listRef}
      className="ds:m-0 ds:flow-root ds:list-none ds:p-0 ds:text-sm"
      style={win ? { paddingTop: win.before, paddingBottom: win.after } : undefined}
    >
      {indexes.map((entryIndex) => (
        <CardItem
          key={props.list.keyAt(entryIndex)}
          {...props}
          entryIndex={entryIndex}
          virtual={win !== undefined}
          measure={win?.measure}
        />
      ))}
    </ul>
  );
}

// ---------------------------------------------------------------------------------------
// One card
// ---------------------------------------------------------------------------------------

const LINE = { height: ROW_HEIGHT_PX, lineHeight: `${ROW_HEIGHT_PX}px` };

/** The classes a conditional format adds to a card line: the tone, and a positioned box for the bar. */
function lookClass(look: CellFormat | undefined): string {
  return [look?.tone ? TONE_CLASS[look.tone] : "", look?.bar !== undefined ? "ds:relative" : ""]
    .filter(Boolean)
    .join(" ");
}

/** One label / value pair of a card's `<dl>`. */
function CardLine({
  column,
  text,
  look,
  figure,
  endPadding,
}: {
  column: Column;
  text: string;
  /** The conditional format of the cell this line shows. */
  look?: CellFormat | undefined;
  /** A sparkline column: drawn instead of the text. */
  figure?: ReactNode;
  /** Room for the toggle of the card, when this line is the top one. */
  endPadding?: number | undefined;
}) {
  const label = labelOf(column);
  return (
    <div
      className={`ds:flex ds:justify-between ds:gap-3 ${lookClass(look)}`.trimEnd()}
      style={endPadding === undefined ? LINE : { ...LINE, paddingInlineEnd: endPadding }}
      data-distill-tone={look?.tone}
    >
      {look?.bar !== undefined && <DataBar fraction={look.bar} />}
      <dt className="ds:max-w-1/2 ds:shrink-0 ds:truncate ds:text-muted-fg" title={label}>
        {label}
      </dt>
      <dd
        className={`ds:m-0 ds:min-w-0 ds:truncate ds:p-0${column.type === "number" ? " ds:[font-variant-numeric:tabular-nums]" : ""}`}
        title={figure === undefined ? text : undefined}
      >
        {figure ?? text}
      </dd>
    </div>
  );
}

/** The expand / collapse button of a card, at the card's top end (the card's lines are shorter than a touch target). */
function CardToggle({ toggle }: { toggle: NonNullable<CardToggleProps> }) {
  return (
    <button
      type="button"
      onClick={toggle.onToggle}
      aria-expanded={toggle.expanded}
      aria-controls={toggle.controls}
      aria-label={toggle.label}
      className={`ds:absolute ds:top-0 ds:m-0 ds:inline-flex ds:cursor-pointer ds:appearance-none ds:items-center ds:justify-center ds:border-0 ds:bg-transparent ds:p-0 ds:text-inherit ds:[font:inherit] ${FOCUS_INSET}`}
      style={{
        insetInlineEnd: 0,
        minHeight: MIN_TOUCH_TARGET_PX,
        minWidth: MIN_TOUCH_TARGET_PX,
      }}
    >
      <span aria-hidden="true" className="ds:inline-block ds:w-3 ds:text-center">
        {toggle.expanded ? "▾" : "▸"}
      </span>
    </button>
  );
}

type CardToggleProps =
  | {
      expanded: boolean;
      controls: string | undefined;
      label: string;
      onToggle: () => void;
    }
  | undefined;

function CardItem({
  source,
  entryIndex,
  columns,
  format,
  messages,
  virtual,
  measure,
  list,
  detail,
  groupColumn,
  subtotalColumns,
  formats,
  groupBy,
  allColumns,
  domId,
  blockId,
}: Pick<
  ListProps,
  "source" | "columns" | "format" | "messages" | "groupBy" | "allColumns" | "domId" | "blockId"
> &
  CardsModel & {
    entryIndex: number;
    virtual: boolean;
    measure?: VirtualWindow["measure"] | undefined;
  }) {
  const rowActivation = useRowActivation(blockId);
  const entry = list.at(entryIndex);
  const position = {
    "aria-setsize": virtual ? list.count : undefined,
    "aria-posinset": virtual ? entryIndex + 1 : undefined,
  };
  if (entry.kind === "heading") {
    const values = entry.subtotal?.values;
    const valueOf = (column: Column) =>
      values && Object.hasOwn(values, column.key) ? format.cell(values[column.key], column) : "";
    const group = groupText(entry.group, groupColumn, format);
    const first = columns[0] ? valueOf(columns[0]) : "";
    const title = first === "" ? group : `${group} ${first}`;
    const lines = ownSubtotals(entry, subtotalColumns);
    if (lines.length === 0)
      return (
        <li
          data-distill-group-heading=""
          {...position}
          className="ds:m-0 ds:truncate ds:font-semibold"
          style={{ ...LINE, marginBottom: CARD_GAP_PX }}
        >
          {title}
        </li>
      );
    return (
      <li
        data-distill-group-heading=""
        {...position}
        className="ds:m-0 ds:overflow-hidden"
        style={{ height: headingHeightPx(lines), marginBottom: CARD_GAP_PX }}
      >
        <div className="ds:truncate ds:font-semibold" title={title} style={LINE}>
          {title}
        </div>
        <dl className="ds:m-0 ds:p-0">
          {lines.map((column) => (
            <CardLine key={column.key} column={column} text={valueOf(column)} />
          ))}
        </dl>
      </li>
    );
  }
  const index = entry.dataIndex;
  const state = source.getRow(index);
  if (entry.kind === "detail") {
    if (state.state !== "loaded" || !detail) return null;
    return (
      <li
        id={detailId(domId, index)}
        ref={virtual ? measure : undefined}
        data-index={virtual ? entryIndex : undefined}
        data-distill-row-detail=""
        {...position}
        className="ds:m-0 ds:box-border ds:rounded-md ds:border ds:border-solid ds:border-border ds:bg-muted ds:px-3 ds:py-2"
        style={{ marginBottom: virtual || entryIndex < list.count - 1 ? CARD_GAP_PX : undefined }}
      >
        <DetailList
          items={detailItems(state.row, detail.keys, allColumns ?? columns, format)}
          messages={messages}
        />
      </li>
    );
  }
  const opened = detail?.openIndex === index;
  // A paged ref dataset has no heading rows: the group's value shows on the first card of a group only.
  const blank =
    groupBy &&
    source.kind === "ref" &&
    groupCellBlank(groupBy.field, groupColumn?.type ?? "string", index, source.getRow)
      ? groupBy.field
      : undefined;
  const textOf = (row: Row, column: Column) =>
    column.key === blank ? "" : format.cell(row[column.key], column);
  const toggle: CardToggleProps =
    detail && state.state === "loaded"
      ? {
          expanded: opened,
          controls: detailId(domId, index),
          label: opened ? messages.collapseRow : messages.expandRow,
          onToggle: () => detail.toggle(index),
        }
      : undefined;
  // A sparkline in the first column is no title: the card then has one `label: figure` line per column.
  const titled = columns[0] !== undefined && !sparklineOf(columns[0]);
  const titleColumn = titled ? columns[0] : undefined;
  const lineColumns = titled ? columns.slice(1) : columns;
  let content;
  if (state.state === "loaded") {
    const title = titleColumn && textOf(state.row, titleColumn);
    const lookOf = (column: Column) => formats?.cell(state.row, column.key);
    const titleLook = titleColumn && lookOf(titleColumn);
    content = (
      <>
        {titled && (
          <div
            className={`ds:truncate ds:font-semibold ${lookClass(titleLook)}`.trimEnd()}
            title={title}
            data-distill-tone={titleLook?.tone}
            style={{ ...LINE, paddingInlineEnd: toggle ? MIN_TOUCH_TARGET_PX : undefined }}
          >
            {titleLook?.bar !== undefined && <DataBar fraction={titleLook.bar} />}
            {title}
          </div>
        )}
        {lineColumns.length > 0 && (
          <dl className="ds:m-0 ds:p-0">
            {lineColumns.map((column, line) => {
              const sparkline = sparklineOf(column);
              return (
                <CardLine
                  key={column.key}
                  column={column}
                  text={textOf(state.row, column)}
                  look={lookOf(column)}
                  figure={
                    sparkline && (
                      <SparklineFigure
                        row={state.row}
                        column={column}
                        sparkline={sparkline}
                        format={format}
                      />
                    )
                  }
                  endPadding={!titled && toggle && line === 0 ? MIN_TOUCH_TARGET_PX : undefined}
                />
              );
            })}
          </dl>
        )}
        {toggle && <CardToggle toggle={toggle} />}
      </>
    );
  } else if (state.state === "failed") {
    content = (
      <div className="ds:flex ds:h-full ds:items-center ds:justify-center ds:gap-3">
        <span className="ds:min-w-0 ds:truncate ds:text-negative">{messages.error}</span>
        <span className="ds:shrink-0">
          <RetryButton onClick={source.retry}>{messages.retry}</RetryButton>
        </span>
      </div>
    );
  } else {
    content = columns.map((column) => (
      <span key={column.key} className="ds:flex ds:items-center" style={LINE}>
        <span
          aria-hidden="true"
          className="ds:block ds:h-3 ds:w-2/3 ds:rounded-sm ds:bg-border ds:motion-safe:animate-pulse"
        />
      </span>
    ));
  }
  const activate = state.state === "loaded" ? rowActivation?.(state.row, index) : undefined;
  return (
    <li
      {...activate}
      data-distill-card=""
      data-distill-row-state={state.state === "failed" ? "failed" : undefined}
      aria-busy={state.state === "pending" ? true : undefined}
      {...position}
      className={`ds:relative ds:m-0 ds:box-border ds:overflow-hidden ds:rounded-md ds:border ds:border-solid ds:border-border ds:px-3 ${activate ? ACTIVATABLE : ""}`.trimEnd()}
      style={{
        height: cardHeightPx(columns.length),
        // No gap under the last card, except in a virtual list: there every card fills a whole slot.
        // An open card is followed by its detail: the gap goes under that.
        marginBottom: opened ? 0 : virtual || entryIndex < list.count - 1 ? CARD_GAP_PX : undefined,
        paddingBlock: CARD_PADDING_PX,
      }}
    >
      {content}
    </li>
  );
}

// ---------------------------------------------------------------------------------------
// The total
// ---------------------------------------------------------------------------------------

/**
 * The total row as a card headed by its label, shown when the row view would show it. It stands
 * outside the list (and its scroller): it is not a row, and stays in place while the cards scroll.
 */
function TotalCard({
  totalRow,
  dataset,
  columns,
  format,
  messages,
  scrollElement,
  source,
}: Pick<
  CardViewProps,
  "totalRow" | "dataset" | "columns" | "format" | "messages" | "scrollElement"
> & {
  source: RowSource;
}) {
  const total = useShownTotalRow(totalRow, dataset);
  if (total === undefined) return null;
  const label = totalLabel(total, messages);
  // As in the row view, the first column's place holds the label.
  const lines = columns.slice(1).flatMap((column) => {
    const text = totalValue(total, column, format);
    return text === undefined ? [] : [{ column, text }];
  });
  // As far from the last card as the cards are apart. A virtual list the host scrolls already ends
  // with that gap; one with its own scroller keeps the gap inside that box.
  const endsWithGap = shouldVirtualize(source.kind, source.total) && Boolean(scrollElement);
  const marginTop = endsWithGap ? 0 : CARD_GAP_PX;
  return (
    <div
      data-distill-total-card=""
      className="ds:box-border ds:rounded-md ds:border-2 ds:border-solid ds:border-border ds:px-3 ds:text-sm ds:font-semibold"
      style={{ paddingBlock: CARD_PADDING_PX, marginTop }}
    >
      {/* Not a heading: its level would depend on the headings around the table. */}
      <div className="ds:m-0 ds:truncate ds:text-sm ds:font-semibold" title={label} style={LINE}>
        {label}
      </div>
      {lines.length > 0 && (
        <dl className="ds:m-0 ds:p-0">
          {lines.map(({ column, text }) => (
            <CardLine key={column.key} column={column} text={text} />
          ))}
        </dl>
      )}
    </div>
  );
}
