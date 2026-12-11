// CollectRows: the rows of a dataset for CSV export (ADR 0002 D-6).
import { describe, expect, test } from "bun:test";
import { renderToString } from "react-dom/server";
import { DataProvider, useCollectRows } from "../src/data/index.tsx";
import type { CollectRows } from "../src/internal/contracts.ts";
import { REF_PAGE_SIZE } from "../src/internal/constants.ts";
import type { RefDatasetState } from "../src/types.ts";
import { COLUMNS, nameContains } from "./data-filter-helpers.ts";
import { harness, inlineEntry, makeRows, refEntry, request, tick } from "./data-helpers.ts";

const CAP = 10_000;
const SORT = [{ field: "n", dir: "desc" as const }];

/** The promise, observed from the start so a rejection is never unhandled. */
function watch<T>(promise: Promise<T>) {
  const out: { value?: T; error?: unknown; done: boolean } = { done: false };
  void promise.then(
    (value) => Object.assign(out, { value, done: true }),
    (error: unknown) => Object.assign(out, { error, done: true }),
  );
  return out;
}

describe("collectRows: ref dataset", () => {
  test("pages one at a time from 0, purpose export, with the sort and filters", async () => {
    const h = harness({ total: 250 });
    const filters = [nameContains("a")];
    const got = watch(h.store.collectRows("orders", { cap: CAP, sort: SORT, filters }));
    for (let page = 0; page < 3; page++) {
      await tick();
      expect(h.fake.calls).toHaveLength(page + 1);
      const { signal: _signal, ...query } = h.fake.calls[page]!.query;
      expect(query).toStrictEqual({
        sourceKey: "orders",
        page,
        pageSize: REF_PAGE_SIZE,
        sort: SORT,
        filters,
        purpose: "export",
      });
      h.fake.calls[page]!.resolve();
    }
    await tick();
    expect(h.fake.calls).toHaveLength(3);
    expect(got.value).toEqual({ rows: makeRows(0, 250), total: 250, truncated: false });
  });

  test("no sort and no filters: neither property is sent", async () => {
    const h = harness({ total: 1 });
    watch(h.store.collectRows("orders", { cap: CAP, sort: [], filters: [] }));
    await tick();
    expect(Object.keys(h.fake.calls[0]!.query).sort()).toEqual([
      "page",
      "pageSize",
      "purpose",
      "signal",
      "sourceKey",
    ]);
  });

  test("stops at cap and says so", async () => {
    const h = harness({ total: 500 });
    const got = watch(h.store.collectRows("orders", { cap: 150 }));
    for (let i = 0; i < 2; i++) {
      await tick();
      h.fake.calls[i]!.resolve();
    }
    await tick();
    expect(h.fake.calls).toHaveLength(2);
    expect(got.value).toEqual({ rows: makeRows(0, 150), total: 500, truncated: true });
  });

  test("a total of 0: one request, no rows", async () => {
    const h = harness({ total: 0 });
    const got = watch(h.store.collectRows("orders", { cap: CAP }));
    await tick();
    h.fake.calls[0]!.resolve({ rows: [] });
    await tick();
    expect(got.value).toEqual({ rows: [], total: 0, truncated: false });
  });

  test("an empty page that is not the last one rejects", async () => {
    const h = harness({ total: 350 });
    const got = watch(h.store.collectRows("orders", { cap: CAP }));
    for (let page = 0; page < 2; page++) {
      await tick();
      h.fake.calls[page]!.resolve();
    }
    await tick();
    h.fake.calls[2]!.resolve({ rows: [] });
    await tick();
    expect(got.error).toBeInstanceOf(Error);
    expect(got.value).toBeUndefined();
    expect(h.fake.calls).toHaveLength(3);
  });

  test("a page past the total ends the export", async () => {
    // The total shrinks between two pages, so page 1 is past it.
    const h = harness({ total: 250 });
    const got = watch(h.store.collectRows("orders", { cap: CAP }));
    await tick();
    h.fake.calls[0]!.resolve();
    await tick();
    h.fake.calls[1]!.resolve({ rows: [], total: 100 });
    await tick();
    expect(got.value).toEqual({ rows: makeRows(0, 100), total: 100, truncated: false });
    expect(h.fake.calls).toHaveLength(2);
  });

  test("a page with more rows than the total allows is clipped", async () => {
    const h = harness({ total: 5 });
    const got = watch(h.store.collectRows("orders", { cap: CAP }));
    await tick();
    h.fake.calls[0]!.resolve({ rows: makeRows(0, 10) });
    await tick();
    expect(got.value).toEqual({ rows: makeRows(0, 5), total: 5, truncated: false });
    expect(h.fake.calls).toHaveLength(1);
  });

  test("a short page that is not the last one rejects", async () => {
    const h = harness({ total: 250 });
    const got = watch(h.store.collectRows("orders", { cap: CAP }));
    await tick();
    h.fake.calls[0]!.resolve({ rows: makeRows(0, 99) });
    await tick();
    expect(got.error).toBeInstanceOf(Error);
    expect(h.fake.calls).toHaveLength(1);
  });

  test("a failed or malformed page rejects", async () => {
    const h = harness({ total: 250 });
    const failed = watch(h.store.collectRows("orders", { cap: CAP }));
    await tick();
    h.fake.calls[0]!.reject(new Error("down"));
    await tick();
    expect((failed.error as Error).message).toBe("down");

    const malformed = watch(h.store.collectRows("orders", { cap: CAP }));
    await tick();
    h.fake.calls[1]!.resolve({ rows: [null] as never });
    await tick();
    expect(malformed.error).toBeInstanceOf(Error);
  });

  test("a resolver that throws synchronously rejects", async () => {
    const h = harness({
      resolvers: {
        orders: () => {
          throw new Error("sync");
        },
      },
    });
    await expect(h.store.collectRows("orders", { cap: CAP })).rejects.toThrow("sync");
  });

  test("abort rejects and reaches the resolver, even one that ignores its signal", async () => {
    for (const rejectOnAbort of [true, false]) {
      const h = harness({ total: 250, rejectOnAbort });
      const controller = new AbortController();
      const got = watch(h.store.collectRows("orders", { cap: CAP, signal: controller.signal }));
      await tick();
      controller.abort();
      await tick();
      expect(got.done).toBe(true);
      expect((got.error as Error).name).toBe("AbortError");
      expect(h.fake.calls[0]!.aborted).toBe(true);
      expect(h.fake.calls).toHaveLength(1);
    }
  });

  test("an already aborted signal makes no request", async () => {
    const h = harness();
    const signal = AbortSignal.abort();
    await expect(h.store.collectRows("orders", { cap: CAP, signal })).rejects.toThrow();
    expect(h.fake.calls).toHaveLength(0);
  });

  test("screen pages are neither evicted nor aborted", async () => {
    const h = harness({ total: 2000 });
    const consumer = h.store.createConsumer(request());
    consumer.subscribe(() => {});
    const screen = () => consumer.read() as RefDatasetState;
    h.fake.calls[0]!.resolve();
    await tick();
    screen().ensureRange(REF_PAGE_SIZE, REF_PAGE_SIZE + 10);
    const inFlight = h.fake.calls.at(-1)!;
    const resident = h.store.residentPages();
    const before = screen();
    const calls = h.fake.calls.length;

    const got = watch(h.store.collectRows("orders", { cap: 1000 }));
    for (let i = 0; i < 10; i++) {
      await tick();
      h.fake.calls[calls + i]!.resolve();
    }
    await tick();
    h.scheduler.flush();
    expect(got.value?.rows).toHaveLength(1000);
    expect(h.store.residentPages()).toBe(resident);
    expect(screen()).toBe(before);
    expect(inFlight.aborted).toBe(false);
  });

  test("no resolver, an unknown dataset: rejects", async () => {
    const h = harness({ resolvers: {} });
    await expect(h.store.collectRows("orders", { cap: CAP })).rejects.toThrow("orders");
    await expect(h.store.collectRows("nope", { cap: CAP })).rejects.toThrow("nope");
    await expect(h.store.collectRows("toString", { cap: CAP })).rejects.toThrow("toString");
  });
});

describe("collectRows: inline dataset", () => {
  const rows = Array.from({ length: 6 }, (_, i) => ({ name: i % 2 ? "odd" : "even", n: i }));

  test("filtered and sorted, every row whatever the cap", async () => {
    const h = harness({ datasets: { t: inlineEntry(rows, COLUMNS) } });
    const got = await h.store.collectRows("t", {
      cap: 1,
      sort: SORT,
      filters: [nameContains("odd")],
    });
    expect(got.rows.map((r) => r.n)).toEqual([5, 3, 1]);
    expect(got.total).toBe(3);
    expect(got.truncated).toBe(false);
  });

  test("an aborted signal rejects", async () => {
    const h = harness({ datasets: { t: inlineEntry(rows, COLUMNS) } });
    await expect(
      h.store.collectRows("t", { cap: 10, signal: AbortSignal.abort() }),
    ).rejects.toThrow();
  });
});

test("useCollectRows gives the function of the surrounding provider", async () => {
  const h = harness({
    datasets: { t: inlineEntry([{ n: 1 }], COLUMNS), orders: refEntry("orders") },
  });
  let collect: CollectRows | undefined;
  function Probe() {
    collect = useCollectRows();
    return null;
  }
  renderToString(
    <DataProvider options={h.options()}>
      <Probe />
    </DataProvider>,
  );
  expect((await collect!("t", { cap: 10 })).rows).toEqual([{ n: 1 }]);
});
