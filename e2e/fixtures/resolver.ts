// A filter-aware ref resolver for e2e: it serves fixed rows the way ADR 0002 D-1 / D-5 asks a resolver to, and
// records every query so a spec can assert what the Renderer asked for. No node imports, so it also runs in the page.
// The types are copied from the ADR until @8sk-tty/distill exports them.

export type Row = Record<string, string | number | boolean | null>;

export type ResolvedCondition =
  | { field: string; op: "eq"; value: string | number }
  | { field: string; op: "in"; value: (string | number)[] }
  | { field: string; op: "range"; value: { gte?: string; lt?: string } }
  | { field: string; op: "contains"; value: string };

export interface ResolvedFilter {
  id: string;
  type: "select" | "multi_select" | "date_range" | "search";
  /** OR within one filter, AND between filters. */
  conditions: ResolvedCondition[];
}

export interface ResolverQuery {
  sourceKey: string;
  /** 0-based. */
  page: number;
  pageSize: number;
  sort?: { field: string; dir: "asc" | "desc" }[];
  purpose: "screen" | "print" | "export";
  filters?: ResolvedFilter[];
  signal: AbortSignal;
}

export type RecordedQuery = Omit<ResolverQuery, "signal">;

const PURPOSES = ["screen", "print", "export"];
const FILTER_TYPES = ["select", "multi_select", "date_range", "search"];

/** `gte` is inclusive, `lt` exclusive. A bound with a time is an instant; a bare date compares as text. */
function inRange(value: string, { gte, lt }: { gte?: string; lt?: string }): boolean {
  const timed = value.includes("T");
  for (const bound of [gte, lt]) {
    // A date against a datetime would compare as NaN and silently match nothing.
    if (bound !== undefined && bound.includes("T") !== timed) {
      throw new Error(`range bound ${bound} does not fit the value ${value}`);
    }
  }
  const key = (s: string) => (timed ? Date.parse(s) : s);
  return (
    (gte === undefined || key(value) >= key(gte)) && (lt === undefined || key(value) < key(lt))
  );
}

function matches(row: Row, condition: ResolvedCondition): boolean {
  const value = row[condition.field] ?? null;
  switch (condition.op) {
    case "eq":
      return value === condition.value;
    case "in":
      return condition.value.some((v) => v === value);
    case "range":
      return typeof value === "string" && inRange(value, condition.value);
    case "contains":
      return (
        typeof value === "string" && value.toLowerCase().includes(condition.value.toLowerCase())
      );
    default:
      throw new Error(`unknown op: ${(condition as { op: string }).op}`);
  }
}

function compare(a: Row[string], b: Row[string]): number {
  if (a === b) return 0;
  if (a === null) return 1;
  if (b === null) return -1;
  return a < b ? -1 : 1;
}

/** A resolver over `rows`, plus the log of the queries it received (in call order). */
export function recordedResolver(
  rows: Row[],
  /** The columns a query may name. Pass it when `rows` is empty. */
  fields: string[] = rows.flatMap((row) => Object.keys(row)),
) {
  const queries: RecordedQuery[] = [];
  const known = new Set(fields);
  const allowed = (field: string) => {
    if (!known.has(field)) throw new Error(`unknown field: ${field}`);
  };

  const resolver = async ({ signal, ...query }: ResolverQuery) => {
    if (signal.aborted) throw new DOMException("aborted", "AbortError");
    queries.push(structuredClone(query));
    const { page, pageSize, sort = [], purpose, filters = [] } = query;
    if (!PURPOSES.includes(purpose)) throw new Error(`unknown purpose: ${purpose}`);
    for (const filter of filters) {
      if (!FILTER_TYPES.includes(filter.type))
        throw new Error(`unknown filter type: ${filter.type}`);
      if (filter.conditions.length === 0) throw new Error(`filter ${filter.id} has no conditions`);
      for (const condition of filter.conditions) allowed(condition.field);
    }
    for (const { field } of sort) allowed(field);

    const matched = rows.filter((row) =>
      filters.every((filter) => filter.conditions.some((condition) => matches(row, condition))),
    );
    matched.sort((a, b) => {
      for (const { field, dir } of sort) {
        const order = compare(a[field] ?? null, b[field] ?? null);
        if (order !== 0) return dir === "asc" ? order : -order;
      }
      return 0;
    });
    return { rows: matched.slice(page * pageSize, (page + 1) * pageSize), total: matched.length };
  };

  return { resolver, queries };
}
