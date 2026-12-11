// CSV export of a ref dataset from the table block (ADR 0002 D-6), against the real data store.
import { describe, expect, mock, test } from "bun:test";
import { exportRefCsv } from "../src/blocks/table/csv-ref.ts";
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

  test("a page that fails: no file", async () => {
    const h = harness({ total: 250 });
    const { save, outcome } = start(h.store.collectRows);
    await answer(h, 1);
    await tick();
    h.fake.calls[1]!.reject(new Error("down"));
    expect(await outcome).toBe("failed");
    expect(save).not.toHaveBeenCalled();
  });

  test("a short last page: no file", async () => {
    const h = harness({ total: 150 });
    const { save, outcome } = start(h.store.collectRows);
    await answer(h, 1);
    await tick();
    h.fake.calls[1]!.resolve({ rows: makeRows(100, 149) });
    expect(await outcome).toBe("failed");
    expect(save).not.toHaveBeenCalled();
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
