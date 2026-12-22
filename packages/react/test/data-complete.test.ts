// `DataRequest.complete` (m4.md 3.1 / 3.2): every row up to maxRows, like print, while the resolver
// still sees the request's own purpose; and the bulk fetch that runs before a slide plan exists.
import { describe, expect, test } from "bun:test";
import { bulkDatasets } from "../src/data/bulk.ts";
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
  test("fetch every page up to maxRows with purpose screen", async () => {
    const h = harness({ total: 1000 });
    const c = mount(h, complete());
    await resolveAll(h);
    expect(h.fake.calls.map((x) => [x.page, x.purpose])).toEqual([
      [0, "screen"],
      [1, "screen"],
      [2, "screen"],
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
    expect(h.fake.calls).toHaveLength(3);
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
