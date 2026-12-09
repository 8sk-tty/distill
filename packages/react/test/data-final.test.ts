// Final review round (head 6fbb4bc): short pages, store holder, print halt, abort margin, range cap, maxRows.
import { describe, expect, test } from "bun:test";
import {
  DEFAULT_PRINT_MAX_ROWS,
  KEPT_PAGES_AROUND,
  REF_PAGE_SIZE,
} from "../src/internal/constants.ts";
import { consumerKey, normalizeMaxRows } from "../src/data/keys.ts";
import { MAX_RANGE_PAGES, createDataStore, resolveStore } from "../src/data/store.ts";
import type {
  DatasetState,
  InlineDatasetState,
  PrintDatasetState,
  RefDatasetState,
} from "../src/types.ts";
import {
  harness,
  inlineEntry,
  makeRows,
  request,
  tick,
  refEntry,
  type Harness,
} from "./data-helpers.ts";

const ref = (s: DatasetState | undefined) => s as RefDatasetState;
const print = (s: DatasetState | undefined) => s as PrintDatasetState;

function mount(h: Harness, extra: Parameters<typeof request>[0] = {}) {
  const consumer = h.store.createConsumer(request(extra));
  consumer.subscribe(() => {});
  return { consumer, state: () => ref(consumer.read()) };
}

describe("a short page is decided at ingestion and fails (1, 5)", () => {
  test("fewer rows than the announced total allows → failed page, reported once, refetched by retry()", async () => {
    const h = harness({ total: 250 });
    const m = mount(h, { blockId: "tbl" });
    h.fake.calls[0]?.resolve({ rows: makeRows(0, 50) }); // page 0 must hold 100 rows
    await tick();
    expect(m.state().status).toBe("error");
    expect(h.onResolverError.mock.calls.length).toBe(1);
    expect(h.onResolverError.mock.calls[0]?.[0]).toBe("tbl");
    m.state().retry();
    expect(h.fake.calls.length).toBe(2);
    h.fake.calls[1]?.resolve();
    await tick();
    expect(m.state().status).toBe("ready");
    expect(m.state().getRow(99)).toMatchObject({ state: "loaded" });
  });

  test("the last page may be short exactly as the total says; one fewer is a failure", async () => {
    const h = harness({ total: 250 });
    const m = mount(h);
    h.fake.calls[0]?.resolve();
    await tick();
    m.state().ensureRange(200, 250);
    h.fake.calls[1]?.resolve(); // 50 rows: exactly right
    await tick();
    expect(m.state().getRow(249)).toMatchObject({ state: "loaded" });
    m.state().ensureRange(100, 140);
    h.fake.calls[2]?.resolve({ rows: makeRows(100, 199) }); // 99 of 100
    await tick();
    expect(m.state().getRow(120)).toMatchObject({ state: "failed" });
  });

  test("a failed page has ONE failed RowState and ONE Error per failure; row states are stable", async () => {
    const h = harness({ total: 1000 });
    const m = mount(h);
    h.fake.calls[0]?.resolve();
    await tick();
    m.state().ensureRange(100, 140);
    h.fake.calls[1]?.resolve({ rows: makeRows(100, 150) });
    await tick();
    const a = m.state().getRow(110);
    expect(a).toMatchObject({ state: "failed" });
    expect(m.state().getRow(110)).toBe(a);
    expect(m.state().getRow(190)).toBe(a); // same page → same object
    const failedError = (a as { error: unknown }).error;
    expect(failedError).toBeInstanceOf(Error);
    // a rejected page too
    m.state().ensureRange(200, 240);
    const err = new Error("page 2");
    h.fake.calls[2]?.reject(err);
    await tick();
    const b = m.state().getRow(210);
    expect(m.state().getRow(250)).toBe(b);
    expect((b as { error: unknown }).error).toBe(err);
  });

  test("a loaded row state keeps its identity", async () => {
    const h = harness();
    const m = mount(h);
    await h.fake.resolveAll();
    expect(m.state().getRow(5)).toBe(m.state().getRow(5));
  });
});

describe("the store is resolved by a pure, idempotent function (2)", () => {
  const h = harness();
  const options = h.options();

  test("same datasets → the same holder (nothing is created); other datasets → a new one; the input is not mutated", () => {
    const first = resolveStore(undefined, options, {});
    expect(resolveStore(first, options, {})).toBe(first);
    expect(
      resolveStore(
        first,
        { ...options, resolvers: {}, report: () => {}, onResolverError: () => {} },
        {},
      ),
    ).toBe(first);
    const other = resolveStore(first, { ...options, datasets: { ...options.datasets } }, {});
    expect(other).not.toBe(first);
    expect(other.store).not.toBe(first.store);
    expect(first.datasets).toBe(options.datasets);
    // a discarded render that computed `other` leaves `first` fully usable
    expect(resolveStore(first, options, {}).store).toBe(first.store);
  });

  test("createDataStore is still a plain constructor", () => {
    expect(createDataStore(options)).not.toBe(createDataStore(options));
  });
});

describe("print path stops at the first failed page (3)", () => {
  test("in-flight print pages are aborted and no more are requested; the state stays error", async () => {
    const h = harness({ total: 1050 });
    const consumer = h.store.createConsumer(
      request({ purpose: "print", maxRows: Number.POSITIVE_INFINITY, blockId: "p" }),
    );
    consumer.subscribe(() => {});
    h.fake.calls[0]?.resolve();
    await tick();
    expect(h.fake.open().map((c) => c.page)).toEqual([1, 2, 3, 4]);
    const err = new Error("page 2");
    h.fake.calls.find((c) => c.page === 2)?.reject(err);
    await tick();
    const calls = h.fake.calls.length;
    expect(h.fake.calls.filter((c) => [1, 3, 4].includes(c.page)).every((c) => c.aborted)).toBe(
      true,
    );
    // late results of aborted pages change nothing and nothing new starts
    for (const c of h.fake.calls) if (!c.settled) c.resolve();
    await tick();
    h.scheduler.flush();
    expect(h.fake.calls.length).toBe(calls);
    const s = print(consumer.read());
    expect(s.status).toBe("error");
    expect(s.error).toBe(err);
    expect(h.onResolverError.mock.calls).toEqual([["p", "orders", err]]);
  });
});

describe("in-flight pages are aborted with the same margin as eviction (4)", () => {
  async function windowAt(h: Harness, firstRow: number, lastRow: number) {
    const m = mount(h);
    await h.fake.resolveAll();
    m.state().ensureRange(firstRow, lastRow);
    return m;
  }

  test("window 4-5, page 5 in flight, scroll up one page: page 5 is NOT aborted and is delivered", async () => {
    const h = harness({ total: 100_000 });
    const m = await windowAt(h, 400, 600);
    expect(
      h.fake
        .open()
        .map((c) => c.page)
        .sort(),
    ).toEqual([4, 5]);
    h.fake
      .open()
      .find((c) => c.page === 4)
      ?.resolve();
    await tick();
    const page5 = h.fake.calls.find((c) => c.page === 5);
    m.state().ensureRange(300, 500); // window 3-4
    expect(page5?.aborted).toBe(false);
    expect(
      h.fake
        .open()
        .map((c) => c.page)
        .sort(),
    ).toEqual([3, 5]);
    page5?.resolve();
    await tick();
    expect(m.state().getRow(500)).toMatchObject({ state: "loaded" });
  });

  test("a page beyond the margin of every window is aborted", async () => {
    const h = harness({ total: 100_000 });
    const m = await windowAt(h, 700, 740);
    const page7 = h.fake.calls.find((c) => c.page === 7);
    m.state().ensureRange(300, 340); // page 3: kept margin is 1..5
    expect(page7?.aborted).toBe(true);
    expect(KEPT_PAGES_AROUND).toBe(2);
  });
});

describe("ensureRange is public: bounds are normalised and the span is capped (6)", () => {
  test("ensureRange(0, 50_000_000) before the first page, then after it, requests at most MAX_RANGE_PAGES pages", async () => {
    const h = harness({ total: 100_000 });
    const m = mount(h);
    m.state().ensureRange(0, 50_000_000);
    expect(h.fake.calls.length).toBe(1); // total unknown: page 0 only
    h.fake.calls[0]?.resolve();
    await tick();
    expect(h.fake.calls.length).toBeLessThanOrEqual(MAX_RANGE_PAGES);
    expect(h.fake.calls.length).toBeGreaterThan(1);
    await h.fake.resolveAll();
    expect(h.store.residentPages("orders")).toBeLessThanOrEqual(
      MAX_RANGE_PAGES + 2 * KEPT_PAGES_AROUND,
    );
  });

  test("NaN, negative, infinite and astronomically large bounds neither throw nor loop", async () => {
    const h = harness({ total: 100_000 });
    const m = mount(h);
    h.fake.calls[0]?.resolve();
    await tick();
    for (const [a, b] of [
      [Number.NaN, Number.NaN],
      [-5, -1],
      [-Infinity, Infinity],
      [0, Number.POSITIVE_INFINITY],
      [1e300, 1e301],
      [Number.MAX_VALUE, Number.MAX_VALUE],
      [10, 3],
    ] as const) {
      expect(() => m.state().ensureRange(a, b)).not.toThrow();
    }
    expect(h.fake.calls.length).toBeLessThan(200);
    expect(REF_PAGE_SIZE).toBe(100);
  });
});

describe("maxRows is normalised once (7)", () => {
  test("keys and consumers agree: NaN is the default, negative is 0, Infinity stays", () => {
    expect(normalizeMaxRows(Number.NaN)).toBe(DEFAULT_PRINT_MAX_ROWS);
    expect(normalizeMaxRows(-3)).toBe(0);
    expect(normalizeMaxRows(Number.NEGATIVE_INFINITY)).toBe(0);
    expect(normalizeMaxRows(Number.POSITIVE_INFINITY)).toBe(Number.POSITIVE_INFINITY);
    expect(normalizeMaxRows(12.9)).toBe(12);
    expect(normalizeMaxRows(0)).toBe(0);
    const key = (m: number) => consumerKey(request({ purpose: "print", maxRows: m }));
    expect(key(Number.NaN)).toBe(key(DEFAULT_PRINT_MAX_ROWS));
    expect(key(-1)).toBe(key(0));
    expect(key(Number.POSITIVE_INFINITY)).not.toBe(key(500));
  });

  test("ref print with maxRows NaN fetches the default 500 rows, negative fetches only the total", async () => {
    const h = harness({ total: 1000 });
    const nan = h.store.createConsumer(request({ purpose: "print", maxRows: Number.NaN }));
    nan.subscribe(() => {});
    h.fake.calls[0]?.resolve();
    await tick();
    for (let i = 0; i < 5; i++) await h.fake.resolveAll();
    expect(print(nan.read()).rows.length).toBe(DEFAULT_PRINT_MAX_ROWS);
    const h2 = harness({ total: 1000 });
    const neg = h2.store.createConsumer(request({ purpose: "print", maxRows: -4 }));
    neg.subscribe(() => {});
    h2.fake.calls[0]?.resolve();
    await tick();
    expect(h2.fake.calls.length).toBe(1);
    expect(print(neg.read())).toMatchObject({
      rows: [],
      total: 1000,
      omitted: 1000,
      status: "ready",
    });
  });

  test("inline print and snapshot use the same normalisation, also for read() arguments", () => {
    const rows = Array.from({ length: 700 }, (_, i) => ({ id: `r${i}`, n: i }));
    const h = harness({ datasets: { t: inlineEntry(rows), r: refEntry() } });
    const nan = h.store.createConsumer(
      request({ datasetKey: "t", purpose: "print", maxRows: Number.NaN }),
    );
    expect(print(nan.read()).rows.length).toBe(DEFAULT_PRINT_MAX_ROWS);
    expect(print(nan.read("print", -2)).rows.length).toBe(0);
    const snap = h.store.createConsumer(
      request({ datasetKey: "t", purpose: "snapshot", maxRows: Number.NaN }),
    );
    expect(print(snap.read()).rows.length).toBe(DEFAULT_PRINT_MAX_ROWS);
    const screen = h.store.createConsumer(request({ datasetKey: "t" }));
    expect((screen.read() as InlineDatasetState).rows.length).toBe(700);
  });
});
