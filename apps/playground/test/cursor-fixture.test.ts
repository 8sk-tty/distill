// The cursor fixture of the e2e page (cursor=paged): e2e/fixtures/resolver.ts plus the per-sourceKey wiring of
// apps/playground/src/e2e/cursor-fixture.ts.
import { describe, expect, test } from "bun:test";
import type { Column } from "@8sk-tty/distill-schema";
import {
  type RecordedCursorQuery,
  recordedCursorResolver,
  type Row,
} from "../../../e2e/fixtures/resolver.ts";
import { buildCursorResolvers } from "../src/e2e/cursor-fixture.ts";

const signal = new AbortController().signal;
const query = (over: Record<string, unknown> = {}) => ({
  sourceKey: "audit-log",
  pageSize: 50,
  purpose: "screen" as const,
  signal,
  ...over,
});

/** Counts the `Date.parse` calls made while `run` executes. */
async function countDateParses(run: () => Promise<unknown>): Promise<number> {
  const real = Date.parse;
  let calls = 0;
  Date.parse = (s: string) => {
    calls += 1;
    return real(s);
  };
  try {
    await run();
  } finally {
    Date.parse = real;
  }
  return calls;
}

const dated = (n: number): Row[] =>
  Array.from({ length: n }, (_, i) => ({
    id: i,
    at: `2026-${String((i % 12) + 1).padStart(2, "0")}-${String((i % 28) + 1).padStart(2, "0")}`,
    region: i % 2 === 0 ? "east" : "west",
  }));

describe("recordedCursorResolver: filtered, sorted rows are kept per query shape", () => {
  const sort = [{ field: "at", dir: "asc" as const }];

  test("the first page parses each date once, later pages parse none", async () => {
    const { resolver } = recordedCursorResolver(dated(2000));
    let cursor: string | undefined;
    const first = await countDateParses(async () => {
      const page = await resolver(query({ sort }));
      cursor = page.nextCursor ?? undefined;
    });
    // one key per row, not one per comparison (n log n)
    expect(first).toBeGreaterThan(0);
    expect(first).toBeLessThanOrEqual(2000);
    const later = await countDateParses(() => resolver(query({ sort, cursor })));
    expect(later).toBe(0);
  });

  test("paging through every page gives each row once, in sort order", async () => {
    const rows = dated(500);
    const { resolver } = recordedCursorResolver(rows);
    const ids: number[] = [];
    let cursor: string | undefined;
    do {
      const page = await resolver(query({ sort, pageSize: 70, cursor }));
      ids.push(...page.rows.map((r) => r.id as number));
      cursor = page.nextCursor ?? undefined;
    } while (cursor);
    const expected = [...rows]
      .sort((a, b) => Date.parse(a.at as string) - Date.parse(b.at as string))
      .map((r) => r.id as number);
    expect(ids).toEqual(expected);
  });

  test("another sort or another filter is a new query shape and is computed again", async () => {
    const { resolver } = recordedCursorResolver(dated(300));
    await resolver(query({ sort }));
    const desc = await resolver(query({ sort: [{ field: "at", dir: "desc" }], pageSize: 1 }));
    const asc = await resolver(query({ sort, pageSize: 1 }));
    expect(desc.rows[0]?.at).toBe("2026-12-28");
    expect(asc.rows[0]?.at).toBe("2026-01-01");
    const filter = {
      id: "region",
      type: "select" as const,
      conditions: [{ field: "region", op: "eq" as const, value: "west" }],
    };
    const west = await resolver(query({ sort, filters: [filter], pageSize: 1000 }));
    expect(west.total).toBe(150);
    expect(west.rows.every((r) => r.region === "west")).toBe(true);
  });

  test("an invalid query still throws on every call (a failure is not cached)", async () => {
    const { resolver } = recordedCursorResolver(dated(10));
    const bad = query({ sort: [{ field: "nope", dir: "asc" }] });
    await expect(resolver(bad)).rejects.toThrow("unknown field: nope");
    await expect(resolver(bad)).rejects.toThrow("unknown field: nope");
  });

  test("the cache stays small: many different queries do not keep every result", async () => {
    const { resolver } = recordedCursorResolver(dated(50));
    for (let i = 0; i < 200; i++) {
      const filter = {
        id: "search",
        type: "search" as const,
        conditions: [{ field: "region", op: "contains" as const, value: `e${i}` }],
      };
      await resolver(query({ filters: [filter] }));
    }
    // evicted shapes are simply computed again
    const again = await resolver(query({ pageSize: 3 }));
    expect(again.rows).toHaveLength(3);
  });
});

describe("buildCursorResolvers", () => {
  const columns: Column[] = [{ key: "id", type: "number" }] as Column[];
  const makeRows = () => [{ id: 1 }, { id: 2 }, { id: 3 }];

  test("a sourceKey of __proto__ is a plain key in the resolvers and in the query log", async () => {
    const log: Record<string, RecordedCursorQuery[]> = Object.create(null);
    const resolvers = buildCursorResolvers(new Map([["__proto__", columns]]), makeRows, {
      withTotal: true,
      delayMs: 0,
      log,
    });
    expect(Object.keys(resolvers)).toEqual(["__proto__"]);
    const resolver = resolvers["__proto__"];
    if (!resolver) throw new Error("no resolver");
    await resolver(query({ sourceKey: "__proto__", pageSize: 2 }));
    expect(Object.keys(log)).toEqual(["__proto__"]);
    expect(log["__proto__"]).toHaveLength(1);
    expect(Object.getPrototypeOf({})).toBe(Object.prototype);
  });

  test("no-total leaves total out; a resolver that was never called leaves no log entry", async () => {
    const log: Record<string, RecordedCursorQuery[]> = Object.create(null);
    const resolvers = buildCursorResolvers(
      new Map([
        ["a", columns],
        ["b", columns],
      ]),
      makeRows,
      { withTotal: false, delayMs: 0, log },
    );
    const a = resolvers["a"];
    if (!a) throw new Error("no resolver");
    const page = await a(query({ sourceKey: "a", pageSize: 2 }));
    expect(page.total).toBeUndefined();
    expect(page.nextCursor).toMatch(/^c:[0-9a-z]+:2$/);
    expect(Object.keys(log)).toEqual(["a"]);
  });

  test("the rows are built when the resolver is first called, once, and not for a key never asked for", async () => {
    let built = 0;
    const log: Record<string, RecordedCursorQuery[]> = Object.create(null);
    const resolvers = buildCursorResolvers(
      new Map([
        ["a", columns],
        ["b", columns],
      ]),
      () => {
        built += 1;
        return makeRows();
      },
      { withTotal: true, delayMs: 0, log },
    );
    expect(built).toBe(0);
    const a = resolvers["a"];
    if (!a) throw new Error("no resolver");
    const first = await a(query({ sourceKey: "a", pageSize: 2 }));
    await a(query({ sourceKey: "a", pageSize: 2, cursor: first.nextCursor }));
    expect(built).toBe(1);
  });

  test("track sees every call with its cursor, and the abort that comes while it waits", async () => {
    const log: Record<string, RecordedCursorQuery[]> = Object.create(null);
    const seen: { sourceKey: string; cursor: string | undefined; purpose: string }[] = [];
    const resolvers = buildCursorResolvers(new Map([["a", columns]]), makeRows, {
      withTotal: true,
      delayMs: 20,
      log,
      track: (q) => seen.push({ sourceKey: q.sourceKey, cursor: q.cursor, purpose: q.purpose }),
    });
    const a = resolvers["a"];
    if (!a) throw new Error("no resolver");
    const first = await a(query({ sourceKey: "a", pageSize: 2 }));
    const controller = new AbortController();
    const second = a(
      query({ sourceKey: "a", pageSize: 2, cursor: first.nextCursor, signal: controller.signal }),
    );
    controller.abort();
    // checked again after the delay: an answer to an aborted call is not handed back
    await expect(second).rejects.toThrow("aborted");
    expect(seen.map((q) => q.cursor)).toEqual([undefined, first.nextCursor ?? undefined]);
    // the aborted call did not reach the recorded resolver
    expect(log["a"]).toHaveLength(1);
  });
});
