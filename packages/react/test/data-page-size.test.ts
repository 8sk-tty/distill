// m5.md 3.5: the page size belongs to the consumer and its request group. A slides ref table
// (`complete` on screen with `slides`) asks for its `print.maxRows` rows in one request of at most
// MAX_REQUEST_PAGE_SIZE rows, and for the rest in further pages of that size; every other request,
// `complete` without `slides` (the report page preview) included, still asks for pages of REF_PAGE_SIZE
// (CSV export: data-collect.test.tsx).
import { describe, expect, test } from "bun:test";
import { fullRetryOf } from "../src/data/columns.ts";
import { consumerKey } from "../src/data/keys.ts";
import {
  completePageSize,
  MAX_REQUEST_PAGE_SIZE,
  REF_PAGE_SIZE,
} from "../src/internal/constants.ts";
import type { CursorResolverQuery, PrintDatasetState, RefDatasetState } from "../src/types.ts";
import {
  harness,
  makeRows,
  ok,
  ORDER_COLUMNS,
  request,
  tick,
  type Harness,
} from "./data-helpers.ts";
import { createDataStore } from "../src/data/store.ts";

const complete = (extra: Parameters<typeof request>[0] = {}) =>
  request({ complete: true, slides: true, maxRows: 250, ...extra });

async function resolveAll(h: Harness) {
  for (let i = 0; i < h.fake.calls.length; i++) {
    h.fake.calls[i]!.resolve();
    await tick();
  }
}

const mount = (h: Harness, r: ReturnType<typeof request>) => {
  const consumer = h.store.createConsumer(r);
  const off = consumer.subscribe(() => {});
  return Object.assign(consumer, { off });
};

const sizes = (h: Harness) => h.fake.calls.map((x) => [x.page, x.query.pageSize]);
const read = (c: ReturnType<typeof mount>) => c.read() as PrintDatasetState;

describe("a complete request on screen asks for up to 500 rows in one request", () => {
  test("a table with more than 100 rows arrives in one request (screen)", async () => {
    const h = harness({ total: 160 });
    const c = mount(h, complete({ maxRows: 500 }));
    await resolveAll(h);
    expect(sizes(h)).toEqual([[0, 500]]);
    expect(h.fake.calls[0]!.purpose).toBe("screen");
    expect([read(c).status, read(c).rows.length, read(c).omitted]).toEqual(["ready", 160, 0]);
    // the snapshot purpose is the same consumer: nothing more is asked
    c.setPurpose("snapshot");
    await tick();
    expect(h.fake.calls).toHaveLength(1);
  });

  test("a total above maxRows: one request, the rest is omitted", async () => {
    const h = harness({ total: 1000 });
    const c = mount(h, complete());
    await resolveAll(h);
    expect(sizes(h)).toEqual([[0, 250]]);
    expect([read(c).rows.length, read(c).omitted, read(c).complete]).toEqual([250, 750, true]);
  });

  test("two tables on one source with different maxRows do not share rows", async () => {
    const h = harness({ total: 1000 });
    const big = mount(h, complete());
    const small = mount(h, complete({ blockId: "b2", maxRows: 40 }));
    await resolveAll(h);
    expect(sizes(h)).toEqual([
      [0, 250],
      [0, 40],
    ]);
    expect([read(big).rows.length, read(small).rows.length]).toEqual([250, 40]);
  });

  test("maxRows 0 asks one page of 100 for the total and keeps no rows", async () => {
    const h = harness({ total: 1000 });
    const c = mount(h, complete({ maxRows: 0 }));
    await resolveAll(h);
    expect(sizes(h)).toEqual([[0, REF_PAGE_SIZE]]);
    expect([read(c).rows.length, read(c).omitted]).toEqual([0, 1000]);
  });

  test("maxRows Infinity has no page size of its own: pages of 100", async () => {
    const h = harness({ total: 250 });
    const c = mount(h, complete({ maxRows: Number.POSITIVE_INFINITY }));
    await resolveAll(h);
    expect(sizes(h)).toEqual([
      [0, REF_PAGE_SIZE],
      [1, REF_PAGE_SIZE],
      [2, REF_PAGE_SIZE],
    ]);
    expect(read(c).rows).toHaveLength(250);
  });

  test("a page longer than the page size is cut to it", async () => {
    for (const maxRows of [40, 250]) {
      const h = harness({ total: 1000 });
      const c = mount(h, complete({ maxRows }));
      h.fake.calls[0]!.resolve({ rows: makeRows(0, 1000) });
      await tick();
      expect(read(c).rows).toHaveLength(maxRows);
    }
  });

  test("a short page is an error against the group's own size", async () => {
    const h = harness({ total: 1000 });
    const c = mount(h, complete());
    h.fake.calls[0]!.resolve({ rows: makeRows(0, 100) });
    await tick();
    const s = read(c);
    expect(s.status).toBe("error");
    expect(String(s.error)).toContain("requires 250");
  });

  test("a retry and a refetch keep the size", async () => {
    const h = harness({ total: 1000 });
    const first = mount(h, complete());
    h.fake.calls[0]!.reject();
    await tick();
    fullRetryOf(read(first))!();
    h.fake.calls[1]!.reject();
    await tick();
    const second = mount(h, complete()); // attaching asks for the failed page again
    h.fake.calls[2]!.resolve();
    await tick();
    expect(read(second).rows).toHaveLength(250);
    first.off();
    second.off();
    h.scheduler.flush(); // the group is reaped, so the next consumer fetches again
    mount(h, complete());
    expect(sizes(h)).toEqual([
      [0, 250],
      [0, 250],
      [0, 250],
      [0, 250],
    ]);
  });
});

describe("one request holds at most 500 rows", () => {
  test("completePageSize: maxRows up to the cap, else the cap; no usable maxRows is 100", () => {
    expect(MAX_REQUEST_PAGE_SIZE).toBe(500);
    expect([1, 40, 500, 501, 1200, 1_000_000].map(completePageSize)).toEqual([
      1, 40, 500, 500, 500, 500,
    ]);
    expect([0, Number.POSITIVE_INFINITY].map(completePageSize)).toEqual([
      REF_PAGE_SIZE,
      REF_PAGE_SIZE,
    ]);
  });

  for (const [maxRows, total, pages] of [
    [500, 2000, 1],
    [501, 2000, 2],
    [1200, 2000, 3],
    [1200, 700, 2],
    [1200, 300, 1],
  ] as const) {
    test(`maxRows ${maxRows}, total ${total}: ${pages} request(s) of 500`, async () => {
      const h = harness({ total });
      const c = mount(h, complete({ maxRows }));
      await resolveAll(h);
      expect(sizes(h)).toEqual(Array.from({ length: pages }, (_, page) => [page, 500]));
      const shown = Math.min(maxRows, total);
      expect([read(c).status, read(c).rows.length, read(c).omitted]).toEqual([
        "ready",
        shown,
        total - shown,
      ]);
      expect(read(c).rows).toEqual(makeRows(0, shown));
    });
  }

  test("a short later page is an error against the cap", async () => {
    const h = harness({ total: 2000 });
    const c = mount(h, complete({ maxRows: 1200 }));
    h.fake.calls[0]!.resolve();
    await tick();
    h.fake.calls[1]!.resolve({ rows: makeRows(500, 600) });
    await tick();
    expect(read(c).status).toBe("error");
    expect(String(read(c).error)).toContain("requires 500");
  });
});

describe("every other request still asks for pages of 100", () => {
  test("a paged request (dashboard, report), whatever its maxRows", async () => {
    const h = harness({ total: 1000 });
    const c = mount(h, request({ maxRows: 500 }));
    await resolveAll(h);
    (c.read() as RefDatasetState).ensureRange(200, 210);
    await tick();
    expect(sizes(h)).toEqual([
      [0, REF_PAGE_SIZE],
      [2, REF_PAGE_SIZE],
    ]);
  });

  test("a print group, also for a slides table", async () => {
    const h = harness({ total: 1000 });
    mount(h, complete({ purpose: "print" }));
    await resolveAll(h);
    expect(sizes(h)).toEqual([
      [0, REF_PAGE_SIZE],
      [1, REF_PAGE_SIZE],
      [2, REF_PAGE_SIZE],
    ]);
  });

  test("a cursor dataset, also for a slides table", async () => {
    const queries: CursorResolverQuery[] = [];
    const store = createDataStore({
      datasets: {
        audit: ok({ type: "ref", sourceKey: "audit", columns: ORDER_COLUMNS, paging: "cursor" }),
      },
      resolvers: {},
      cursorResolvers: {
        audit: async (query) => {
          queries.push(query);
          const page = queries.length - 1;
          return {
            rows: makeRows(page * query.pageSize, (page + 1) * query.pageSize),
            nextCursor: `c${page + 1}`,
          };
        },
      },
      onResolverError: () => {},
      report: () => {},
    });
    const c = store.createConsumer(complete({ datasetKey: "audit", cursor: true }));
    c.subscribe(() => {});
    await tick(40);
    expect(queries.map((q) => q.pageSize)).toEqual([REF_PAGE_SIZE, REF_PAGE_SIZE, REF_PAGE_SIZE]);
    expect((c.read() as PrintDatasetState).rows).toHaveLength(250);
  });
});

describe("only a slides table gets the larger page", () => {
  const preview = (extra: Parameters<typeof request>[0] = {}) =>
    request({ complete: true, maxRows: 250, ...extra });

  test("a complete request without the slides signal asks for pages of 100 up to maxRows", async () => {
    const h = harness({ total: 1000 });
    const c = mount(h, preview());
    await resolveAll(h);
    expect(sizes(h)).toEqual([
      [0, 100],
      [1, 100],
      [2, 100],
    ]);
    expect([read(c).rows.length, read(c).omitted, read(c).complete]).toEqual([250, 750, true]);
  });

  test("with the signal it asks for completePageSize(maxRows)", async () => {
    const h = harness({ total: 1000 });
    mount(h, preview({ slides: true }));
    await resolveAll(h);
    expect(sizes(h)).toEqual([[0, completePageSize(250)]]);
  });

  test("the same table with and without the signal is in two groups", async () => {
    const h = harness({ total: 1000 });
    expect(consumerKey(preview({ slides: true }))).not.toBe(consumerKey(preview()));
    const slide = mount(h, preview({ slides: true }));
    const report = mount(h, preview());
    await resolveAll(h);
    expect(sizes(h).map(([, size]) => size)).toEqual([250, 100, 100, 100]);
    expect([read(slide).rows.length, read(report).rows.length]).toEqual([250, 250]);
  });
});
