// Follow-up round (head 3142562): per-consumer print health, snapshot cut, recoverable short rows.
import { describe, expect, test } from "bun:test";
import type { DatasetState, PrintDatasetState, RefDatasetState, Resolver } from "../src/types.ts";
import { harness, makeRows, request, tick, type Harness } from "./data-helpers.ts";

const ref = (s: DatasetState | undefined) => s as RefDatasetState;
const print = (s: DatasetState | undefined) => s as PrintDatasetState;

function printConsumer(h: Harness, blockId: string, maxRows: number) {
  const consumer = h.store.createConsumer(request({ purpose: "print", maxRows, blockId }));
  consumer.subscribe(() => {});
  return consumer;
}

describe("a failed print page only fails the consumers that need it (#1)", () => {
  test("table A (maxRows 200) stays ready; table B (maxRows 1000), whose page rejects, goes to error", async () => {
    const h = harness({ total: 1050 });
    const a = printConsumer(h, "A", 200);
    const b = printConsumer(h, "B", 1000);
    expect(h.fake.calls.length).toBe(1); // one shared page-0 request
    h.fake.calls[0]?.resolve();
    await tick();
    const page = (n: number) => h.fake.calls.find((c) => c.page === n);
    expect(h.fake.open().map((c) => c.page)).toEqual([1, 2, 3, 4]);
    page(1)?.resolve();
    await tick();
    expect(print(a.read()).status).toBe("ready");
    const err = new Error("page 4");
    page(4)?.reject(err); // needed by B only
    await tick();
    expect(print(a.read())).toMatchObject({ status: "ready", total: 1050, omitted: 850 });
    expect(print(a.read()).rows.length).toBe(200);
    expect(print(b.read()).status).toBe("error");
    expect(print(b.read()).error).toBe(err);
    expect(h.onResolverError.mock.calls).toEqual([["B", "orders", err]]); // the block that needs the page
  });

  test("fetching stops only for pages no healthy consumer needs", async () => {
    const h = harness({ total: 1050 });
    const a = printConsumer(h, "A", 200);
    const c = printConsumer(h, "C", 500);
    const b = printConsumer(h, "B", 1000);
    h.fake.calls[0]?.resolve();
    await tick();
    const page = (n: number) => h.fake.calls.find((x) => x.page === n);
    page(1)?.resolve();
    page(2)?.resolve();
    await tick();
    expect(h.fake.open().map((x) => x.page)).toEqual([3, 4, 5, 6]);
    page(5)?.reject(new Error("page 5")); // only B needs pages beyond 4
    await tick();
    expect(page(3)?.aborted).toBe(false); // C still needs it
    expect(page(4)?.aborted).toBe(false);
    expect(page(6)?.aborted).toBe(true); // nobody healthy needs it
    const calls = h.fake.calls.length;
    page(3)?.resolve();
    page(4)?.resolve();
    await tick();
    expect(h.fake.calls.length).toBe(calls); // and nothing new for B
    expect(print(a.read()).status).toBe("ready");
    expect(print(c.read())).toMatchObject({ status: "ready" });
    expect(print(c.read()).rows.length).toBe(500);
    expect(print(b.read()).status).toBe("error");
  });

  test("a single failing consumer still stops everything (the earlier behaviour)", async () => {
    const h = harness({ total: 1050 });
    const only = printConsumer(h, "P", Number.POSITIVE_INFINITY);
    h.fake.calls[0]?.resolve();
    await tick();
    h.fake.calls.find((x) => x.page === 2)?.reject(new Error("x"));
    await tick();
    const calls = h.fake.calls.length;
    expect(h.fake.calls.filter((x) => [1, 3, 4].includes(x.page)).every((x) => x.aborted)).toBe(
      true,
    );
    h.scheduler.flush();
    expect(h.fake.calls.length).toBe(calls);
    expect(print(only.read()).status).toBe("error");
  });
});

describe("the Ctrl+P snapshot is cut to what the dataset announces (#3)", () => {
  async function screenWith(h: Harness) {
    const consumer = h.store.createConsumer(request({ blockId: "tbl" }));
    consumer.subscribe(() => {});
    await tick();
    return consumer;
  }

  test("a naive resolver returning 100 rows for a total of 30 gives 30 rows", async () => {
    const h = harness({
      resolvers: { orders: async () => ({ rows: makeRows(0, 100), total: 30 }) },
    });
    const c = await screenWith(h);
    const s = print(c.read("snapshot", 500));
    expect(s.rows.length).toBe(30);
    expect(s.total).toBe(30);
    expect(s.omitted).toBe(0);
    expect(print(c.read("snapshot", 10))).toMatchObject({ omitted: 20 });
    expect(print(c.read("snapshot", 10)).rows.length).toBe(10);
  });

  test("each page is cut to the rows its announced size allows (a naive last page)", async () => {
    const h = harness({
      resolvers: { orders: async () => ({ rows: makeRows(0, 100), total: 130 }) },
    });
    const c = await screenWith(h);
    ref(c.read()).ensureRange(100, 140);
    await tick();
    const s = print(c.read("snapshot", Number.POSITIVE_INFINITY));
    expect(s.rows.length).toBe(130); // page 1 may hold only 30
    expect(s.omitted).toBe(0);
    expect(s.omitted).toBeGreaterThanOrEqual(0);
  });
});

describe("a row shown failed because the total grew is recoverable (#4)", () => {
  test("page 2 loaded with 30 rows (total 230), total later 260: getRow(240) failed; retry() refetches page 2", async () => {
    const h = harness({ total: 230 });
    const c = h.store.createConsumer(request({ blockId: "tbl" }));
    c.subscribe(() => {});
    const call = (page: number) => h.fake.calls.filter((x) => x.page === page);
    call(0)[0]?.resolve();
    await tick();
    ref(c.read()).ensureRange(200, 230);
    call(2)[0]?.resolve(); // 30 rows, exactly right for 230
    await tick();
    expect(ref(c.read()).getRow(229)).toMatchObject({ state: "loaded" });
    ref(c.read()).ensureRange(100, 250); // window 1..2
    call(1)[0]?.resolve({ total: 260 }); // the total grows
    await tick();
    const failed = ref(c.read()).getRow(240);
    expect(failed).toMatchObject({ state: "failed" });
    expect(ref(c.read()).getRow(250)).toBe(failed); // one failed state per page
    expect(ref(c.read()).getRow(210)).toMatchObject({ state: "loaded" }); // rows it does hold stay available
    const before = h.fake.calls.length;
    ref(c.read()).retry();
    expect(h.fake.calls.length).toBe(before + 1);
    expect(h.fake.calls.at(-1)?.page).toBe(2);
    h.fake.calls.at(-1)?.resolve({ total: 260, rows: makeRows(200, 260) });
    await tick();
    expect(ref(c.read()).getRow(240)).toMatchObject({ state: "loaded" });
  });

  test("re-entering the window refetches a page that is short for the current total", async () => {
    const h = harness({ total: 230 });
    const c = h.store.createConsumer(request());
    c.subscribe(() => {});
    h.fake.calls[0]?.resolve();
    await tick();
    ref(c.read()).ensureRange(200, 230);
    h.fake.calls.find((x) => x.page === 2)?.resolve();
    await tick();
    ref(c.read()).ensureRange(100, 140);
    h.fake.calls.find((x) => x.page === 1)?.resolve({ total: 260 });
    await tick();
    ref(c.read()).ensureRange(0, 40); // away (page 2 is still within the kept margin)
    const before = h.fake.calls.length;
    ref(c.read()).ensureRange(200, 260); // back: page 2 re-enters the window
    expect(h.fake.calls.length).toBe(before + 1);
    expect(h.fake.calls.at(-1)?.page).toBe(2);
  });
});

describe("a missing resolver recovers for print groups too", () => {
  test("print consumer: error without a resolver, loads when it appears", async () => {
    const h = harness({ resolvers: {} as Record<string, Resolver>, total: 150 });
    const p = printConsumer(h, "p", 500);
    expect(print(p.read()).status).toBe("error");
    h.store.setOptions({
      datasets: h.options().datasets,
      resolvers: { orders: h.fake.resolver },
      onResolverError: () => {},
      report: () => {},
    });
    expect(h.fake.calls.length).toBe(1);
    h.fake.calls[0]?.resolve();
    await tick();
    expect(h.fake.open().map((x) => x.page)).toEqual([1]);
    h.fake.calls[1]?.resolve();
    await tick();
    expect(print(p.read())).toMatchObject({ status: "ready", total: 150 });
  });
});
