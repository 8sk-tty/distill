// M3 T4: the store applies `DataRequest.sortPrefix` (the group key) ahead of the user's sort.
// `data.sort` stays the user part only; a field the prefix already has is dropped from the join.
import { describe, expect, test } from "bun:test";
import type { Row } from "@8sk-tty/distill-schema";
import type { InlineDatasetState } from "../src/types.ts";
import { joinEffectiveSort } from "../src/data/sort.ts";
import { harness, inlineEntry, request, tick } from "./data-helpers.ts";

const ROWS: Row[] = [
  { id: "a", n: 3, day: "2024-03-01" },
  { id: "b", n: 1, day: "2024-01-01" },
  { id: "c", n: 2, day: "2024-03-01" },
  { id: "d", n: 5, day: "2024-01-01" },
];
const ids = (s: InlineDatasetState) => s.rows.map((r) => r.id);
const inline = () => harness({ datasets: { t: inlineEntry(ROWS) } });

describe("joinEffectiveSort", () => {
  test("prefix first, the user's duplicate field dropped", () => {
    expect(
      joinEffectiveSort(
        [{ field: "day", dir: "asc" }],
        [
          { field: "day", dir: "desc" },
          { field: "n", dir: "desc" },
        ],
      ),
    ).toEqual([
      { field: "day", dir: "asc" },
      { field: "n", dir: "desc" },
    ]);
  });
  test("no prefix: the user part as a copy", () => {
    const user = [{ field: "n", dir: "asc" as const }];
    const out = joinEffectiveSort(undefined, user);
    expect(out).toEqual(user);
    expect(out).not.toBe(user);
  });
});

describe("store: sortPrefix on an inline dataset", () => {
  test("rows are sorted by the prefix first, then the user sort; data.sort is the user part", () => {
    const h = inline();
    const user = [{ field: "n", dir: "desc" as const }];
    const state = h.store
      .createConsumer(
        request({ datasetKey: "t", sort: user, sortPrefix: [{ field: "day", dir: "asc" }] }),
      )
      .read() as InlineDatasetState;
    // 2024-01-01: d(5) b(1); 2024-03-01: a(3) c(2)
    expect(ids(state)).toEqual(["d", "b", "a", "c"]);
    expect(state.sort).toEqual(user);
  });

  test("prefix alone (no user sort) groups in the prefix direction", () => {
    const h = inline();
    const state = h.store
      .createConsumer(request({ datasetKey: "t", sortPrefix: [{ field: "day", dir: "desc" }] }))
      .read() as InlineDatasetState;
    expect(ids(state)).toEqual(["a", "c", "b", "d"]);
    expect(state.sort).toEqual([]);
  });

  test("a user sort on the prefix field is dropped from the join (the prefix direction wins)", () => {
    const h = inline();
    const state = h.store
      .createConsumer(
        request({
          datasetKey: "t",
          sort: [{ field: "day", dir: "desc" }],
          sortPrefix: [{ field: "day", dir: "asc" }],
        }),
      )
      .read() as InlineDatasetState;
    // stable within a day: b before d, a before c (the dropped user sort does not reorder them)
    expect(ids(state)).toEqual(["b", "d", "a", "c"]);
    expect(state.sort).toEqual([{ field: "day", dir: "desc" }]);
  });

  test("an empty prefix is the same as none (same sorted array shared)", () => {
    const h = inline();
    const user = [{ field: "n", dir: "asc" as const }];
    const a = h.store
      .createConsumer(request({ datasetKey: "t", sort: user }))
      .read() as InlineDatasetState;
    const b = h.store
      .createConsumer(request({ datasetKey: "t", sort: user, sortPrefix: [] }))
      .read() as InlineDatasetState;
    expect(b.rows).toBe(a.rows);
  });

  test("the print and snapshot purposes use the same order", () => {
    const h = inline();
    const prefix = [{ field: "day", dir: "desc" as const }];
    for (const purpose of ["print", "snapshot"] as const) {
      const state = h.store
        .createConsumer(request({ datasetKey: "t", purpose, sortPrefix: prefix }))
        .read(purpose) as unknown as { rows: Row[] };
      expect(state.rows.map((r) => r.id)).toEqual(["a", "c", "b", "d"]);
    }
  });
});

describe("store: sortPrefix on a ref dataset", () => {
  test("the resolver gets the prefix ahead of the user sort, without the duplicate field", async () => {
    const h = harness({ total: 10 });
    const c = h.store.createConsumer(
      request({
        sort: [
          { field: "n", dir: "desc" },
          { field: "id", dir: "asc" },
        ],
        sortPrefix: [{ field: "n", dir: "asc" }],
      }),
    );
    c.subscribe(() => {});
    await tick();
    expect(h.fake.calls[0]?.query.sort).toEqual([
      { field: "n", dir: "asc" },
      { field: "id", dir: "asc" },
    ]);
    expect((c.read() as { sort: unknown }).sort).toEqual([
      { field: "n", dir: "desc" },
      { field: "id", dir: "asc" },
    ]);
  });

  test("two blocks with different prefixes do not share pages", async () => {
    const h = harness({ total: 10 });
    for (const dir of ["asc", "desc"] as const) {
      h.store
        .createConsumer(request({ blockId: dir, sortPrefix: [{ field: "id", dir }] }))
        .subscribe(() => {});
    }
    await tick();
    expect(h.fake.calls.map((c) => c.query.sort)).toEqual([
      [{ field: "id", dir: "asc" }],
      [{ field: "id", dir: "desc" }],
    ]);
  });
});
