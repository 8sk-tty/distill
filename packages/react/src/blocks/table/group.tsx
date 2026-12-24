// Group heading rows of the table (m3.md 3.11): one `<th scope="rowgroup">` per group of an inline
// dataset, with the subtotals the document wrote for it (the first cell names the group and, when the
// subtotal has a value for the first column, shows it after the name). Fixed height, so it is a plain
// virtual row.
import { ROW_HEIGHT_PX } from "../../internal/constants.ts";
import type { Column, Formatters } from "../../types.ts";
import type { GroupBySpec, HeadingEntry } from "./display-rows.ts";
import { cellClass, CellText, frozenAttrs, WHOLE_TEXT } from "./parts.tsx";
import { useShowsWholeDataset } from "./whole-dataset.ts";

/**
 * Whether the written subtotals may be shown: only with all the rows of the dataset (otherwise they
 * would not match), the same rule as the total row.
 */
export function useSubtotalsShown(
  groupBy: GroupBySpec | undefined,
  dataset: string | undefined,
): boolean {
  const whole = useShowsWholeDataset(dataset);
  return whole && groupBy?.subtotals !== undefined && groupBy.subtotals.length > 0;
}

// "—": an empty header cell would have no name for a screen reader
const NO_GROUP = "—";
const HEADING_CELL = "ds:bg-muted ds:font-semibold";

/** What the heading says for a group: the group column's own format (the column need not be displayed). */
export function groupText(group: unknown, column: Column | undefined, format: Formatters): string {
  if (group === null || group === undefined || group === "") return NO_GROUP;
  const text = column ? format.cell(group, column) : String(group);
  return text === "" ? NO_GROUP : text;
}

export function HeadingRow({
  entry,
  columns,
  groupColumn,
  format,
  rowIndex,
  frozen,
  rowHeight = ROW_HEIGHT_PX,
  print = false,
  wrap = false,
}: {
  entry: HeadingEntry;
  /** The displayed columns. */
  columns: readonly Column[];
  /** The column of `groupBy.field` among the dataset's columns. */
  groupColumn: Column | undefined;
  format: Formatters;
  rowIndex?: number | undefined;
  frozen?: readonly number[] | undefined;
  rowHeight?: number;
  print?: boolean;
  /** A4 print only, not slides: the heading's texts wrap and show whole. */
  wrap?: boolean;
}) {
  const text = groupText(entry.group, groupColumn, format);
  const rowClass = print ? "ds:break-after-avoid ds:break-inside-avoid" : undefined;
  const style = { height: rowHeight };
  const subtotal = entry.subtotal;
  if (!subtotal)
    return (
      <tr data-distill-group-heading="" aria-rowindex={rowIndex} className={rowClass} style={style}>
        <th
          scope="rowgroup"
          colSpan={columns.length}
          className={`${cellClass({ key: "", type: "string" }, wrap).replace("ds:truncate", "ds:overflow-visible")} ${HEADING_CELL}`}
        >
          {/* Sticks at the inline start, so the group stays in view while the table scrolls sideways.
              The cell must not clip (overflow: hidden makes IT the span's scroll container, and it
              never scrolls); the span truncates itself. */}
          <span
            className={`ds:sticky ds:inline-block ds:max-w-full ${wrap ? WHOLE_TEXT : "ds:truncate"} ds:align-middle`}
            style={{ insetInlineStart: 12 }}
          >
            {text}
          </span>
        </th>
      </tr>
    );
  return (
    <tr data-distill-group-heading="" aria-rowindex={rowIndex} className={rowClass} style={style}>
      {columns.map((column, index) => {
        const left = frozen?.[index];
        const sticky = left === undefined ? "" : " ds:sticky ds:z-1";
        // The first cell names the group: it is a text whatever its column holds.
        const whole = wrap && (index === 0 || column.type !== "number");
        const className = `${cellClass(column, whole)} ${HEADING_CELL}${sticky}`;
        const value = Object.hasOwn(subtotal.values, column.key)
          ? format.cell(subtotal.values[column.key], column)
          : "";
        // The first cell is the row header that names the group. A subtotal the document wrote for that
        // column shows after the label (it would be lost if the label took the whole cell).
        if (index === 0)
          return (
            <th
              key={column.key}
              scope="rowgroup"
              className={className}
              title={whole ? undefined : value === "" ? text : `${text} ${value}`}
              {...frozenAttrs(left)}
            >
              {value === "" ? (
                text
              ) : (
                <>
                  {text} <CellText column={column} text={value} />
                </>
              )}
            </th>
          );
        return (
          <td
            key={column.key}
            className={className}
            title={whole ? undefined : value}
            {...frozenAttrs(left)}
          >
            <CellText column={column} text={value} />
          </td>
        );
      })}
    </tr>
  );
}
