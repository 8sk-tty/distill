// `DataRequest.complete` (m4.md 3.1 / 3.2): every row up to maxRows, like print, while the resolver
// still sees the request's own purpose; and the bulk fetch that runs before a slide plan exists.
import { describe, expect, test } from "bun:test";
import { bulkDatasets, bulkKey } from "../src/data/bulk.ts";
import { consumerKey } from "../src/data/keys.ts";
import type { PrintDatasetState } from "../src/types.ts";
import { harness, inlineEntry, makeRows, request, tick, type Harness } from "./data-helpers.ts";

const complete = (extra: Parameters<typeof request>[0] = {}) =>
  request({ complete: true, maxRows: 250, ...extra });

async function resolveAll(h: Harness) {
  for (let i = 0; i < h.fake.calls.length; i++) {
    h.fake.calls[i]!.resolve();
    await tick();
  }
}

const mount = (h: Harness, r: ReturnType<typeof request>) => {
  const consumer = h.store.createConsumer(r);
  consumer.subscribe(() => {});
  return consumer;
};

describe("complete requests", () => {
  test("fetch every row up to maxRows in one request with purpose screen", async () => {
    const h = harness({ total: 1000 });
    const c = mount(h, complete());
    await resolveAll(h);
    expect(h.fake.calls.map((x) => [x.page, x.query.pageSize, x.purpose])).toEqual([
      [0, 250, "screen"],
    ]);
    const s = c.read() as PrintDatasetState;
    expect([s.kind, s.status, s.rows.length, s.omitted, s.complete]).toEqual([
      "print",
      "ready",
      250,
      750,
      true,
    ]);
  });

  test("never share rows or calls with a print request", async () => {
    const h = harness({ total: 100 });
    mount(h, complete());
    mount(h, request({ purpose: "print", maxRows: 250 }));
    await tick();
    expect(h.fake.calls.map((x) => x.purpose).sort()).toEqual(["print", "screen"]);
  });

  test("with purpose print they are a print request", () => {
    expect(consumerKey(complete({ purpose: "print" }))).toBe(
      consumerKey(request({ purpose: "print", maxRows: 250 })),
    );
    expect(consumerKey(complete())).not.toBe(consumerKey(request({ maxRows: 250 })));
    expect(consumerKey(complete())).toBe(consumerKey(complete({ purpose: "snapshot" })));
  });

  test("a screen <-> snapshot switch keeps the rows and fetches nothing", async () => {
    const h = harness({ total: 1000 });
    const c = mount(h, complete());
    await resolveAll(h);
    const before = c.read("screen") as PrintDatasetState;
    c.setPurpose("snapshot");
    expect(c.read("snapshot")).toBe(before);
    c.setPurpose("screen");
    expect(c.read("screen")).toBe(before);
    await tick();
    expect(h.fake.calls).toHaveLength(1);
  });

  test("inline rows are cut at maxRows", () => {
    const h = harness({ datasets: { t: inlineEntry(makeRows(0, 30)) } });
    const s = mount(h, complete({ datasetKey: "t", maxRows: 10 })).read() as PrintDatasetState;
    expect([s.rows.length, s.total, s.omitted]).toEqual([10, 30, 20]);
  });
});

describe("bulkDatasets", () => {
  test("settles when every table is fetched; a block mounted afterwards adds no call", async () => {
    const h = harness({ total: 120 });
    const requests = [complete(), complete({ blockId: "b2" })];
    const bulk = bulkDatasets(h.store, requests);
    let changes = 0;
    const off = bulk.subscribe(() => changes++);
    expect(bulk.getSnapshot().settled).toBe(false);
    await resolveAll(h);
    const done = bulk.getSnapshot();
    expect(done.settled).toBe(true);
    expect(done.states.map((s) => (s as PrintDatasetState).rows.length)).toEqual([120, 120]);
    expect(bulk.getSnapshot()).toBe(done);
    expect(changes).toBeGreaterThan(0);

    const calls = h.fake.calls.length;
    const block = h.store.createConsumer(complete());
    expect((block.read() as PrintDatasetState).status).toBe("ready");
    block.subscribe(() => {});
    await tick();
    expect(h.fake.calls).toHaveLength(calls);
    off();
  });

  test("a failed table is settled with its error", async () => {
    const h = harness({ total: 10 });
    const bulk = bulkDatasets(h.store, [complete()]);
    bulk.subscribe(() => {});
    h.fake.calls[0]!.reject(new Error("no"));
    await tick();
    const { settled, states } = bulk.getSnapshot();
    expect(settled).toBe(true);
    expect(states[0]?.status).toBe("error");
  });

  test("no tables: settled at once", () => {
    const h = harness();
    expect(bulkDatasets(h.store, []).getSnapshot()).toEqual({ settled: true, states: [] });
  });
});

describe("a failed page of a complete request on screen", () => {
  /** Settles every open call; those of `pages` fail. */
  async function failPages(h: Harness, pages: readonly number[]) {
    for (let i = 0; i < h.fake.calls.length; i++) {
      const call = h.fake.calls[i]!;
      if (call.settled || call.aborted) continue;
      if (pages.includes(call.page)) call.reject();
      else call.resolve();
      await tick();
    }
  }

  test("is asked again when a consumer attaches", async () => {
    const h = harness({ total: 1000 });
    const first = mount(h, complete());
    await failPages(h, [0]);
    expect((first.read() as PrintDatasetState).status).toBe("error");
    const second = mount(h, complete());
    await resolveAll(h);
    expect((second.read() as PrintDatasetState).status).toBe("ready");
    expect((first.read() as PrintDatasetState).rows).toHaveLength(250);
  });

  test("is asked again on attach, also with more failed pages than run at once", async () => {
    const h = harness({ total: 1000 });
    mount(h, complete({ maxRows: Number.POSITIVE_INFINITY }));
    // page 0 tells the total; the others run four at a time and fail one by one
    await failPages(h, [1, 2, 3, 4, 5]);
    // (the first failure stops the pages still in flight, as in print)
    const before = h.fake.calls.length;
    const c = mount(h, complete({ maxRows: Number.POSITIVE_INFINITY }));
    await resolveAll(h);
    const s2 = c.read() as PrintDatasetState;
    expect([s2.status, s2.rows.length]).toEqual(["ready", 1000]);
    expect(h.fake.calls.slice(before).some((x) => x.aborted)).toBe(false);
  });

  test("print has no retry", async () => {
    const h = harness({ total: 1000 });
    mount(h, request({ purpose: "print", maxRows: 250 }));
    await failPages(h, [1]);
    const calls = h.fake.calls.length;
    mount(h, request({ purpose: "print", maxRows: 250 }));
    await tick();
    expect(h.fake.calls).toHaveLength(calls);
  });
});

describe("the bulk fetch and a purpose change", () => {
  test("screen and snapshot share one key, print does not", () => {
    expect(bulkKey([complete()])).toBe(bulkKey([complete({ purpose: "snapshot" })]));
    expect(bulkKey([request()])).toBe(bulkKey([request({ purpose: "snapshot" })]));
    expect(bulkKey([complete()])).not.toBe(bulkKey([complete({ purpose: "print" })]));
  });

  test("screen -> snapshot mid-flight aborts nothing and fetches nothing again", async () => {
    const h = harness({ total: 250 });
    const bulk = bulkDatasets(h.store, [complete()]);
    bulk.subscribe(() => {});
    await tick();
    bulk.setPurposes(["snapshot"]);
    h.scheduler.flush();
    await tick();
    expect(h.fake.calls.some((c) => c.aborted)).toBe(false);
    expect(h.fake.calls).toHaveLength(1);
    await resolveAll(h);
    expect(bulk.getSnapshot().settled).toBe(true);
    expect(h.fake.calls).toHaveLength(1);
  });
});

describe("a Ctrl+P snapshot of a complete table", () => {
  // A finite maxRows is one page; maxRows Infinity keeps several, so some rows can be in.
  test("is incomplete until every page is loaded, with the loaded rows", async () => {
    const h = harness({ total: 250 });
    const c = mount(h, complete({ maxRows: Number.POSITIVE_INFINITY }));
    await tick();
    const none = c.read("snapshot") as PrintDatasetState;
    expect([none.status, none.complete, none.rows.length]).toEqual(["loading", false, 0]);
    h.fake.calls[0]!.resolve();
    await tick();
    const some = c.read("snapshot") as PrintDatasetState;
    expect([some.status, some.complete, some.rows.length]).toEqual(["ready", false, 100]);
    // on screen it still waits for the rest
    expect((c.read("screen") as PrintDatasetState).status).toBe("loading");
    const calls = h.fake.calls.length;
    c.setPurpose("snapshot");
    await tick();
    expect(h.fake.calls).toHaveLength(calls);
    await resolveAll(h);
    const all = c.read("snapshot") as PrintDatasetState;
    expect([all.status, all.complete, all.rows.length]).toEqual(["ready", true, 250]);
  });

  test("the bulk fetch keeps waiting through it", async () => {
    const h = harness({ total: 1000 });
    const bulk = bulkDatasets(h.store, [complete()]);
    bulk.subscribe(() => {});
    await tick();
    bulk.setPurposes(["snapshot"]);
    expect(bulk.getSnapshot().settled).toBe(false);
    await resolveAll(h);
    expect(bulk.getSnapshot().settled).toBe(true);
  });
});
