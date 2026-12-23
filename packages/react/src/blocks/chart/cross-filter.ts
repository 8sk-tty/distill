// The pure parts of chart cross-filtering and of the chart's `onBlockClick` (design v1/m5.md 3.1, 3.4): the value a
// click writes, the values that mark the selection, and the event the host gets. `use-mark-click.ts` wires them to the
// Renderer; `mark-layer.tsx` turns clicks and keys on the marks into calls.
import type { Row } from "@8sk-tty/distill-schema";
import type { CheckedFilter } from "@8sk-tty/distill-schema/internal";
import { check, checkFilterState, choiceNumber } from "../../internal/filter-state.ts";
import { frozenRow } from "../../renderer/block-click.ts";
import type { BlockClickEvent, FilterValue, RendererDiagnostic } from "../../types.ts";

export interface CrossFilterWrite {
  /** What to write; left out when the click writes nothing. */
  value?: FilterValue;
  /** The value that was switched on, as the filter spells it; left out when the click switches one off. */
  added?: string;
  /** The row's value is not one the filter takes. */
  diagnostic?: RendererDiagnostic;
}

/** The select / multi_select of this id: the only types a chart can write. */
export const selectionFilter = (filters: readonly CheckedFilter[] | undefined, id: string) =>
  filters?.find((f) => f.id === id && (f.type === "select" || f.type === "multi_select"));

/** The chosen values of a select / multi_select, as the filter spells them. */
export function chosen(filter: CheckedFilter, current: unknown): string[] {
  const value = current === undefined ? undefined : check(filter, current).value;
  if (typeof value === "string") return value === "" ? [] : [value];
  return Array.isArray(value) ? value : [];
}

export function crossFilterWrite(
  filters: readonly CheckedFilter[] | undefined,
  id: string,
  current: unknown,
  raw: unknown,
): CrossFilterWrite {
  const filter = selectionFilter(filters, id);
  if (filter === undefined || raw === null || raw === undefined || raw === "") return {};
  const multi = filter.type === "multi_select";
  const input = multi ? [String(raw)] : String(raw);
  const [value] = chosen(filter, input);
  if (value === undefined) {
    const [diagnostic] = checkFilterState([filter], { [id]: input }).diagnostics;
    return diagnostic === undefined ? {} : { diagnostic };
  }
  const now = chosen(filter, current);
  if (now.includes(value)) return { value: multi ? now.filter((v) => v !== value) : "" };
  return { value: multi ? [...now, value] : value, added: value };
}

/**
 * The values of `field` whose marks are selected, spelled as the rows spell them; `undefined` when nothing is selected.
 * A chosen value that no row has still counts, so that every mark is dimmed.
 */
export function selectedValuesIn(
  rows: readonly Readonly<Row>[],
  field: string,
  filter: CheckedFilter | undefined,
  current: unknown,
): string[] | undefined {
  if (filter === undefined) return undefined;
  const now = chosen(filter, current);
  if (now.length === 0) return undefined;
  // looked up as the filter's own check does it (a number-like option stands for its number), but without
  // running that check, which reads every option, once per row
  const key = (v: string) => (filter.numeric ? (choiceNumber(v) ?? v) : v);
  const selected = new Set(now.map(key));
  const found = new Set<string>();
  for (const row of rows) {
    const value = row[field];
    if (value === null || value === undefined) continue;
    if (selected.has(key(String(value)))) found.add(String(value));
  }
  return found.size > 0 ? [...found] : now;
}

export interface MarkDatum {
  row: Readonly<Row>;
  /** The column of the clicked series. */
  field: string;
  /** The built-in adapter always gives it. */
  native?: MouseEvent | KeyboardEvent | PointerEvent;
}

export function chartClickEvent(
  blockId: string,
  datum: Required<MarkDatum>,
): Extract<BlockClickEvent, { kind: "chart_mark" }> {
  return {
    kind: "chart_mark",
    blockId,
    blockType: "chart",
    row: frozenRow(datum.row),
    field: datum.field,
    native: datum.native,
  };
}
