import { describe, expect, test } from "bun:test";
import { REF_PAGE_SIZE } from "../src/internal/constants.ts";
import { PRINT_FETCH_CONCURRENCY } from "../src/data/store.ts";
import type { DatasetState, PrintDatasetState, RefDatasetState } from "../src/types.ts";
import { harness, makeRows, request, tick, type Harness } from "./data-helpers.ts";

const print = (s: DatasetState | undefined) => s as PrintDatasetState;
const ref = (s: DatasetState | undefined) => s as RefDatasetState;

function mountPrint(h: Harness, maxRows: number, extra: Parameters<typeof request>[0] = {}) {
  const consumer = h.store.createConsumer(request({ purpose: "print", maxRows, ...extra }));
  const off = consumer.subscribe(() => {});
  return { consumer, off, state: () => print(consumer.read()) };
}

describe("print purpose on a ref dataset", () => {
  test("fetches pages until maxRows is covered, with purpose print, and slices to maxRows", async () => {
    const h = harness({ total: 1000 });
    const m = mountPrint(h, 250);
    expect(h.fake.calls.map((c) => [c.page, c.purpose])).toEqual([[0, "print"]]);
    expect(h.fake.calls[0]?.query.pageSize).toBe(REF_PAGE_SIZE);
    expect(m.state().status).toBe("loading");
    h.fake.calls[0]?.resolve();
    await tick();
    expect(h.fake.calls.map((c) => c.page)).toEqual([0, 1, 2]); // 250 rows = 3 pages, not 4
    expect(m.state().status).toBe("loading"); // all-or-nothing: no partial rows
    // out-of-order arrival
    h.fake.calls[2]?.resolve();
    await tick();
    expect(m.state().status).toBe("loading");
    h.fake.calls[1]?.resolve();
    await tick();
    const s = m.state();
    expect(s.kind).toBe("print");
    expect(s.status).toBe("ready");
    expect(s.rows.length).toBe(250);
    expect(s.rows[0]).toEqual(makeRows(0, 1)[0] as never);
    expect(s.rows[249]).toEqual(makeRows(249, 250)[0] as never);
    expect(s.total).toBe(1000);
    expect(s.omitted).toBe(750);
    expect(s.complete).toBe(true);
    expect(m.state()).toBe(s); // identity-stable
  });

  test("the effective sort goes to the resolver", () => {
    const h = harness();
    mountPrint(h, 10, { sort: [{ field: "n", dir: "desc" }] });
    expect(h.fake.calls[0]?.sort).toEqual([{ field: "n", dir: "desc" }]);
  });

  test("maxRows 0: exactly ONE page-0 request, rows discarded, total kept, status ready with omitted = total", async () => {
    const h = harness({ total: 500 });
    const m = mountPrint(h, 0);
    h.fake.calls[0]?.resolve();
    await tick();
    expect(h.fake.calls.length).toBe(1);
    const s = m.state();
    expect(s.status).toBe("ready");
    expect(s.rows).toEqual([]);
    expect(s.total).toBe(500);
    expect(s.omitted).toBe(500);
  });

  test("a dataset with zero rows is empty (whatever maxRows)", async () => {
    for (const maxRows of [0, 500, Number.POSITIVE_INFINITY]) {
      const h = harness({ total: 0 });
      const m = mountPrint(h, maxRows);
      h.fake.calls[0]?.resolve({ rows: [] });
      await tick();
      expect(m.state().status).toBe("empty");
      expect(m.state().total).toBe(0);
      expect(h.fake.calls.length).toBe(1);
    }
  });

  test("maxRows Infinity fetches every page, with bounded concurrency", async () => {
    const h = harness({ total: 1050 });
    const m = mountPrint(h, Number.POSITIVE_INFINITY);
    h.fake.calls[0]?.resolve();
    await tick();
    for (let i = 0; i < 20 && h.fake.open().length > 0; i++) await h.fake.resolveAll();
    expect(h.fake.calls.map((c) => c.page).sort((a, b) => a - b)).toEqual([
      0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10,
    ]);
    expect(h.fake.maxInFlight()).toBeLessThanOrEqual(PRINT_FETCH_CONCURRENCY);
    const s = m.state();
    expect(s.status).toBe("ready");
    expect(s.rows.length).toBe(1050);
    expect(s.omitted).toBe(0);
    expect(s.rows[1049]).toEqual(makeRows(1049, 1050)[0] as never);
  });

  test("a failed page makes the state an error and is reported once", async () => {
    const h = harness({ total: 500 });
    const m = mountPrint(h, 300, { blockId: "tbl" });
    h.fake.calls[0]?.resolve();
    await tick();
    const err = new Error("p1");
    h.fake.calls[1]?.reject(err);
    h.fake.calls[2]?.resolve();
    await tick();
    expect(m.state().status).toBe("error");
    expect(m.state().error).toBe(err);
    expect(h.onResolverError.mock.calls).toEqual([["tbl", "orders", err]]);
  });

  test("a failed first page is an error too", async () => {
    const h = harness();
    const m = mountPrint(h, 10);
    h.fake.calls[0]?.reject(new Error("x"));
    await tick();
    expect(m.state().status).toBe("error");
  });

  test("print does not share cache entries with screen and does not evict the screen window", async () => {
    const h = harness({ total: 100_000 });
    const screen = h.store.createConsumer(request({ blockId: "screen" }));
    screen.subscribe(() => {});
    await h.fake.resolveAll();
    ref(screen.read()).ensureRange(5000, 5040);
    await h.fake.resolveAll();
    const residentBefore = h.store.residentPages("orders");
    const callsBefore = h.fake.calls.length;
    const p = mountPrint(h, 100);
    expect(h.fake.calls.length).toBe(callsBefore + 1); // its own page-0 request, purpose print
    expect(h.fake.calls.at(-1)?.purpose).toBe("print");
    await h.fake.resolveAll();
    expect(p.state().status).toBe("ready");
    expect(h.store.residentPages("orders")).toBe(residentBefore); // screen cache untouched
    expect(ref(screen.read()).getRow(5000)).toMatchObject({ state: "loaded" });
  });

  test("releasing the last print consumer aborts what is in flight", async () => {
    const h = harness({ total: 1000 });
    const m = mountPrint(h, 500);
    h.fake.calls[0]?.resolve();
    await tick();
    m.off();
    h.scheduler.flush();
    expect(h.fake.open().length).toBe(0);
    expect(h.fake.calls.slice(1).every((c) => c.aborted)).toBe(true);
  });
});

describe("snapshot purpose (Ctrl+P): synchronous, read-only over the screen cache", () => {
  /** Pages 0, 1 and 3 loaded; page 2 failed (a gap in the middle). */
  async function loadedScreen(h: Harness) {
    const consumer = h.store.createConsumer(request({ blockId: "tbl" }));
    consumer.subscribe(() => {});
    await h.fake.resolveAll(); // page 0
    ref(consumer.read()).ensureRange(0, 400);
    for (const c of h.fake.open()) {
      if (c.page === 2) c.reject(new Error("gap"));
      else c.resolve();
    }
    await tick();
    return consumer;
  }

  test("rows already loaded, contiguous from index 0, up to maxRows; complete false; never fetches", async () => {
    const h = harness({ total: 1000 });
    const consumer = await loadedScreen(h);
    const calls = h.fake.calls.length;
    const s = print(consumer.read("snapshot", 500));
    expect(s.kind).toBe("print");
    expect(s.rows.length).toBe(200); // pages 0 and 1; stops at the first missing row (page 2)
    expect(s.rows[199]).toEqual(makeRows(199, 200)[0] as never);
    expect(s.total).toBe(1000);
    expect(s.omitted).toBe(800);
    expect(s.complete).toBe(false);
    expect(s.status).toBe("ready");
    expect(print(consumer.read("snapshot", 150)).rows.length).toBe(150);
    expect(print(consumer.read("snapshot", 0)).rows).toEqual([]);
    expect(h.fake.calls.length).toBe(calls);
    expect(print(consumer.read("snapshot", 500))).toBe(s); // cached while nothing changed
  });

  test("a pure screen → snapshot → screen flip releases, aborts, evicts and refetches nothing", async () => {
    const h = harness({ total: 100_000 });
    const consumer = await loadedScreen(h);
    ref(consumer.read()).ensureRange(500, 540);
    const inflight = h.fake.open();
    expect(inflight.length).toBeGreaterThan(0);
    const calls = h.fake.calls.length;
    const resident = h.store.residentPages("orders");
    consumer.setPurpose("snapshot");
    expect(print(consumer.read("snapshot", 500)).complete).toBe(false);
    h.scheduler.flush();
    consumer.setPurpose("screen");
    h.scheduler.flush();
    expect(h.fake.calls.length).toBe(calls);
    expect(h.store.residentPages("orders")).toBe(resident);
    expect(inflight.every((c) => !c.aborted)).toBe(true);
    expect(ref(consumer.read("screen")).getRow(300)).toMatchObject({ state: "loaded" });
  });

  test("a range asked for during the snapshot fetches and evicts nothing then; it is applied when the screen purpose returns", async () => {
    const h = harness({ total: 100_000 });
    const consumer = await loadedScreen(h);
    const calls = h.fake.calls.length;
    const resident = h.store.residentPages("orders");
    consumer.setPurpose("snapshot");
    ref(consumer.read("screen")).ensureRange(9000, 9040); // a child effect, before the block flips back
    expect(h.fake.calls.length).toBe(calls);
    expect(h.store.residentPages("orders")).toBe(resident);
    consumer.setPurpose("screen");
    expect(h.fake.calls.length).toBe(calls + 1);
    expect(h.fake.calls.at(-1)?.page).toBe(90);
    await h.fake.resolveAll();
    expect(ref(consumer.read("screen")).getRow(9000)).toMatchObject({ state: "loaded" });
  });

  test("nothing loaded yet: status loading, no rows", () => {
    const h = harness();
    const consumer = h.store.createConsumer(request());
    const s = print(consumer.read("snapshot", 500));
    expect(s.status).toBe("loading");
    expect(s.rows).toEqual([]);
    expect(s.total).toBe(0);
    expect(s.complete).toBe(false);
  });

  test("a consumer that only ever had the snapshot purpose never fetches", () => {
    const h = harness();
    const consumer = h.store.createConsumer(request({ purpose: "snapshot" }));
    consumer.subscribe(() => {});
    h.scheduler.flush();
    expect(h.fake.calls.length).toBe(0);
    expect(print(consumer.read()).status).toBe("loading");
  });
});
