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
  { withTotal, delayMs, log, track }: CursorFixtureOptions,
): Record<string, CursorResolver> {
  const resolvers = Object.create(null) as Record<string, CursorResolver>;
  for (const [sourceKey, columns] of columnsByKey) {
    // Built on the first call: a key nobody asks for (or a resolver React discarded) builds no rows, and a big one
    // (100k rows) does not slow the page load.
    let made: ReturnType<typeof recordedCursorResolver> | undefined;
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
      return made.resolver(q);
    };
  }
  return resolvers;
}
