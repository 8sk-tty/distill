import { describe, expect, test } from "bun:test";
import type { Column, Row } from "@8sk-tty/distill-schema";
import { INLINE_VALIDATE_ROWS } from "../src/data/store.ts";
import type { RefDatasetState } from "../src/types.ts";
import { harness, inlineEntry, makeRows, ORDER_COLUMNS, request, tick } from "./data-helpers.ts";

const ref = (s: unknown) => s as RefDatasetState;
const mismatches = (h: ReturnType<typeof harness>) =>
  h.reports().filter((d) => d.code === "cell_type_mismatch");

describe("lazy cell validation: ref pages", () => {
  test("a page is validated when it loads; one cell_type_mismatch per (dataset, column), never during read()", async () => {
    const h = harness({ total: 1000 });
    const c = h.store.createConsumer(request({ blockId: "tbl" }));
    c.subscribe(() => {});
    const bad = makeRows(0, 100);
    bad[3] = { ...bad[3], n: "oops" };
    bad[7] = { ...bad[7], n: "again" };
    bad[9] = { ...bad[9], day: "not a date" };
    bad[11] = { ...bad[11], n: null }; // null is a valid missing value
    delete (bad[12] as Record<string, unknown>).n; // an absent key is missing too
    h.fake.calls[0]?.resolve({ rows: bad });
    await tick();
    ref(c.read()).getRow(3);
    ref(c.read()).getRow(7);
    const found = mismatches(h);
    expect(found.length).toBe(2);
    expect(found.map((d) => d.path)).toEqual([
      ["datasets", "orders", "columns", 1],
      ["datasets", "orders", "columns", 2],
    ]);
    expect(found[0]).toMatchObject({
      code: "cell_type_mismatch",
      severity: "warning",
      category: "semantic",
      blockId: "tbl",
    });
    expect(found[0]?.message).toContain("n");
    // a second page with the same problem does not report again
    ref(c.read()).ensureRange(100, 140);
    const p1 = makeRows(100, 200);
    p1[0] = { ...p1[0], n: "x" };
    h.fake.calls[1]?.resolve({ rows: p1 });
    await tick();
    expect(mismatches(h).length).toBe(2);
  });

  test("a clean page reports nothing", async () => {
    const h = harness();
    h.store.createConsumer(request()).subscribe(() => {});
    await h.fake.resolveAll();
    expect(mismatches(h).length).toBe(0);
  });

  test("print pages are validated too, deduplicated against screen", async () => {
    const h = harness({ total: 100 });
    const bad = makeRows(0, 100);
    bad[0] = { ...bad[0], n: "x" };
    h.store.createConsumer(request({ purpose: "print", maxRows: 100 })).subscribe(() => {});
    h.fake.calls[0]?.resolve({ rows: bad });
    await tick();
    expect(mismatches(h).length).toBe(1);
    h.store.createConsumer(request()).subscribe(() => {});
    h.fake.calls[1]?.resolve({ rows: bad });
    await tick();
    expect(mismatches(h).length).toBe(1);
  });
});

describe("lazy cell validation: inline datasets (only cells the store touches; never the whole dataset up front)", () => {
  const cols: Column[] = ORDER_COLUMNS;
  function rowsWithBadAt(count: number, at: number): Row[] {
    const rows = makeRows(0, count);
    rows[at] = { ...rows[at], n: "bad" };
    return rows;
  }

  test("the head of the dataset is validated when a block subscribes, not during read()", () => {
    const h = harness({ datasets: { t: inlineEntry(rowsWithBadAt(50, 10), cols) } });
    const c = h.store.createConsumer(request({ datasetKey: "t" }));
    c.read();
    expect(mismatches(h).length).toBe(0);
    c.subscribe(() => {});
    expect(mismatches(h).length).toBe(1);
    expect(mismatches(h)[0]?.path).toEqual(["datasets", "t", "columns", 1]);
    h.store.createConsumer(request({ datasetKey: "t", blockId: "other" })).subscribe(() => {});
    expect(mismatches(h).length).toBe(1); // deduplicated per (dataset, column)
  });

  test("rows beyond the head are NOT validated up front", () => {
    const n = INLINE_VALIDATE_ROWS + 500;
    const h = harness({ datasets: { t: inlineEntry(rowsWithBadAt(n, n - 1), cols) } });
    h.store.createConsumer(request({ datasetKey: "t" })).subscribe(() => {});
    h.scheduler.flush();
    expect(mismatches(h).length).toBe(0);
  });

  test("but cells the store touches are: the sort column (reported from a scheduled callback, not from read())", () => {
    const n = INLINE_VALIDATE_ROWS + 500;
    const h = harness({ datasets: { t: inlineEntry(rowsWithBadAt(n, n - 1), cols) } });
    const c = h.store.createConsumer(
      request({ datasetKey: "t", sort: [{ field: "n", dir: "asc" }] }),
    );
    c.read();
    expect(mismatches(h).length).toBe(0);
    h.scheduler.flush();
    expect(mismatches(h).length).toBe(1);
  });

  test("print / snapshot validate the slice they hand out", () => {
    const h = harness({ datasets: { t: inlineEntry(rowsWithBadAt(1000, 300), cols) } });
    const inside = h.store.createConsumer(
      request({ datasetKey: "t", purpose: "print", maxRows: 500 }),
    );
    inside.read();
    h.scheduler.flush();
    expect(mismatches(h).length).toBe(1);
    const h2 = harness({ datasets: { t: inlineEntry(rowsWithBadAt(1000, 700), cols) } });
    h2.store.createConsumer(request({ datasetKey: "t", purpose: "print", maxRows: 500 })).read();
    h2.scheduler.flush();
    expect(mismatches(h2).length).toBe(0);
  });
});
