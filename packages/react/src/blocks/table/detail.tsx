// Row detail of the table (m3.md 3.11): a definition list of "column name: value" under a row. The
// columns come from `rowDetail.columns` and need not be displayed ones, so they are looked up in the
// dataset's columns. Values are formatted like the cells of that column.
import type { Ref } from "react";
import type { Messages } from "../../internal/contracts.ts";
import type { Column, Formatters, Row } from "../../types.ts";
import { CellText, labelOf } from "./parts.tsx";

export interface DetailItem {
  key: string;
  label: string;
  text: string;
  column: Column;
}

/** The items of one row's detail, in the order `rowDetail.columns` is written; a column the dataset lacks is left out. */
export function detailItems(
  row: Row,
  keys: readonly string[],
  columns: readonly Column[],
  format: Formatters,
): DetailItem[] {
  const items: DetailItem[] = [];
  for (const key of keys) {
    const column = columns.find((c) => c.key === key);
    if (column)
      items.push({ key, label: labelOf(column), text: format.cell(row[key], column), column });
  }
  return items;
}

/** The id of the detail row of data row `index`, which the row's button points at. */
export function detailId(domId: string | undefined, index: number): string | undefined {
  return domId === undefined ? undefined : `${domId}-detail-${index}`;
}

/** The `<dl>` itself, shared by the table row and the card. */
export function DetailList({
  items,
  messages,
}: {
  items: readonly DetailItem[];
  messages: Messages;
}) {
  return (
    // No element carries a name for a plain group of definitions: `role="group"` is what names it.
    // oxlint-disable-next-line jsx-a11y/prefer-tag-over-role
    <div role="group" aria-label={messages.rowDetailLabel}>
      <dl className="ds:m-0 ds:grid ds:grid-cols-[repeat(auto-fill,minmax(10rem,1fr))] ds:gap-x-6 ds:gap-y-2">
        {items.map((item) => (
          <div key={item.key} className="ds:min-w-0">
            <dt className="ds:text-xs ds:text-muted-fg">{item.label}</dt>
            <dd
              className={`ds:m-0 ds:break-words${item.column.type === "number" ? " ds:[font-variant-numeric:tabular-nums]" : ""}`}
            >
              <CellText column={item.column} text={item.text} />
            </dd>
          </div>
        ))}
      </dl>
    </div>
  );
}

/**
 * The detail as a table row spanning every column. It is the one row whose height is not known up front:
 * `measureRef` lets the virtualizer measure it.
 */
export function DetailRow({
  id,
  items,
  columnCount,
  rowIndex,
  messages,
  measureIndex,
  measureRef,
  print = false,
}: {
  id: string | undefined;
  items: readonly DetailItem[];
  columnCount: number;
  /** 1-based `aria-rowindex` (header = 1), set for virtual rows only. */
  rowIndex?: number | undefined;
  messages: Messages;
  /** The row's index in the virtual list (`data-index`, what `measureElement` reads). */
  measureIndex?: number | undefined;
  measureRef?: Ref<HTMLTableRowElement> | undefined;
  print?: boolean;
}) {
  return (
    <tr
      id={id}
      ref={measureRef}
      data-index={measureIndex}
      data-distill-row-detail=""
      aria-rowindex={rowIndex}
      className={print ? "ds:break-inside-avoid" : undefined}
    >
      <td
        colSpan={columnCount}
        className="ds:border-0 ds:border-b ds:border-solid ds:border-border ds:bg-muted ds:px-4 ds:py-3 ds:text-sm"
      >
        <DetailList items={items} messages={messages} />
      </td>
    </tr>
  );
}
