// Filter state values -> the conditions each dataset is filtered by (ADR 0002 D-1, D-5). The
// one resolution: inline rows, ref resolvers and `getInitialQueries` all get its result.
import { type Column, isCellValueValid } from "./dataset.ts";
import { nextDay, startOfDay } from "./day-bounds.ts";
import type { ParsedDocument } from "./parse.ts";
import type { FilterState, ResolvedCondition, ResolvedFilter } from "./query.ts";
import type { ReplicaAddress } from "./repeat.ts";
import { DEFAULT_TIME_ZONE, validTimeZone } from "./time-zone.ts";

export interface FilterSource {
  document: ParsedDocument;
  state: { filters?: FilterState };
}

type Filter = ParsedDocument["filters"][number];
/** The condition a value puts on one bound column, if it can filter that column. */
type OnColumn = (column: Column) => ResolvedCondition | undefined;

const JSON_NUMBER = /^-?(0|[1-9]\d*)(\.\d+)?([eE][+-]?\d+)?$/;

/** The text of an option as the value of a number column. */
function toNumber(text: string): number | undefined {
  if (!JSON_NUMBER.test(text)) return undefined;
  const n = Number(text);
  return Number.isFinite(n) ? n : undefined;
}

/** `{ from?, to? }` with at least one real day, in order; anything else is no range. */
function dayRange(value: unknown): { from?: string; to?: string } | undefined {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return undefined;
  const range: { from?: string; to?: string } = {};
  for (const [key, day] of Object.entries(value)) {
    if (day === undefined) continue;
    if (key !== "from" && key !== "to") return undefined;
    if (typeof day !== "string" || !isCellValueValid("date", day)) return undefined;
    range[key] = day;
  }
  const { from, to } = range;
  if (from === undefined && to === undefined) return undefined;
  return from !== undefined && to !== undefined && from > to ? undefined : range;
}

/**
 * Undefined when the value does not filter: empty, or the wrong shape. The state comes from the
 * host, so nothing about the value is assumed.
 */
function onColumn(
  type: Filter["type"],
  value: unknown,
  timeZone: () => string,
): OnColumn | undefined {
  switch (type) {
    case "select":
      if (typeof value !== "string" || value === "") return undefined;
      return (column) => {
        const wanted =
          column.type === "string" ? value : column.type === "number" ? toNumber(value) : undefined;
        return wanted === undefined ? undefined : { field: column.key, op: "eq", value: wanted };
      };
    case "multi_select": {
      if (!Array.isArray(value)) return undefined;
      // One list for every bound column of a kind: a selection can be long.
      const texts = value.filter((v): v is string => typeof v === "string");
      let numbers: number[] | undefined;
      return (column) => {
        const wanted: (string | number)[] =
          column.type === "string"
            ? texts
            : column.type === "number"
              ? (numbers ??= texts.map(toNumber).filter((n) => n !== undefined))
              : [];
        return wanted.length === 0 ? undefined : { field: column.key, op: "in", value: wanted };
      };
    }
    case "search":
      if (typeof value !== "string" || value.trim() === "") return undefined;
      return (column) =>
        column.type === "string" ? { field: column.key, op: "contains", value } : undefined;
    case "date_range": {
      const range = dayRange(value);
      if (!range) return undefined;
      // The upper bound is exclusive: the start of the day after the selected end.
      const end = range.to === undefined ? undefined : nextDay(range.to);
      const bounds = (bound: (day: string) => string) => ({
        ...(range.from === undefined ? {} : { gte: bound(range.from) }),
        ...(end === undefined ? {} : { lt: bound(end) }),
      });
      // Worked out once however many columns are bound: the time zone arithmetic is slow.
      let times: ReturnType<typeof bounds> | undefined;
      return (column) => {
        if (column.type !== "date" && column.type !== "datetime") return undefined;
        const value =
          column.type === "date"
            ? bounds((day) => day)
            : (times ??= bounds((day) => startOfDay(day, timeZone())));
        return { field: column.key, op: "range", value };
      };
    }
    default:
      return undefined;
  }
}

/** Columns of a dataset that can be filtered (the rows of a `url` one are filtered like inline rows). */
function columnsOf(document: ParsedDocument, datasetId: string): readonly Column[] {
  if (!Object.hasOwn(document.datasets, datasetId)) return [];
  const entry = document.datasets[datasetId];
  if (entry?.status !== "ok") return [];
  return entry.dataset.columns;
}

/**
 * The filters with a value that are bound to the dataset, in document order, each with one
 * condition per bound column (in binding order; a column bound again adds none). `exclude` leaves one filter out: a chart is not
 * filtered by the filter its own `crossFilter` writes (m5.md §3.1). Never throws on what the state holds.
 */
export function resolveDatasetFilters(
  datasetId: string,
  { document, state }: FilterSource,
  exclude?: string,
): ResolvedFilter[] {
  let zone: string | undefined;
  // The zone the formatters show dates in, with their default for a missing or invalid one.
  const timeZone = () => (zone ??= validTimeZone(document.meta.timezone) ?? DEFAULT_TIME_ZONE);
  const resolved: ResolvedFilter[] = [];
  for (const filter of document.filters) {
    const bindings = filter.bindings.filter((b) => b.dataset === datasetId);
    if (bindings.length === 0 || filter.id === exclude) continue;
    let condition: OnColumn | undefined;
    try {
      const values = state.filters;
      if (!values || !Object.hasOwn(values, filter.id)) continue;
      condition = onColumn(filter.type, values[filter.id], timeZone);
    } catch {
      continue; // a getter or proxy of the host that throws
    }
    if (!condition) continue;
    const columns = columnsOf(document, datasetId);
    const conditions: ResolvedCondition[] = [];
    for (const field of new Set(bindings.map((b) => b.field))) {
      const column = columns.find((c) => c.key === field);
      const made = column && condition(column);
      if (made) conditions.push(made);
    }
    if (conditions.length > 0) resolved.push({ id: filter.id, type: filter.type, conditions });
  }
  return resolved;
}

/**
 * True while the rows shown are not all the rows of the dataset: a filter changes them, or they are
 * those of one `replica` of a repeat. A total row is hidden then. `resolve` is for a caller that keeps
 * the resolved lists.
 */
export function isDatasetFiltered(
  datasetId: string,
  source: FilterSource,
  replica?: ReplicaAddress,
  resolve = resolveDatasetFilters,
): boolean {
  return replica !== undefined || resolve(datasetId, source).length > 0;
}
