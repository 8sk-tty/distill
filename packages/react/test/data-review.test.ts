// Review fixes (head 17b7ebc): result ingestion, live inline sort memo, per-dataset validation.
import { describe, expect, test } from "bun:test";
import type { Column, Row } from "@8sk-tty/distill-schema";
import { REF_PAGE_SIZE } from "../src/internal/constants.ts";
import type {
  DatasetState,
  InlineDatasetState,
  PrintDatasetState,
  RefDatasetState,
  Resolver,
} from "../src/types.ts";
import {
  harness,
  inlineEntry,
  makeRows,
  ok,
  ORDER_COLUMNS,
  refEntry,
  request,
  tick,
} from "./data-helpers.ts";

const ref = (s: DatasetState | undefined) => s as RefDatasetState;

function mount(h: ReturnType<typeof harness>, extra: Parameters<typeof request>[0] = {}) {
  const consumer = h.store.createConsumer(request(extra));
  consumer.subscribe(() => {});
  return { consumer, state: () => ref(consumer.read()) };
}

describe("resolver results are normalised once at ingestion (1, 5)", () => {
  const malformed: [string, unknown][] = [
    ["undefined", undefined],
    ["null", null],
    ["a string", "rows"],
    ["rows not an array", { rows: { length: 3 }, total: 3 }],
    ["total missing", { rows: makeRows(0, 3) }],
    ["total NaN", { rows: makeRows(0, 3), total: Number.NaN }],
    ["total negative", { rows: makeRows(0, 3), total: -1 }],
    ["total a string", { rows: makeRows(0, 3), total: "3" }],
    ["a null row", { rows: [{ id: "a" }, null], total: 2 }],
    ["a string row", { rows: [{ id: "a" }, "x"], total: 2 }],
    ["an array row", { rows: [{ id: "a" }, []], total: 2 }],
  ];

  for (const [name, result] of malformed) {
    test(`${name}: the page FAILS (reported once), nothing throws while reading`, async () => {
      const h = harness({ resolvers: { orders: async () => result as never } });
      const m = mount(h, { blockId: "tbl" });
      await tick();
      expect(m.state().status).toBe("error");
      expect(m.state().error).toBeInstanceOf(Error);
      expect(() => m.state().getRow(0)).not.toThrow();
      expect(h.onResolverError.mock.calls.length).toBe(1);
      expect(h.onResolverError.mock.calls[0]?.[0]).toBe("tbl");
      expect(h.onResolverError.mock.calls[0]?.[1]).toBe("orders");
      const snap = h.store.createConsumer(request({ purpose: "snapshot" })).read("snapshot", 100);
      expect(snap).toBeDefined();
    });
  }

  test("a malformed later page fails only that page", async () => {
    const h = harness({ total: 1000 });
    const m = mount(h);
    h.fake.calls[0]?.resolve();
    await tick();
    m.state().ensureRange(100, 340);
    const [p1, p2, p3] = h.fake.calls.slice(1);
    p1?.resolve();
    p2?.resolve({ rows: [{ id: "a" }, null] as never });
    p3?.resolve();
    await tick();
    expect(m.state().getRow(150)).toMatchObject({ state: "loaded" });
    expect(m.state().getRow(250)).toMatchObject({ state: "failed" });
    expect(m.state().getRow(350)).toMatchObject({ state: "loaded" });
    expect(h.onResolverError.mock.calls.length).toBe(1);
  });

  /**
   * A naive resolver that ignores paging: one page of valid rows, then a huge tail of garbage
   * (null rows). 150k entries are enough to overflow a spread call (the failure this guards
   * against); the garbage tail proves the cut happens BEFORE row validation.
   */
  const naivePage = () =>
    [
      ...makeRows(0, REF_PAGE_SIZE),
      ...Array.from<null>({ length: 150_000 - REF_PAGE_SIZE }).fill(null),
    ] as never[];

  test("a page longer than pageSize is cut to pageSize (a naive resolver returning 150k rows)", async () => {
    const big = naivePage();
    const h = harness({ resolvers: { orders: async () => ({ rows: big, total: 150_000 }) } });
    const m = mount(h);
    await tick();
    expect(m.state().status).toBe("ready"); // red if the surplus (null rows) were validated, i.e. no cut
    expect(m.state().total).toBe(150_000);
    expect(m.state().getRow(REF_PAGE_SIZE - 1)).toMatchObject({ state: "loaded" });
    // row 100 belongs to page 1, which was not loaded: it must not come from page 0's surplus
    expect(m.state().getRow(REF_PAGE_SIZE)).toEqual({ state: "pending" });
  });

  test("print and snapshot reading never throw on huge naive pages (no spread push)", async () => {
    // Only 3 pages are announced (total 250): the proof needs a huge RESPONSE per page, not a huge
    // dataset. (It used to announce 150k rows = 1500 pages and spun 4000 ticks: ~46 s wall on a
    // loaded machine.) Every page answers with the same naive 150k-entry array.
    const big = naivePage();
    const h = harness({ resolvers: { orders: async () => ({ rows: big, total: 250 }) } });
    const print = h.store.createConsumer(
      request({ purpose: "print", maxRows: Number.POSITIVE_INFINITY, blockId: "p" }),
    );
    print.subscribe(() => {});
    for (let i = 0; i < 100 && (print.read() as PrintDatasetState).status === "loading"; i++)
      await tick();
    let state: PrintDatasetState | undefined;
    expect(() => (state = print.read() as PrintDatasetState)).not.toThrow();
    expect(state).toMatchObject({ kind: "print", status: "ready", total: 250, omitted: 0 });
    expect(state?.rows.length).toBe(250);
    const screen = mount(h, { blockId: "s" });
    await tick();
    screen.state().ensureRange(0, 250);
    await tick();
    let snapshot: PrintDatasetState | undefined;
    expect(
      () =>
        (snapshot = screen.consumer.read(
          "snapshot",
          Number.POSITIVE_INFINITY,
        ) as PrintDatasetState),
    ).not.toThrow();
    expect(snapshot?.rows.length).toBe(250);
  }, 120_000);
});

describe("inline sorted rows live as long as a consumer uses that sort (2)", () => {
  test("12 different sorts across 12 consumers: every getSnapshot is stable, interleaved", () => {
    const rows: Row[] = Array.from({ length: 30 }, (_, i) => ({
      id: `r${(i * 7) % 30}`,
      n: (i * 11) % 30,
      day: "2024-01-01",
    }));
    const h = harness({ datasets: { t: inlineEntry(rows) } });
    const sorts = [
      [{ field: "n", dir: "asc" }],
      [{ field: "n", dir: "desc" }],
      [{ field: "id", dir: "asc" }],
      [{ field: "id", dir: "desc" }],
      [{ field: "day", dir: "asc" }],
      [{ field: "day", dir: "desc" }],
      [
        { field: "n", dir: "asc" },
        { field: "id", dir: "asc" },
      ],
      [
        { field: "n", dir: "asc" },
        { field: "id", dir: "desc" },
      ],
      [
        { field: "n", dir: "desc" },
        { field: "id", dir: "asc" },
      ],
      [
        { field: "n", dir: "desc" },
        { field: "id", dir: "desc" },
      ],
      [
        { field: "id", dir: "asc" },
        { field: "n", dir: "asc" },
      ],
      [
        { field: "id", dir: "desc" },
        { field: "n", dir: "desc" },
      ],
    ] as const;
    const consumers = sorts.map((sort, i) =>
      h.store.createConsumer(
        request({ datasetKey: "t", blockId: `b${i}`, sort: sort.map((s) => ({ ...s })) }),
      ),
    );
    const first = consumers.map((c) => c.read() as InlineDatasetState);
    for (let round = 0; round < 3; round++) {
      consumers.forEach((c, i) => {
        expect(c.read()).toBe(first[i] as InlineDatasetState);
        expect((c.read() as InlineDatasetState).rows).toBe((first[i] as InlineDatasetState).rows);
      });
    }
    // consumers with the same sort still share the sorted array
    const twin = h.store.createConsumer(
      request({ datasetKey: "t", blockId: "twin", sort: [{ field: "n", dir: "asc" }] }),
    );
    expect((twin.read() as InlineDatasetState).rows).toBe((first[0] as InlineDatasetState).rows);
  });

  test("a locale change still re-sorts, and the new result is stable too", () => {
    const h = harness({
      datasets: { t: inlineEntry([{ id: "z" }, { id: "ä" }, { id: "a" }]) },
      locale: "de",
    });
    const c = h.store.createConsumer(
      request({ datasetKey: "t", sort: [{ field: "id", dir: "asc" }] }),
    );
    c.read();
    h.store.setLocale("sv");
    const a = c.read();
    expect(c.read()).toBe(a);
    expect((a as InlineDatasetState).rows.map((r) => r.id)).toEqual(["a", "z", "ä"]);
  });
});

describe("pages are shared per sourceKey; validation and diagnostics run PER DATASET (3)", () => {
  const colsB: Column[] = [
    { key: "id", type: "string" },
    { key: "n", type: "boolean" }, // the shared rows hold numbers: a mismatch for dataset b only
  ];
  const datasets = () => ({
    a: refEntry("orders", ORDER_COLUMNS),
    b: ok({ type: "ref", sourceKey: "orders", columns: colsB }),
  });

  test("one resolver call serves both datasets; each is validated against its own columns, path and block", async () => {
    const h = harness({ datasets: datasets() });
    mount(h, { datasetKey: "a", blockId: "blockA" });
    mount(h, { datasetKey: "b", blockId: "blockB" });
    expect(h.fake.calls.length).toBe(1);
    h.fake.calls[0]?.resolve();
    await tick();
    const found = h.reports().filter((d) => d.code === "cell_type_mismatch");
    expect(found.length).toBe(1);
    expect(found[0]).toMatchObject({ path: ["datasets", "b", "columns", 1], blockId: "blockB" });
  });

  test("a dataset that joins after the pages are loaded is validated on join", async () => {
    const h = harness({ datasets: datasets() });
    mount(h, { datasetKey: "a", blockId: "blockA" });
    await h.fake.resolveAll();
    expect(h.reports().length).toBe(0);
    mount(h, { datasetKey: "b", blockId: "blockB" });
    expect(h.fake.calls.length).toBe(1);
    expect(h.reports().filter((d) => d.code === "cell_type_mismatch")).toMatchObject([
      { path: ["datasets", "b", "columns", 1], blockId: "blockB" },
    ]);
  });

  test("a missing resolver is reported for EVERY dataset that needs the source, each with its own block", () => {
    const h = harness({ datasets: datasets(), resolvers: {} as Record<string, Resolver> });
    mount(h, { datasetKey: "a", blockId: "blockA" });
    mount(h, { datasetKey: "b", blockId: "blockB" });
    const found = h.reports().filter((d) => d.code === "resolver_missing");
    expect(found.map((d) => d.path)).toEqual([
      ["datasets", "a", "sourceKey"],
      ["datasets", "b", "sourceKey"],
    ]);
    expect(found.map((d) => d.blockId)).toEqual(["blockA", "blockB"]);
    expect(h.onResolverError.mock.calls.length).toBe(0);
  });

  test("both datasets attached before the failure are named when the first page fails for a missing resolver", async () => {
    const h = harness({ datasets: datasets() });
    // consumers exist first; the resolver disappears before the call is made
    h.store.setOptions({ ...h.options(), resolvers: {} });
    const a = h.store.createConsumer(request({ datasetKey: "a", blockId: "blockA" }));
    const b = h.store.createConsumer(request({ datasetKey: "b", blockId: "blockB" }));
    a.subscribe(() => {});
    b.subscribe(() => {});
    expect(
      h
        .reports()
        .filter((d) => d.code === "resolver_missing")
        .map((d) => d.path[1]),
    ).toEqual(["a", "b"]);
  });
});
