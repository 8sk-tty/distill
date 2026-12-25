// The cursor=paged / cursor=no-total fixture of the e2e page: e2e/fixtures/resolver.ts behind one resolver per
// sourceKey. Apart from main.tsx so a unit test can run it without a browser.
import type { CursorResolver, CursorResolverQuery } from "@8sk-tty/distill";
import type { Column } from "@8sk-tty/distill-schema";
import {
  type RecordedCursorQuery,
  recordedCursorResolver,
  type Row,
} from "../../../../e2e/fixtures/resolver.ts";

export interface CursorFixtureOptions {
  /** `false` leaves `total` out of every answer (cursor=no-total). */
  withTotal: boolean;
  /** Answer this long after the query arrives (delay=). */
  delayMs: number;
  /**
   * The rows of the 1st, 2nd, ... response, repeated in a cycle, whatever `pageSize` asks (cursorSizes=). 0 is an
   * empty response. The cursor names the step, so a response asked again is the same.
   */
  sizes?: number[] | undefined;
  /** With `sizes`: the first response asked a second time holds one row less, once (cursorChange=). */
  changeOnce?: boolean | undefined;
  /** Receives each sourceKey's query log, once the key's resolver is first called. */
  log: Record<string, RecordedCursorQuery[]>;
  /** Told of every call the moment it arrives (before the delay), aborted or not, so a page can count and watch it. */
  track?: (query: CursorResolverQuery) => void;
}

/**
 * One cursor resolver per sourceKey. Both maps are keyed by sourceKey, so a key such as `__proto__` or `toString`
 * must stay a plain key: the resolver map has no prototype (and the caller's `log` should have none either).
 */
export function buildCursorResolvers(
  columnsByKey: Map<string, Column[]>,
  makeRows: (columns: Column[]) => Row[],
  { withTotal, delayMs, sizes, changeOnce, log, track }: CursorFixtureOptions,
): Record<string, CursorResolver> {
  const resolvers = Object.create(null) as Record<string, CursorResolver>;
  for (const [sourceKey, columns] of columnsByKey) {
    // Built on the first call: a key nobody asks for (or a resolver React discarded) builds no rows, and a big one
    // (100k rows) does not slow the page load.
    let made: ReturnType<typeof recordedCursorResolver> | undefined;
    const answered = new Set<string | undefined>();
    let changed = false;
    resolvers[sourceKey] = async (q) => {
      track?.(q);
      made ??= recordedCursorResolver(
        makeRows(columns),
        columns.map((c) => c.key),
        { withTotal },
      );
      // Registered when called, so a resolver React discarded (StrictMode builds the memo twice) leaves no empty log.
      log[sourceKey] = made.queries;
      if (delayMs > 0) await new Promise((r) => setTimeout(r, delayMs));
      // The Renderer aborts while the answer is on its way: an aborted call must not be answered.
      q.signal.throwIfAborted();
      if (!sizes) return made.resolver(q);
      const result = await sized(made.resolver, sizes, q, withTotal);
      const again = answered.has(q.cursor);
      answered.add(q.cursor);
      if (!changeOnce || changed || !again) return result;
      changed = true;
      return { ...result, rows: result.rows.slice(0, -1) };
    };
  }
  return resolvers;
}

/** One response of `sizes` rows: the cursor is "<step>|<the cursor of the recorded resolver>". */
async function sized(
  resolver: CursorResolver,
  sizes: number[],
  query: CursorResolverQuery,
  withTotal: boolean,
) {
  const { cursor, ...rest } = query;
  const bar = cursor?.indexOf("|") ?? -1;
  const step = cursor === undefined ? 0 : Number(cursor.slice(0, bar));
  const inner = cursor === undefined ? "" : cursor.slice(bar + 1);
  const size = sizes[step % sizes.length] as number;
  const result = await resolver({
    ...rest,
    ...(inner ? { cursor: inner } : {}),
    pageSize: Math.max(1, size),
  });
  const empty = size === 0;
  const next = empty ? inner : result.nextCursor;
  return {
    rows: empty ? [] : result.rows,
    nextCursor: next === null ? null : `${step + 1}|${next}`,
    ...(withTotal ? { total: result.total as number } : {}),
  };
}
