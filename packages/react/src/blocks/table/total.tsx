// The total row (ADR 0002 D-5): the values written in the document, never summed by the library.
// Hidden while a filter changes the rows of the dataset, because the written values no longer match.
import type { TableBlock } from "@8sk-tty/distill-schema";
import { useContext, type ReactNode } from "react";
import { isDatasetFiltered } from "../../data/filtered.ts";
import { ROW_HEIGHT_PX } from "../../internal/constants.ts";
import type { Messages } from "../../internal/contracts.ts";
import { RenderContext } from "../../renderer/context.ts";
import type { Column, Formatters } from "../../types.ts";
import { presentText } from "../present-text.ts";
import { CellText, cellClass, frozenAttrs } from "./parts.tsx";
import { sparklineOf } from "./sparkline/column.ts";

export type TotalRowSpec = NonNullable<NonNullable<TableBlock["props"]>["totalRow"]>;

export function showTotalRow(totalRow: TotalRowSpec | undefined, filtered: boolean): boolean {
  return totalRow !== undefined && !filtered;
}

/**
 * The total row to draw now, or undefined: the table has none, or it is hidden. Reads the context
 * without requiring it: outside a renderer there is no filter.
 */
export function useShownTotalRow(
  totalRow: TotalRowSpec | undefined,
  dataset: string | undefined,
): TotalRowSpec | undefined {
  const context = useContext(RenderContext);
  if (totalRow === undefined) return undefined;
  const filtered = context !== null && dataset !== undefined && isDatasetFiltered(dataset, context);
  return showTotalRow(totalRow, filtered) ? totalRow : undefined;
}

/** What the total row is called: its own label, or the default one. */
export function totalLabel(totalRow: TotalRowSpec, messages: Messages): string {
  return presentText(totalRow.label) ?? messages.totalRow;
}

/** The text of the total under a column, or undefined when the document gives no value for it. */
export function totalValue(
  totalRow: TotalRowSpec,
  column: Column,
  format: Formatters,
): string | undefined {
  // A sparkline column has no total (m4.md §3.10).
  if (sparklineOf(column) || !Object.hasOwn(totalRow.values, column.key)) return undefined;
  return format.cell(totalRow.values[column.key], column);
}

/** `useShownTotalRow` as an element, for the print table (it returns early before the total). */
export function TotalRowGate({
  totalRow,
  dataset,
  children,
}: {
  totalRow: TotalRowSpec;
  dataset: string | undefined;
  children: (shown: TotalRowSpec | undefined) => ReactNode;
}) {
  const shown = useShownTotalRow(totalRow, dataset);
  return children(shown);
}

/**
 * Its own `<tbody>`, never a `<tfoot>`: Chromium repeats a footer group on every printed page.
 * `pinned` keeps it at the bottom of the block's own vertical scroller (sticky cells).
 */
export function TotalBody({
  totalRow,
  columns,
  format,
  messages,
  rowIndex,
  pinned = false,
  frozen,
  rowHeight = ROW_HEIGHT_PX,
}: {
  totalRow: TotalRowSpec;
  columns: readonly Column[];
  format: Formatters;
  messages: Messages;
  /** 1-based `aria-rowindex` (header = 1), set for virtual rows only. */
  rowIndex?: number | undefined;
  pinned?: boolean;
  frozen?: readonly number[] | undefined;
  /** The density's row height (`rowHeightPx`); print keeps the default. */
  rowHeight?: number;
}) {
  return (
    <tbody>
      <tr
        aria-rowindex={rowIndex}
        className="ds:break-inside-avoid"
        style={{ height: rowHeight }}
        data-distill-total-row=""
      >
        {columns.map((column, index) => {
          const left = frozen?.[index];
          // The first displayed column holds the label, whatever `values` says for it.
          const isLabel = index === 0;
          const text = isLabel
            ? totalLabel(totalRow, messages)
            : (totalValue(totalRow, column, format) ?? "");
          // z-order: pinned cells cover the frozen body cells (z-1); the header (z-10 / z-20) covers them.
          let position = "";
          if (pinned)
            position = `ds:sticky ds:bottom-0 ds:bg-card ${left === undefined ? "ds:z-2" : "ds:z-3"}`;
          else if (left !== undefined) position = "ds:sticky ds:z-1 ds:bg-card";
          const Cell = isLabel ? "th" : "td";
          return (
            <Cell
              key={column.key}
              scope={isLabel ? "row" : undefined}
              className={[
                cellClass(column),
                // An inset shadow, not a border: collapsed borders do not move with a sticky cell.
                "ds:font-semibold ds:[box-shadow:inset_0_2px_0_var(--ds-border)]",
                position,
              ]
                .filter(Boolean)
                .join(" ")}
              title={text || undefined}
              {...frozenAttrs(left)}
            >
              {isLabel ? text : <CellText column={column} text={text} />}
            </Cell>
          );
        })}
      </tr>
    </tbody>
  );
}
