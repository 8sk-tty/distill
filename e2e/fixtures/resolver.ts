// A filter-aware ref resolver for e2e: it serves fixed rows the way ADR 0002 D-1 / D-5 asks a resolver to, and
// records every query so a spec can assert what the Renderer asked for. No node imports, so it also runs in the page.
// The types are copied (the e2e package does not depend on @8sk-tty/distill).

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

/** `Date.parse` that throws: a NaN would compare false and silently match nothing. */
function instant(s: string): number {
  const time = Date.parse(s);
  if (Number.isNaN(time)) throw new Error(`not a date: ${s}`);
  return time;
}

/** `gte` is inclusive, `lt` exclusive. A bare date is its UTC midnight. */
function inRange(value: string, { gte, lt }: { gte?: string; lt?: string }): boolean {
  const at = instant(value);
  for (const bound of [gte, lt]) {
    // A date against a datetime would silently shift the boundary.
    if (bound !== undefined && bound.includes("T") !== value.includes("T")) {
      throw new Error(`range bound ${bound} does not fit the value ${value}`);
    }
  }
  return (gte === undefined || at >= instant(gte)) && (lt === undefined || at < instant(lt));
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

/** The Renderer's default sort locale. */
const collator = new Intl.Collator("en-US");
const ISO_DATE = /^\d{4}-\d{2}-\d{2}($|T)/;

/** A cell prepared for sorting: its value, and its instant when it is an ISO date (parsed once, not per comparison). */
interface SortKey {
  value: Row[string];
  time?: number;
}

function sortKey(value: Row[string]): SortKey {
  if (typeof value !== "string" || !ISO_DATE.test(value)) return { value };
  // Looks like a date but is not one ("2026-13-01"): a string, as the Renderer sorts it (instant() would throw).
  const time = Date.parse(value);
  return Number.isNaN(time) ? { value } : { value, time };
}

/** Orders two cells as the Renderer sorts inline rows (packages/react/src/data/compare.ts). */
function compare(a: SortKey, b: SortKey, dir: "asc" | "desc"): number {
  // A missing cell goes last in both directions.
  if (a.value === null || b.value === null)
    return a.value === b.value ? 0 : a.value === null ? 1 : -1;
  if (typeof a.value !== typeof b.value)
    throw new Error(`cannot sort ${typeof a.value} against ${typeof b.value}`);
  let order: number;
  if (typeof a.value !== "string") order = Number(a.value) - Number(b.value);
  else if (a.time !== undefined && b.time !== undefined) order = a.time - b.time;
  else order = collator.compare(a.value, b.value as string);
  return dir === "asc" ? order : -order;
}

/** `rows` in the order of `sort`, as a new array. Each cell's key is built once per row, not once per comparison. */
function sorted(rows: Row[], sort: { field: string; dir: "asc" | "desc" }[]): Row[] {
  if (sort.length === 0) return [...rows];
  const keyed = rows.map((row) => ({
    row,
    keys: sort.map(({ field }) => sortKey(row[field] ?? null)),
  }));
  keyed.sort((a, b) => {
    for (const [i, { dir }] of sort.entries()) {
      const order = compare(a.keys[i] as SortKey, b.keys[i] as SortKey, dir);
      if (order !== 0) return order;
    }
    return 0;
  });
  return keyed.map(({ row }) => row);
}

/** Query shapes kept per resolver. A page-through repeats one shape; a few filter edits in a row need a few more. */
const MAX_CACHED_SHAPES = 8;

/**
 * The part both resolvers share: validate a query the way ADR 0002 D-1 / D-5 asks, then return the matching rows
 * in sort order (unpaged). Throws on an unknown field, filter type or purpose, and on a value that cannot match.
 * The result is kept per query shape (sort and filters; the page, cursor and purpose do not change it), so paging
 * through a long list does not filter and sort every row again on every page. A query that throws is not kept.
 */
function selector(
  rows: Row[],
  /** The columns a query may name. Pass it when `rows` is empty. */
  fields: string[],
) {
  const known = new Set(fields);
  const cache = new Map<string, Row[]>();
  const allowed = (field: string) => {
    if (!known.has(field)) throw new Error(`unknown field: ${field}`);
  };
  // Checked once per query, so a bad value throws even when no row gets compared with it.
  const comparable = (condition: ResolvedCondition) => {
    if (condition.op === "range") {
      const { gte, lt } = condition.value;
      for (const bound of [gte, lt]) if (bound !== undefined) instant(bound);
    } else if (condition.op === "eq" || condition.op === "in") {
      const types = new Set(
        rows.map((row) => row[condition.field]).flatMap((v) => (v == null ? [] : [typeof v])),
      );
      for (const value of [condition.value].flat()) {
        // A column without values has no type, and no row to miss.
        if (types.size > 0 && !types.has(typeof value)) {
          throw new Error(
            `type of ${JSON.stringify(value)} does not fit column ${condition.field}`,
          );
        }
      }
    }
  };

  return ({
    purpose,
    sort = [],
    filters = [],
  }: Pick<ResolverQuery, "purpose" | "sort" | "filters">): Row[] => {
    if (!PURPOSES.includes(purpose)) throw new Error(`unknown purpose: ${purpose}`);
    const shape = JSON.stringify([filters, sort]);
    const kept = cache.get(shape);
    if (kept) {
      // least recently used first
      cache.delete(shape);
      cache.set(shape, kept);
      return kept;
    }
    for (const filter of filters) {
      if (!FILTER_TYPES.includes(filter.type))
        throw new Error(`unknown filter type: ${filter.type}`);
      if (filter.conditions.length === 0) throw new Error(`filter ${filter.id} has no conditions`);
      for (const condition of filter.conditions) {
        allowed(condition.field);
        comparable(condition);
      }
    }
    for (const { field } of sort) allowed(field);

    const matched = sorted(
      rows.filter((row) =>
        filters.every((filter) => filter.conditions.some((condition) => matches(row, condition))),
      ),
      sort,
    );
    cache.set(shape, matched);
    if (cache.size > MAX_CACHED_SHAPES) cache.delete(cache.keys().next().value as string);
    return matched;
  };
}

/** A resolver over `rows`, plus the log of the queries it received (in call order). */
export function recordedResolver(
  rows: Row[],
  /** The columns a query may name. Pass it when `rows` is empty. */
  fields: string[] = rows.flatMap((row) => Object.keys(row)),
) {
  const queries: RecordedQuery[] = [];
  const select = selector(rows, fields);

  const resolver = async ({ signal, ...query }: ResolverQuery) => {
    if (signal.aborted) throw new DOMException("aborted", "AbortError");
    queries.push(structuredClone(query));
    const { page, pageSize } = query;
    const matched = select(query);
    return { rows: matched.slice(page * pageSize, (page + 1) * pageSize), total: matched.length };
  };

  return { resolver, queries };
}

// ---------------------------------------------------------------------------------------------------------------
// Cursor paging (m3.md 3.19). The query has no page number: it carries the `nextCursor` of the previous answer,
// and the first page has none. Copied like the types above; the playground e2e page (cursor=paged) hands this resolver to the
// Renderer as a CursorResolver, so `pnpm typecheck` catches most drift from CursorResolverQuery / Result of @8sk-tty/distill.

export interface CursorResolverQuery extends Omit<ResolverQuery, "page"> {
  /** Absent on the first page; otherwise exactly the `nextCursor` the resolver returned. */
  cursor?: string;
}

export interface CursorResolverResult {
  rows: Row[];
  /** `null` on the last page. */
  nextCursor: string | null;
  total?: number;
}

/** The whole query as received, minus the signal. Anything else the Renderer sends (a `transform`, say) is kept. */
export type RecordedCursorQuery = Omit<CursorResolverQuery, "signal">;

/** A short fingerprint of the query shape (sort and filters), so a cursor can be tied to the query it came from. */
function fingerprint(shape: string): string {
  let hash = 5381;
  for (let i = 0; i < shape.length; i++) hash = ((hash * 33) ^ shape.charCodeAt(i)) >>> 0;
  return hash.toString(36);
}

const CURSOR = /^c:([0-9a-z]+):([0-9]+)$/;

/**
 * A cursor resolver over `rows`, plus the log of its queries (cursor included, in call order).
 * The cursor is opaque to the Renderer; here it is `c:<shape>:<offset>`, the offset into the filtered, sorted rows
 * of one sort and filter set. A cursor that is not one this resolver handed out for this same sort and filters
 * throws, so a Renderer that keeps a cursor across a sort or filter change fails loudly (m3.md 3.19: that change
 * must restart from the first page). `pageSize` must be a positive integer. `withTotal: false` leaves `total` out.
 */
export function recordedCursorResolver(
  rows: Row[],
  /** The columns a query may name. Pass it when `rows` is empty. */
  fields: string[] = rows.flatMap((row) => Object.keys(row)),
  { withTotal = true }: { withTotal?: boolean } = {},
) {
  const queries: RecordedCursorQuery[] = [];
  const select = selector(rows, fields);

  const resolver = async ({
    signal,
    ...query
  }: CursorResolverQuery): Promise<CursorResolverResult> => {
    if (signal.aborted) throw new DOMException("aborted", "AbortError");
    const { cursor, pageSize } = query;
    // A pageSize of 0 would answer an empty page with a cursor that never moves.
    if (!Number.isInteger(pageSize) || pageSize < 1)
      throw new Error(`invalid pageSize: ${pageSize}`);
    queries.push(structuredClone(query));
    const matched = select(query);
    // The same JSON the selector keys its cache by: what changes the rows, not the page, purpose or size.
    const shape = fingerprint(JSON.stringify([query.filters ?? [], query.sort ?? []]));
    let offset = 0;
    if (cursor !== undefined) {
      const parts = CURSOR.exec(cursor);
      offset = parts && parts[1] === shape ? Number(parts[2]) : Number.NaN;
      if (Number.isNaN(offset) || offset > matched.length)
        throw new Error(`unknown cursor: ${cursor}`);
    }
    const end = offset + pageSize;
    return {
      rows: matched.slice(offset, end),
      nextCursor: end < matched.length ? `c:${shape}:${end}` : null,
      ...(withTotal ? { total: matched.length } : {}),
    };
  };

  return { resolver, queries };
}
