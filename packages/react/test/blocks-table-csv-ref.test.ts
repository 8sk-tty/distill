// CSV export of a ref dataset from the table block (ADR 0002 D-6), against the real data store.
import { describe, expect, mock, test } from "bun:test";
import { exportRefCsv, refExportOrder } from "../src/blocks/table/csv-ref.ts";
import { toCsv, type CsvFile } from "../src/blocks/table/csv.ts";
import { REF_PAGE_SIZE } from "../src/internal/constants.ts";
import type { CollectRows } from "../src/internal/contracts.ts";
import type { Column } from "../src/types.ts";
import { nameContains } from "./data-filter-helpers.ts";
import { harness, makeRows, tick, type Harness } from "./data-helpers.ts";

const columns: Column[] = [
  { key: "n", label: "N", type: "number" },
  { key: "id", label: "ID", type: "string" },
];
const block = { id: "tbl", title: "Orders", dataset: "orders" };
const sort = [{ field: "n", dir: "desc" as const }];
const filters = [nameContains("a")];

function start(collectRows: CollectRows, signal = new AbortController().signal) {
  const save = mock<(file: CsvFile) => void>(() => {});
  const outcome = exportRefCsv({ collectRows, block, columns, sort, filters, signal, save });
  return { save, outcome };
}

/** Answers `pages` requests in order, checking that only one is ever waiting. */
async function answer(h: Harness, pages: number) {
  for (let page = 0; page < pages; page++) {
    await tick();
    expect(h.fake.calls).toHaveLength(page + 1);
    h.fake.calls[page]!.resolve();
  }
}

describe("csv: the order of the file of a ref dataset (the same as the screen's)", () => {
  const tableBlock = (groupBy?: { field: string; dir?: "asc" | "desc" }) =>
    ({ props: { groupBy } }) as never;
  const byN = [{ field: "n", dir: "desc" as const }];

  test("a grouped table's file is ordered by the group first, then by the user's sort", () => {
    expect(refExportOrder(tableBlock({ field: "id" }), columns, byN)).toEqual([
      { field: "id", dir: "asc" },
      { field: "n", dir: "desc" },
    ]);
  });

  test("a sort on the group column decides its direction and is not repeated", () => {
    const order = refExportOrder(tableBlock({ field: "id" }), columns, [
      { field: "id", dir: "desc" },
      { field: "n", dir: "asc" },
    ]);
    expect(order).toEqual([
      { field: "id", dir: "desc" },
      { field: "n", dir: "asc" },
    ]);
  });

  test("without a group (or a group column the dataset lacks) it is the user's sort", () => {
    expect(refExportOrder(tableBlock(), columns, byN)).toEqual(byN);
    expect(refExportOrder(tableBlock({ field: "nope" }), columns, byN)).toEqual(byN);
  });
});

describe("csv: the file of a ref dataset", () => {
  test("every page, one at a time with purpose export, sort and filters, as one file", async () => {
    const h = harness({ total: 250 });
    const { save, outcome } = start(h.store.collectRows);
    await answer(h, 3);
    expect(await outcome).toBe("done");
    expect(h.fake.calls.map((c) => c.query)).toMatchObject(
      [0, 1, 2].map((page) => ({ page, purpose: "export", sort, filters })),
    );
    expect(save.mock.calls).toEqual([
      [{ filename: "Orders.csv", text: toCsv(columns, makeRows(0, 250)) }],
    ]);
  });

  test("stops at 10,000 rows and says so", async () => {
    const h = harness({ total: 12_000 });
    const { save, outcome } = start(h.store.collectRows);
    await answer(h, 10_000 / REF_PAGE_SIZE);
    expect(await outcome).toBe("truncated");
    expect(h.fake.calls).toHaveLength(10_000 / REF_PAGE_SIZE);
    expect(save.mock.calls[0]![0].text).toBe(toCsv(columns, makeRows(0, 10_000)));
  });

  test("a page that fails: no file, and the developer gets the cause", async () => {
    const h = harness({ total: 250 });
    const { save, outcome } = start(h.store.collectRows);
    await answer(h, 1);
    await tick();
    const cause = new Error("down");
    h.fake.calls[1]!.reject(cause);
    expect(await outcome).toBe("failed");
    expect(save).not.toHaveBeenCalled();
    expect(h.onResolverError.mock.calls).toEqual([["tbl", "orders", cause]]);
  });

  test("a short last page: no file, and the developer gets the cause", async () => {
    const h = harness({ total: 150 });
    const { save, outcome } = start(h.store.collectRows);
    await answer(h, 1);
    await tick();
    h.fake.calls[1]!.resolve({ rows: makeRows(100, 149) });
    expect(await outcome).toBe("failed");
    expect(save).not.toHaveBeenCalled();
    expect(h.onResolverError.mock.calls).toEqual([["tbl", "orders", expect.any(Error)]]);
    expect(String(h.onResolverError.mock.calls[0]![2])).toContain("returned 49 rows for page 1");
  });

  test("no resolver: no file, reported as a missing resolver like on screen", async () => {
    const h = harness({ resolvers: {} });
    const { save, outcome } = start(h.store.collectRows);
    expect(await outcome).toBe("failed");
    expect(save).not.toHaveBeenCalled();
    expect(h.reports()).toMatchObject([{ code: "resolver_missing", blockId: "tbl" }]);
    expect(h.onResolverError).not.toHaveBeenCalled();
  });

  test("a save that throws after the rows arrived: failed, and onError gets the cause", async () => {
    const cause = new Error("createObjectURL is blocked");
    const collectRows: CollectRows = async () => ({
      rows: makeRows(0, 3),
      total: 3,
      truncated: false,
    });
    const save = mock<(file: CsvFile) => void>(() => {
      throw cause;
    });
    const onError = mock<(error: unknown) => void>(() => {});
    const outcome = await exportRefCsv({
      collectRows,
      block,
      columns,
      sort,
      filters,
      signal: new AbortController().signal,
      save,
      onError,
    });
    expect(outcome).toBe("failed");
    expect(onError.mock.calls).toEqual([[cause]]);
  });

  test("an onError that throws does not turn the failure into a rejection", async () => {
    const outcome = await exportRefCsv({
      collectRows: async () => ({ rows: makeRows(0, 3), total: 3, truncated: false }),
      block,
      columns,
      sort,
      filters,
      signal: new AbortController().signal,
      save: () => {
        throw new Error("createObjectURL is blocked");
      },
      onError: () => {
        throw new Error("the host's onError broke");
      },
    });
    expect(outcome).toBe("failed");
  });

  /** exportRefCsv with its own onError, to see which failures it passes on. */
  function failing(collectRows: CollectRows, signal = new AbortController().signal) {
    const onError = mock<(error: unknown) => void>(() => {});
    const outcome = exportRefCsv({
      collectRows,
      block,
      columns,
      sort,
      filters,
      signal,
      save: () => {},
      onError,
    });
    return { onError, outcome };
  }

  test("a failure collectRows reported is not reported twice", async () => {
    const { onError, outcome } = failing(async (_id, options) => {
      options.onReported?.();
      throw new Error("down");
    });
    expect(await outcome).toBe("failed");
    expect(onError).not.toHaveBeenCalled();
  });

  test("a failure collectRows did not report goes to onError, once", async () => {
    const cause = new Error("useCollectRows needs a DataProvider");
    const { onError, outcome } = failing(() => Promise.reject(cause));
    expect(await outcome).toBe("failed");
    expect(onError.mock.calls).toEqual([[cause]]);
  });

  test("an unknown dataset reaches onError (collectRows throws before it reports anything)", async () => {
    const h = harness({ total: 250 });
    const { onError, outcome } = failing((_id, options) => h.store.collectRows("nope", options));
    expect(await outcome).toBe("failed");
    expect(onError).toHaveBeenCalledTimes(1);
    expect(String(onError.mock.calls[0]![0])).toContain("nope");
    expect(h.onResolverError).not.toHaveBeenCalled();
  });

  test("a resolver failure reaches onResolverError only, whatever it threw", async () => {
    const h = harness({ total: 250 });
    const { onError, outcome } = failing(h.store.collectRows);
    await tick();
    h.fake.calls[0]!.reject("down"); // a string cannot be marked, so it must not need to be
    expect(await outcome).toBe("failed");
    expect(h.onResolverError.mock.calls).toEqual([["tbl", "orders", "down"]]);
    expect(onError).not.toHaveBeenCalled();
  });

  test("a missing resolver is the diagnostic only", async () => {
    const h = harness({ resolvers: {} });
    const { onError, outcome } = failing(h.store.collectRows);
    expect(await outcome).toBe("failed");
    expect(h.reports()).toMatchObject([{ code: "resolver_missing", blockId: "tbl" }]);
    expect(onError).not.toHaveBeenCalled();
  });

  test("an abort is silent even when collectRows reported nothing", async () => {
    const controller = new AbortController();
    const { onError, outcome } = failing(async () => {
      controller.abort();
      throw controller.signal.reason;
    }, controller.signal);
    expect(await outcome).toBe("aborted");
    expect(onError).not.toHaveBeenCalled();
  });

  test("an onError that throws on an unreported failure does not reject", async () => {
    const outcome = await exportRefCsv({
      collectRows: () => Promise.reject(new Error("no provider")),
      block,
      columns,
      sort,
      filters,
      signal: new AbortController().signal,
      save: () => {},
      onError: () => {
        throw new Error("the host's onError broke");
      },
    });
    expect(outcome).toBe("failed");
  });

  test("aborted while a page is on its way: no file", async () => {
    const h = harness({ total: 250 });
    const controller = new AbortController();
    const { save, outcome } = start(h.store.collectRows, controller.signal);
    await answer(h, 1);
    await tick();
    controller.abort();
    expect(await outcome).toBe("aborted");
    expect(h.fake.calls[1]!.aborted).toBe(true);
    expect(save).not.toHaveBeenCalled();
    // An abort is not a failure.
    expect(h.onResolverError).not.toHaveBeenCalled();
  });

  test("aborted after the last page has arrived: no file either", async () => {
    const controller = new AbortController();
    const { save, outcome } = start(async () => {
      controller.abort();
      return { rows: makeRows(0, 1), total: 1, truncated: false };
    }, controller.signal);
    expect(await outcome).toBe("aborted");
    expect(save).not.toHaveBeenCalled();
  });
});
