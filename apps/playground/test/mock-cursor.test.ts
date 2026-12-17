// The Playground preview's mock for `paging: "cursor"` datasets (src/mock-cursor.ts) and the split of the ref
// datasets between plain and cursor resolvers (src/ref-columns.ts).
import { describe, expect, test } from "bun:test";
import { mockCursorResolver } from "../src/mock-cursor.ts";
import { refColumnsBySourceKey } from "../src/ref-columns.ts";

const signal = new AbortController().signal;
const query = (over: Record<string, unknown> = {}) => ({
  sourceKey: "audit-log",
  pageSize: 4,
  purpose: "screen" as const,
  signal,
  ...over,
});
const rowAt = (i: number) => ({ seq: i });

describe("mockCursorResolver", () => {
  test("pages follow nextCursor to the end, then nextCursor is null; total is given", async () => {
    const resolve = mockCursorResolver(rowAt, 10);
    const seen: number[] = [];
    let cursor: string | undefined;
    for (let i = 0; i < 5; i++) {
      const page = await resolve(query(cursor === undefined ? {} : { cursor }));
      expect(page.total).toBe(10);
      seen.push(...page.rows.map((r) => r.seq as number));
      if (page.nextCursor === null) break;
      cursor = page.nextCursor;
    }
    expect(seen).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9]);
  });

  test("an aborted query rejects with AbortError", async () => {
    const ctrl = new AbortController();
    ctrl.abort();
    const resolve = mockCursorResolver(rowAt, 10);
    await expect(resolve(query({ signal: ctrl.signal }))).rejects.toThrow("aborted");
  });

  test("a cursor it did not hand out rejects", async () => {
    const resolve = mockCursorResolver(rowAt, 10);
    await expect(resolve(query({ cursor: "x" }))).rejects.toThrow("unknown cursor");
  });
});

describe("refColumnsBySourceKey with paging", () => {
  const doc = {
    datasets: {
      plain: { type: "ref", sourceKey: "orders", columns: [{ key: "id" }] },
      audit: { type: "ref", sourceKey: "audit-log", paging: "cursor", columns: [{ key: "seq" }] },
    },
  };
  test("the plain resolvers leave the cursor datasets out", () => {
    expect([...refColumnsBySourceKey(doc).keys()]).toEqual(["orders"]);
  });
  test("cursor: true lists only the cursor datasets", () => {
    expect([...refColumnsBySourceKey(doc, { cursor: true }).keys()]).toEqual(["audit-log"]);
  });
});
