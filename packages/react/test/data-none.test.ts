// rc.2 design 3.1: a `ref` dataset with `paging: "none"` gets all its rows from
// `rowsResolvers[sourceKey]` and is then read, cut, retried and exported as a `url` dataset is.
import { describe, expect, mock, test } from "bun:test";
import { DEFAULT_LIMITS, type DatasetEntry } from "@8sk-tty/distill-schema";
import type { DatasetConsumer } from "../src/data/store.ts";
import { createDataStore } from "../src/data/store.ts";
import type {
  PrintDatasetState,
  RefDatasetState,
  RowsResolverQuery,
  RowsResolverResult,
} from "../src/types.ts";
import { harness, ok, request, tick } from "./data-helpers.ts";

const COLUMNS = [
  { key: "region", label: "Region", type: "string" as const },
  { key: "sales", label: "Sales", type: "number" as const },
];
const ROWS = [
  { region: "South", sales: 20 },
  { region: "North", sales: 40 },
];

const noneEntry = (sourceKey = "sales"): DatasetEntry =>
  ok({ type: "ref", sourceKey, paging: "none", columns: COLUMNS });

interface Call {
  query: RowsResolverQuery;
  resolve(result?: RowsResolverResult): void;
  reject(error: unknown): void;
}

function setup(
  init: {
    datasets?: Record<string, DatasetEntry>;
    missing?: boolean;
    options?: Record<string, unknown>;
  } = {},
) {
  const calls: Call[] = [];
  const fn = mock(
    (query: RowsResolverQuery) =>
      new Promise<RowsResolverResult>((resolve, reject) => {
        calls.push({ query, resolve: (v = { rows: ROWS }) => resolve(v), reject });
      }),
  );
  const paged = mock(async () => ({ rows: [], total: 0 }));
  const cursor = mock(async () => ({ rows: [], nextCursor: null }));
  const urlHandler = mock(async () => ({ rows: [] }));
  const h = harness({ datasets: init.datasets ?? { sales: noneEntry() } });
  const options = h.options({
    resolvers: { sales: paged },
    cursorResolvers: { sales: cursor },
    urlHandler,
    ...(init.missing ? {} : { rowsResolvers: { sales: fn } }),
    ...init.options,
  });
  h.store = createDataStore(options, { scheduler: h.scheduler });
  const consumer = (extra: Parameters<typeof request>[0] = {}) =>
    h.store.createConsumer(request({ datasetKey: "sales", ...extra }));
  return { h, calls, fn, paged, urlHandler, consumer, options };
}

const read = <T>(c: DatasetConsumer) => c.read() as unknown as T;
const chart = { maxRows: Number.POSITIVE_INFINITY, complete: true };

describe('paging: "none": the call', () => {
  test("passes the sourceKey, the purpose and a signal, and nothing else", () => {
    const { calls, consumer } = setup();
    consumer({ sort: [{ field: "sales", dir: "asc" }] }).subscribe(() => {});
    expect(Object.keys(calls[0]!.query).sort()).toEqual(["purpose", "signal", "sourceKey"]);
    expect(calls[0]?.query).toMatchObject({ sourceKey: "sales", purpose: "screen" });
    expect(calls[0]?.query.signal.aborted).toBe(false);
  });

  test('a print tree asks with purpose "print" and waits for every row', async () => {
    const { calls, h } = setup();
    const print = h.store.createConsumer(request({ datasetKey: "sales", purpose: "print" }), {
      print: true,
    });
    print.subscribe(() => {});
    expect(calls[0]?.query.purpose).toBe("print");
    expect(read<PrintDatasetState>(print)).toMatchObject({ kind: "print", status: "loading" });
    calls[0]?.resolve();
    await tick();
    expect(read<PrintDatasetState>(print)).toMatchObject({ status: "ready", rows: ROWS });
  });

  test("is one per dataset across blocks, print and export; other resolvers are never called", async () => {
    const { h, calls, consumer, paged, urlHandler } = setup();
    const a = consumer();
    a.subscribe(() => {})();
    a.subscribe(() => {});
    consumer({ blockId: "b2", ...chart }).subscribe(() => {});
    h.scheduler.flush();
    calls[0]?.resolve();
    await tick();
    consumer({ purpose: "print" }).subscribe(() => {});
    const exported = await h.store.collectRows("sales", { cap: 1 });
    expect(exported).toEqual({ rows: ROWS, total: 2, truncated: false });
    expect(calls).toHaveLength(1);
    expect(paged).not.toHaveBeenCalled();
    expect(urlHandler).not.toHaveBeenCalled();
  });

  test("two datasets with one sourceKey are two calls", () => {
    const { calls, h, consumer } = setup({ datasets: { sales: noneEntry(), copy: noneEntry() } });
    consumer().subscribe(() => {});
    h.store.createConsumer(request({ datasetKey: "copy" })).subscribe(() => {});
    expect(calls).toHaveLength(2);
  });

  test("the export sorts and filters the loaded rows", async () => {
    const { h, calls, consumer } = setup();
    consumer().subscribe(() => {});
    calls[0]?.resolve();
    await tick();
    const exported = await h.store.collectRows("sales", {
      cap: 10,
      sort: [{ field: "sales", dir: "desc" }],
      filters: [
        {
          id: "region",
          type: "select",
          conditions: [{ field: "region", op: "in", value: ["North"] }],
        },
      ],
    });
    expect(exported.rows).toEqual([ROWS[1]!]);
    expect(calls).toHaveLength(1);
  });

  test("rows over limits are cut for every reader", async () => {
    const { h, calls, consumer } = setup({
      options: { limits: { ...DEFAULT_LIMITS, maxRowsPerDataset: 1 } },
    });
    const c = consumer(chart);
    c.subscribe(() => {});
    calls[0]?.resolve();
    await tick();
    expect(read<PrintDatasetState>(c).rows).toEqual([ROWS[0]!]);
    expect((await h.store.collectRows("sales", { cap: 10 })).rows).toEqual([ROWS[0]!]);
    expect(h.reports().map((d) => d.code)).toContain("dataset_rows_truncated");
  });
});

describe('paging: "none": failure', () => {
  test("goes to onResolverError with the sourceKey; a retry calls again", async () => {
    const { h, calls, consumer } = setup({ datasets: { sales: noneEntry() } });
    const table = consumer();
    table.subscribe(() => {});
    calls[0]?.reject(new Error("boom"));
    await tick();
    expect(h.onResolverError.mock.calls).toEqual([["b1", "sales", expect.any(Error)]]);
    const state = read<RefDatasetState>(table);
    expect(state).toMatchObject({ kind: "ref", status: "error" });
    state.retry();
    expect(calls).toHaveLength(2);
    calls[1]?.resolve();
    await tick();
    expect(read<PrintDatasetState>(table)).toMatchObject({ status: "ready" });
  });

  test("a result that is not { rows } of plain objects is a failure", async () => {
    const { h, calls, consumer } = setup();
    consumer().subscribe(() => {});
    calls[0]?.resolve({ rows: [1] } as unknown as RowsResolverResult);
    await tick();
    expect(h.onResolverError.mock.calls).toHaveLength(1);
  });

  test("no function is resolver_missing, with no fallback, and starts once one is given", async () => {
    const { h, calls, consumer, paged, urlHandler, options, fn } = setup({ missing: true });
    const table = consumer();
    table.subscribe(() => {});
    h.scheduler.flush();
    expect(h.reports().map((d) => d.code)).toContain("resolver_missing");
    expect(read<RefDatasetState>(table).status).toBe("error");
    await expect(h.store.collectRows("sales", { cap: 1 })).rejects.toThrow("sales");
    expect(paged).not.toHaveBeenCalled();
    expect(urlHandler).not.toHaveBeenCalled();
    h.store.setOptions({ ...options, rowsResolvers: { sales: fn } });
    expect(calls).toHaveLength(1);
  });
});
