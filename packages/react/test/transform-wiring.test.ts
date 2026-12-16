// M3 D1: the data layer applies a block's `transform` to an inline dataset (m3.md 3.14, A-3, A-14):
// filters first (M2), then transform (filter -> sort -> limit -> pick), then the table's own sort.
// Screen, print and snapshot read the same rows and columns. Ref datasets ignore it.
import { describe, expect, test } from "bun:test";
import type { Transform } from "@8sk-tty/distill-schema";
import { allColumnsOf } from "../src/data/columns.ts";
import { consumerKey } from "../src/data/keys.ts";
import type { ResolvedFilter } from "../src/types.ts";
import type { InlineDatasetState, PrintDatasetState, RefDatasetState } from "../src/types.ts";
import { harness, inlineEntry, refEntry, request, tick } from "./data-helpers.ts";
import type { Column, Row } from "@8sk-tty/distill-schema";

const COLUMNS: Column[] = [
  { key: "site", type: "string" },
  { key: "sales", type: "number" },
  { key: "status", type: "string" },
];
const ROWS: Row[] = [
  { site: "a", sales: 10, status: "late" },
  { site: "b", sales: 50, status: "ok" },
  { site: "c", sales: 30, status: "late" },
  { site: "d", sales: 40, status: "late" },
  { site: "e", sales: 20, status: "ok" },
  { site: "f", sales: 60, status: "late" },
];
const sites = (s: InlineDatasetState | PrintDatasetState) => s.rows.map((r) => r.site);
const keys = (s: InlineDatasetState | PrintDatasetState) => s.columns.map((c) => c.key);
const harnessFor = () => harness({ datasets: { t: inlineEntry(ROWS, COLUMNS) } });
const read = (
  transform: Transform | undefined,
  extra: Parameters<typeof request>[0] = {},
  purpose: "screen" | "print" | "snapshot" = "screen",
) => {
  const h = harnessFor();
  const consumer = h.store.createConsumer(
    request({
      datasetKey: "t",
      purpose,
      ...(transform ? { transform } : {}),
      ...extra,
    }),
  );
  return { h, state: consumer.read(purpose === "snapshot" ? "snapshot" : purpose, 500) };
};

describe("store: transform on an inline dataset", () => {
  test("filter, sort, limit and pick run in that order", () => {
    const { state } = read({
      filter: [{ field: "status", op: "eq", value: "late" }],
      sort: [{ field: "sales", dir: "desc" }],
      limit: 2,
      pick: ["site", "sales"],
    });
    const s = state as InlineDatasetState;
    // late: f(60) d(40) c(30) a(10): top 2 by sales
    expect(sites(s)).toEqual(["f", "d"]);
    expect(keys(s)).toEqual(["site", "sales"]);
    expect(s.total).toBe(2);
    expect(s.status).toBe("ready");
  });

  test("pick orders the columns as written; the rows keep every cell", () => {
    const { state } = read({ pick: ["status", "site"] });
    const s = state as InlineDatasetState;
    expect(keys(s)).toEqual(["status", "site"]);
    expect(s.rows[0]).toEqual({ site: "a", sales: 10, status: "late" });
  });

  test("an empty pick is no pick", () => {
    const { state } = read({ pick: [] });
    expect(keys(state as InlineDatasetState)).toEqual(["site", "sales", "status"]);
  });

  test("allColumnsOf gives every dataset column, whatever pick shows", () => {
    const { state } = read({ pick: ["site"] });
    expect(keys(state as InlineDatasetState)).toEqual(["site"]);
    expect(allColumnsOf(state).map((c) => c.key)).toEqual(["site", "sales", "status"]);
    const { state: plain } = read(undefined);
    expect(allColumnsOf(plain).map((c) => c.key)).toEqual(["site", "sales", "status"]);
    expect(allColumnsOf(undefined)).toEqual([]);
  });

  test("M2 filters run first: limit is the top N AFTER the filters (A-14)", () => {
    const filters: ResolvedFilter[] = [
      {
        id: "f",
        type: "select",
        conditions: [{ field: "status", op: "eq", value: "ok" }],
      },
    ];
    const { state } = read({ sort: [{ field: "sales", dir: "desc" }], limit: 1 }, { filters });
    // without the filter f(60) would win; the filter keeps b(50), e(20)
    expect(sites(state as InlineDatasetState)).toEqual(["b"]);
  });

  test("the table's own sort orders what the transform kept; transform.sort decides which rows stay", () => {
    const { state } = read(
      { sort: [{ field: "sales", dir: "desc" }], limit: 3 },
      { sort: [{ field: "sales", dir: "asc" }] },
    );
    // kept: f(60) b(50) d(40); then sorted by the user, ascending
    expect(sites(state as InlineDatasetState)).toEqual(["d", "b", "f"]);
  });

  test("without a user sort the rows stay in the transform's order, also when the sort field is hidden by pick", () => {
    const { state } = read({
      sort: [{ field: "sales", dir: "desc" }],
      limit: 3,
      pick: ["site"],
    });
    expect(sites(state as InlineDatasetState)).toEqual(["f", "b", "d"]);
  });

  test("no transform: rows and columns as before", () => {
    const { state } = read(undefined);
    expect(sites(state as InlineDatasetState)).toEqual(["a", "b", "c", "d", "e", "f"]);
    expect(keys(state as InlineDatasetState)).toEqual(["site", "sales", "status"]);
  });

  test("print and snapshot read the same rows and columns as the screen", () => {
    const transform: Transform = {
      filter: [{ field: "status", op: "eq", value: "late" }],
      sort: [{ field: "sales", dir: "desc" }],
      limit: 3,
      pick: ["site", "sales"],
    };
    const screen = read(transform).state as InlineDatasetState;
    const print = read(transform, {}, "print").state as PrintDatasetState;
    const snapshot = read(transform, {}, "snapshot").state as PrintDatasetState;
    for (const s of [print, snapshot]) {
      expect(s.kind).toBe("print");
      expect(sites(s)).toEqual(sites(screen));
      expect(keys(s)).toEqual(keys(screen));
      expect(s.total).toBe(3);
      expect(s.omitted).toBe(0);
    }
    expect(allColumnsOf(print).map((c) => c.key)).toEqual(["site", "sales", "status"]);
  });

  test("print maxRows cuts after the transform", () => {
    const h = harnessFor();
    const c = h.store.createConsumer(
      request({
        datasetKey: "t",
        purpose: "print",
        maxRows: 2,
        transform: { sort: [{ field: "sales", dir: "desc" }], limit: 4 },
      }),
    );
    const s = c.read("print", 2) as PrintDatasetState;
    expect(sites(s)).toEqual(["f", "b"]);
    expect(s.total).toBe(4);
    expect(s.omitted).toBe(2);
  });

  test("two blocks on one dataset with different transforms do not share a result", () => {
    const h = harnessFor();
    const one = h.store.createConsumer(
      request({
        blockId: "one",
        datasetKey: "t",
        transform: { limit: 2 },
      }),
    );
    const two = h.store.createConsumer(
      request({
        blockId: "two",
        datasetKey: "t",
        transform: { limit: 4 },
      }),
    );
    const none = h.store.createConsumer(request({ blockId: "three", datasetKey: "t" }));
    expect(one.read("screen", 500)).toMatchObject({ total: 2 });
    expect(two.read("screen", 500)).toMatchObject({ total: 4 });
    expect(none.read("screen", 500)).toMatchObject({ total: 6 });
  });

  test("the same transform by value keeps the result (an equal object is not a new transform)", () => {
    const h = harnessFor();
    const a = h.store.createConsumer(
      request({ datasetKey: "t", transform: { limit: 2, sort: [{ field: "sales", dir: "asc" }] } }),
    );
    const first = a.read("screen", 500);
    expect(a.read("screen", 500)).toBe(first);
  });

  test("the transform's string sort uses the locale collator, then limit", () => {
    const h = harness({
      datasets: {
        t: inlineEntry(
          [{ site: "ä" }, { site: "z" }, { site: "a" }],
          [{ key: "site", type: "string" }],
        ),
      },
    });
    const c = h.store.createConsumer(
      request({ datasetKey: "t", transform: { sort: [{ field: "site", dir: "asc" }], limit: 2 } }),
    );
    expect(sites(c.read("screen", 500) as InlineDatasetState)).toEqual(["a", "ä"]);
  });

  test("a ref dataset ignores a transform on the request", async () => {
    const h = harness({ datasets: { orders: refEntry() } });
    const c = h.store.createConsumer(request({ transform: { limit: 1, pick: ["id"] } }));
    const unsubscribe = c.subscribe(() => {});
    h.scheduler.flush();
    await tick();
    await h.fake.resolveAll();
    h.scheduler.flush();
    const state = c.read("screen", 500) as RefDatasetState;
    expect(state.kind).toBe("ref");
    expect(state.columns.map((col) => col.key)).toEqual(["id", "n", "day"]);
    expect(state.total).toBe(1000);
    unsubscribe();
  });
});

describe("consumerKey follows the transform by value", () => {
  const base = request({ datasetKey: "t" });
  test("a different transform is a different consumer", () => {
    const a = consumerKey(request({ datasetKey: "t", transform: { limit: 2 } }));
    expect(a).not.toBe(consumerKey(base));
    expect(a).not.toBe(consumerKey(request({ datasetKey: "t", transform: { limit: 3 } })));
    expect(a).not.toBe(consumerKey(request({ datasetKey: "t", transform: { pick: ["site"] } })));
  });
  test("an equal transform (new object) is the same consumer", () => {
    const k = (t: Transform) => consumerKey(request({ datasetKey: "t", transform: t }));
    expect(k({ limit: 2, sort: [{ field: "a", dir: "asc" }] })).toBe(
      k({ limit: 2, sort: [{ field: "a", dir: "asc" }] }),
    );
  });
  test("no transform and an absent one agree", () => {
    expect(consumerKey(request({ datasetKey: "t" }))).toBe(consumerKey(base));
  });
});
