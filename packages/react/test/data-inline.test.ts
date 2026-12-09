import { describe, expect, test } from "bun:test";
import type { Row } from "@8sk-tty/distill-schema";
import type { InlineDatasetState, PrintDatasetState } from "../src/types.ts";
import { harness, inlineEntry, ok, request } from "./data-helpers.ts";

const ROWS: Row[] = [
  { id: "a", n: 3, day: "2024-03-01" },
  { id: "b", n: 1, day: "2024-01-01" },
  { id: "c", n: 2, day: "2024-02-01" },
];

function inline(rows: Row[] = ROWS) {
  return harness({ datasets: { t: inlineEntry(rows) } });
}

describe("inline datasets on screen", () => {
  test("rows come back sorted by the effective sort, with total, sort and setSort", () => {
    const h = inline();
    const setSort = () => {};
    const sort = [{ field: "n", dir: "asc" as const }];
    const state = h.store
      .createConsumer(request({ datasetKey: "t", sort, setSort }))
      .read() as InlineDatasetState;
    expect(state.kind).toBe("inline");
    expect(state.status).toBe("ready");
    expect(state.total).toBe(3);
    expect(state.rows.map((r) => r.id)).toEqual(["b", "c", "a"]);
    expect(state.sort).toEqual(sort);
    expect(state.columns).toBe(
      (h.options().datasets.t as { status: "ok"; dataset: { columns: unknown } }).dataset
        .columns as never,
    );
    expect(typeof state.setSort).toBe("function");
  });

  test("no sort: the document's own array is returned (no copy)", () => {
    const h = inline();
    const state = h.store.createConsumer(request({ datasetKey: "t" })).read() as InlineDatasetState;
    expect(state.rows).toBe(
      (h.options().datasets.t as { dataset: { rows: unknown } }).dataset.rows as never,
    );
  });

  test("zero rows: status empty", () => {
    const h = inline([]);
    const state = h.store.createConsumer(request({ datasetKey: "t" })).read() as InlineDatasetState;
    expect(state.status).toBe("empty");
    expect(state.rows).toEqual([]);
    expect(state.total).toBe(0);
  });

  test("setSort is stable and always calls the LATEST request.setSort", () => {
    const h = inline();
    const calls: string[] = [];
    let current = (_arg: unknown) => void calls.push("old");
    const c = h.store.createConsumer(request({ datasetKey: "t", setSort: (s) => current(s) }));
    const state = c.read() as InlineDatasetState;
    current = () => void calls.push("new");
    state.setSort([{ field: "n", dir: "desc" }]);
    expect(calls).toEqual(["new"]);
  });

  test("the state object is identity-stable while nothing changed", () => {
    const h = inline();
    const c = h.store.createConsumer(
      request({ datasetKey: "t", sort: [{ field: "n", dir: "asc" }] }),
    );
    expect(c.read()).toBe(c.read());
    const before = c.read();
    h.store.setOptions(
      h.options({
        resolvers: { other: async () => ({ rows: [], total: 0 }) },
        report: () => {},
        onResolverError: () => {},
      }),
    );
    expect(c.read()).toBe(before);
  });

  test("sorting is memoized by (dataset, sort): consumers with the same sort share the sorted array", () => {
    const h = inline();
    const a = h.store
      .createConsumer(
        request({ blockId: "a", datasetKey: "t", sort: [{ field: "n", dir: "asc" }] }),
      )
      .read() as InlineDatasetState;
    const b = h.store
      .createConsumer(
        request({ blockId: "b", datasetKey: "t", sort: [{ field: "n", dir: "asc" }] }),
      )
      .read() as InlineDatasetState;
    const c = h.store
      .createConsumer(
        request({ blockId: "c", datasetKey: "t", sort: [{ field: "n", dir: "desc" }] }),
      )
      .read() as InlineDatasetState;
    expect(a.rows).toBe(b.rows);
    expect(c.rows).not.toBe(a.rows);
    expect(c.rows.map((r) => r.id)).toEqual(["a", "c", "b"]);
  });

  test("a locale change re-sorts strings", () => {
    const h = harness({
      datasets: { t: inlineEntry([{ id: "z" }, { id: "ä" }, { id: "a" }]) },
      locale: "de",
    });
    const c = h.store.createConsumer(
      request({ datasetKey: "t", sort: [{ field: "id", dir: "asc" }] }),
    );
    expect((c.read() as InlineDatasetState).rows.map((r) => r.id)).toEqual(["a", "ä", "z"]);
    h.store.setLocale("sv");
    expect((c.read() as InlineDatasetState).rows.map((r) => r.id)).toEqual(["a", "z", "ä"]);
  });

  test("missing, invalid and url datasets give undefined", () => {
    const h = harness({
      datasets: {
        bad: { status: "invalid", reason: "dataset_invalid", message: "x" },
        url: ok({ type: "url" } as never),
      },
    });
    expect(h.store.createConsumer(request({ datasetKey: "nope" })).read()).toBeUndefined();
    expect(h.store.createConsumer(request({ datasetKey: "bad" })).read()).toBeUndefined();
    expect(h.store.createConsumer(request({ datasetKey: "url" })).read()).toBeUndefined();
  });
});

describe("inline datasets in print and snapshot", () => {
  for (const purpose of ["print", "snapshot"] as const) {
    test(`${purpose}: rows are cut to maxRows in the effective sort order; omitted counts the rest`, () => {
      const h = inline();
      const s = h.store
        .createConsumer(
          request({ datasetKey: "t", purpose, maxRows: 2, sort: [{ field: "n", dir: "asc" }] }),
        )
        .read() as PrintDatasetState;
      expect(s.kind).toBe("print");
      expect(s.rows.map((r) => r.id)).toEqual(["b", "c"]);
      expect(s.total).toBe(3);
      expect(s.omitted).toBe(1);
      expect(s.complete).toBe(true);
      expect(s.status).toBe("ready");
    });

    test(`${purpose}: maxRows Infinity returns every row without slicing; 0 returns none but keeps the total`, () => {
      const h = inline();
      const all = h.store
        .createConsumer(request({ datasetKey: "t", purpose, maxRows: Number.POSITIVE_INFINITY }))
        .read() as PrintDatasetState;
      expect(all.rows).toBe(
        (h.options().datasets.t as { dataset: { rows: unknown } }).dataset.rows as never,
      );
      expect(all.omitted).toBe(0);
      const none = h.store
        .createConsumer(request({ datasetKey: "t", purpose, maxRows: 0 }))
        .read() as PrintDatasetState;
      expect(none.rows).toEqual([]);
      expect(none.total).toBe(3);
      expect(none.omitted).toBe(3);
      expect(none.status).toBe("ready");
    });

    test(`${purpose}: no rows at all is "empty"`, () => {
      const h = inline([]);
      const s = h.store
        .createConsumer(request({ datasetKey: "t", purpose }))
        .read() as PrintDatasetState;
      expect(s.status).toBe("empty");
      expect(s.total).toBe(0);
    });
  }

  test("print and snapshot never call a resolver", () => {
    const h = inline();
    const c = h.store.createConsumer(request({ datasetKey: "t", purpose: "print" }));
    const off = c.subscribe(() => {});
    off();
    h.scheduler.flush();
    expect(h.fake.calls.length).toBe(0);
  });
});
