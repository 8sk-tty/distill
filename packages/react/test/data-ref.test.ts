import { describe, expect, test } from "bun:test";
import { KEPT_PAGES_AROUND, REF_PAGE_SIZE } from "../src/internal/constants.ts";
import type { DatasetState, RefDatasetState } from "../src/types.ts";
import { harness, makeRows, request, tick, type Harness } from "./data-helpers.ts";

const ref = (s: DatasetState | undefined) => s as RefDatasetState;
const ASC = [{ field: "n", dir: "asc" as const }];
const DESC = [{ field: "n", dir: "desc" as const }];

/** Mounts a consumer the way a block does: create, subscribe (= effect). */
function mount(h: Harness, extra: Parameters<typeof request>[0] = {}) {
  const consumer = h.store.createConsumer(request(extra));
  const off = consumer.subscribe(() => {});
  return { consumer, off, state: () => ref(consumer.read()) };
}

describe("ref dataset: first page, states, rows", () => {
  test("loading until page 0 arrives; the resolver query has the exact shape (no sort key when empty)", async () => {
    const h = harness({ total: 250 });
    const m = mount(h);
    expect(h.fake.calls.length).toBe(1);
    expect(h.fake.calls[0]?.query).toStrictEqual({
      sourceKey: "orders",
      page: 0,
      pageSize: REF_PAGE_SIZE,
      purpose: "screen",
      signal: h.fake.calls[0]?.query.signal as AbortSignal,
    });
    expect(m.state().kind).toBe("ref");
    expect(m.state().status).toBe("loading");
    expect(m.state().total).toBeUndefined();
    expect(m.state().getRow(0)).toEqual({ state: "pending" });
    h.fake.calls[0]?.resolve();
    await tick();
    expect(m.state().status).toBe("ready");
    expect(m.state().total).toBe(250);
    expect(m.state().getRow(0)).toEqual({ state: "loaded", row: makeRows(0, 1)[0] as never });
    expect(m.state().getRow(99)).toMatchObject({ state: "loaded" });
    expect(m.state().getRow(100)).toEqual({ state: "pending" });
    expect(m.state().getRow(250)).toEqual({ state: "pending" });
    expect(m.state().getRow(-1)).toEqual({ state: "pending" });
  });

  test("the sort goes to the resolver as given", async () => {
    const h = harness();
    mount(h, { sort: DESC });
    expect(h.fake.calls[0]?.query.sort).toEqual(DESC);
  });

  test("zero total: status empty", async () => {
    const h = harness({ total: 0 });
    const m = mount(h);
    h.fake.calls[0]?.resolve({ rows: [] });
    await tick();
    expect(m.state().status).toBe("empty");
    expect(m.state().total).toBe(0);
  });

  test("first page failed: status error with the error, reported once with the block id", async () => {
    const h = harness();
    const m = mount(h, { blockId: "tbl" });
    const err = new Error("db down");
    h.fake.calls[0]?.reject(err);
    await tick();
    expect(m.state().status).toBe("error");
    expect(m.state().error).toBe(err);
    expect(h.onResolverError.mock.calls).toEqual([["tbl", "orders", err]]);
  });

  test("a malformed resolver result and a synchronous throw are failures, never exceptions", async () => {
    const h = harness({
      resolvers: {
        orders: () => {
          throw new Error("sync");
        },
      },
    });
    const m = mount(h);
    await tick();
    expect(m.state().status).toBe("error");
    const h2 = harness({ resolvers: { orders: async () => ({ rows: null, total: 3 }) as never } });
    const m2 = mount(h2);
    await tick();
    expect(m2.state().status).toBe("error");
  });
});

describe("ref dataset: ensureRange", () => {
  test("fetches only the pages covering [start, end) that are missing", async () => {
    const h = harness({ total: 100_000 });
    const m = mount(h);
    h.fake.calls[0]?.resolve();
    await tick();
    m.state().ensureRange(250, 450);
    expect(h.fake.calls.slice(1).map((c) => c.page)).toEqual([2, 3, 4]);
    await h.fake.resolveAll();
    m.state().ensureRange(99, 101); // pages 0 (loaded) and 1 (missing)
    expect(h.fake.calls.slice(4).map((c) => c.page)).toEqual([1]);
    await h.fake.resolveAll();
    expect(m.state().getRow(300)).toEqual({ state: "loaded", row: makeRows(300, 301)[0] as never });
    expect(m.state().getRow(100)).toEqual({ state: "loaded", row: makeRows(100, 101)[0] as never });
  });

  test("a range beyond the known total fetches nothing past the last page", async () => {
    const h = harness({ total: 150 });
    const m = mount(h);
    h.fake.calls[0]?.resolve();
    await tick();
    m.state().ensureRange(100, 5000);
    expect(h.fake.calls.map((c) => c.page)).toEqual([0, 1]);
  });

  test("ensureRange before the consumer is attached is remembered and applied on attach (child effects run first)", async () => {
    const h = harness({ total: 100_000 });
    const consumer = h.store.createConsumer(request());
    ref(consumer.read()).ensureRange(300, 340);
    expect(h.fake.calls.length).toBe(0);
    consumer.subscribe(() => {});
    expect(h.fake.calls.map((c) => c.page)).toEqual([0]); // total unknown: page 0 first
    h.fake.calls[0]?.resolve();
    await tick();
    expect(h.fake.calls.map((c) => c.page)).toEqual([0, 3]);
  });

  test("with no ensureRange at all, attaching asks for page 0 (and nothing else)", () => {
    const h = harness();
    mount(h);
    expect(h.fake.calls.map((c) => c.page)).toEqual([0]);
  });

  test("the state object is identity-stable until something it describes changes", async () => {
    const h = harness();
    const m = mount(h);
    const loading = m.state();
    expect(m.state()).toBe(loading);
    h.store.setOptions(
      h.options({
        resolvers: { orders: h.fake.resolver },
        report: () => {},
        onResolverError: () => {},
      }),
    );
    expect(m.state()).toBe(loading);
    expect(h.fake.calls.length).toBe(1);
    h.fake.calls[0]?.resolve();
    await tick();
    const ready = m.state();
    expect(ready).not.toBe(loading);
    expect(m.state()).toBe(ready);
    expect(ready.ensureRange).toBe(loading.ensureRange);
    expect(ready.getRow).toBe(loading.getRow);
    expect(ready.retry).toBe(loading.retry);
    expect(ready.setSort).toBe(loading.setSort);
  });

  test("a consumer is notified when pages arrive", async () => {
    const h = harness();
    let n = 0;
    const consumer = h.store.createConsumer(request());
    consumer.subscribe(() => n++);
    h.fake.calls[0]?.resolve();
    await tick();
    expect(n).toBeGreaterThan(0);
  });
});

describe("ref dataset: cache, dedupe, sharing", () => {
  test("two blocks on the same dataset and sort share requests: one resolver call per page", async () => {
    const h = harness({ total: 1000 });
    const a = mount(h, { blockId: "a" });
    const b = mount(h, { blockId: "b" });
    expect(h.fake.calls.length).toBe(1);
    a.state().ensureRange(0, 250);
    b.state().ensureRange(100, 250);
    expect(h.fake.calls.length).toBe(1); // total unknown yet
    h.fake.calls[0]?.resolve();
    await tick();
    expect(h.fake.calls.map((c) => c.page).sort()).toEqual([0, 1, 2]);
    await h.fake.resolveAll();
    expect(b.state().getRow(120)).toMatchObject({ state: "loaded" });
    expect(h.fake.calls.length).toBe(3);
  });

  test("a different sort is a different cache key", async () => {
    const h = harness();
    mount(h, { blockId: "a", sort: ASC });
    mount(h, { blockId: "b", sort: DESC });
    mount(h, { blockId: "c", sort: [] });
    expect(h.fake.calls.length).toBe(3);
  });

  test("a second block that mounts later reuses loaded pages", async () => {
    const h = harness();
    mount(h, { blockId: "a" });
    await h.fake.resolveAll();
    const b = mount(h, { blockId: "b" });
    expect(h.fake.calls.length).toBe(1);
    expect(b.state().status).toBe("ready");
  });
});

describe("ref dataset: kept window and eviction", () => {
  const K = KEPT_PAGES_AROUND;

  test("pages within KEPT_PAGES_AROUND of the range stay, farther pages are evicted, and a revisit refetches", async () => {
    const h = harness({ total: 100_000 });
    const m = mount(h);
    await h.fake.resolveAll();
    for (let p = 1; p <= 6; p++) {
      m.state().ensureRange(p * 100, p * 100 + 40);
      await h.fake.resolveAll();
    }
    // range = page 6; kept = pages 4..8; only 4, 5, 6 were ever loaded
    expect(h.store.residentPages("orders")).toBe(3);
    expect(m.state().getRow(600)).toMatchObject({ state: "loaded" });
    expect(m.state().getRow(400)).toMatchObject({ state: "loaded" });
    expect(m.state().getRow(300)).toEqual({ state: "pending" });
    const before = h.fake.calls.length;
    m.state().ensureRange(0, 40); // scroll back to the top
    expect(h.fake.calls.length).toBe(before + 1);
    expect(h.fake.calls.at(-1)?.page).toBe(0);
    expect(h.fake.calls.at(-1)?.query.purpose).toBe("screen");
  });

  test("after a long scroll over 100k rows the cache never exceeds 2*K + (pages the range spans) pages", async () => {
    const h = harness({ total: 100_000 });
    const m = mount(h);
    await h.fake.resolveAll();
    let worst = 0;
    // 1000 pages: walk down in steps of 7 rows pages, with ranges that span 1 or 2 pages.
    for (let p = 0; p < 1000; p += 7) {
      const start = p * REF_PAGE_SIZE + (p % 2 === 0 ? 0 : 90); // odd steps straddle a page boundary
      m.state().ensureRange(start, start + 40);
      await h.fake.resolveAll();
      const span = Math.floor((start + 39) / REF_PAGE_SIZE) - Math.floor(start / REF_PAGE_SIZE) + 1;
      const resident = h.store.residentPages("orders");
      worst = Math.max(worst, resident);
      expect(resident).toBeLessThanOrEqual(2 * K + span);
    }
    // and a jump: a far range leaves only that range
    m.state().ensureRange(99_000, 99_040);
    await h.fake.resolveAll();
    expect(h.store.residentPages("orders")).toBe(1);
    expect(worst).toBeGreaterThan(0);
  });

  test("the bound also holds when neighbouring pages were loaded before the range widens", async () => {
    const h = harness({ total: 100_000 });
    const m = mount(h);
    await h.fake.resolveAll();
    // load pages 0..10 one by one while looking at page p: eviction trims behind us
    for (let p = 8; p <= 12; p++) {
      m.state().ensureRange(p * 100, p * 100 + 40);
      await h.fake.resolveAll();
    }
    // now widen: one range spanning pages 10..11 loads both; kept = 8..13, loaded = 10, 11, 12 (12 was kept)
    m.state().ensureRange(1090 + 0, 1190 + 20);
    await h.fake.resolveAll();
    expect(h.store.residentPages("orders")).toBeLessThanOrEqual(2 * K + 2);
  });

  test("eviction happens only when some consumer calls ensureRange", async () => {
    const h = harness({ total: 100_000 });
    const m = mount(h);
    m.state().ensureRange(0, 40);
    await h.fake.resolveAll();
    m.state().ensureRange(100, 140);
    await h.fake.resolveAll();
    expect(h.store.residentPages("orders")).toBe(2);
    // mounting / unmounting others does not evict
    const other = mount(h, { blockId: "o" });
    other.off();
    h.scheduler.flush();
    expect(h.store.residentPages("orders")).toBe(2);
  });
});

describe("ref dataset: sort change", () => {
  test("aborts the old in-flight requests, restarts from page 0, drops late results, never mixes sorts", async () => {
    const h = harness({ total: 1000, rejectOnAbort: false }); // the resolver IGNORES the signal
    const a = mount(h, { sort: ASC });
    h.fake.calls[0]?.resolve();
    await tick();
    a.state().ensureRange(100, 140);
    const oldPage1 = h.fake.calls[1];
    expect(oldPage1?.page).toBe(1);
    expect(oldPage1?.settled).toBe(false);

    // the block re-renders with a new sort: new consumer, old one unmounts
    const b = mount(h, { sort: DESC });
    a.off();
    h.scheduler.flush();
    expect(oldPage1?.aborted).toBe(true);
    const newPage0 = h.fake.calls.at(-1);
    expect(newPage0?.page).toBe(0);
    expect(newPage0?.sort).toEqual(DESC);
    expect(b.state().status).toBe("loading");
    expect(b.state().total).toBeUndefined();

    // the old request resolves late with ASC rows: dropped
    oldPage1?.resolve({ rows: makeRows(100, 200).map((r) => ({ ...r, id: "OLD" })) });
    await tick();
    expect(b.state().getRow(100)).toEqual({ state: "pending" });
    newPage0?.resolve({ rows: makeRows(0, 100).map((r) => ({ ...r, id: "NEW" })) });
    await tick();
    expect(b.state().getRow(0)).toMatchObject({ state: "loaded", row: { id: "NEW" } });
    expect(b.state().getRow(100)).toEqual({ state: "pending" });
  });

  test("sort X → Y → X: a late result of the first X cannot land in the second X", async () => {
    const h = harness({ total: 1000, rejectOnAbort: false });
    const x1 = mount(h, { sort: ASC });
    const staleX = h.fake.calls[0];
    const y = mount(h, { sort: DESC });
    x1.off();
    h.scheduler.flush();
    expect(staleX?.aborted).toBe(true);
    const x2 = mount(h, { sort: ASC });
    y.off();
    h.scheduler.flush();
    const freshX = h.fake.calls.at(-1);
    expect(freshX).not.toBe(staleX);
    expect(freshX?.sort).toEqual(ASC);
    staleX?.resolve({ rows: makeRows(0, 100).map((r) => ({ ...r, id: "STALE" })) });
    await tick();
    expect(x2.state().status).toBe("loading");
    freshX?.resolve();
    await tick();
    expect(x2.state().getRow(0)).toMatchObject({ row: { id: "r0" } });
  });
});

describe("ref dataset: failed pages", () => {
  test("a rejected page is failed; the others are unaffected; it is reported once with the starting block", async () => {
    const h = harness({ total: 1000 });
    const m = mount(h, { blockId: "tbl" });
    h.fake.calls[0]?.resolve();
    await tick();
    m.state().ensureRange(100, 340);
    const [p1, p2, p3] = h.fake.calls.slice(1);
    const err = new Error("page 2 broke");
    p1?.resolve();
    p2?.reject(err);
    p3?.resolve();
    await tick();
    expect(m.state().getRow(150)).toMatchObject({ state: "loaded" });
    expect(m.state().getRow(250)).toEqual({ state: "failed", error: err });
    expect(m.state().getRow(350)).toMatchObject({ state: "loaded" });
    expect(m.state().status).toBe("ready");
    expect(h.onResolverError.mock.calls).toEqual([["tbl", "orders", err]]);
  });

  test("retried when it re-enters the window, and on retry(); asking for the same range again does not hammer the resolver", async () => {
    const h = harness({ total: 100_000 });
    const m = mount(h);
    h.fake.calls[0]?.resolve();
    await tick();
    m.state().ensureRange(100, 140);
    h.fake.calls.at(-1)?.reject(new Error("x"));
    await tick();
    const n = h.fake.calls.length;
    m.state().ensureRange(100, 140); // same window again: no retry loop
    expect(h.fake.calls.length).toBe(n);
    // scroll away and back: the page re-enters the window
    m.state().ensureRange(5000, 5040);
    await h.fake.resolveAll();
    m.state().ensureRange(100, 140);
    expect(h.fake.calls.at(-1)?.page).toBe(1);
    h.fake.calls.at(-1)?.reject(new Error("again"));
    await tick();
    // retry() re-fetches failed pages in the current window
    const m2 = h.fake.calls.length;
    m.state().retry();
    expect(h.fake.calls.length).toBe(m2 + 1);
    expect(m.state().getRow(100)).toEqual({ state: "pending" });
    h.fake.calls.at(-1)?.resolve();
    await tick();
    expect(m.state().getRow(100)).toMatchObject({ state: "loaded" });
  });

  test("retry() on a failed first page starts it again; the error clears when it loads", async () => {
    const h = harness();
    const m = mount(h);
    h.fake.calls[0]?.reject(new Error("x"));
    await tick();
    expect(m.state().status).toBe("error");
    m.state().retry();
    expect(m.state().status).toBe("loading");
    h.fake.calls.at(-1)?.resolve();
    await tick();
    expect(m.state().status).toBe("ready");
    expect(m.state().error).toBeUndefined();
  });

  test("an aborted request is not a failure: no state change, no onResolverError", async () => {
    const h = harness({ total: 1000 });
    const m = mount(h);
    h.fake.calls[0]?.resolve();
    await tick();
    m.state().ensureRange(100, 140);
    const inflight = h.fake.calls.at(-1);
    m.state().ensureRange(500, 540); // page 1 no longer needed: aborted, resolver rejects with AbortError
    expect(inflight?.aborted).toBe(true);
    await tick();
    expect(h.onResolverError.mock.calls.length).toBe(0);
    expect(m.state().getRow(100)).toEqual({ state: "pending" });
  });
});

describe("ref dataset: consumers", () => {
  test("windows are tracked per consumer; the kept window is their union", async () => {
    const h = harness({ total: 100_000 });
    const a = mount(h, { blockId: "a" });
    const b = mount(h, { blockId: "b" });
    await h.fake.resolveAll();
    a.state().ensureRange(0, 40);
    b.state().ensureRange(5000, 5040);
    await h.fake.resolveAll();
    // both windows' pages stay: B's ensureRange does not evict A's page 0
    expect(a.state().getRow(0)).toMatchObject({ state: "loaded" });
    expect(b.state().getRow(5000)).toMatchObject({ state: "loaded" });
    expect(h.store.residentPages("orders")).toBe(2);
    // A scrolls to page 1: its page 0 is within K of A's new window (kept), B's page stays
    a.state().ensureRange(100, 140);
    await h.fake.resolveAll();
    expect(h.store.residentPages("orders")).toBe(3);
    // A leaves for page 300: page 0 and 1 are evicted, B's page stays
    a.state().ensureRange(30_000, 30_040);
    await h.fake.resolveAll();
    expect(h.store.residentPages("orders")).toBe(2);
    expect(b.state().getRow(5000)).toMatchObject({ state: "loaded" });
  });

  test("a consumer that unmounts removes its window: its pages go at the next ensureRange", async () => {
    const h = harness({ total: 100_000 });
    const a = mount(h, { blockId: "a" });
    const b = mount(h, { blockId: "b" });
    await h.fake.resolveAll();
    a.state().ensureRange(20_000, 20_040);
    await h.fake.resolveAll();
    expect(h.store.residentPages("orders")).toBe(2);
    a.off();
    h.scheduler.flush();
    expect(h.store.residentPages("orders")).toBe(2); // not evicted by an unmount
    b.state().ensureRange(0, 40);
    expect(h.store.residentPages("orders")).toBe(1);
  });

  test("a sort change of consumer A aborts only requests no other consumer needs", async () => {
    const h = harness({ total: 1000, rejectOnAbort: false });
    const a = mount(h, { blockId: "a", sort: ASC });
    const b = mount(h, { blockId: "b", sort: ASC });
    h.fake.calls[0]?.resolve();
    await tick();
    a.state().ensureRange(100, 140);
    b.state().ensureRange(100, 140);
    expect(h.fake.calls.filter((c) => c.page === 1).length).toBe(1); // shared
    const sharedPage1 = h.fake.calls.find((c) => c.page === 1);
    // A switches to DESC: new consumer + the old one unmounts
    const a2 = mount(h, { blockId: "a", sort: DESC });
    a.off();
    h.scheduler.flush();
    expect(sharedPage1?.aborted).toBe(false); // B still needs it
    expect(h.fake.calls.at(-1)?.sort).toEqual(DESC);
    // the late result for the old sort is delivered to B
    sharedPage1?.resolve({ rows: makeRows(100, 200).map((r) => ({ ...r, id: "B-ROW" })) });
    await tick();
    expect(b.state().getRow(100)).toMatchObject({ row: { id: "B-ROW" } });
    expect(a2.state().getRow(100)).toEqual({ state: "pending" });
  });

  test("an unmount while a page is in flight aborts it, unless another consumer needs it", async () => {
    const h = harness({ total: 1000 });
    const a = mount(h, { blockId: "a" });
    const b = mount(h, { blockId: "b" });
    h.fake.calls[0]?.resolve();
    await tick();
    a.state().ensureRange(100, 140);
    b.state().ensureRange(400, 440); // page 4: page 1 is outside its kept margin (2..6)
    const p1 = h.fake.calls.find((c) => c.page === 1);
    const p4 = h.fake.calls.find((c) => c.page === 4);
    a.off();
    h.scheduler.flush();
    expect(p1?.aborted).toBe(true);
    expect(p4?.aborted).toBe(false);
  });
});

describe("subscription lifecycle (StrictMode, refcounts)", () => {
  test("StrictMode: subscribe → unsubscribe → subscribe makes ONE call per page and aborts nothing", async () => {
    const h = harness();
    const consumer = h.store.createConsumer(request());
    const off1 = consumer.subscribe(() => {});
    off1();
    consumer.subscribe(() => {});
    h.scheduler.flush();
    expect(h.fake.calls.length).toBe(1);
    expect(h.fake.calls[0]?.aborted).toBe(false);
  });

  test("StrictMode gap: another consumer's ensureRange cannot evict a detached-but-not-reaped consumer's pages", async () => {
    const h = harness({ total: 100_000 });
    const a = h.store.createConsumer(request({ blockId: "a" }));
    const offA = a.subscribe(() => {});
    const b = mount(h, { blockId: "b" });
    await h.fake.resolveAll();
    ref(a.read()).ensureRange(30_000, 30_040);
    await h.fake.resolveAll();
    offA(); // simulated unmount
    b.state().ensureRange(0, 40); // sibling effect in the same gap
    a.subscribe(() => {}); // simulated remount
    h.scheduler.flush();
    const before = h.fake.calls.length;
    expect(ref(a.read()).getRow(30_000)).toMatchObject({ state: "loaded" });
    expect(h.fake.calls.length).toBe(before);
  });

  test("registered twice, released once: the page stays; released twice: it is aborted", async () => {
    const h = harness();
    const a = h.store.createConsumer(request({ blockId: "a" }));
    const b = h.store.createConsumer(request({ blockId: "b" }));
    const offA = a.subscribe(() => {});
    const offB = b.subscribe(() => {});
    expect(h.fake.calls.length).toBe(1);
    offA();
    offA(); // releasing the same registration twice must not release B's
    h.scheduler.flush();
    expect(h.fake.calls[0]?.aborted).toBe(false);
    offB();
    h.scheduler.flush();
    expect(h.fake.calls[0]?.aborted).toBe(true);
    expect(h.store.residentPages("orders")).toBe(0);
  });

  test("the same consumer subscribed twice (two listeners) needs two releases", async () => {
    const h = harness();
    const c = h.store.createConsumer(request());
    const off1 = c.subscribe(() => {});
    const off2 = c.subscribe(() => {});
    off1();
    h.scheduler.flush();
    expect(h.fake.calls[0]?.aborted).toBe(false);
    off2();
    h.scheduler.flush();
    expect(h.fake.calls[0]?.aborted).toBe(true);
  });

  test("after the last consumer is gone, a fresh mount starts over (the group is dropped)", async () => {
    const h = harness();
    const a = mount(h);
    await h.fake.resolveAll();
    a.off();
    h.scheduler.flush();
    mount(h);
    expect(h.fake.calls.length).toBe(2);
  });
});
