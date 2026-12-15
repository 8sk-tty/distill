// The cursor=paged / cursor=no-total fixture of the e2e page: e2e/fixtures/resolver.ts behind one resolver per
// sourceKey. Apart from main.tsx so a unit test can run it without a browser.
import type { CursorResolver } from "@8sk-tty/distill";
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
}

/**
 * One cursor resolver per sourceKey. Both maps are keyed by sourceKey, so a key such as `__proto__` or `toString`
 * must stay a plain key: the resolver map has no prototype (and the caller's `log` should have none either).
 */
export function buildCursorResolvers(
  columnsByKey: Map<string, Column[]>,
  makeRows: (columns: Column[]) => Row[],
  { withTotal, delayMs, log }: CursorFixtureOptions,
): Record<string, CursorResolver> {
  const resolvers = Object.create(null) as Record<string, CursorResolver>;
  for (const [sourceKey, columns] of columnsByKey) {
    const { resolver, queries } = recordedCursorResolver(
      makeRows(columns),
      columns.map((c) => c.key),
      { withTotal },
    );
    resolvers[sourceKey] = async (q) => {
      // Registered when called, so a resolver React discarded (StrictMode builds the memo twice) leaves no empty log.
      log[sourceKey] = queries;
      if (delayMs > 0) await new Promise((r) => setTimeout(r, delayMs));
      return resolver(q);
    };
  }
  return resolvers;
}
