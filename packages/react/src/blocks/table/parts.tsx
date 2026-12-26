// Markup shared by the screen and print variants of the table block.
import { CONTENT_WIDTH_PX } from "../../internal/geometry.ts";
import type { CSSProperties, ReactNode, Ref } from "react";
import { MIN_TOUCH_TARGET_PX, ROW_HEIGHT_PX } from "../../internal/constants.ts";
import { interpolate } from "../../i18n/index.ts";
import type { Messages } from "../../internal/contracts.ts";
import type { Column, Formatters, Row, SortSpec } from "../../types.ts";
import {
  DATE_COLUMN_WIDTH_PX,
  DATETIME_COLUMN_WIDTH_PX,
  HEADER_HEIGHT_PX,
  MIN_COLUMN_WIDTH_PX,
} from "./constants.ts";
import { TONE_CLASS, type CompiledFormats } from "./conditional.ts";
import { ariaSortFor, canSortBy, frozenColumnCount } from "./logic.ts";
import type { ColumnFit } from "./fit-columns.ts";
import { sparklineOf } from "./sparkline/column.ts";
import { SparklineFigure } from "./sparkline/figure.tsx";
import { SPARKLINE_WIDTH } from "./sparkline/scale.ts";
import { ACTIVATABLE, type Activation } from "../../ui/activation.ts";

export const TABLE_CLASS = "ds:m-0 ds:w-full ds:table-fixed ds:border-collapse ds:p-0 ds:text-sm";
const BORDER = "ds:border-0 ds:border-b ds:border-solid ds:border-border";
// A frozen body cell: above the cells that scroll under it, below the pinned total row and the header.
const FROZEN_CELL = "ds:sticky ds:z-1 ds:bg-card";
const SKELETON_BAR = "ds:bg-border ds:motion-safe:animate-pulse";
// outline (not ring), explicit colour
export const FOCUS =
  "ds:focus-visible:outline-2 ds:focus-visible:outline-offset-2 ds:focus-visible:outline-(color:--ds-ring)";
/** For a part its cell or scroller would clip: the same ring, drawn inside. */
export const FOCUS_INSET =
  "ds:focus-visible:outline-2 ds:focus-visible:-outline-offset-2 ds:focus-visible:outline-(color:--ds-ring)";

const ALIGN_CLASS = {
  left: "ds:text-start",
  center: "ds:text-center",
  right: "ds:text-end",
} as const;
const JUSTIFY_CLASS = {
  left: "ds:justify-start",
  center: "ds:justify-center",
  right: "ds:justify-end",
} as const;

export function alignOf(column: Column): "left" | "center" | "right" {
  return column.align ?? (column.type === "number" ? "right" : "left");
}

export function labelOf(column: Column): string {
  return column.label ?? column.key;
}

/** Screen only: the width a column asks for (a date / datetime column needs more than the minimum to avoid an ellipsis). */
export function columnWidthPx(column: Column): number {
  if (column.type === "datetime") return DATETIME_COLUMN_WIDTH_PX;
  if (column.type === "date") return DATE_COLUMN_WIDTH_PX;
  return MIN_COLUMN_WIDTH_PX;
}

/**
 * Screen only: the inline-start offset of each frozen column. The summed widths are exact where it matters:
 * a cell only sticks when the table overflows, and the table is then as wide as its columns ask for.
 */
export function frozenOffsets(columns: readonly Column[], requested: number | undefined): number[] {
  const offsets: number[] = [];
  let left = 0;
  for (const column of columns.slice(0, frozenColumnCount(requested, columns.length))) {
    offsets.push(left);
    left += columnWidthPx(column);
  }
  return offsets;
}

/** How much of the inline-start side the frozen columns cover; undefined when nothing is frozen. */
export function frozenWidthPx(
  columns: readonly Column[],
  offsets: readonly number[],
): number | undefined {
  const last = offsets.length - 1;
  return last < 0 ? undefined : offsets[last]! + columnWidthPx(columns[last]!);
}

/** Attributes of a frozen cell; none for a cell that scrolls. The offset is logical: it follows `dir`. */
export function frozenAttrs(offset: number | undefined) {
  return offset === undefined
    ? {}
    : { "data-distill-frozen": "", style: { insetInlineStart: offset } };
}

/**
 * The text of a cell. A number is wrapped in `<bdi dir="ltr">` so its digits keep their order in a
 * right-to-left table (m3.md 3.4); other text is plain.
 */
export function CellText({ column, text }: { column: Column; text: string }) {
  return column.type === "number" && text !== "" ? <bdi dir="ltr">{text}</bdi> : text;
}

/** A column with a fixed width: the figure and the cell's side padding. */
export const SPARKLINE_CELL_PX = SPARKLINE_WIDTH + 24;
/** The narrowest data column that still shows some text. */
export const MIN_DATA_COLUMN_PX = 48;

/** Whether fixed sparkline columns would squeeze the data columns too far in a table this wide. */
export function sparklineColumnsCrowded(
  columns: readonly Column[],
  availableWidth: number = CONTENT_WIDTH_PX,
): boolean {
  const count = columns.filter(sparklineOf).length;
  const needed = count * SPARKLINE_CELL_PX + (columns.length - count) * MIN_DATA_COLUMN_PX;
  return count > 0 && needed > availableWidth;
}

/** Four full-width characters at 14 px: with less room for its text a wrapped column is a tall strip. */
export const MIN_WRAP_TEXT_PX = 56;
/** Both sides of a cell (`ds:px-3`). */
export const CELL_PADDING_PX = 24;

/**
 * Whether the text columns of a print table this wide are wide enough to wrap. The columns split what the
 * fixed sparkline columns leave; where those are not fixed (crowded), all columns are equal.
 */
export function textColumnsCanWrap(
  columns: readonly Column[],
  availableWidth: number = CONTENT_WIDTH_PX,
): boolean {
  return textColumnWidth(columns, availableWidth) >= MIN_WRAP_TEXT_PX + CELL_PADDING_PX;
}

/** The width of one of those columns, px; `Infinity` when every column is a fixed one. */
export function textColumnWidth(columns: readonly Column[], availableWidth: number): number {
  const fixed = sparklineColumnsCrowded(columns, availableWidth)
    ? 0
    : columns.filter(sparklineOf).length;
  const shared = columns.length - fixed;
  return shared === 0 ? Infinity : (availableWidth - fixed * SPARKLINE_CELL_PX) / shared;
}

/**
 * A wrapped print header stops at this many lines (`ds:line-clamp-6`): Chromium repeats a header on the
 * next pages only while it is short against the page (A4 landscape repeated 169px, not 209px).
 */
const HEADER_LINES = 6;

/**
 * Whether a wrapped header label may be cut at `HEADER_LINES`. An estimate, so it works without layout:
 * 14px for a full-width character, 8px for a half-width one, and one line spare for how words break.
 */
function headerMayBeCut(label: string, columnWidth: number): boolean {
  return columnWidth < wrappedHeaderWidthPx(label);
}

/** The narrowest column that keeps a wrapped header label whole, px, by that estimate. */
export function wrappedHeaderWidthPx(label: string): number {
  let width = 0;
  for (const char of label) width += char.codePointAt(0)! < 0x2e80 ? 8 : 14;
  return width / (HEADER_LINES - 1) + CELL_PADDING_PX;
}

/** The class of a print or slide table; a tight one (`fitColumns`) has 12 px text and narrow cells. */
export const tableClass = (tight: boolean | undefined): string =>
  tight
    ? `${TABLE_CLASS.replace("ds:text-sm", "ds:text-xs")} ds:[&_td]:px-1 ds:[&_th]:px-1`
    : TABLE_CLASS;

/**
 * Without sort buttons (print) the columns split the width equally, which would shrink a sparkline: its
 * column gets a fixed width. In a table too narrow for that (`availableWidth`, px; an A4 portrait page
 * when left out) the widths stay equal and the figures shrink to their cells. A second table that must
 * line up (the print total row) needs the same one.
 */
export function SparklineColgroup({
  columns,
  availableWidth,
  fit,
}: {
  columns: readonly Column[];
  availableWidth?: number | undefined;
  /** The widths of a table whose numbers or dates equal widths would cut (`fitColumns`). */
  fit?: ColumnFit | undefined;
}) {
  if (fit)
    return (
      <colgroup>
        {columns.map((column, index) => (
          <col key={column.key} style={{ width: fit.cols[index] }} />
        ))}
      </colgroup>
    );
  if (!columns.some(sparklineOf) || sparklineColumnsCrowded(columns, availableWidth)) return null;
  return (
    <colgroup>
      {columns.map((column) => (
        <col
          key={column.key}
          style={sparklineOf(column) ? { width: SPARKLINE_CELL_PX } : undefined}
        />
      ))}
    </colgroup>
  );
}

/** A text shown whole: it wraps, long unbroken strings too (A4 print, design v1/m8.md 3.10). */
export const WHOLE_TEXT = "ds:whitespace-normal ds:wrap-anywhere";

/** A cell's text is cut with "…" on one line, unless `whole`: the caller decides (A4 print only). */
export function cellClass(column: Column, whole = false): string {
  return [
    whole ? `${WHOLE_TEXT} ds:px-3 ds:py-1` : "ds:truncate ds:px-3 ds:py-0",
    BORDER,
    ALIGN_CLASS[alignOf(column)],
    column.type === "number" ? "ds:[font-variant-numeric:tabular-nums]" : "",
  ]
    .filter(Boolean)
    .join(" ");
}

function bodyCellClass(column: Column, left: number | undefined, whole = false): string {
  const base = cellClass(column, whole);
  return left === undefined ? base : `${base} ${FROZEN_CELL}`;
}

// ---------------------------------------------------------------------------------------
// Table element + header
// ---------------------------------------------------------------------------------------

export interface TableElementProps {
  columns: readonly Column[];
  /** Screen only: with `onSort` the headers are sort buttons, except where `canSortBy` says no. Print passes neither. */
  sort?: readonly SortSpec[];
  onSort?: (field: string) => void;
  /** Screen only: `messages.sortBy`, the template of a sort button's name (`{label}` = the column label). */
  sortByLabel?: string;
  /** Header stays visible in the inner scroller. */
  sticky?: boolean;
  /** Total body rows, set for virtual rows: the entries of the list (data rows, group headings, an open row's detail) and the total row (`aria-rowcount` counts the header row too). */
  rowCount?: number | undefined;
  /** Screen only: inline-start offsets of the frozen columns (`frozenOffsets`). */
  frozen?: readonly number[] | undefined;
  /** Print only: the body is one unit that cannot split (`PrintTable` decides); the print CSS keeps the whole card on one page. */
  unsplittable?: boolean;
  /** Print only: the width the table gets, px (`SparklineColgroup`). */
  availableWidth?: number | undefined;
  /** Print and slides: column widths that keep numbers and dates whole. */
  fit?: ColumnFit | undefined;
  /** A4 print only, not slides: headers wrap, up to `HEADER_LINES` lines. */
  wrap?: boolean;
  children: ReactNode;
}

export function TableElement({
  columns,
  sort = [],
  onSort,
  sortByLabel,
  sticky = false,
  rowCount,
  frozen,
  unsplittable = false,
  availableWidth,
  wrap = false,
  fit,
  children,
}: TableElementProps) {
  const style: CSSProperties = onSort
    ? { minWidth: columns.reduce((sum, column) => sum + columnWidthPx(column), 0) }
    : {};
  return (
    <table
      // Marks the table block's own table, as opposed to a GFM table inside markdown (e2e and tests select on it).
      data-distill-table=""
      // Print: the body is one unit that cannot split (the header row and that unit are all there is), so the print
      // CSS keeps the whole card on one page (`styles/print/base.css`); only the table block sets it.
      data-distill-unsplittable={unsplittable ? "" : undefined}
      className={tableClass(fit?.tight)}
      style={style}
      aria-rowcount={rowCount === undefined ? undefined : rowCount + 1}
    >
      {onSort ? (
        <colgroup>
          {columns.map((column) => (
            <col key={column.key} style={{ width: columnWidthPx(column) }} />
          ))}
        </colgroup>
      ) : (
        <SparklineColgroup columns={columns} availableWidth={availableWidth} fit={fit} />
      )}
      <thead className="ds:table-header-group">
        <tr
          aria-rowindex={rowCount === undefined ? undefined : 1}
          style={{ height: HEADER_HEIGHT_PX }}
        >
          {columns.map((column, index) => {
            const label = labelOf(column);
            const left = frozen?.[index];
            // Without a sort control the heading is plain text, on screen too; an applied sort still shows its arrow.
            const sortable = onSort !== undefined && canSortBy(column);
            const dir =
              onSort !== undefined && !sparklineOf(column) ? ariaSortFor(sort, column.key) : "none";
            const arrow = (
              <span aria-hidden="true" className="ds:inline-block ds:w-3 ds:shrink-0">
                {dir === "ascending" ? "↑" : dir === "descending" ? "↓" : ""}
              </span>
            );
            const thClass = [
              "ds:font-semibold",
              BORDER,
              ALIGN_CLASS[alignOf(column)],
              left === undefined
                ? sticky
                  ? "ds:sticky ds:top-0 ds:z-10 ds:bg-card"
                  : ""
                : `ds:sticky ds:z-20 ds:bg-card${sticky ? " ds:top-0" : ""}`,
              sortable
                ? "ds:p-0"
                : wrap
                  ? `${WHOLE_TEXT} ds:px-3 ds:py-1`
                  : "ds:truncate ds:px-3 ds:py-0",
            ]
              .filter(Boolean)
              .join(" ");
            return (
              <th
                key={column.key}
                scope="col"
                className={thClass}
                aria-sort={sortable || dir !== "none" ? dir : undefined}
                title={
                  sortable ||
                  (wrap &&
                    !headerMayBeCut(
                      label,
                      fit?.widths[index] ??
                        textColumnWidth(columns, availableWidth ?? CONTENT_WIDTH_PX),
                    ))
                    ? undefined
                    : label
                }
                {...frozenAttrs(left)}
              >
                {sortable ? (
                  <button
                    type="button"
                    onClick={() => onSort(column.key)}
                    aria-label={
                      sortByLabel === undefined ? undefined : interpolate(sortByLabel, { label })
                    }
                    className={`ds:m-0 ds:flex ds:w-full ds:cursor-pointer ds:appearance-none ds:items-center ds:gap-1 ds:border-0 ds:bg-transparent ds:px-3 ds:py-0 ds:text-inherit ds:[font:inherit] ${FOCUS_INSET} ${JUSTIFY_CLASS[alignOf(column)]}`}
                    style={{ minHeight: MIN_TOUCH_TARGET_PX, height: HEADER_HEIGHT_PX }}
                    title={label}
                  >
                    <span className="ds:min-w-0 ds:truncate">{label}</span>
                    {arrow}
                  </button>
                ) : dir !== "none" ? (
                  // The label truncates (or clamps) in its own box, so it never cuts the arrow off.
                  <span
                    className={`ds:flex ds:items-center ds:gap-1 ${JUSTIFY_CLASS[alignOf(column)]}`}
                  >
                    <span className={`ds:min-w-0 ${wrap ? "ds:line-clamp-6" : "ds:truncate"}`}>
                      {label}
                    </span>
                    {arrow}
                  </span>
                ) : wrap ? (
                  // the clamp needs a box of its own: a table cell cannot be one
                  <span className="ds:line-clamp-6">{label}</span>
                ) : (
                  label
                )}
              </th>
            );
          })}
        </tr>
      </thead>
      {children}
    </table>
  );
}

// ---------------------------------------------------------------------------------------
// Rows
// ---------------------------------------------------------------------------------------

/** The expand / collapse button of a row (row detail), drawn in its first cell. */
export interface DetailToggle {
  expanded: boolean;
  /** Id of the detail row it controls (none in a tree without a dom id). */
  controls: string | undefined;
  /** Accessible name: `messages.expandRow` / `messages.collapseRow`. */
  label: string;
  onToggle: () => void;
}

function ToggleButton({ toggle, rowHeight }: { toggle: DetailToggle; rowHeight: number }) {
  return (
    <button
      type="button"
      onClick={toggle.onToggle}
      aria-expanded={toggle.expanded}
      aria-controls={toggle.controls}
      aria-label={toggle.label}
      className={`ds:absolute ds:m-0 ds:inline-flex ds:cursor-pointer ds:appearance-none ds:items-center ds:justify-center ds:border-0 ds:bg-transparent ds:p-0 ds:text-inherit ds:[font:inherit] ${FOCUS_INSET}`}
      // The button is as tall as its row and 44px wide: a button taller than the row would overlap the buttons of
      // the rows above and below, and a tap near a row's edge could open the neighbour. (A 44px square does
      // not fit a 36px / 29px row; WCAG 2.5.8 asks for 24px.) It is out of the flow (the cell is its containing
      // block) so that it cannot stretch the row's line box: a 1px taller row than `rowHeightPx` would drift the
      // virtualizer's offsets (S3).
      style={{
        minWidth: MIN_TOUCH_TARGET_PX,
        height: rowHeight,
        insetBlockStart: 0,
        insetInlineStart: 0,
      }}
    >
      <span aria-hidden="true" className="ds:inline-block ds:w-3 ds:text-center">
        {toggle.expanded ? "▾" : "▸"}
      </span>
    </button>
  );
}

/**
 * The data bar of a cell or a card line: a tinted strip behind the text, `fraction` (0..1) of the width. The
 * parent must be positioned (`ds:relative`) and the text keeps its own colour, so the bar is only an aid.
 */
export function DataBar({ fraction }: { fraction: number }) {
  return (
    <span
      aria-hidden="true"
      data-distill-bar=""
      className="ds:pointer-events-none ds:absolute ds:bg-(--ds-series-1) ds:opacity-25"
      style={{
        insetInlineStart: 0,
        insetBlock: 2,
        inlineSize: `${Math.round(fraction * 10000) / 100}%`,
      }}
    />
  );
}

export function DataRow({
  row,
  columns,
  format,
  rowIndex,
  print = false,
  frozen,
  rowHeight = ROW_HEIGHT_PX,
  formats,
  blankColumn,
  toggle,
  tightSparklines = false,
  activate,
  wrap = false,
}: {
  row: Row;
  columns: readonly Column[];
  format: Formatters;
  /** 1-based `aria-rowindex` (header = 1), set for virtual rows only. */
  rowIndex?: number | undefined;
  print?: boolean;
  frozen?: readonly number[] | undefined;
  /** The density's row height (`rowHeightPx`); print keeps the default, it ignores density. */
  rowHeight?: number;
  /** Compiled conditional formats of the block. */
  formats?: CompiledFormats | undefined;
  /** The grouped column whose value is left out because the row above has the same one (ref data). */
  blankColumn?: string | undefined;
  /** Row detail: the button drawn in the first cell. */
  toggle?: DetailToggle | undefined;
  /** Sparkline cells give up most of their side padding, for a table with no room for fixed widths. */
  tightSparklines?: boolean;
  /** `onBlockClick`: the row is focusable and answers a click and Enter. */
  activate?: Activation | undefined;
  /** A4 print only, not slides: text cells wrap and show the whole text. Number cells stay on one line. */
  wrap?: boolean;
}) {
  const rowClass = [print ? "ds:break-inside-avoid" : "", activate ? ACTIVATABLE : ""]
    .filter(Boolean)
    .join(" ");
  return (
    <tr
      {...activate}
      aria-rowindex={rowIndex}
      className={rowClass || undefined}
      style={{ height: rowHeight }}
    >
      {columns.map((column, index) => {
        const sparkline = sparklineOf(column);
        // A sparkline cell has no text of its own (and so no tooltip): the figure is named by its values.
        const text =
          sparkline || column.key === blankColumn ? "" : format.cell(row[column.key], column);
        const content = sparkline ? (
          <SparklineFigure row={row} column={column} sparkline={sparkline} format={format} />
        ) : (
          <CellText column={column} text={text} />
        );
        const left = frozen?.[index];
        const look = formats?.cell(row, column.key);
        const hasToggle = toggle !== undefined && index === 0;
        const whole = wrap && column.type !== "number";
        const padded = bodyCellClass(column, left, whole);
        const base = sparkline && tightSparklines ? padded.replace("ds:px-3", "ds:px-1") : padded;
        const className = [
          // The toggle sticks out of the row: nothing may clip it, so the text clips itself.
          hasToggle ? base.replace("ds:truncate", "ds:overflow-visible") : base,
          look?.tone ? TONE_CLASS[look.tone] : "",
          (look?.bar !== undefined || hasToggle) && left === undefined ? "ds:relative" : "",
        ]
          .filter(Boolean)
          .join(" ");
        return (
          <td
            key={column.key}
            className={className}
            title={sparkline || whole ? undefined : text}
            data-distill-tone={look?.tone}
            {...frozenAttrs(left)}
          >
            {look?.bar !== undefined && <DataBar fraction={look.bar} />}
            {hasToggle && <ToggleButton toggle={toggle} rowHeight={rowHeight} />}
            {hasToggle ? (
              <span className="ds:ms-[32px] ds:inline-block ds:max-w-[calc(100%-32px)] ds:truncate ds:align-middle">
                {content}
              </span>
            ) : (
              content
            )}
          </td>
        );
      })}
    </tr>
  );
}

export function PendingRow({
  columns,
  rowIndex,
  frozen,
  rowHeight = ROW_HEIGHT_PX,
}: {
  columns: readonly Column[];
  rowIndex?: number | undefined;
  frozen?: readonly number[] | undefined;
  rowHeight?: number;
}) {
  return (
    <tr aria-rowindex={rowIndex} aria-busy="true" style={{ height: rowHeight }}>
      {columns.map((column, index) => (
        // oxlint-disable-next-line jsx-a11y/control-has-associated-label -- false positive: a plain table cell, not an interactive control
        <td
          key={column.key}
          className={bodyCellClass(column, frozen?.[index])}
          {...frozenAttrs(frozen?.[index])}
        >
          <span
            aria-hidden="true"
            className={`ds:block ds:h-3 ds:w-2/3 ds:rounded-sm ${SKELETON_BAR}`}
          />
        </td>
      ))}
    </tr>
  );
}

export function FailedRow({
  columnCount,
  rowIndex,
  messages,
  onRetry,
  rowHeight = ROW_HEIGHT_PX,
}: {
  columnCount: number;
  rowIndex?: number | undefined;
  messages: Messages;
  onRetry: () => void;
  rowHeight?: number;
}) {
  return (
    <tr aria-rowindex={rowIndex} data-distill-row-state="failed" style={{ height: rowHeight }}>
      {/* oxlint-disable-next-line jsx-a11y/control-has-associated-label -- false positive: a plain table cell / decoration, not an interactive control */}
      <td colSpan={columnCount} className={`ds:px-3 ds:py-0 ${BORDER}`}>
        <span className="ds:inline-flex ds:items-center ds:gap-3 ds:text-negative">
          <span>{messages.error}</span>
          <button
            type="button"
            data-distill-retry=""
            onClick={onRetry}
            className="ds:m-0 ds:inline-flex ds:cursor-pointer ds:appearance-none ds:items-center ds:justify-center ds:border-0 ds:bg-transparent ds:p-0 ds:text-inherit ds:underline ds:[font:inherit]"
            // In a row shorter than a touch target the 44px button overlaps the row padding. The row's
            // border line comes on top of what the cell holds, so that gets 1px less than the row.
            style={{
              minHeight: MIN_TOUCH_TARGET_PX,
              minWidth: MIN_TOUCH_TARGET_PX,
              marginBlock: Math.min(0, (rowHeight - 1 - MIN_TOUCH_TARGET_PX) / 2),
            }}
          >
            {messages.retry}
          </button>
        </span>
      </td>
    </tr>
  );
}

/** Empty `<tr>` that keeps the scroll height of rows that are not rendered. */
export function Spacer({ height, columnCount }: { height: number; columnCount: number }) {
  if (height <= 0) return null;
  return (
    <tr aria-hidden="true" data-distill-spacer="">
      {/* oxlint-disable-next-line jsx-a11y/control-has-associated-label -- false positive: a plain table cell / decoration, not an interactive control */}
      <td colSpan={columnCount} style={{ height, padding: 0, border: 0 }} />
    </tr>
  );
}

// ---------------------------------------------------------------------------------------
// Messages and wrappers
// ---------------------------------------------------------------------------------------

export function Message({ children }: { children: ReactNode }) {
  return (
    // `wrap-anywhere`: an `emptyMessage` may be one long word (a URL, an id).
    <p className="ds:m-0 ds:py-6 ds:text-center ds:text-sm ds:wrap-anywhere ds:text-muted-fg">
      {children}
    </p>
  );
}

export function RetryButton({
  onClick,
  label,
  children,
}: {
  onClick: () => void;
  /** The accessible name, when the button's text alone does not say what is retried. */
  label?: string | undefined;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      data-distill-retry=""
      aria-label={label}
      onClick={onClick}
      className={`ds:mx-auto ds:block ds:cursor-pointer ds:appearance-none ds:rounded-md ds:border ds:border-solid ds:border-border ds:bg-transparent ds:px-4 ds:py-0 ds:text-inherit ds:[font:inherit] ${FOCUS}`}
      style={{ minHeight: MIN_TOUCH_TARGET_PX }}
    >
      {children}
    </button>
  );
}

/** Focusable scroll region (keyboard users can scroll it). Named by the block title when there is one. */
export function ScrollRegion({
  label,
  className,
  style,
  regionRef,
  children,
}: {
  label: string | undefined;
  className: string;
  style?: CSSProperties;
  regionRef?: Ref<HTMLDivElement>;
  children: ReactNode;
}) {
  return (
    <div
      ref={regionRef}
      tabIndex={0}
      role={label ? "region" : undefined}
      aria-label={label}
      className={`${className} ${FOCUS}`}
      style={style}
      data-distill-table-scroller=""
    >
      {children}
    </div>
  );
}
