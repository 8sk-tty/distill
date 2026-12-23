// `initialData` in the data store (design v1/m5.md 3.5): prefetched screen pages are read without
// calling the resolver, each at most once.
import { describe, expect, test } from "bun:test";
import { createDataStore, resolveStore, type DatasetConsumer } from "../src/data/store.ts";
import type { InitialData, RefDatasetState, ResolvedFilter } from "../src/types.ts";
import { harness, makeRows, request, tick, type Harness } from "./data-helpers.ts";

const region: ResolvedFilter = {
  id: "region",
  type: "select",
  conditions: [{ field: "id", op: "eq", value: "r1" }],
};
const day: ResolvedFilter = {
  id: "day",
  type: "date_range",
  conditions: [{ field: "day", op: "range", value: { gte: "2024-01-01" } }],
};

function item(
  query: Partial<InitialData[number]["query"]> = {},
  result: InitialData[number]["result"] = { rows: makeRows(0, 100), total: 250 },
): InitialData[number] {
  return {
    query: {
      datasetKey: "orders",
      sourceKey: "orders",
      page: 0,
      pageSize: 100,
      purpose: "screen",
      ...query,
    },
    result,
  };
}

function seeded(initialData: InitialData): Harness {
  const h = harness();
  h.store = createDataStore(h.options({ initialData }), { scheduler: h.scheduler });
  return h;
}

const state = (c: DatasetConsumer) => c.read() as RefDatasetState;

describe("initialData: a matching entry", () => {
  test("is read before the consumer attaches, so the server render has rows", () => {
    const h = seeded([item()]);
    const c = h.store.createConsumer(request());
    expect(state(c).status).toBe("ready");
    expect(state(c).total).toBe(250);
    expect(state(c).getRow(0)).toMatchObject({ state: "loaded", row: { id: "r0" } });
    expect(h.fake.calls).toHaveLength(0);
  });

  test("is used without calling the resolver", async () => {
    const h = seeded([item()]);
    const c = h.store.createConsumer(request());
    c.subscribe(() => {});
    await tick();
    expect(state(c).status).toBe("ready");
    expect(h.fake.calls).toHaveLength(0);
  });

  test("matches whatever the filter order and object key order is", () => {
    const reordered = {
      conditions: [{ value: "r1", op: "eq", field: "id" }],
      type: "select",
      id: "region",
    };
    const h = seeded([item({ filters: [day, reordered as ResolvedFilter] })]);
    const c = h.store.createConsumer(request({ filters: [region, day] }));
    c.subscribe(() => {});
    expect(state(c).status).toBe("ready");
    expect(h.fake.calls).toHaveLength(0);
  });

  test("does not match another sort order", () => {
    const h = seeded([
      item({
        sort: [
          { field: "n", dir: "asc" },
          { field: "id", dir: "asc" },
        ],
      }),
    ]);
    const c = h.store.createConsumer(
      request({
        sort: [
          { field: "id", dir: "asc" },
          { field: "n", dir: "asc" },
        ],
      }),
    );
    c.subscribe(() => {});
    expect(state(c).status).toBe("loading");
    expect(h.fake.calls).toHaveLength(1);
  });

  test("survives a StrictMode subscribe, unsubscribe, subscribe", async () => {
    const h = seeded([item()]);
    const c = h.store.createConsumer(request());
    c.subscribe(() => {})();
    c.subscribe(() => {});
    h.scheduler.flush();
    await tick();
    expect(state(c).status).toBe("ready");
    expect(h.fake.calls).toHaveLength(0);
  });

  test("is used once: after the page is dropped the resolver is asked", () => {
    const h = seeded([item()]);
    const off = h.store.createConsumer(request()).subscribe(() => {});
    off();
    h.scheduler.flush();
    h.store.createConsumer(request()).subscribe(() => {});
    expect(h.fake.calls).toHaveLength(1);
  });

  test("is not used for printing", () => {
    const h = seeded([item()]);
    h.store.createConsumer(request({ purpose: "print" })).subscribe(() => {});
    expect(h.fake.calls.map((c) => c.purpose)).toEqual(["print"]);
  });

  test("is not used for the export", () => {
    const h = seeded([item()]);
    void h.store.collectRows("orders", { cap: 10 }).catch(() => {});
    expect(h.fake.calls.map((c) => c.purpose)).toEqual(["export"]);
  });

  test("serves a second table of the same query from the same page", () => {
    const h = seeded([item()]);
    h.store.createConsumer(request()).subscribe(() => {});
    h.store.createConsumer(request({ blockId: "b2" })).subscribe(() => {});
    expect(h.fake.calls).toHaveLength(0);
  });

  test("checks the cells like a resolver result", () => {
    const rows = makeRows(0, 100);
    rows[0] = { id: "r0", n: "not a number", day: "2024-01-01" };
    const h = seeded([item({}, { rows, total: 250 })]);
    h.store.createConsumer(request()).subscribe(() => {});
    h.scheduler.flush();
    expect(h.reports().map((d) => d.code)).toEqual(["cell_type_mismatch"]);
  });

  test("is not given to the store of a later datasets object", () => {
    const h = harness();
    const first = resolveStore(undefined, h.options({ initialData: [item()] }));
    const next = resolveStore(
      first,
      h.options({ datasets: { ...h.options().datasets }, initialData: [item()] }),
    );
    next.store.createConsumer(request()).subscribe(() => {});
    expect(h.fake.calls).toHaveLength(1);
  });
});

describe("initial_data_unused", () => {
  test("reports an entry nothing asked for, once", () => {
    const h = seeded([item(), item({ sourceKey: "other" })]);
    h.store.createConsumer(request()).subscribe(() => {});
    h.scheduler.flush();
    h.store.createConsumer(request({ blockId: "b2" })).subscribe(() => {});
    h.scheduler.flush();
    expect(h.reports()).toEqual([
      expect.objectContaining({
        code: "initial_data_unused",
        severity: "warning",
        path: ["initialData", 1],
      }),
    ]);
  });

  test("a short page is ignored, reported once, and the resolver is asked", () => {
    const h = seeded([item({}, { rows: makeRows(0, 3), total: 250 })]);
    const c = h.store.createConsumer(request());
    state(c);
    state(c);
    c.subscribe(() => {});
    h.scheduler.flush();
    expect(h.fake.calls).toHaveLength(1);
    expect(h.reports().map((d) => d.code)).toEqual(["initial_data_unused"]);
  });

  test("a malformed item does not throw", () => {
    const h = seeded([null, { query: null }, item()] as unknown as InitialData);
    h.store.createConsumer(request()).subscribe(() => {});
    h.scheduler.flush();
    expect(h.fake.calls).toHaveLength(0);
    expect(h.reports().map((d) => d.path)).toEqual([
      ["initialData", 0],
      ["initialData", 1],
    ]);
  });

  test("is silent in production", () => {
    const before = process.env.NODE_ENV;
    process.env.NODE_ENV = "production";
    try {
      const h = seeded([item({ sourceKey: "other" })]);
      h.store.createConsumer(request()).subscribe(() => {});
      h.scheduler.flush();
      expect(h.reports()).toEqual([]);
    } finally {
      process.env.NODE_ENV = before;
    }
  });
});
