// Ref datasets: filters go to the resolver, into the cache key, and restart requests.
import { describe, expect, test } from "bun:test";
import type { OkBlockNode } from "@8sk-tty/distill-schema";
import { resolveDatasetFilters } from "../src/data/filtered.ts";
import { consumerKey } from "../src/data/keys.ts";
import { REF_PAGE_SIZE } from "../src/internal/constants.ts";
import { BlockBinding, ReadinessCore, type ReadinessEnv } from "../src/ready/controller.ts";
import { buildDataRequest, settleInputs } from "../src/renderer/request.ts";
import type { FilterState, RefDatasetState, ResolvedFilter } from "../src/types.ts";
import { filterDocument, nameContains, state } from "./data-filter-helpers.ts";
import { harness, request, tick, type Harness } from "./data-helpers.ts";

const document = filterDocument([
  {
    id: "q",
    type: "search",
    bindings: [
      { dataset: "orders", field: "name" },
      { dataset: "orders", field: "note" },
      { dataset: "inl", field: "name" },
    ],
  },
  {
    id: "pick",
    type: "multi_select",
    options: ["1", "2"],
    bindings: [{ dataset: "orders", field: "n" }],
  },
  { id: "elsewhere", type: "search", bindings: [{ dataset: "inl", field: "name" }] },
]);
const resolved = (values: FilterState) =>
  resolveDatasetFilters("orders", { document, state: state(values) });

function mount(h: Harness, extra: Parameters<typeof request>[0] = {}) {
  const consumer = h.store.createConsumer(request(extra));
  const off = consumer.subscribe(() => {});
  return { consumer, off, state: () => consumer.read() as RefDatasetState };
}

describe("ResolverQuery.filters", () => {
  test("only the filters bound to the dataset, grouped by filter", () => {
    const h = harness();
    mount(h, { filters: resolved({ q: "ab", pick: ["2", "1"], elsewhere: "x" }) });
    expect(h.fake.calls[0]?.query.filters).toStrictEqual([
      {
        id: "q",
        type: "search",
        conditions: [
          { field: "name", op: "contains", value: "ab" },
          { field: "note", op: "contains", value: "ab" },
        ],
      },
      { id: "pick", type: "multi_select", conditions: [{ field: "n", op: "in", value: [2, 1] }] },
    ]);
  });

  test("omitted when no bound filter has a value", () => {
    const h = harness();
    mount(h, { filters: resolved({ q: "", elsewhere: "x" }) });
    expect(Object.hasOwn(h.fake.calls[0]!.query, "filters")).toBe(false);
  });

  test("later pages and print requests carry them too", async () => {
    const h = harness({ total: 300 });
    const filters = [nameContains("a")];
    const screen = mount(h, { filters });
    h.fake.calls[0]?.resolve();
    await tick();
    screen.state().ensureRange(REF_PAGE_SIZE, REF_PAGE_SIZE + 10);
    expect(h.fake.calls.at(-1)?.page).toBe(1);
    expect(h.fake.calls.at(-1)?.query.filters).toEqual(filters);

    mount(h, { filters, purpose: "print", maxRows: 50 });
    expect(h.fake.calls.at(-1)?.purpose).toBe("print");
    expect(h.fake.calls.at(-1)?.query.filters).toEqual(filters);
  });

  test("a resolver that changes its query does not change the next query", async () => {
    const h = harness({ total: 300 });
    const m = mount(h, { filters: [nameContains("a")] });
    h.fake.calls[0]!.query.filters![0]!.conditions.length = 0;
    h.fake.calls[0]?.resolve();
    await tick();
    m.state().ensureRange(REF_PAGE_SIZE, REF_PAGE_SIZE + 10);
    expect(h.fake.calls.at(-1)?.query.filters).toEqual([nameContains("a")]);
  });
});

describe("cache key and consumer key", () => {
  const IN = (...value: number[]): ResolvedFilter[] => [
    { id: "pick", type: "multi_select", conditions: [{ field: "n", op: "in", value }] },
  ];

  test("each value has its own pages; equal values share them", async () => {
    const h = harness();
    mount(h, { blockId: "b1", filters: [nameContains("a")] });
    h.fake.calls[0]?.resolve({ total: 7 });
    await tick();
    const other = mount(h, { blockId: "b2", filters: [nameContains("b")] });
    expect(h.fake.calls).toHaveLength(2);
    expect(other.state().status).toBe("loading");
    const none = mount(h, { blockId: "b3" });
    expect(h.fake.calls).toHaveLength(3);
    expect(none.state().status).toBe("loading");
    const same = mount(h, { blockId: "b4", filters: [nameContains("a")] });
    expect(h.fake.calls).toHaveLength(3);
    expect(same.state().total).toBe(7);
  });

  test("the order of `in` values does not matter", () => {
    const h = harness();
    mount(h, { blockId: "b1", filters: IN(1, 2) });
    mount(h, { blockId: "b2", filters: IN(2, 1) });
    expect(h.fake.calls).toHaveLength(1);
  });

  test("consumerKey follows the filters, not the identity of the array", () => {
    const key = (filters: ResolvedFilter[]) => consumerKey(request({ filters }));
    expect(key([nameContains("a")])).not.toBe(key([]));
    expect(key([nameContains("a")])).not.toBe(key([nameContains("b")]));
    expect(key([nameContains("a")])).toBe(key([nameContains("a")]));
  });
});

describe("a filter change", () => {
  test("aborts the request in flight and starts again from the first page", async () => {
    const h = harness({ total: 1000 });
    const a = mount(h, { filters: [nameContains("a")] });
    h.fake.calls[0]?.resolve();
    await tick();
    a.state().ensureRange(3 * REF_PAGE_SIZE, 3 * REF_PAGE_SIZE + 10);
    const old = h.fake.calls.at(-1)!;
    expect(old.page).toBeGreaterThan(0);

    // the block re-renders with a new value: new consumer, old one unmounts
    const b = mount(h, { filters: [nameContains("ab")] });
    a.off();
    h.scheduler.flush();
    expect(old.aborted).toBe(true);
    const next = h.fake.calls.at(-1)!;
    expect(next.page).toBe(0);
    expect(next.query.filters).toEqual([nameContains("ab")]);
    expect(next.aborted).toBe(false);
    expect(b.state().status).toBe("loading");
    expect(b.state().total).toBeUndefined();
  });
});

describe("which blocks are filtered (ADR 0002 D-5)", () => {
  const table = (document.root as OkBlockNode).children[1] as OkBlockNode;
  const filtersOf = (type: string) =>
    buildDataRequest({
      node: { ...table, block: { ...table.block, type } } as OkBlockNode,
      document,
      purpose: "screen",
      state: state({ q: "a" }),
      setSort: () => {},
    })!.filters;

  for (const type of ["table", "chart", "custom"])
    test(`${type} gets the filters of its dataset`, () => {
      expect(filtersOf(type)).toEqual(resolved({ q: "a" }));
      expect(filtersOf(type)).toHaveLength(1);
    });

  for (const type of ["kpi_grid", "insight"])
    test(`${type} is never filtered`, () => {
      expect(filtersOf(type)).toEqual([]);
    });
});

describe("readiness", () => {
  test("a filter change re-arms: ready waits for the report of the new rows", () => {
    const paints: (() => void)[] = [];
    const env: ReadinessEnv = {
      now: () => 0,
      setTimeout: () => 0,
      clearTimeout: () => {},
      defer: () => {},
      afterPaint(done) {
        paints.push(done);
        return () => void paints.splice(paints.indexOf(done), 1);
      },
    };
    const paint = () => {
      for (const done of paints.splice(0)) done();
    };
    let ready = 0;
    const core = new ReadinessCore({
      env,
      timeout: () => 10_000,
      onReady: () => ready++,
      onTimeout: () => {},
      onStateChange: () => {},
    });

    const root = document.root as OkBlockNode;
    const node = root.children[1] as OkBlockNode;
    const inputs = (values: FilterState) => {
      const r = buildDataRequest({
        node,
        document,
        purpose: "screen",
        state: state(values),
        setSort: () => {},
      })!;
      return settleInputs({
        block: node.block,
        datasetKey: r.datasetKey,
        sort: r.sort,
        filters: r.filters,
        data: undefined,
        width: { kind: "grid", span: 12 },
        mode: "dashboard",
        target: "screen",
        tier: "wide",
      });
    };

    const binding = new BlockBinding();
    const before = inputs({});
    const reportBefore = binding.reporter("t", before);
    binding.attach(core, "t", before);
    binding.commit(before, true, reportBefore);
    reportBefore("success");
    core.start("k1");
    paint();
    expect(ready).toBe(1);

    const after = inputs({ q: "a" });
    const reportAfter = binding.reporter("t", after);
    expect(reportAfter).not.toBe(reportBefore);
    binding.commit(after, true, reportAfter);
    core.start("k2");
    reportBefore("success"); // a late report about the unfiltered rows
    paint();
    expect(ready).toBe(1);
    reportAfter("success");
    paint();
    expect(ready).toBe(2);
  });
});

describe("completeTables (slides)", () => {
  const table = (document.root as OkBlockNode).children[1] as OkBlockNode;
  const completeOf = (type: string, completeTables?: boolean) =>
    buildDataRequest({
      node: { ...table, block: { ...table.block, type } } as OkBlockNode,
      document,
      purpose: "screen",
      state: state({}),
      setSort: () => {},
      completeTables,
    })!.complete;

  test("only a table is marked, and only when asked", () => {
    expect(completeOf("table", true)).toBe(true);
    expect(completeOf("chart", true)).toBeUndefined();
    expect(completeOf("table")).toBeUndefined();
  });

  test("only a slides table carries the slides signal", () => {
    const slidesOf = (type: string, slides?: boolean) =>
      buildDataRequest({
        node: { ...table, block: { ...table.block, type } } as OkBlockNode,
        document,
        purpose: "screen",
        state: state({}),
        setSort: () => {},
        completeTables: true,
        slides,
      })!.slides;
    expect(slidesOf("table", true)).toBe(true);
    expect(slidesOf("chart", true)).toBeUndefined();
    expect(slidesOf("table")).toBeUndefined();
  });
});
