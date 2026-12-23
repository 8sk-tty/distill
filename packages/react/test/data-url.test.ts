// `url` datasets (design v1/m5.md 3.6): one `urlHandler` call per dataset behind the allowlist, the
// rows then behave like inline rows. The library never calls `fetch`.
import { describe, expect, mock, test } from "bun:test";
import { parseDocument, type Column, type DatasetEntry } from "@8sk-tty/distill-schema";
import { fullRetryOf } from "../src/data/columns.ts";
import { resolveDatasetFilters } from "../src/data/filtered.ts";
import { createDataStore, type DatasetConsumer } from "../src/data/store.ts";
import { barFilters } from "../src/filters/options.ts";
import { datasetUnavailable } from "../src/renderer/dataset-unavailable.ts";
import { analyzeCapabilities, nodeFallback } from "../src/renderer/diagnostics.ts";
import { buildDataRequest } from "../src/renderer/request.ts";
import type {
  InlineDatasetState,
  PrintDatasetState,
  RefDatasetState,
  ResolvedFilter,
  Row,
  UrlRequest,
  UrlResult,
} from "../src/types.ts";
import { harness, ok, request, tick } from "./data-helpers.ts";

const COLUMNS: Column[] = [
  { key: "region", type: "string" },
  { key: "sales", type: "number" },
];
const ROWS: Row[] = [
  { region: "East", sales: 120 },
  { region: "West", sales: 95 },
  { region: "North", sales: 40 },
];
const URL_ = "https://example.com/api/sales.json";

const urlEntry = (url = URL_): DatasetEntry => ok({ type: "url", url, columns: COLUMNS });

interface Call {
  request: UrlRequest;
  resolve(result?: UrlResult): void;
  reject(error: unknown): void;
}

function setup(init: { url?: string; allowedUrls?: string[]; handler?: boolean } = {}) {
  const calls: Call[] = [];
  const urlHandler = mock(
    (r: UrlRequest) =>
      new Promise<UrlResult>((resolve, reject) => {
        calls.push({ request: r, resolve: (v = { rows: ROWS }) => resolve(v), reject });
      }),
  );
  const h = harness({ datasets: { sales: urlEntry(init.url) } });
  h.store = createDataStore(
    h.options({
      allowedUrls: init.allowedUrls ?? ["https://example.com/api/"],
      ...(init.handler === false ? {} : { urlHandler }),
    }),
    { scheduler: h.scheduler },
  );
  const consumer = (extra: Parameters<typeof request>[0] = {}) =>
    h.store.createConsumer(request({ datasetKey: "sales", ...extra }));
  return { h, calls, urlHandler, consumer };
}

const read = <T>(c: DatasetConsumer) => c.read() as unknown as T;
const chart = { maxRows: Number.POSITIVE_INFINITY, complete: true };

describe("url dataset: the call", () => {
  test("passes the parsed href, the format, the key, the purpose and a signal", () => {
    const { calls, consumer } = setup({ url: "https://EXAMPLE.com:443/api/x/../sales.json" });
    consumer().subscribe(() => {});
    expect(calls[0]?.request).toMatchObject({
      url: URL_,
      format: "json",
      datasetKey: "sales",
      purpose: "screen",
    });
    expect(calls[0]?.request.signal.aborted).toBe(false);
  });

  test("is one per dataset across blocks, StrictMode, print and export", async () => {
    const { h, calls, consumer } = setup();
    const a = consumer();
    a.subscribe(() => {})();
    a.subscribe(() => {});
    consumer({ blockId: "b2", ...chart }).subscribe(() => {});
    h.scheduler.flush();
    calls[0]?.resolve();
    await tick();
    const print = consumer({ purpose: "print" });
    print.subscribe(() => {});
    const exported = await h.store.collectRows("sales", { cap: 1 });
    expect(calls).toHaveLength(1);
    expect(read<PrintDatasetState>(print).rows).toHaveLength(3);
    // no cap, like inline rows
    expect(exported.rows).toHaveLength(3);
  });

  test('asks with purpose "print" when print comes first', () => {
    const { calls, consumer } = setup();
    consumer({ purpose: "print" }).subscribe(() => {});
    expect(calls.map((c) => c.request.purpose)).toEqual(["print"]);
  });

  test("does not call for a snapshot or from a read", () => {
    const { calls, consumer } = setup();
    const c = consumer({ purpose: "snapshot" });
    c.read();
    c.subscribe(() => {});
    expect(calls).toHaveLength(0);
  });

  test("is not made for a URL outside allowedUrls", () => {
    const { calls, consumer } = setup({ url: "https://evil.example/api/x" });
    consumer().subscribe(() => {});
    expect(calls).toHaveLength(0);
  });

  test("an export of a URL outside allowedUrls rejects without a call", async () => {
    const { h, calls } = setup({ url: "https://evil.example/api/x" });
    await expect(h.store.collectRows("sales", { cap: 1 })).rejects.toThrow();
    expect(calls).toHaveLength(0);
  });

  test("is aborted when the last block of the store is gone", () => {
    const { h, calls, consumer } = setup();
    consumer().subscribe(() => {})();
    h.scheduler.flush();
    expect(calls[0]?.request.signal.aborted).toBe(true);
  });

  test("an export while loading waits for the same call", async () => {
    const { h, calls, consumer } = setup();
    consumer().subscribe(() => {});
    const exported = h.store.collectRows("sales", { cap: 1 });
    calls[0]?.resolve();
    expect((await exported).rows).toHaveLength(3);
    expect(calls).toHaveLength(1);
  });
});

describe("url dataset: states", () => {
  test("a table loads as a ref-shaped state, then reads like inline", async () => {
    const { calls, consumer } = setup();
    const c = consumer();
    const listener = mock(() => {});
    c.subscribe(listener);
    expect(read<RefDatasetState>(c)).toMatchObject({ kind: "ref", status: "loading" });
    calls[0]?.resolve();
    await tick();
    expect(listener).toHaveBeenCalled();
    expect(read<InlineDatasetState>(c)).toMatchObject({
      kind: "inline",
      status: "ready",
      total: 3,
    });
  });

  test("a chart loads as a print-shaped state", () => {
    const { consumer } = setup();
    const c = consumer(chart);
    c.subscribe(() => {});
    expect(read<PrintDatasetState>(c)).toMatchObject({
      kind: "print",
      status: "loading",
      complete: true,
    });
  });

  test("a failure is reported, and retry calls the handler again", async () => {
    const { h, calls, consumer } = setup();
    const table = consumer();
    const drawn = consumer({ blockId: "b2", ...chart });
    table.subscribe(() => {});
    drawn.subscribe(() => {});
    const boom = new Error("boom");
    calls[0]?.reject(boom);
    await tick();
    expect(h.onResolverError.mock.calls).toEqual([["b1", "sales", boom]]);
    expect(read<RefDatasetState>(table)).toMatchObject({ status: "error", error: boom });
    expect(read<PrintDatasetState>(drawn).status).toBe("error");
    fullRetryOf(read<PrintDatasetState>(drawn))?.();
    expect(calls).toHaveLength(2);
    expect(read<RefDatasetState>(table).status).toBe("loading");
    calls[1]?.resolve();
    await tick();
    expect(read<InlineDatasetState>(table).rows).toHaveLength(3);
  });

  test("a result without rows is a failure", async () => {
    const { h, calls, consumer } = setup();
    const c = consumer();
    c.subscribe(() => {});
    calls[0]?.resolve({ rows: [1] as unknown as Row[] });
    await tick();
    expect(read<RefDatasetState>(c).status).toBe("error");
    expect(h.onResolverError).toHaveBeenCalledTimes(1);
  });

  test("filters and sorts the rows like inline, and checks the cells", async () => {
    const { h, calls, consumer } = setup();
    const only: ResolvedFilter = {
      id: "region",
      type: "multi_select",
      conditions: [{ field: "region", op: "in", value: ["East", "North"] }],
    };
    const c = consumer({ filters: [only], sort: [{ field: "sales", dir: "asc" }] });
    c.subscribe(() => {});
    calls[0]?.resolve({ rows: [...ROWS, { region: "East", sales: "?" }] });
    await tick();
    h.scheduler.flush();
    expect(read<InlineDatasetState>(c).rows.map((r) => r["sales"])).toEqual([40, 120, "?"]);
    expect(h.reports().map((d) => d.code)).toEqual(["cell_type_mismatch"]);
  });
});

describe("url dataset: the retry of a print-shaped state", () => {
  test("is on the screen state only, and is the function `fullRetryOf` gives", async () => {
    const { calls, consumer } = setup();
    const chart = { maxRows: Number.POSITIVE_INFINITY };
    const drawn = consumer(chart);
    const print = consumer({ ...chart, purpose: "print" });
    drawn.subscribe(() => {});
    print.subscribe(() => {});
    expect(read<PrintDatasetState>(drawn).retry).toBeUndefined();
    calls[0]?.reject(new Error("boom"));
    await tick();
    const state = read<PrintDatasetState>(drawn);
    expect(typeof state.retry).toBe("function");
    expect(fullRetryOf(state)).toBe(state.retry!);
    expect(read<PrintDatasetState>(print).retry).toBeUndefined();
    expect((drawn.read("snapshot") as PrintDatasetState).retry).toBeUndefined();
  });
});

function parsed(url = URL_) {
  return parseDocument({
    version: "1",
    datasets: { sales: { type: "url", url, columns: COLUMNS } },
    filters: [
      {
        id: "region",
        type: "select",
        label: "Region",
        options: ["East"],
        bindings: [{ dataset: "sales", field: "region" }],
      },
    ],
    root: {
      id: "root",
      type: "grid",
      children: [
        {
          id: "c",
          type: "chart",
          dataset: "sales",
          props: {
            chartType: "bar",
            x: "region",
            series: [{ field: "sales" }],
            crossFilter: { filter: "region" },
          },
        },
        { id: "t", type: "table", dataset: "sales" },
      ],
    },
  });
}

const nodes = (document: ReturnType<typeof parsed>) => {
  const root = document.root;
  if (root.status !== "ok") throw new Error("root");
  return (root.children ?? []).map((n) => {
    if (n.status !== "ok") throw new Error("node");
    return n;
  });
};

describe("url dataset: filters", () => {
  const state = { switch: {}, sort: {}, filters: { region: "East" }, hiddenSeries: {} };

  test("applies to url rows, without its own value for the clicked chart", () => {
    const document = parsed();
    const [chartNode, tableNode] = nodes(document);
    const filtersOf = (node: NonNullable<typeof chartNode>) =>
      buildDataRequest({
        document,
        node,
        state: state as never,
        purpose: "screen",
        setSort: () => {},
      })?.filters.map((f) => f.id);
    expect(filtersOf(tableNode!)).toEqual(["region"]);
    expect(filtersOf(chartNode!)).toEqual([]);
    expect(
      resolveDatasetFilters("sales", { document, state: state as never }).map((f) => f.id),
    ).toEqual(["region"]);
  });

  test("the bar shows a filter bound only to url datasets", () => {
    expect(barFilters(parsed()).map((f) => f.id)).toEqual(["region"]);
  });
});

describe("url dataset: diagnostics", () => {
  const messages = { error: "error!", missingResolver: "missing!" } as never;
  const unavailable = (url: string, access: { hasHandler: boolean; allowedUrls: string[] }) =>
    datasetUnavailable({
      document: parsed(url),
      block: { id: "t", type: "table", dataset: "sales" },
      access,
      messages,
    });

  test("a valid url dataset is neither unsupported nor a fallback", () => {
    const document = parsed();
    expect(analyzeCapabilities(document, "dashboard", new Set()).diagnostics).toEqual([]);
    for (const node of nodes(document))
      expect(nodeFallback(document, node, new Set())).toBeUndefined();
  });

  test("url_not_allowed: the default list refuses everything", () => {
    expect(unavailable(URL_, { hasHandler: true, allowedUrls: [] })).toMatchObject({
      kind: "data-error",
      message: "error!",
      diagnostic: {
        code: "url_not_allowed",
        severity: "warning",
        path: ["datasets", "sales", "url"],
        blockId: "t",
      },
    });
  });

  test("url_handler_missing", () => {
    expect(
      unavailable(URL_, { hasHandler: false, allowedUrls: ["https://example.com/"] }),
    ).toMatchObject({
      kind: "missing-resolver",
      message: "missing!",
      diagnostic: { code: "url_handler_missing", severity: "warning" },
    });
  });

  test("nothing when the URL is allowed and a handler is given", () => {
    expect(
      unavailable(URL_, { hasHandler: true, allowedUrls: ["https://example.com/"] }),
    ).toBeUndefined();
  });
});
