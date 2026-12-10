// Test helpers for the data layer (T1.4). No DOM, no React: the store is React-free (assumption A2).
import { mock } from "bun:test";
import type { Column, DatasetEntry, Dataset } from "@8sk-tty/distill-schema";
import type { DataRequest, DataStoreOptions } from "../src/internal/contracts.ts";
import type {
  RendererDiagnostic,
  Resolver,
  ResolverQuery,
  ResolverResult,
  Row,
  SortSpec,
} from "../src/types.ts";
import { createDataStore, type DataStore, type StoreScheduler } from "../src/data/store.ts";

export const ORDER_COLUMNS: Column[] = [
  { key: "id", type: "string" },
  { key: "n", type: "number" },
  { key: "day", type: "date" },
];

export function ok(dataset: Dataset): DatasetEntry {
  return { status: "ok", dataset };
}

export function refEntry(sourceKey = "orders", columns: Column[] = ORDER_COLUMNS): DatasetEntry {
  return ok({ type: "ref", sourceKey, columns });
}

export function inlineEntry(rows: Row[], columns: Column[] = ORDER_COLUMNS): DatasetEntry {
  return ok({ type: "inline", columns, rows });
}

/** Rows `from` .. `to - 1` as the fake resolver serves them. */
export function makeRows(from: number, to: number): Row[] {
  const rows: Row[] = [];
  for (let i = from; i < to; i++) rows.push({ id: `r${i}`, n: i, day: "2024-01-01" });
  return rows;
}

export async function tick(times = 8): Promise<void> {
  for (let i = 0; i < times; i++) await Promise.resolve();
}

/** A scheduler that runs nothing until `flush()` (deterministic: no timers). */
export function manualScheduler(): StoreScheduler & { flush(): void; pending(): number } {
  let queue: (() => void)[] = [];
  return {
    microtask: (fn) => void queue.push(fn),
    later: (fn) => void queue.push(fn),
    flush() {
      while (queue.length > 0) {
        const batch = queue;
        queue = [];
        for (const fn of batch) fn();
      }
    },
    pending: () => queue.length,
  };
}

export interface FakeCall {
  query: ResolverQuery;
  page: number;
  sourceKey: string;
  purpose: ResolverQuery["purpose"];
  sort: SortSpec[] | undefined;
  readonly aborted: boolean;
  readonly settled: boolean;
  resolve(result?: Partial<ResolverResult>): void;
  reject(error?: unknown): void;
}

export interface FakeResolver {
  resolver: Resolver;
  calls: FakeCall[];
  /** Calls that are neither settled nor aborted. */
  open(): FakeCall[];
  /** Resolve every open call with default rows. */
  resolveAll(): Promise<void>;
  maxInFlight(): number;
}

/**
 * A resolver whose calls stay pending until the test settles them. It honours AbortSignal
 * (rejects with an AbortError) unless `rejectOnAbort` is false, which models a resolver that
 * ignores the signal and resolves late.
 */
export function fakeResolver(
  options: { total?: number; rejectOnAbort?: boolean } = {},
): FakeResolver {
  const total = options.total ?? 1000;
  const calls: FakeCall[] = [];
  let inFlight = 0;
  let maxInFlight = 0;
  const resolver: Resolver = (query) =>
    new Promise<ResolverResult>((resolve, reject) => {
      let settled = false;
      inFlight++;
      maxInFlight = Math.max(maxInFlight, inFlight);
      const done = () => {
        if (!settled) inFlight--;
        settled = true;
      };
      const call: FakeCall = {
        query,
        page: query.page,
        sourceKey: query.sourceKey,
        purpose: query.purpose,
        sort: query.sort,
        get aborted() {
          return query.signal.aborted;
        },
        get settled() {
          return settled;
        },
        resolve(result) {
          done();
          const start = query.page * query.pageSize;
          const t = result?.total ?? total;
          resolve({
            rows: result?.rows ?? makeRows(start, Math.min(start + query.pageSize, t)),
            total: t,
          });
        },
        reject(error = new Error("boom")) {
          done();
          reject(error);
        },
      };
      calls.push(call);
      if (options.rejectOnAbort !== false) {
        query.signal.addEventListener("abort", () => {
          if (!settled) {
            done();
            reject(new DOMException("aborted", "AbortError"));
          }
        });
      }
    });
  return {
    resolver,
    calls,
    open: () => calls.filter((c) => !c.settled && !c.aborted),
    async resolveAll() {
      for (const c of this.open()) c.resolve();
      await tick();
    },
    maxInFlight: () => maxInFlight,
  };
}

export interface Harness {
  store: DataStore;
  fake: FakeResolver;
  scheduler: ReturnType<typeof manualScheduler>;
  report: ReturnType<typeof mock<(d: RendererDiagnostic) => void>>;
  onResolverError: ReturnType<
    typeof mock<(blockId: string, sourceKey: string, error: unknown) => void>
  >;
  reports(): RendererDiagnostic[];
  options(extra?: Partial<DataStoreOptions>): DataStoreOptions;
}

export function harness(
  init: {
    datasets?: Record<string, DatasetEntry>;
    total?: number;
    rejectOnAbort?: boolean;
    locale?: string;
    resolvers?: Record<string, Resolver>;
  } = {},
): Harness {
  const fake = fakeResolver({
    total: init.total ?? 1000,
    rejectOnAbort: init.rejectOnAbort ?? true,
  });
  const scheduler = manualScheduler();
  const report = mock<(d: RendererDiagnostic) => void>(() => {});
  const onResolverError = mock<(blockId: string, sourceKey: string, error: unknown) => void>(
    () => {},
  );
  const datasets = init.datasets ?? { orders: refEntry() };
  const options: DataStoreOptions = {
    datasets,
    resolvers: init.resolvers ?? { orders: fake.resolver },
    onResolverError,
    report,
  };
  const store = createDataStore(options, {
    scheduler,
    ...(init.locale !== undefined ? { locale: init.locale } : {}),
  });
  return {
    store,
    fake,
    scheduler,
    report,
    onResolverError,
    reports: () => report.mock.calls.map((c) => c[0]),
    options: (extra = {}) => ({ ...options, ...extra }),
  };
}

export function request(extra: Partial<DataRequest> = {}): DataRequest {
  return {
    blockId: "b1",
    datasetKey: "orders",
    purpose: "screen",
    maxRows: 500,
    sort: [],
    filters: [],
    setSort: () => {},
    ...extra,
  };
}
