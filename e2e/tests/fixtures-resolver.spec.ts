// The recorded resolvers are test fixtures that other specs trust, so their own behaviour is pinned here.
// No page is opened: this is plain Node code (the Playwright runner is only the harness, as for the other
// fixture checks).
import { expect, test } from "@playwright/test";
import {
  recordedCursorResolver,
  recordedResolver,
  type CursorResolverQuery,
  type ResolverQuery,
  type Row,
} from "../fixtures/resolver.ts";

const rows: Row[] = [
  { id: 1, region: "east", amount: 30 },
  { id: 2, region: "west", amount: 10 },
  { id: 3, region: "east", amount: 20 },
  { id: 4, region: "north", amount: 50 },
  { id: 5, region: "east", amount: 40 },
];

const pageQuery = (over: Partial<ResolverQuery> = {}): ResolverQuery => ({
  sourceKey: "audit-log",
  page: 0,
  pageSize: 2,
  purpose: "screen",
  signal: new AbortController().signal,
  ...over,
});
const cursorQuery = (over: Partial<CursorResolverQuery> = {}): CursorResolverQuery => ({
  sourceKey: "audit-log",
  pageSize: 2,
  purpose: "screen",
  signal: new AbortController().signal,
  ...over,
});
const east = {
  id: "region",
  type: "select" as const,
  conditions: [{ field: "region", op: "eq" as const, value: "east" }],
};

test.describe("recordedResolver (page paging, unchanged)", () => {
  test("serves a page with the total, filtered and sorted, and records the query", async () => {
    const { resolver, queries } = recordedResolver(rows);
    const answer = await resolver(
      pageQuery({ page: 1, filters: [east], sort: [{ field: "amount", dir: "desc" }] }),
    );
    // east by amount, descending: 40, 30, 20. Page 1 of size 2 is the last row.
    expect(answer).toEqual({ rows: [{ id: 3, region: "east", amount: 20 }], total: 3 });
    expect(queries).toHaveLength(1);
    expect(queries[0]).toMatchObject({ page: 1, pageSize: 2, purpose: "screen" });
    expect(queries[0]).not.toHaveProperty("signal");
  });

  test("still throws on an unknown field, filter type and purpose", async () => {
    const { resolver } = recordedResolver(rows);
    await expect(resolver(pageQuery({ sort: [{ field: "nope", dir: "asc" }] }))).rejects.toThrow(
      "unknown field: nope",
    );
    await expect(resolver(pageQuery({ purpose: "email" as "screen" }))).rejects.toThrow(
      "unknown purpose: email",
    );
    await expect(
      resolver(pageQuery({ filters: [{ ...east, type: "bogus" as "select" }] })),
    ).rejects.toThrow("unknown filter type: bogus");
  });
});

test.describe("recordedCursorResolver", () => {
  test("walks every page by cursor; the last page has no nextCursor", async () => {
    const { resolver, queries } = recordedCursorResolver(rows);
    const first = await resolver(cursorQuery());
    expect(first.rows.map((r) => r.id)).toEqual([1, 2]);
    expect(first.nextCursor).not.toBeNull();
    expect(first.total).toBe(5);
    const second = await resolver(cursorQuery({ cursor: first.nextCursor as string }));
    expect(second.rows.map((r) => r.id)).toEqual([3, 4]);
    const third = await resolver(cursorQuery({ cursor: second.nextCursor as string }));
    expect(third.rows.map((r) => r.id)).toEqual([5]);
    expect(third.nextCursor).toBeNull();
    // Each query is recorded with the cursor it carried: absent on the first page.
    expect(queries.map((q) => q.cursor)).toEqual([undefined, first.nextCursor, second.nextCursor]);
  });

  test("a whole-page match ends with a null cursor, not an empty extra page", async () => {
    const { resolver } = recordedCursorResolver(rows);
    const answer = await resolver(cursorQuery({ pageSize: 5 }));
    expect(answer.rows).toHaveLength(5);
    expect(answer.nextCursor).toBeNull();
  });

  test("applies filters and sort across pages, and records them with the purpose", async () => {
    const { resolver, queries } = recordedCursorResolver(rows);
    const sort = [{ field: "amount", dir: "desc" as const }];
    const first = await resolver(cursorQuery({ filters: [east], sort, purpose: "print" }));
    expect(first.rows.map((r) => r.amount)).toEqual([40, 30]);
    expect(first.total).toBe(3);
    const second = await resolver(
      cursorQuery({ filters: [east], sort, purpose: "print", cursor: first.nextCursor as string }),
    );
    expect(second.rows.map((r) => r.amount)).toEqual([20]);
    expect(second.nextCursor).toBeNull();
    expect(queries.map((q) => q.purpose)).toEqual(["print", "print"]);
    expect(queries[1]?.filters).toEqual([east]);
    expect(queries[1]?.sort).toEqual(sort);
  });

  test("records anything else the Renderer sends, such as a transform", async () => {
    const { resolver, queries } = recordedCursorResolver(rows);
    await resolver({ ...cursorQuery(), transform: { limit: 3 } } as CursorResolverQuery);
    expect(queries[0]).toMatchObject({ transform: { limit: 3 } });
  });

  test("withTotal: false leaves the total out", async () => {
    const { resolver } = recordedCursorResolver(rows, undefined, { withTotal: false });
    expect(await resolver(cursorQuery())).not.toHaveProperty("total");
  });

  test("rejects a cursor taken from another sort or filter, and one past the end", async () => {
    const { resolver } = recordedCursorResolver(rows);
    const sort = [{ field: "amount", dir: "asc" as const }];
    const first = await resolver(cursorQuery({ sort }));
    const cursor = first.nextCursor as string;
    // The same cursor is good for the same query, even with another page size or purpose ...
    await expect(
      resolver(cursorQuery({ sort, cursor, pageSize: 1, purpose: "export" })),
    ).resolves.toMatchObject({ rows: [{ id: 1 }] });
    // ... but a change of sort or filter must start again from the first page (m3.md 3.19).
    await expect(resolver(cursorQuery({ cursor }))).rejects.toThrow("unknown cursor");
    await expect(
      resolver(cursorQuery({ cursor, sort: [{ field: "amount", dir: "desc" }] })),
    ).rejects.toThrow("unknown cursor");
    await expect(resolver(cursorQuery({ cursor, sort, filters: [east] }))).rejects.toThrow(
      "unknown cursor",
    );
    // A cursor of this shape that points past the filtered rows.
    const past = cursor.replace(/:\d+$/, ":99");
    await expect(resolver(cursorQuery({ cursor: past, sort }))).rejects.toThrow("unknown cursor");
  });

  test("a page size that is not a positive integer throws instead of returning an empty page forever", async () => {
    const { resolver } = recordedCursorResolver(rows);
    for (const pageSize of [0, -1, 1.5, Number.NaN, Number.POSITIVE_INFINITY])
      await expect(resolver(cursorQuery({ pageSize }))).rejects.toThrow("invalid pageSize");
  });

  test("sorts a value that only looks like an ISO date as a string, without throwing", async () => {
    const dates: Row[] = [
      { id: 1, at: "2026-13-01" },
      { id: 2, at: "2026-01-02" },
      { id: 3, at: "2026-01-01" },
      { id: 4, at: "2026-02-30T99:00" },
    ];
    for (const make of [recordedCursorResolver, recordedResolver] as const) {
      const { resolver } = make(dates);
      const query = pageQuery({ pageSize: 10, sort: [{ field: "at", dir: "asc" }] });
      const answer = await resolver(query as ResolverQuery & CursorResolverQuery);
      expect(answer.rows.map((r) => r.id)).toEqual([3, 2, 4, 1]);
    }
  });

  test("rejects a cursor it did not hand out, a bad field and an aborted signal", async () => {
    const { resolver, queries } = recordedCursorResolver(rows);
    for (const cursor of ["", "3", "c:", "c:-1", "c:abc", "c:99", "c:2", "c:x:2", "c:x:-1"])
      await expect(resolver(cursorQuery({ cursor }))).rejects.toThrow("unknown cursor");
    await expect(resolver(cursorQuery({ sort: [{ field: "nope", dir: "asc" }] }))).rejects.toThrow(
      "unknown field: nope",
    );
    const recorded = queries.length;
    const controller = new AbortController();
    controller.abort();
    await expect(resolver(cursorQuery({ signal: controller.signal }))).rejects.toThrow("aborted");
    // An aborted call is not recorded, as for the page resolver.
    expect(queries).toHaveLength(recorded);
  });
});
