// The display-row model of the table (m3.md 3.11). What is drawn is a list of entries, not the data rows:
// group heading rows and the open row detail count as virtual rows too. So the virtualizer's count,
// `aria-rowindex` and the total row's index all come from the entry list, and a data request goes out
// in data indexes (`dataIndexAt`). Pure: no React, so it is tested without a DOM.
import { isCellValueValid } from "@8sk-tty/distill-schema";
import type { Column, Row, RowState } from "../../types.ts";

export interface Subtotal {
  group: string | number | boolean | null;
  values: Readonly<Record<string, string | number | null>>;
}

export interface GroupBySpec {
  field: string;
  dir?: "asc" | "desc" | undefined;
  subtotals?: readonly Subtotal[] | undefined;
}

/** A group heading row. `dataIndex` is the first data row of the group (what it asks the data layer for). */
export interface HeadingEntry {
  kind: "heading";
  group: unknown;
  dataIndex: number;
  /** Stable across scrolling and opening a detail: it follows the group's first row. */
  key: string;
  subtotal?: Subtotal | undefined;
}
export interface DataEntry {
  kind: "data";
  dataIndex: number;
}
/** The open row detail, right after its data row. */
export interface DetailEntry {
  kind: "detail";
  dataIndex: number;
}
export type DisplayEntry = HeadingEntry | DataEntry | DetailEntry;

/** What the virtualizer and the markup read; the same shape for inline and ref data. */
export interface EntryList {
  count: number;
  at(index: number): DisplayEntry;
  /** The data row an entry stands for (a heading: the first row under it). */
  dataIndexAt(index: number): number;
  /** Stable key (`getItemKey`): `h:<first row>`, `r:<row>`, `d:<row>`. */
  keyAt(index: number): string;
}

/**
 * Where the subtotals of each group are, by the key of the group's cells, last first (`pop` takes the
 * first one left). The same pairs as `makeMatcher("eq", type, group)` accepts, found without trying
 * every subtotal at every heading: null is the missing group, a boolean may be written "true" or
 * "false", and a `group` that does not fit the column matches nothing.
 */
function subtotalsByKey(type: Column["type"], subtotals: readonly Subtotal[]) {
  const byKey = new Map<number | string | undefined, number[]>();
  for (let s = subtotals.length - 1; s >= 0; s -= 1) {
    const { group } = subtotals[s]!;
    const value =
      type === "boolean" && (group === "true" || group === "false") ? group === "true" : group;
    const key = groupKey(type, value);
    if (key === undefined && group !== null) continue;
    const found = byKey.get(key);
    if (found) found.push(s);
    else byKey.set(key, [s]);
  }
  return byKey;
}

/**
 * The comparable form of a group cell, the one the sort (`data/compare.ts`) and `makeMatcher` compare:
 * a boolean is 0 / 1, a date or datetime is its instant. A cell that is null, absent or does not fit
 * the column's type is missing (`undefined`). Strings compare as written (the sort's collator also
 * ties canonically equivalent spellings; that is not followed here).
 */
function groupKey(type: Column["type"], value: unknown): number | string | undefined {
  if (value === null || value === undefined || !isCellValueValid(type, value)) return undefined;
  switch (type) {
    case "boolean":
      return value ? 1 : 0;
    case "date":
    case "datetime":
      return Date.parse(value as string);
    default:
      return value as number | string;
  }
}

/**
 * Two cells of the group column (of `type`) are in one group: they have the same key, and all the
 * missing values are one group. Rows the sort holds together must not be split into several headings.
 */
export function sameGroup(type: Column["type"], a: unknown, b: unknown): boolean {
  return groupKey(type, a) === groupKey(type, b);
}

export function entryKey(entry: DisplayEntry): string {
  if (entry.kind === "heading") return entry.key;
  return `${entry.kind === "data" ? "r" : "d"}:${entry.dataIndex}`;
}

export interface InlineEntriesInput {
  rows: readonly Row[];
  columns: readonly Column[];
  groupBy?: GroupBySpec | undefined;
  /** False while a filter is on: the batch job's subtotals no longer describe the rows shown. */
  showSubtotals: boolean;
  /** The data row whose detail is open. */
  openDetail: number | null;
}

/** A `groupBy.subtotals` entry that no row has: where it is in the array, and its group. */
export interface UnmatchedSubtotal {
  index: number;
  group: unknown;
}

export interface InlineEntries {
  entries: DisplayEntry[];
  /** Entries of `subtotals` that no row has (only when subtotals are shown). */
  unmatched: UnmatchedSubtotal[];
}

export function buildInlineEntries(input: InlineEntriesInput): InlineEntries {
  const { rows, columns, groupBy, showSubtotals, openDetail } = input;
  const entries: DisplayEntry[] = [];
  const pushRow = (i: number) => {
    entries.push({ kind: "data", dataIndex: i });
    if (i === openDetail) entries.push({ kind: "detail", dataIndex: i });
  };
  if (!groupBy) {
    for (let i = 0; i < rows.length; i++) pushRow(i);
    return { entries, unmatched: [] };
  }

  const type = columns.find((c) => c.key === groupBy.field)?.type ?? "string";
  const subtotals = showSubtotals ? (groupBy.subtotals ?? []) : [];
  const waiting = subtotalsByKey(type, subtotals);
  const used = new Set<number>();
  for (let i = 0; i < rows.length; i++) {
    const value = rows[i]?.[groupBy.field];
    if (i === 0 || !sameGroup(type, rows[i - 1]?.[groupBy.field], value)) {
      const found = waiting.get(groupKey(type, value))?.pop();
      if (found !== undefined) used.add(found);
      entries.push({
        kind: "heading",
        group: value,
        dataIndex: i,
        key: `h:${i}`,
        subtotal: found === undefined ? undefined : subtotals[found],
      });
    }
    pushRow(i);
  }
  const unmatched = subtotals.flatMap((s, index) =>
    used.has(index) ? [] : [{ index, group: s.group }],
  );
  return { entries, unmatched };
}

export function inlineList(entries: readonly DisplayEntry[]): EntryList {
  return {
    count: entries.length,
    at: (index) => entries[index] as DisplayEntry,
    dataIndexAt: (index) => (entries[index] as DisplayEntry).dataIndex,
    keyAt: (index) => entryKey(entries[index] as DisplayEntry),
  };
}

/** Ref data: one data entry per row, plus the open row's detail. No heading rows on ref data. */
export function refList(total: number, openDetail: number | null): EntryList {
  const open = openDetail !== null && openDetail >= 0 && openDetail < total ? openDetail : null;
  const at = (index: number): DisplayEntry => {
    if (open === null || index <= open) return { kind: "data", dataIndex: index };
    if (index === open + 1) return { kind: "detail", dataIndex: open };
    return { kind: "data", dataIndex: index - 1 };
  };
  return {
    count: total + (open === null ? 0 : 1),
    at,
    dataIndexAt: (index) => at(index).dataIndex,
    keyAt: (index) => entryKey(at(index)),
  };
}

/**
 * Ref data: the group value shows on the first row of a group only. A row is blank when it and the row
 * before it are loaded and are in one group (`sameGroup`, by the group column's `type`); with a neighbour
 * that is not loaded the value shows (what cannot be compared is not hidden).
 */
export function groupCellBlank(
  field: string,
  type: Column["type"],
  index: number,
  getRow: (index: number) => RowState,
): boolean {
  if (index <= 0) return false;
  const current = getRow(index);
  const previous = getRow(index - 1);
  if (current.state !== "loaded" || previous.state !== "loaded") return false;
  return sameGroup(type, previous.row[field], current.row[field]);
}

/**
 * The open detail survives only while it is the same request (sort, status), the same inline rows
 * and its row is still there and loaded; otherwise it closes (m3.md 3.11: "closes when sort or
 * page load makes it disappear"). An inline dataset has no request status, so a filter or an
 * update shows as another `rows` array: the row at that index may be another row now.
 */
export function keepOpenDetail(
  open: { index: number; key: string; rows?: readonly Row[] | undefined } | null,
  requestKey: string,
  total: number,
  getRow: (index: number) => RowState,
  rows?: readonly Row[] | undefined,
): number | null {
  if (!open || open.key !== requestKey || open.rows !== rows) return null;
  if (open.index < 0 || open.index >= total) return null;
  return getRow(open.index).state === "loaded" ? open.index : null;
}
