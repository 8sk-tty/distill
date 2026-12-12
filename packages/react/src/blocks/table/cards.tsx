// Card view of the table block (`mobile: "cards"`, narrow tier on screen): one card per row. A card
// has a fixed height (one line per column), so virtual cards use the same fixed-size windowing and the
// same two scroll paths as virtual rows. Like the row views it only calls `setSort`, `ensureRange`
// and `retry`, and never sorts or slices rows. A table with too many cards to scroll through shows
// its rows instead (`cardListFits`). The total row is one more card, after the list.
import { useEffect, useRef, useState, type ReactNode, type Ref } from "react";
import { interpolate } from "../../i18n/index.ts";
import { ROW_HEIGHT_PX } from "../../internal/constants.ts";
import type { Messages, SpanWidth } from "../../internal/contracts.ts";
import type {
  Column,
  Formatters,
  InlineDatasetState,
  RefDatasetState,
  SettleStatus,
  SortSpec,
  Tier,
} from "../../types.ts";
import { Select } from "../../ui/index.tsx";
import { presentText } from "../present-text.ts";
import { CARD_GAP_PX, CARD_PADDING_PX } from "./constants.ts";
import {
  awaitsScrollElement,
  cardHeightPx,
  cardSlotHeightPx,
  decideSettle,
  displayState,
  initialRange,
  rowsToJudge,
  shouldVirtualize,
} from "./logic.ts";
import { labelOf, Message, RetryButton, ScrollRegion } from "./parts.tsx";
import type { RowSource } from "./screen-table.tsx";
import { TableRoot } from "./settle.tsx";
import { totalLabel, totalValue, useShownTotalRow, type TotalRowSpec } from "./total.tsx";
import { useHostScrollRows, useInnerScrollRows, useRangeRequest } from "./virtual-rows.ts";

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
  /** `block.props.totalRow` as written. */
  totalRow?: TotalRowSpec | undefined;
  /** The block's dataset id: the total is hidden while a filter changes its rows. */
  dataset?: string | undefined;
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
        <Message>{messages.empty}</Message>
      ) : (
        <div>
          <CardList {...view} source={source} requestKey="" resetKey={resetKey} />
          <TotalCard {...view} source={source} />
        </div>
      )}
    </CardRoot>
  );
}

function RefCards(view: Omit<CardViewProps, "data"> & { data: RefDatasetState }) {
  const { data, messages, tier, scrollElement, resetKey, loading } = view;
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
  if (state === "loading" || waiting) body = loading;
  else if (state === "error")
    body = (
      <>
        <Message>{messages.error}</Message>
        <RetryButton onClick={data.retry}>{messages.retry}</RetryButton>
      </>
    );
  else if (state === "empty") body = <Message>{messages.empty}</Message>;
  else
    body = (
      <div>
        <CardList
          {...view}
          source={source}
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
      {body}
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
    >
      <div className="ds:flex ds:min-w-0 ds:flex-col ds:gap-3">
        {displayState(data) !== "empty" && columns.length > 0 && (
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
  // Ids use the column's position: a column key may contain any character.
  const choices: { id: string; label: string; sort: SortSpec[] }[] = [
    { id: "default", label: messages.sortDefault, sort: [] },
    ...columns.flatMap((column, position) =>
      (["asc", "desc"] as const).map((dir) => ({
        id: `${dir}:${position}`,
        label: interpolate(dir === "asc" ? messages.sortAscending : messages.sortDescending, {
          label: labelOf(column),
        }),
        sort: [{ field: column.key, dir }],
      })),
    ),
  ];
  const first = sort[0];
  // A sort on a column that is not displayed has no option of its own: the default one is shown.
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
  "columns" | "format" | "messages" | "label" | "scrollElement" | "resetKey"
> & {
  source: RowSource;
  requestKey: string;
  onRange?: ((range: [number, number]) => void) | undefined;
};

function CardList(props: ListProps) {
  const { source, scrollElement, columns } = props;
  if (!shouldVirtualize(source.kind, source.total))
    return <Cards {...props} indexes={Array.from({ length: source.total }, (_, i) => i)} />;
  // `null` = the host's scroll container is not attached yet: the views wait and never mount this.
  if (scrollElement === null) return null;
  // The virtualiser caches the slot size, so a new card height needs a new instance.
  const key = cardHeightPx(columns.length);
  return scrollElement ? (
    <HostScrollCards key={key} {...props} scrollElement={scrollElement} />
  ) : (
    <InnerScrollCards key={key} {...props} />
  );
}

function InnerScrollCards(props: ListProps) {
  const { source, columns, messages } = props;
  const scrollerRef = useRef<HTMLDivElement>(null);
  const indexes = useInnerScrollRows({
    count: source.total,
    rowHeight: cardSlotHeightPx(columns.length),
    scrollerRef,
    scrollMargin: 0, // no header inside the scroller
    initialHeight: CARD_SCROLLER_MAX_HEIGHT_PX,
  });
  useRangeRequest(props, indexes);
  return (
    <ScrollRegion
      label={presentText(props.label) ?? messages.tableRegion}
      className="ds:relative ds:overflow-y-auto ds:overflow-x-hidden"
      style={{ maxHeight: CARD_SCROLLER_MAX_HEIGHT_PX }}
      regionRef={scrollerRef}
    >
      <Cards {...props} indexes={indexes} virtual />
    </ScrollRegion>
  );
}

function HostScrollCards(props: ListProps & { scrollElement: HTMLElement }) {
  const listRef = useRef<HTMLUListElement>(null);
  const indexes = useHostScrollRows({
    count: props.source.total,
    rowHeight: cardSlotHeightPx(props.columns.length),
    scrollElement: props.scrollElement,
    bodyRef: listRef,
  });
  useRangeRequest(props, indexes);
  return <Cards {...props} indexes={indexes} listRef={listRef} virtual />;
}

/** The list element. When virtual, padding stands in for the cards that are not rendered. */
function Cards({
  indexes,
  listRef,
  virtual = false,
  ...props
}: ListProps & { indexes: readonly number[]; listRef?: Ref<HTMLUListElement>; virtual?: boolean }) {
  const { source, columns } = props;
  const slot = cardSlotHeightPx(columns.length);
  const first = indexes[0] ?? 0;
  const last = indexes.at(-1) ?? -1;
  return (
    <ul
      ref={listRef}
      className="ds:m-0 ds:flow-root ds:list-none ds:p-0 ds:text-sm"
      style={
        virtual
          ? {
              paddingTop: first * slot,
              paddingBottom: Math.max(0, source.total - 1 - last) * slot,
            }
          : undefined
      }
    >
      {indexes.map((index) => (
        <CardItem key={index} {...props} index={index} virtual={virtual} />
      ))}
    </ul>
  );
}

// ---------------------------------------------------------------------------------------
// One card
// ---------------------------------------------------------------------------------------

const LINE = { height: ROW_HEIGHT_PX, lineHeight: `${ROW_HEIGHT_PX}px` };

/** One label / value pair of a card's `<dl>`. */
function CardLine({ column, text }: { column: Column; text: string }) {
  const label = labelOf(column);
  return (
    <div className="ds:flex ds:justify-between ds:gap-3" style={LINE}>
      <dt className="ds:max-w-1/2 ds:shrink-0 ds:truncate ds:text-muted-fg" title={label}>
        {label}
      </dt>
      <dd
        className={`ds:m-0 ds:min-w-0 ds:truncate ds:p-0${column.type === "number" ? " ds:[font-variant-numeric:tabular-nums]" : ""}`}
        title={text}
      >
        {text}
      </dd>
    </div>
  );
}

function CardItem({
  source,
  index,
  columns,
  format,
  messages,
  virtual,
}: Pick<ListProps, "source" | "columns" | "format" | "messages"> & {
  index: number;
  virtual: boolean;
}) {
  const state = source.getRow(index);
  const [titleColumn, ...otherColumns] = columns;
  let content;
  if (state.state === "loaded") {
    const title = titleColumn && format.cell(state.row[titleColumn.key], titleColumn);
    content = (
      <>
        <div className="ds:truncate ds:font-semibold" title={title} style={LINE}>
          {title}
        </div>
        {otherColumns.length > 0 && (
          <dl className="ds:m-0 ds:p-0">
            {otherColumns.map((column) => (
              <CardLine
                key={column.key}
                column={column}
                text={format.cell(state.row[column.key], column)}
              />
            ))}
          </dl>
        )}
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
  return (
    <li
      data-distill-card=""
      data-distill-row-state={state.state === "failed" ? "failed" : undefined}
      aria-busy={state.state === "pending" ? true : undefined}
      aria-setsize={virtual ? source.total : undefined}
      aria-posinset={virtual ? index + 1 : undefined}
      className="ds:m-0 ds:box-border ds:overflow-hidden ds:rounded-md ds:border ds:border-solid ds:border-border ds:px-3"
      style={{
        height: cardHeightPx(columns.length),
        // No gap under the last card, except in a virtual list: there every card fills a whole slot.
        marginBottom: virtual || index < source.total - 1 ? CARD_GAP_PX : undefined,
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
