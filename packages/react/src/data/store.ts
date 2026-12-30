// The data store (T1.4). React-free: hooks and the provider in index.tsx are thin wrappers.
//
// Model
// - One store per `datasets` object (= per parsed document). It owns every resolver call, the
//   page cache, cancellation and staleness. Options (resolvers, onResolverError, report) are read
//   at call time, so replacing them never refetches (R1).
// - A CONSUMER is one mounted `useDataset` subscription of a block. Demand is tracked per
//   consumer: its window (pages of the last `ensureRange`). Requests and cached pages are shared
//   across consumers through GROUPS keyed by (purpose kind, sourceKey, sort, filters, paging mode: cursor or page,
//   page size), so a sort or filter change is a new consumer in another group and the old requests are aborted.
// - The page size belongs to the consumer and so to its group (m5.md 3.5): a "full" consumer of a slides
//   table (`request.slides`) on a page dataset asks for `completePageSize(maxRows)` rows a request: its
//   maxRows rows in one request up to MAX_REQUEST_PAGE_SIZE, further pages of that size above it;
//   everyone else, the report page preview ("full" too), cursor datasets and the CSV export included,
//   asks for REF_PAGE_SIZE.
// - A request is aborted only when no consumer still needs its page. Eviction keeps the UNION of
//   every consumer's window +- KEPT_PAGES_AROUND and runs only inside `ensureRange`.
// - Subscribing attaches a consumer (this is what `useSyncExternalStore` calls in an effect).
//   Unsubscribing only detaches it: its demand stays until a scheduled "reap" runs, so the
//   StrictMode simulated unmount (unsubscribe, subscribe in the same tick) neither aborts nor
//   evicts nor refetches anything, and a sibling's `ensureRange` in that gap cannot evict the
//   detached consumer's pages.
// - A late result is accepted only if its page entry is still the current entry of its group and
//   the group is still the live group for its key (identity check: a request token). That covers
//   sort changes (X -> Y -> X) and resolvers that ignore AbortSignal.
// - A `paging: "cursor"` dataset has its own groups (the group key says so) and reads
//   `cursorResolvers[sourceKey]`, never `resolvers`. A call may return any number of rows: each group
//   has one `CursorPager` (./cursor-pager.ts, m10-rc2.md 3.2), which cuts the responses into pages of
//   100, keeps the cursors and checks them, and is asked "give me page p". A `nextCursor` that is not a
//   string, is over MAX_CURSOR_LENGTH, or repeats an earlier one fails the page and reports
//   `cursor_invalid` / `cursor_repeated`. One failed call is reported once, however many pages waited
//   for it. While a cursor follows, the row count is never below the rows read + 1 loading row: that
//   without a total, and also with a total at or below the rows read. Rows read and not yet asked for
//   are loading rows. A print or "full" group that reaches its row cap reads on until it is known
//   whether rows follow; if only that question fails, the rows stay, more rows follow in an unknown
//   number and it is not asked again (the CSV export: `truncated`). When a response read again changed
//   its row count with others after it, its page fails; asking again for THAT page restarts the group
//   from the first row with a new pager.
// - Failed pages are retried when the page NEWLY enters a consumer's window (scrolling back), on
//   `retry()`, and when a consumer attaches. A "full" group (a `complete` ref table on screen) lives as
//   long as the screen: a consumer that attaches asks for its failed pages again (its state has no
//   `retry()` field; `fullRetryOf` gives it for an error state). Print never retries. The same window
//   asked again does not retry, so a failing resolver is not hammered by re-renders.
// - `initialData` (./initial.ts, m5.md 3.5) stands in for a resolver call of a screen page group with
//   the same query, once. A read before the group exists builds it aside (`prepared`), so the server
//   render has the rows; `join` adopts it. Later pages are matched when they would be asked.
// - A `url` dataset (m5.md 3.6) has one `urlHandler` call per store, behind `allowedUrls`
//   (./url-allowlist.ts). A `ref` dataset with `paging: "none"` (m10-rc2.md 3.1) is read the same way
//   through `rowsResolvers[sourceKey]`, without the allowlist. The call is started by the first screen or print consumer. Its rows are cut to the
//   limits before anything reads them (m9.md 3.7). Once loaded its rows are read
//   like inline rows; until then a paged table gets a `ref`-shaped state, everything else (charts and
//   custom blocks on screen included: they cannot read a `ref` state of rows that come all at once) a
//   `print`-shaped one. An export reuses that call and never makes one. A failed `print`-shaped state
//   has `retry()` on screen only, never in a print tree or a snapshot.
import { cutRows, groupReplicaRows, replicaRows } from "@8sk-tty/distill-schema/internal";
import {
  applyTransform,
  DEFAULT_LIMITS,
  type Column,
  type DatasetEntry,
  type Row,
  type Transform,
} from "@8sk-tty/distill-schema";
import { queryKey } from "@8sk-tty/distill-schema/internal";
import { KEPT_PAGES_AROUND, REF_PAGE_SIZE, tablePageSize } from "../internal/constants.ts";
import {
  filtersKey,
  type CollectRows,
  type DataRequest,
  type DataStoreOptions,
  type UrlCut,
} from "../internal/contracts.ts";
import type {
  CursorResolver,
  CursorResolverQuery,
  Resolver,
  RowsResolver,
  DatasetState,
  InlineDatasetState,
  PrintDatasetState,
  RefDatasetState,
  RendererDiagnostic,
  ResolvedFilter,
  ResolverQuery,
  ResolverResult,
  RowState,
  SortSpec,
} from "../types.ts";
import {
  registerAllColumns,
  registerFullRetry,
  registerOmittedUnknown,
  registerRetryProbe,
  type RetryOutcome,
} from "./columns.ts";
import { CursorChangedError, CursorError, CursorPager, type CursorPage } from "./cursor-pager.ts";
import { findMismatchColumns, sortRows, type SortResult } from "./compare.ts";
import { filterRows } from "./filter-match.ts";
import { isProduction, parseInitialData, type Seed, type Seeds } from "./initial.ts";
import { matchUrl } from "./url-allowlist.ts";
import {
  consumerKind,
  normalizeMaxRows,
  sortKey,
  transformKey,
  type ConsumerKind,
} from "./keys.ts";
import { joinEffectiveSort } from "./sort.ts";

/** What an inline consumer reads: its rows (filtered, transformed, sorted) and the columns `pick` shows. */
type InlineResult = SortResult & { columns: Column[] };

/** Concurrent page requests of one print group (maxRows Infinity can mean 1000 pages). */
export const PRINT_FETCH_CONCURRENCY = 4;
/** Rows of an inline dataset checked for cell types when a block subscribes (never the whole dataset). */
export const INLINE_VALIDATE_ROWS = 1000;
/** Most pages one `ensureRange` may span (it is public: a huge range must not mean a huge fetch). */
export const MAX_RANGE_PAGES = 16;

export type Purpose = DataRequest["purpose"];

export interface StoreScheduler {
  /** Runs soon, after the current synchronous work (reap, deferred reports). */
  microtask(fn: () => void): void;
  /** Runs later (not used for correctness; kept for symmetry and future chunking). */
  later(fn: () => void): void;
}

export const defaultScheduler: StoreScheduler = {
  microtask: (fn) => queueMicrotask(fn),
  later: (fn) => void setTimeout(fn, 0),
};

export interface DataStoreConfig {
  locale?: string | undefined;
  scheduler?: StoreScheduler;
  /** The rows a cursor dataset's pager keeps to read pages again (default 10,000; tests lower it). */
  cursorHeldRows?: number;
}

export interface DatasetConsumer {
  /** Attach (first listener) / detach (last one). The returned function is idempotent. */
  subscribe(listener: () => void): () => void;
  /** Pure read; returns a cached object while nothing it describes changed. Never fetches. */
  read(purpose?: Purpose, maxRows?: number): DatasetState | undefined;
  /** Effect-time purpose change (screen <-> snapshot keeps the consumer and its demand). */
  setPurpose(purpose: Purpose): void;
}

/** Where the block of a consumer is drawn, when the request cannot tell. */
export interface ConsumerTree {
  /** A print tree. The page preview reads with purpose "screen", but nothing in it can retry. */
  print: boolean;
}

export interface DataStore {
  createConsumer(request: DataRequest, tree?: ConsumerTree): DatasetConsumer;
  /** Replaces resolvers / callbacks (latest wins). `datasets` of a store never change. */
  setOptions(options: DataStoreOptions): void;
  setLocale(locale: string | undefined): void;
  /** Rows of a dataset for an export. Uses no group: the screen cache is not read or changed. */
  collectRows: CollectRows;
  /**
   * The unfiltered rows of a `url` dataset once some block's call has answered. A pure read: it
   * never fetches. `subscribeFetched` is called whenever such a call changes.
   */
  fetchedRows(datasetKey: string): readonly Row[] | undefined;
  /** What the limits cut from the rows of the `url` call; undefined while nothing is known to be cut. */
  cutOf(datasetKey: string): UrlCut | undefined;
  subscribeFetched(listener: () => void): () => void;
  /** Test introspection: pages held in the screen cache (any status), optionally of one source. */
  residentPages(sourceKey?: string): number;
}

/** The rows of one replica of a `repeat`; all of them for any other block. */
const rowsOfReplica = (rows: Row[], replica: DataRequest["replica"]): Row[] =>
  replica ? replicaRows(rows, replica.by, replica.value) : rows;

/** The one `urlHandler` call of a `url` dataset and what came of it. */
interface UrlFetch {
  status: "loading" | "loaded" | "failed";
  rows: Row[];
  error: unknown;
  version: number;
  controller: AbortController;
  /** Rejects when the call failed. */
  promise: Promise<Row[]>;
  /** Set with `rows`, when the limits cut something. */
  cut?: UrlCut;
}

/** A dataset whose rows all come from one call: `url`, or a `ref` with `paging: "none"`. */
type WholeDataset =
  | { type: "url"; columns: Column[]; url: string; format: "json" | "csv" }
  | { type: "none"; columns: Column[]; sourceKey: string };

/** The rows of a `urlHandler` or `rowsResolvers` result, or a throw: it must hold plain objects. */
function wholeRows(result: unknown, source: string): Row[] {
  const rows: unknown = (result as { rows?: unknown } | null | undefined)?.rows;
  if (
    !Array.isArray(rows) ||
    !rows.every((r) => typeof r === "object" && r !== null && !Array.isArray(r))
  )
    throw new Error(`${source} must resolve to { rows: Row[] } of plain objects`);
  return rows as Row[];
}

class MissingResolverError extends Error {
  constructor(sourceKey: string) {
    super(`No resolver is registered for sourceKey "${sourceKey}"`);
    this.name = "MissingResolverError";
  }
}

/**
 * A cursor group: the pager that reads its responses, and how far the pages can be asked. `known` is
 * the TAIL, the last page that can be asked while the end is not read: the one after the last full page.
 */
interface CursorChain {
  pager: CursorPager;
  /**
   * Pages that failed because a response changed under the pager, kept when they are evicted: asking
   * for one of them again starts everything over.
   */
  changed: Set<number>;
  /** Counts whose question failed after their rows were read: more follow (unknown how many). */
  unanswered: Set<number>;
  /** The question "do rows follow the first `count`?" that is being asked, if any. */
  confirm: { count: number; controller: AbortController } | undefined;
}

interface PageEntry {
  status: "loading" | "loaded" | "failed";
  /**
   * The rows once loaded. In a print or "full" cursor group a page is read as far as a consumer's cap
   * reaches; while it is read on for a larger cap, and when that fails, the rows read before stay.
   */
  rows: readonly Row[] | undefined;
  rowStates: (RowState | undefined)[] | undefined;
  error: unknown;
  controller: AbortController;
  blockId: string;
  /** The one failed RowState of this page (stable identity; its Error is the page's failure). */
  failedState?: RowState;
  /** Fallback for a row the page cannot serve (the total grew after the page was loaded). */
  shortState?: RowState;
}

interface Group {
  key: string;
  kind: ConsumerKind;
  sourceKey: string;
  /** Rows per page: what every resolver query of the group asks for, and what its pages are judged by. */
  pageSize: number;
  /** The effective order (the consumers' `orderBy`: group prefix, then the user sort). */
  sort: SortSpec[];
  filters: ResolvedFilter[];
  entries: Map<number, PageEntry>;
  total: number | undefined;
  /** Set for a `paging: "cursor"` dataset (`total` is then the announced one, the exact end, or the rows read + 1 loading row). */
  cursor?: CursorChain;
  /** Bumps when what a screen consumer can see changes (page loaded / failed / restarted, total). */
  version: number;
  /** `version` plus evictions: what the snapshot view depends on. */
  dataVersion: number;
  /** Live members: attached consumers and detached ones waiting for the reap. */
  consumers: Set<Consumer>;
}

const PENDING: RowState = { state: "pending" };

/**
 * Ingestion of a resolver result, once: `{ rows: object[], total: finite number >= 0 }` or an Error.
 * A page longer than pageSize is cut (a naive resolver may ignore paging); a row that is not a
 * plain object makes the whole page fail. Nothing downstream re-validates the shape.
 */
function normalizeResult(
  result: unknown,
  pageSize: number,
): { rows: Row[]; total: number } | Error {
  if (typeof result !== "object" || result === null)
    return new Error("The resolver returned no result object ({ rows, total } is required)");
  const { rows, total } = result as { rows?: unknown; total?: unknown };
  if (!Array.isArray(rows)) return new Error("The resolver result has no rows array");
  if (typeof total !== "number" || !Number.isFinite(total) || total < 0)
    return new Error("The resolver result has no valid total (a finite number >= 0)");
  const page: unknown[] = rows.length > pageSize ? rows.slice(0, pageSize) : rows;
  for (let i = 0; i < page.length; i++) {
    const row = page[i];
    if (typeof row !== "object" || row === null || Array.isArray(row))
      return new Error(
        `The resolver result has an invalid row at index ${i} (a plain object is required)`,
      );
  }
  return { rows: page as Row[], total: Math.floor(total) };
}

/** The last page that can be asked: the end when it was read, else the page of the first row not read. */
const cursorTail = (chain: CursorChain): number => {
  const { end, rows } = chain.pager;
  return end === undefined
    ? Math.floor(rows / REF_PAGE_SIZE)
    : Math.max(0, Math.ceil(end / REF_PAGE_SIZE) - 1);
};

/**
 * Whether the chain's row count is a count: the end, or an announced total that is above what was
 * read (a total at or below it is wrong: a cursor still follows the rows read).
 */
const cursorTotalIsExact = (chain: CursorChain): boolean =>
  chain.pager.end !== undefined ||
  (chain.pager.total !== undefined && chain.pager.total > chain.pager.rows);

/** The row count of a cursor group: the end, else what the resolver announced, else the rows read + 1 loading row. */
function cursorTotal(chain: CursorChain): number {
  if (chain.pager.end !== undefined) return chain.pager.end;
  return cursorTotalIsExact(chain) ? (chain.pager.total as number) : chain.pager.rows + 1;
}

/** Whether the group's total is a count (announced or the exact end), not rows read + 1. */
const totalIsExact = (g: Group): boolean => g.cursor === undefined || cursorTotalIsExact(g.cursor);

const bound = (v: number, fallback: number) =>
  Number.isFinite(v) ? Math.min(Math.max(v, 0), Number.MAX_SAFE_INTEGER) : fallback;

function pageOf(index: number, pageSize: number): number {
  return Math.floor(index / pageSize);
}

function pageCount(total: number, pageSize: number): number {
  return Math.ceil(total / pageSize);
}

/** The group a consumer shares requests and pages in. */
function groupKey(c: Consumer, sourceKey: string, cursor: boolean): string {
  return `${c.kind}\u0000${sourceKey}\u0000${sortKey(c.orderBy)}\u0000${c.filterKey}\u0000${cursor ? "cursor" : "page"}\u0000${c.pageSize}`;
}

class Consumer implements DatasetConsumer {
  readonly kind: ConsumerKind;
  readonly blockId: string;
  readonly datasetKey: string;
  /** The user part of the sort: what `data.sort` reports (the header arrow, the next click). */
  readonly sort: SortSpec[];
  /**
   * The order rows are sorted in and the resolver is asked for: `request.sortPrefix` (the group
   * key) first, then `sort` without a field the prefix has. Equal to `sort` without a prefix.
   */
  readonly orderBy: SortSpec[];
  readonly filters: ResolvedFilter[];
  readonly filterKey: string;
  /** The block's `transform` (inline datasets only: a ref dataset never reads it). */
  readonly transform: Transform | undefined;
  readonly transformKey: string;
  /** A replica of a `repeat`: its rows only (inline and url). */
  readonly replica: DataRequest["replica"];
  readonly maxRows: number;
  /** Rows per resolver page (see the file header). */
  readonly pageSize: number;
  readonly setSortFn: (sort: SortSpec[]) => void;
  purpose: Purpose;
  /** Pages of the last ensureRange; null = never asked (page 0 is implied). */
  window: { first: number; last: number } | null = null;
  /**
   * The range the table asked for, as asked. A cursor dataset stores `window` clamped to the tail it
   * has read, and each page that lands moves it one page closer to `asked` (`walkAhead`).
   */
  asked: { first: number; last: number } | null = null;
  /** This consumer's transformed, sorted inline rows (strong reference: keeps the shared entry alive). */
  inlineSorted: { memoKey: string; result: InlineResult } | null = null;
  /** Range asked for while in snapshot purpose: applied when the purpose returns to screen. */
  pendingWindow: { first: number; last: number } | null = null;
  /** Whether this consumer has fetch demand (screen consumers; frozen, not removed, in snapshot). */
  demand = false;
  /**
   * The pages the last `retry()` restarted (they were failed, the retry asked for them again). A retry
   * that started a cursor group over: page 0, the first page of the new read.
   */
  restarted: readonly number[] = [];
  group: Group | null = null;
  private readonly listeners = new Set<{ fn: () => void }>();
  private readonly cache = new Map<string, { key: unknown[]; value: DatasetState | undefined }>();

  constructor(
    private readonly store: Store,
    request: DataRequest,
    cursor: boolean,
    readonly printTree: boolean,
  ) {
    this.kind = consumerKind(request.purpose, request.complete);
    this.blockId = request.blockId;
    this.datasetKey = request.datasetKey;
    this.sort = request.sort.map((s) => ({ ...s }));
    this.orderBy = joinEffectiveSort(request.sortPrefix, this.sort);
    // Before the copy: the key of a filter is kept by its object, which the blocks share.
    this.filterKey = filtersKey(request.filters);
    this.filters = structuredClone(request.filters);
    this.transform =
      request.transform === undefined ? undefined : structuredClone(request.transform);
    this.transformKey = transformKey(this.transform);
    this.replica = request.replica && { ...request.replica };
    this.maxRows = normalizeMaxRows(request.maxRows);
    const whole = this.kind === "full" && request.slides === true && !cursor;
    this.pageSize = tablePageSize(this.maxRows, whole);
    this.purpose = request.purpose;
    const setSort = request.setSort;
    this.setSortFn = (s) => setSort(s);
  }

  get attached(): boolean {
    return this.listeners.size > 0;
  }

  subscribe(listener: () => void): () => void {
    const token = { fn: listener };
    this.listeners.add(token);
    if (this.listeners.size === 1) this.store.attach(this);
    return () => {
      if (!this.listeners.delete(token)) return;
      if (this.listeners.size === 0) this.store.detach(this);
    };
  }

  /**
   * `called`: the functions this change has already called. One function can listen to many
   * consumers (./bulk.ts), and it reads all of them each time.
   */
  emit(called: Set<() => void>): void {
    // oxlint-disable-next-line unicorn/no-useless-spread -- snapshot: the collection can be changed while it is iterated (callbacks unsubscribe, the loop body deletes)
    for (const { fn } of [...this.listeners]) {
      if (called.has(fn)) continue;
      called.add(fn);
      fn();
    }
  }

  setPurpose(purpose: Purpose): void {
    if (this.kind === "print") return;
    const next: Purpose = purpose === "screen" ? "screen" : "snapshot";
    if (this.purpose === next) return;
    this.purpose = next;
    if (next === "screen") this.store.resume(this);
  }

  /** Window pages of this consumer (page 0 when it never asked). */
  windowPages(): { first: number; last: number } {
    return this.window ?? { first: 0, last: 0 };
  }

  readonly ensureRange = (start: number, end: number): void => {
    this.store.ensureRange(this, start, end);
  };

  readonly retry = (): void => {
    this.store.retry(this);
  };

  readonly getRow = (index: number): RowState => this.store.getRow(this, index);

  read(purpose?: Purpose, maxRows?: number): DatasetState | undefined {
    // A "full" consumer reads like print in every purpose, so a snapshot keeps its rows. Its
    // snapshot of rows that are not all in says so (`complete: false`), as a paged one does.
    const partial = this.kind === "full" && (purpose ?? this.purpose) === "snapshot";
    const p: Purpose =
      this.kind !== "paged"
        ? "print"
        : (purpose ?? this.purpose) === "screen"
          ? "screen"
          : "snapshot";
    return this.store.read(this, p, normalizeMaxRows(maxRows ?? this.maxRows), partial);
  }

  /** Returns the cached value while `key` is element-wise equal (Object.is), else builds it. */
  memo(
    slot: string,
    key: unknown[],
    build: () => DatasetState | undefined,
  ): DatasetState | undefined {
    const hit = this.cache.get(slot);
    if (hit && hit.key.length === key.length && hit.key.every((k, i) => Object.is(k, key[i])))
      return hit.value;
    const value = build();
    if (this.cache.size >= 8) this.cache.delete(this.cache.keys().next().value as string);
    this.cache.set(slot, { key, value });
    return value;
  }
}

export function createDataStore(
  options: DataStoreOptions,
  config: DataStoreConfig = {},
): DataStore {
  return new Store(options, config);
}

export interface StoreHolder {
  datasets: DataStoreOptions["datasets"];
  store: DataStore;
}

/**
 * One store per `datasets` object identity. Pure and idempotent: returns `prev` while the datasets
 * are the same, and never mutates anything, so a discarded concurrent render that computed a new
 * holder cannot replace the store the committed tree uses.
 */
export function resolveStore(
  prev: StoreHolder | undefined,
  options: DataStoreOptions,
  config: DataStoreConfig = {},
): StoreHolder {
  if (prev && prev.datasets === options.datasets) return prev;
  // only the first store of a mount gets `initialData`: it belongs to the first datasets
  const next = prev ? { ...options, initialData: undefined } : options;
  return { datasets: options.datasets, store: createDataStore(next, config) };
}

/** `resolvers[sourceKey]`, own keys only (a source key can be any string a document says). */
function resolverOf(options: DataStoreOptions, sourceKey: string): Resolver | undefined {
  return Object.hasOwn(options.resolvers, sourceKey) ? options.resolvers[sourceKey] : undefined;
}

/** `cursorResolvers[sourceKey]`, own keys only (a source key can be any string a document says). */
function cursorResolverOf(
  options: DataStoreOptions,
  sourceKey: string,
): CursorResolver | undefined {
  const resolvers = options.cursorResolvers;
  return resolvers && Object.hasOwn(resolvers, sourceKey) ? resolvers[sourceKey] : undefined;
}

/** `rowsResolvers[sourceKey]`, own keys only. */
function rowsResolverOf(options: DataStoreOptions, sourceKey: string): RowsResolver | undefined {
  const resolvers = options.rowsResolvers;
  return resolvers && Object.hasOwn(resolvers, sourceKey) ? resolvers[sourceKey] : undefined;
}

class Store implements DataStore {
  private options: DataStoreOptions;
  private locale: string | undefined;
  private readonly scheduler: StoreScheduler;
  private readonly cursorHeldRows: number | undefined;
  /** A failed cursor call fails every page that waited for it: the app hears about it once per call. */
  private readonly toldCalls = new WeakSet<object>();
  private readonly datasets: Record<string, DatasetEntry>;
  private readonly groups = new Map<string, Group>();
  private readonly reported = new Set<string>();
  private readonly headValidated = new Set<string>();
  private readonly reportedColumns = new Map<string, Set<number>>();
  private readonly inlineSorted = new Map<string, WeakRef<InlineResult>>();
  /** The rows of every replica of a repeat, by its dataset's rows and `by`: read once for all of them. */
  private readonly replicaGroups = new WeakMap<
    Row[],
    Map<string, ReturnType<typeof groupReplicaRows<Row>>>
  >();
  private readonly inlineConsumers = new Set<Consumer>();
  /** Store-wide counter: versions are unique across groups, so a recreated group never repeats one. */
  private clock = 0;
  private reapScheduled = false;
  private readonly pendingMismatch: {
    datasetKey: string;
    columns: readonly Column[];
    indexes: number[];
    blockId: string;
  }[] = [];
  private mismatchScheduled = false;
  private readonly urls = new Map<string, UrlFetch>();
  private readonly fetchedListeners = new Set<{ fn: () => void }>();
  private readonly urlConsumers = new Set<Consumer>();
  private readonly seeds: Seeds;
  /** Groups built from a seed by a read, not adopted by a consumer yet (by group key). */
  private readonly prepared = new Map<string, { group: Group; seed: Seed }>();
  private seedReportScheduled = false;

  constructor(options: DataStoreOptions, config: DataStoreConfig) {
    this.options = options;
    this.datasets = options.datasets;
    this.locale = config.locale;
    this.scheduler = config.scheduler ?? defaultScheduler;
    this.cursorHeldRows = config.cursorHeldRows;
    this.seeds = parseInitialData(options.initialData);
  }

  createConsumer(request: DataRequest, tree?: ConsumerTree): DatasetConsumer {
    const ds = this.dataset(request.datasetKey);
    const cursor = ds?.type === "ref" && ds.cursor;
    return new Consumer(this, request, cursor, tree?.print === true);
  }

  setOptions(options: DataStoreOptions): void {
    this.options = options;
    // oxlint-disable-next-line unicorn/no-useless-spread -- snapshot: the collection can be changed while it is iterated (callbacks unsubscribe, the loop body deletes)
    for (const c of [...this.urlConsumers]) {
      const ds = this.dataset(c.datasetKey);
      if ((ds?.type !== "url" && ds?.type !== "none") || !c.demand) continue;
      const failed = this.urls.get(c.datasetKey)?.error;
      if (
        ds.type === "none" &&
        failed instanceof MissingResolverError &&
        rowsResolverOf(options, ds.sourceKey)
      )
        this.urls.delete(c.datasetKey);
      if (!this.urls.has(c.datasetKey)) this.fetchWhole(c, ds);
    }
    // A resolver that was missing may exist now: restart exactly those pages. Nothing else moves.
    // oxlint-disable-next-line unicorn/no-useless-spread -- snapshot: the collection can be changed while it is iterated (callbacks unsubscribe, the loop body deletes)
    for (const g of [...this.groups.values()]) {
      if (!(g.cursor ? cursorResolverOf(options, g.sourceKey) : resolverOf(options, g.sourceKey)))
        continue;
      let cleared = false;
      // oxlint-disable-next-line unicorn/no-useless-spread -- snapshot: the collection can be changed while it is iterated (callbacks unsubscribe, the loop body deletes)
      for (const [page, e] of [...g.entries]) {
        if (e.status === "failed" && e.error instanceof MissingResolverError) {
          g.entries.delete(page);
          cleared = true;
        }
      }
      if (cleared) {
        this.bump(g);
        this.pump(g);
        this.notify(g);
      }
    }
  }

  setLocale(locale: string | undefined): void {
    if (locale === this.locale) return;
    this.locale = locale;
    this.inlineSorted.clear();
    const called = new Set<() => void>();
    // oxlint-disable-next-line unicorn/no-useless-spread -- snapshot: the collection can be changed while it is iterated (callbacks unsubscribe, the loop body deletes)
    for (const c of [...this.inlineConsumers, ...this.urlConsumers]) c.emit(called);
  }

  residentPages(sourceKey?: string): number {
    let n = 0;
    for (const g of this.groups.values())
      if (g.kind === "paged" && (sourceKey === undefined || g.sourceKey === sourceKey))
        n += g.entries.size;
    return n;
  }

  // -------------------------------------------------------------------------
  // export (ADR 0002 D-6)
  // -------------------------------------------------------------------------

  readonly collectRows: CollectRows = async (datasetId, options) => {
    const signal = options.signal ?? new AbortController().signal;
    signal.throwIfAborted();
    const sort = (options.sort ?? []).map((s) => ({ ...s }));
    const filters = structuredClone(options.filters ?? []);
    const ds = this.dataset(datasetId);
    if (!ds) throw new Error(`Dataset "${datasetId}" has no rows to export`);
    if (ds.type === "inline") {
      // Every row in use, however many: only those the document limits cut are missing (D-6).
      const own = rowsOfReplica(ds.rows, options.replica);
      const { rows } = sortRows(filterRows(own, ds.columns, filters), ds.columns, sort, {
        locale: this.locale,
      });
      return { rows, total: rows.length, truncated: false };
    }
    if (ds.type === "url" || ds.type === "none") {
      const all = await this.exportWholeRows(datasetId, ds, signal, options.onReported);
      const own = rowsOfReplica(all, options.replica);
      const { rows } = sortRows(filterRows(own, ds.columns, filters), ds.columns, sort, {
        locale: this.locale,
      });
      return { rows, total: rows.length, truncated: false };
    }
    const resolver = ds.cursor
      ? cursorResolverOf(this.options, ds.sourceKey)
      : resolverOf(this.options, ds.sourceKey);
    const blockId = options.blockId ?? "";
    // The caller reports what this did not (an unknown dataset, a request that cannot be built).
    const reported = () => {
      try {
        options.onReported?.();
      } catch {
        // a throwing callback must not replace the cause
      }
    };
    if (!resolver) {
      this.reportMissingResolver(datasetId, ds.sourceKey, blockId);
      reported();
      throw new MissingResolverError(ds.sourceKey);
    }
    const cap = options.cap > 0 ? Math.floor(options.cap) : 0;

    // A resolver may ignore its signal: an abort rejects without waiting for it.
    const done = new AbortController(); // removes the listener below
    const aborted = new Promise<never>((_, reject) => {
      signal.addEventListener("abort", () => reject(signal.reason), { signal: done.signal });
    });
    try {
      if (ds.cursor)
        return await this.collectCursorRows(datasetId, resolver as CursorResolver, {
          sourceKey: ds.sourceKey,
          blockId,
          cap,
          sort,
          filters,
          signal,
          aborted,
        });
      const rows: Row[] = [];
      for (let page = 0; ; page++) {
        signal.throwIfAborted();
        const query: ResolverQuery = {
          sourceKey: ds.sourceKey,
          page,
          pageSize: REF_PAGE_SIZE,
          ...(sort.length > 0 ? { sort: sort.map((s) => ({ ...s })) } : {}),
          purpose: "export",
          ...(filters.length > 0 ? { filters: structuredClone(filters) } : {}),
          signal,
        };
        const result = normalizeResult(
          await Promise.race([aborted, (async () => resolver(query))()]),
          REF_PAGE_SIZE,
        );
        if (result instanceof Error) throw result;
        const { total } = result;
        const count = result.rows.length;
        // Any page, the last one included, must hold what the total and the cap still leave room for.
        const required = Math.max(
          0,
          Math.min(REF_PAGE_SIZE, total - rows.length, cap - rows.length),
        );
        if (count < required)
          throw new Error(
            `The resolver returned ${count} rows for page ${page}, but its total (${total}) requires ${required}`,
          );
        // Rows past the total are dropped.
        const n = Math.max(0, Math.min(count, REF_PAGE_SIZE, total - rows.length));
        for (let i = 0; i < n; i++) rows.push(result.rows[i] as Row);
        // A passing page adds at least `required` rows, so this is reached. The total may have
        // shrunk below what is already collected.
        const wanted = Math.min(total, cap);
        if (rows.length >= wanted)
          return { rows: rows.slice(0, wanted), total, truncated: total > cap };
      }
    } catch (error) {
      // The developer gets the cause, as for a page on screen (a cursor the store refused was
      // reported as its diagnostic). An abort is not a failure.
      if (!signal.aborted) {
        if (!(error instanceof CursorError)) {
          try {
            this.options.onResolverError(blockId, ds.sourceKey, error);
          } catch {
            // a throwing callback must not replace the cause
          }
        }
        reported();
      }
      throw error;
    } finally {
      done.abort();
    }
  };

  /** The export of a cursor dataset: pages one after the other, `purpose: "export"`, to the end (or the cap). */
  private async collectCursorRows(
    datasetId: string,
    resolver: CursorResolver,
    o: {
      sourceKey: string;
      blockId: string;
      cap: number;
      sort: SortSpec[];
      filters: ResolvedFilter[];
      signal: AbortSignal;
      aborted: Promise<never>;
    },
  ): Promise<{ rows: Row[]; total: number; truncated: boolean }> {
    const pager = new CursorPager({
      call: (cursor, signal) => resolver(this.cursorQuery(o, "export", cursor, signal)),
      heldRows: this.cursorHeldRows,
    });
    const rows: Row[] = [];
    try {
      for (let page = 0; ; page++) {
        o.signal.throwIfAborted();
        const got = await Promise.race([
          o.aborted,
          new Promise<CursorPage>((done, fail) =>
            pager.read(page, o.signal, done, fail, o.cap - rows.length),
          ),
        ]);
        for (const row of got.rows) {
          if (rows.length >= o.cap) break;
          rows.push(row);
        }
        if (got.more !== false && rows.length < o.cap) continue;
        // A cap reached exactly proves nothing: it reads on until it is known whether rows follow.
        let more = true;
        try {
          more = await Promise.race([
            o.aborted,
            new Promise<boolean>((done, fail) => pager.hasMore(o.cap, o.signal, done, fail)),
          ]);
        } catch (error) {
          o.signal.throwIfAborted();
          // Every row up to the cap is read and a cursor follows: only the question failed. The rows
          // are exported as truncated, and the failure is reported.
          if (error instanceof CursorError)
            this.reportCursor(error, datasetId, o.sourceKey, o.blockId);
          else this.tellResolverError(o.blockId, o.sourceKey, error);
        }
        const total = pager.end ?? Math.max(pager.total ?? 0, pager.rows);
        return { rows, total, truncated: more || total > rows.length };
      }
    } catch (error) {
      if (error instanceof CursorError) this.reportCursor(error, datasetId, o.sourceKey, o.blockId);
      throw error;
    } finally {
      pager.dispose();
    }
  }

  private cursorQuery(
    o: { sourceKey: string; sort: SortSpec[]; filters: ResolvedFilter[] },
    purpose: CursorResolverQuery["purpose"],
    cursor: string | undefined,
    signal: AbortSignal,
  ): CursorResolverQuery {
    return {
      sourceKey: o.sourceKey,
      pageSize: REF_PAGE_SIZE,
      ...(o.sort.length > 0 ? { sort: o.sort.map((s) => ({ ...s })) } : {}),
      purpose,
      ...(o.filters.length > 0 ? { filters: structuredClone(o.filters) } : {}),
      signal,
      ...(cursor !== undefined ? { cursor } : {}),
    };
  }

  // -------------------------------------------------------------------------
  // url datasets (m5.md 3.6) and `ref` datasets with `paging: "none"` (m10-rc2.md 3.1)
  // -------------------------------------------------------------------------

  /** The one call of a whole dataset; undefined when none can be made (the block says why). */
  private wholeCall(
    c: Consumer,
    ds: WholeDataset,
    signal: AbortSignal,
  ): (() => Promise<Row[]>) | undefined {
    const purpose = c.purpose === "print" ? "print" : "screen";
    if (ds.type === "none") {
      const resolver = rowsResolverOf(this.options, ds.sourceKey);
      if (!resolver) return undefined;
      return async () =>
        wholeRows(await resolver({ sourceKey: ds.sourceKey, purpose, signal }), "rowsResolvers");
    }
    const handler = this.options.urlHandler;
    const match = matchUrl(ds.url, this.options.allowedUrls ?? []);
    if (!handler || !match.allowed) return undefined;
    return async () =>
      wholeRows(
        await handler({
          url: match.href,
          format: ds.format,
          datasetKey: c.datasetKey,
          purpose,
          signal,
        }),
        "urlHandler",
      );
  }

  /** A `paging: "none"` dataset without its function: failed at once, until `setOptions` brings one. */
  private failMissing(c: Consumer, sourceKey: string): void {
    const error = new MissingResolverError(sourceKey);
    const promise = Promise.reject(error);
    promise.catch(() => {}); // only an export awaits it
    const entry: UrlFetch = {
      status: "failed",
      rows: [],
      error,
      version: ++this.clock,
      controller: new AbortController(),
      promise,
    };
    this.urls.set(c.datasetKey, entry);
    this.reportMissingResolver(c.datasetKey, sourceKey, c.blockId);
    this.emitUrl(c.datasetKey, entry);
  }

  private fetchWhole(c: Consumer, ds: WholeDataset): void {
    const key = c.datasetKey;
    if (this.urls.has(key)) return;
    const controller = new AbortController();
    const call = this.wholeCall(c, ds, controller.signal);
    if (!call) {
      if (ds.type === "none") this.failMissing(c, ds.sourceKey);
      return;
    }
    const limits = this.options.limits ?? DEFAULT_LIMITS;
    let omitted = 0;
    let blanked = 0;
    // Cut before the promise resolves: blocks, repeat, claims and CSV read the same rows.
    const promise = (async () => {
      const cut = cutRows(
        await call(),
        ds.columns.map((column) => column.key),
        limits,
      );
      ({ omitted, blanked } = cut);
      return cut.rows as Row[];
    })();
    const entry: UrlFetch = {
      status: "loading",
      rows: [],
      error: undefined,
      version: ++this.clock,
      controller,
      promise,
    };
    this.urls.set(key, entry);
    const { blockId } = c;
    promise.then(
      (rows) => {
        if (this.urls.get(key) !== entry) return;
        entry.status = "loaded";
        entry.rows = rows;
        if (omitted > 0 || blanked > 0) entry.cut = { rows: omitted > 0, values: blanked > 0 };
        if (omitted > 0)
          this.reportCut(
            "dataset_rows_truncated",
            key,
            `Dataset "${key}": ${omitted} rows over the limit are not used`,
          );
        if (blanked > 0)
          this.reportCut(
            "string_too_long",
            key,
            `Dataset "${key}": ${blanked} over-long values are empty`,
          );
        this.validateHead(key, ds.columns, rows, blockId);
        this.emitUrl(key, entry);
      },
      (error: unknown) => {
        if (this.urls.get(key) !== entry) return;
        entry.status = "failed";
        entry.error = error;
        try {
          this.options.onResolverError(blockId, ds.type === "none" ? ds.sourceKey : key, error);
        } catch {
          // a throwing callback must not break the store
        }
        this.emitUrl(key, entry);
      },
    );
    this.emitUrl(key, entry);
  }

  private emitUrl(datasetKey: string, entry: UrlFetch): void {
    entry.version = ++this.clock;
    const called = new Set<() => void>();
    // oxlint-disable-next-line unicorn/no-useless-spread -- snapshot: the collection can be changed while it is iterated (callbacks unsubscribe, the loop body deletes)
    for (const c of [...this.urlConsumers]) if (c.datasetKey === datasetKey) c.emit(called);
    // oxlint-disable-next-line unicorn/no-useless-spread -- snapshot: a listener can unsubscribe while it is called
    for (const token of [...this.fetchedListeners]) token.fn();
  }

  cutOf(datasetKey: string): UrlCut | undefined {
    return this.urls.get(datasetKey)?.cut;
  }

  fetchedRows(datasetKey: string): readonly Row[] | undefined {
    const entry = this.urls.get(datasetKey);
    return entry?.status === "loaded" ? entry.rows : undefined;
  }

  subscribeFetched(listener: () => void): () => void {
    const token = { fn: listener };
    this.fetchedListeners.add(token);
    return () => void this.fetchedListeners.delete(token);
  }

  /** The rows of the call a block already made; an export never makes one. */
  private async exportWholeRows(
    datasetKey: string,
    ds: WholeDataset,
    signal: AbortSignal,
    onReported: (() => void) | undefined,
  ): Promise<Row[]> {
    const entry = this.urls.get(datasetKey);
    if (!entry || (ds.type === "url" && !matchUrl(ds.url, this.options.allowedUrls ?? []).allowed))
      throw new Error(`Dataset "${datasetKey}" has no rows to export`);
    const done = new AbortController(); // removes the listener below
    const aborted = new Promise<never>((_, reject) => {
      signal.addEventListener("abort", () => reject(signal.reason), { signal: done.signal });
    });
    try {
      return await Promise.race([aborted, entry.promise]);
    } catch (error) {
      // already given to onResolverError when the call failed
      if (!signal.aborted) {
        try {
          onReported?.();
        } catch {
          // a throwing callback must not replace the cause
        }
      }
      throw error;
    } finally {
      done.abort();
    }
  }

  private readUrl(
    c: Consumer,
    ds: WholeDataset,
    purpose: Purpose,
    maxRows: number,
    partial: boolean,
  ): DatasetState {
    const e = this.urls.get(c.datasetKey);
    if (e?.status === "loaded")
      return this.readInline(c, { columns: ds.columns, rows: e.rows }, purpose, maxRows);
    const failed = e?.status === "failed";
    const deps = [e?.version ?? 0];
    // Only a table asks for a finite number of rows (`buildDataRequest`): that tells a paged table
    // from a chart or a custom block.
    if (purpose === "screen" && Number.isFinite(c.maxRows))
      return c.memo("url:screen", deps, () => {
        const state: RefDatasetState = {
          kind: "ref",
          status: failed ? "error" : "loading",
          columns: ds.columns,
          total: undefined,
          sort: c.sort,
          setSort: c.setSortFn,
          getRow: c.getRow,
          ensureRange: c.ensureRange,
          retry: c.retry,
          ...(failed ? { error: e.error } : {}),
        };
        registerRetryProbe(state, () => this.retryOutcome(c));
        return state;
      }) as DatasetState;
    const complete = !partial && purpose !== "snapshot";
    return c.memo(`url:${purpose}:${complete}`, deps, () => {
      const state: PrintDatasetState = {
        kind: "print",
        status: failed ? "error" : "loading",
        columns: ds.columns,
        rows: [],
        total: 0,
        omitted: 0,
        complete,
        ...(failed ? { error: e.error } : {}),
      };
      // `complete` is false for every snapshot, a "full" consumer's included.
      if (failed && complete && c.kind !== "print" && !c.printTree) state.retry = c.retry;
      return state;
    }) as DatasetState;
  }

  // -------------------------------------------------------------------------
  // dataset lookup
  // -------------------------------------------------------------------------

  private dataset(
    datasetKey: string,
  ):
    | { type: "inline"; columns: Column[]; rows: Row[] }
    | { type: "ref"; columns: Column[]; sourceKey: string; cursor: boolean }
    | WholeDataset
    | undefined {
    const entry = this.datasets[datasetKey];
    if (entry?.status !== "ok") return undefined;
    const ds = entry.dataset;
    if (ds.type === "inline") return { type: "inline", columns: ds.columns, rows: ds.rows };
    if (ds.type === "ref" && ds.paging === "none")
      return { type: "none", columns: ds.columns, sourceKey: ds.sourceKey };
    if (ds.type === "ref")
      return {
        type: "ref",
        columns: ds.columns,
        sourceKey: ds.sourceKey,
        cursor: ds.paging === "cursor",
      };
    if (ds.type === "url")
      return { type: "url", columns: ds.columns, url: ds.url, format: ds.format ?? "json" };
    return undefined;
  }

  // -------------------------------------------------------------------------
  // lifecycle
  // -------------------------------------------------------------------------

  attach(c: Consumer): void {
    this.scheduleSeedReport();
    const ds = this.dataset(c.datasetKey);
    if (!ds) return;
    if (ds.type === "inline") {
      this.inlineConsumers.add(c);
      this.validateHead(c.datasetKey, ds.columns, ds.rows, c.blockId);
      return;
    }
    if (ds.type === "url" || ds.type === "none") {
      this.urlConsumers.add(c);
      if (c.kind === "print" || c.purpose === "screen") {
        c.demand = true;
        this.fetchWhole(c, ds);
      }
      return;
    }
    if (c.kind === "print" || c.purpose === "screen") c.demand = true;
    const g = this.join(c, ds.sourceKey, ds.columns, ds.cursor);
    if (c.window) {
      // set before the group existed
      c.asked ??= c.window;
      c.window = this.clampToTail(g, c.asked);
    }
    if (c.demand) {
      if (c.kind === "full") this.dropFailed(g, c);
      this.pump(g, this.windowSet(c));
      this.notify(g);
    }
  }

  detach(c: Consumer): void {
    this.inlineConsumers.delete(c);
    this.urlConsumers.delete(c);
    this.scheduleReap();
  }

  /**
   * The purpose just became "screen". A range requested meanwhile is applied now; a consumer that
   * never had demand (snapshot only so far) gets it.
   */
  resume(c: Consumer): void {
    const pending = c.pendingWindow;
    c.pendingWindow = null;
    if (!c.attached) {
      if (pending) c.window = c.asked = pending;
      return;
    }
    if (!c.demand) {
      if (pending) c.window = c.asked = pending;
      this.attach(c);
      return;
    }
    if (pending) this.applyWindow(c, pending);
  }

  private join(c: Consumer, sourceKey: string, columns: readonly Column[], cursor: boolean): Group {
    const key = groupKey(c, sourceKey, cursor);
    if (c.group && this.groups.get(c.group.key) === c.group) return c.group;
    let g = this.groups.get(key);
    if (!g) {
      g = this.adopt(c, sourceKey, cursor, key) ?? this.newGroup(c, sourceKey, cursor, key);
      this.groups.set(key, g);
    }
    if (!g.consumers.has(c)) {
      g.consumers.add(c);
      // A dataset that joins a group whose pages are already in: check them against ITS columns.
      for (const e of g.entries.values()) {
        if (e.status === "loaded" && e.rows)
          this.validateRows(c.datasetKey, columns, e.rows, c.blockId);
        else if (e.status === "failed" && e.error instanceof MissingResolverError)
          this.reportMissingResolver(c.datasetKey, sourceKey, c.blockId);
      }
    }
    c.group = g;
    return g;
  }

  private newGroup(c: Consumer, sourceKey: string, cursor: boolean, key: string): Group {
    const group: Group = {
      key,
      kind: c.kind,
      sourceKey,
      pageSize: c.pageSize,
      sort: c.orderBy,
      filters: c.filters,
      entries: new Map(),
      total: undefined,
      version: 0,
      dataVersion: 0,
      consumers: new Set(),
    };
    if (cursor) group.cursor = this.newChain(group);
    return group;
  }

  private newChain(g: Group): CursorChain {
    const chain: CursorChain = {
      changed: new Set(),
      unanswered: new Set(),
      confirm: undefined,
      pager: new CursorPager({
        call: (cursor, signal) => {
          const resolver = cursorResolverOf(this.options, g.sourceKey);
          if (!resolver) throw new MissingResolverError(g.sourceKey);
          const purpose = g.kind === "print" ? "print" : "screen";
          return resolver(this.cursorQuery(g, purpose, cursor, signal));
        },
        onRead: (changedFrom) => {
          if (g.cursor === chain) this.onRead(g, chain, changedFrom);
        },
        heldRows: this.cursorHeldRows,
      }),
    };
    return chain;
  }

  /**
   * The pager took a response: the row count follows it, whether or not a page is delivered. When the
   * last response changed, the loaded pages from `changedFrom` on are dropped and those a window still
   * shows are asked for again.
   */
  private onRead(g: Group, chain: CursorChain, changedFrom: number | undefined): void {
    const total = cursorTotal(chain);
    if (changedFrom === undefined) {
      if (g.total === undefined || g.total === total) return; // the first page tells the first total
    } else {
      // oxlint-disable-next-line unicorn/no-useless-spread -- snapshot: the loop body deletes
      for (const [page, e] of [...g.entries])
        if (page >= changedFrom && e.status === "loaded") g.entries.delete(page);
    }
    g.total = total;
    this.bump(g);
    // Later: the pager serves what it holds first.
    queueMicrotask(() => {
      this.pump(g);
      this.notify(g);
    });
  }

  /** Forgets everything a cursor group read: its pages, its responses, its end and its total. */
  private restart(g: Group): void {
    this.release(g);
    g.entries.clear();
    g.total = undefined;
    g.cursor = this.newChain(g);
    for (const c of g.consumers) if (c.asked && c.window) c.window = this.clampToTail(g, c.asked);
    this.bump(g);
  }

  /** Aborts every call a group has out. */
  private release(g: Group): void {
    g.cursor?.pager.dispose();
    g.cursor?.confirm?.controller.abort();
    for (const e of g.entries.values()) if (e.status === "loading") e.controller.abort();
  }

  // -------------------------------------------------------------------------
  // initialData
  // -------------------------------------------------------------------------

  /** The unused seed of a page of a screen query; never for print, and cursors have none. */
  private seedFor(
    query: Parameters<typeof queryKey>[0],
    kind: ConsumerKind,
    cursor: boolean,
  ): Seed | undefined {
    if (kind === "print" || cursor || this.seeds.byKey.size === 0) return undefined;
    const seed = this.seeds.byKey.get(queryKey(query));
    return seed?.used === false ? seed : undefined;
  }

  /** The group of `key` with page 0 from its seed, kept aside until a consumer joins it. */
  private prepare(c: Consumer, sourceKey: string, cursor: boolean, key: string): Group | undefined {
    const query = { sourceKey, page: 0, pageSize: c.pageSize, sort: c.orderBy, filters: c.filters };
    const seed = this.seedFor(query, c.kind, cursor);
    if (!seed) return undefined;
    const held = this.prepared.get(key);
    if (held) return held.group;
    const group = this.newGroup(c, sourceKey, cursor, key);
    group.entries.set(0, {
      status: "loaded",
      rows: seed.result.rows,
      rowStates: undefined,
      error: undefined,
      controller: new AbortController(),
      blockId: c.blockId,
    });
    group.total = seed.result.total;
    this.bump(group);
    this.prepared.set(key, { group, seed });
    return group;
  }

  private adopt(c: Consumer, sourceKey: string, cursor: boolean, key: string): Group | undefined {
    const group = this.prepare(c, sourceKey, cursor, key);
    const held = this.prepared.get(key);
    this.prepared.delete(key);
    if (group && held) held.seed.used = true;
    return group;
  }

  /** After the blocks of this commit attached: what no query asked for is reported (development). */
  private scheduleSeedReport(): void {
    if (this.seedReportScheduled) return;
    this.seedReportScheduled = true;
    const { byKey, invalid } = this.seeds;
    if ((byKey.size === 0 && invalid.length === 0) || isProduction()) return;
    this.scheduler.later(() => {
      const unused = [...byKey.values()]
        .filter((seed) => !seed.used)
        .map((seed) => ({ index: seed.index, reason: "no query asked for it" }));
      for (const { index, reason } of [...invalid, ...unused].sort((a, b) => a.index - b.index))
        this.reportOnce({
          code: "initial_data_unused",
          severity: "warning",
          category: "semantic",
          path: ["initialData", index],
          message: `initialData[${index}] was not used: ${reason}.`,
        });
    });
  }

  private scheduleReap(): void {
    if (this.reapScheduled) return;
    this.reapScheduled = true;
    this.scheduler.microtask(() => {
      this.reapScheduled = false;
      this.reap();
    });
  }

  private reap(): void {
    // no block reads a url or `paging: "none"` dataset any more: stop the calls still out (a loaded result stays)
    if (this.urlConsumers.size === 0)
      for (const [key, e] of this.urls)
        if (e.status === "loading") {
          this.urls.delete(key);
          e.controller.abort();
        }
    // oxlint-disable-next-line unicorn/no-useless-spread -- snapshot: the collection can be changed while it is iterated (callbacks unsubscribe, the loop body deletes)
    for (const g of [...this.groups.values()]) {
      // oxlint-disable-next-line unicorn/no-useless-spread -- snapshot: the collection can be changed while it is iterated (callbacks unsubscribe, the loop body deletes)
      for (const c of [...g.consumers]) {
        if (!c.attached) {
          g.consumers.delete(c);
          if (c.group === g) c.group = null;
        }
      }
      if (g.consumers.size === 0) {
        this.release(g);
        this.groups.delete(g.key);
      } else {
        this.pump(g);
      }
    }
  }

  // -------------------------------------------------------------------------
  // demand, fetching, eviction
  // -------------------------------------------------------------------------

  /**
   * A cursor dataset can only be read one page past the tail, so a window far past it (an announced
   * total lets the scrollbar go anywhere) is stored as the tail: one page is read at a time, and
   * `applyWindow` / `walkAhead` evict the pages left behind at every step, so the pages kept stay
   * bounded however far the walk goes. `Consumer.asked` keeps the range as asked.
   */
  private clampToTail(
    g: Group,
    w: { first: number; last: number },
  ): { first: number; last: number } {
    if (!g.cursor) return w;
    const last = Math.min(w.last, cursorTail(g.cursor));
    return { first: Math.min(w.first, last), last };
  }

  /**
   * A cursor page just landed (the tail grew): each screen consumer whose asked range is still past the
   * stored window takes the next step toward it. Returns the pages that entered a window. A new
   * `ensureRange` replaces `asked`, which ends the old walk.
   */
  private walkAhead(g: Group): Set<number> {
    const entering = new Set<number>();
    if (!g.cursor) return entering;
    for (const c of g.consumers) {
      if (!c.demand || c.purpose !== "screen" || !c.asked || !c.window) continue;
      const next = this.clampToTail(g, c.asked);
      const before = c.window;
      if (next.first === before.first && next.last === before.last) continue;
      for (let p = next.first; p <= next.last; p++)
        if (p < before.first || p > before.last) entering.add(p);
      c.window = next;
    }
    return entering;
  }

  /** A consumer's window, clamped to the pages the dataset has once the total is known. */
  private windowIn(g: Group, c: Consumer): { first: number; last: number } {
    const w = c.windowPages();
    if (g.total === undefined || g.total <= 0) return w;
    const lastPage = pageCount(g.total, g.pageSize) - 1;
    return { first: Math.min(w.first, lastPage), last: Math.min(w.last, lastPage) };
  }

  private windowSet(c: Consumer): Set<number> {
    const w = c.windowPages();
    const out = new Set<number>();
    for (let p = w.first; p <= w.last; p++) out.add(p);
    return out;
  }

  /** Whether any demanding consumer keeps `page` (its window +- KEPT_PAGES_AROUND): the eviction AND abort margin. */
  private inKeptMargin(g: Group, page: number): boolean {
    for (const c of g.consumers) {
      if (!c.demand) continue;
      const w = this.windowIn(g, c);
      if (page >= w.first - KEPT_PAGES_AROUND && page <= w.last + KEPT_PAGES_AROUND) return true;
    }
    return false;
  }

  /** Rows a print consumer needs: pages 0 .. count-1 (page 0 is always needed for the total). */
  private printPages(c: Consumer, total: number | undefined): number {
    if (total === undefined || c.maxRows <= 0) return 0;
    return pageCount(Math.min(c.maxRows, total), c.pageSize);
  }

  private wanted(g: Group): number[] {
    const out = new Set<number>();
    for (const c of g.consumers) {
      if (!c.demand) continue;
      if (g.kind === "paged") {
        const w = this.windowIn(g, c);
        for (let p = w.first; p <= w.last; p++) out.add(p);
      } else {
        // No retry from here: a consumer whose pages include a failed one stays in error and
        // asks for nothing more; healthy consumers keep fetching what THEY need.
        if (!this.printHealthy(g, c)) continue;
        for (let p = 0, n = this.printNeed(c, g.total); p < n; p++) out.add(p);
      }
    }
    if (out.size === 0) return [];
    if (g.total === undefined) return [0]; // the first page tells the total; others follow
    const count = pageCount(g.total, g.pageSize);
    const pages = [...out].filter((p) => p >= 0 && p < count).sort((a, b) => a - b);
    return g.cursor ? this.reachable(g, g.cursor, pages) : pages;
  }

  /**
   * A cursor source is read in order: the pages up to the TAIL (the last page that can be asked). On screen the tail itself is read only when a window reaches it
   * (the last loaded row or the loading row is visible; `ensureRange` clamps a window to the virtual
   * total), so one next page at a time. Print reads the pages it needs, in order.
   */
  private reachable(g: Group, chain: CursorChain, pages: number[]): number[] {
    const tail = cursorTail(chain);
    if (g.kind !== "paged") return pages.filter((p) => p <= tail);
    const out = pages.filter((p) => p < tail);
    for (const c of g.consumers) {
      if (c.demand && c.windowPages().last >= tail) {
        // the end of the data (nothing past the tail) was reached with the tail itself
        if (!out.includes(tail) && (chain.pager.end === undefined || pages.includes(tail)))
          out.push(tail);
        break;
      }
    }
    return out.sort((a, b) => a - b);
  }

  /** Pages a print consumer needs: page 0 (the total) plus those covering its normalised maxRows. */
  private printNeed(c: Consumer, total: number | undefined): number {
    return Math.max(1, this.printPages(c, total));
  }

  /**
   * Forgets the failed pages a "full" consumer needs, so that the next pump asks for them again.
   * Removing them (not only restarting them) leaves the consumer healthy, so the pages that do not
   * fit in one round of PRINT_FETCH_CONCURRENCY are asked for later instead of aborting the round.
   */
  private dropFailed(g: Group, c: Consumer): void {
    const need = this.printNeed(c, g.total);
    if (g.cursor && [...g.cursor.changed].some((page) => page < need)) {
      this.restart(g);
      return;
    }
    const dropped: [number, PageEntry][] = [];
    for (const [page, e] of g.entries)
      if (page < need && e.status === "failed") dropped.push([page, e]);
    for (const [page, e] of dropped) {
      if (e.rows) {
        // Reading on failed: the rows before it stay, and the pump reads on again.
        e.status = "loaded";
        e.error = undefined;
      } else g.entries.delete(page);
    }
    if (dropped.length > 0) this.bump(g);
  }

  private printHealthy(g: Group, c: Consumer): boolean {
    for (let p = 0, n = this.printNeed(c, g.total); p < n; p++) {
      const e = g.entries.get(p);
      if (e?.status === "failed" && !this.covers(g, p, e, c.maxRows)) return false;
    }
    return true;
  }

  /** Whether the rows held of a page are all that a cap of `limit` rows shows of it. */
  private covers(g: Group, page: number, e: PageEntry, limit: number): boolean {
    const need = Math.min(limit, g.total ?? limit) - page * g.pageSize;
    return e.rows !== undefined && e.rows.length >= Math.min(g.pageSize, need);
  }

  /**
   * How many rows of a page to read next in a print or "full" cursor group: up to the smallest cap that
   * is not covered yet, so a call that only a larger cap needs cannot fail the others. Undefined: none.
   */
  private rowsToRead(g: Group, page: number): number | undefined {
    const e = g.entries.get(page);
    let rows: number | undefined;
    for (const c of g.consumers) {
      if (!c.demand || page >= this.printNeed(c, g.total) || !this.printHealthy(g, c)) continue;
      if (e && this.covers(g, page, e, c.maxRows)) continue;
      const need = Math.max(1, Math.min(g.pageSize, c.maxRows - page * g.pageSize));
      rows = Math.min(rows ?? need, need);
    }
    return rows;
  }

  /** A loaded page with fewer rows than the CURRENT total allows (the total grew after it loaded). */
  private isShort(g: Group, page: number, e: PageEntry): boolean {
    if (e.status !== "loaded" || !e.rows || g.total === undefined || g.cursor) return false;
    return e.rows.length < Math.max(0, Math.min(g.pageSize, g.total - page * g.pageSize));
  }

  private needsRows(g: Group, page: number): boolean {
    if (g.kind === "paged") return true;
    for (const c of g.consumers) if (c.demand && page < this.printPages(c, g.total)) return true;
    return false;
  }

  private initiator(g: Group, page: number): string {
    for (const c of g.consumers) {
      if (!c.demand) continue;
      if (g.kind !== "paged") {
        if (page < this.printNeed(c, g.total)) return c.blockId;
        continue;
      }
      const w = c.windowPages();
      if (page >= w.first && page <= w.last) return c.blockId;
    }
    for (const c of g.consumers) return c.blockId;
    return "";
  }

  private pump(g: Group, retry?: ReadonlySet<number>): void {
    if (this.groups.get(g.key) !== g) return;
    let wanted = this.wanted(g);
    // A page that failed as changed, asked again or entered again after it was evicted: start over.
    const changed = g.cursor?.changed;
    if (changed && wanted.some((p) => retry?.has(p) && changed.has(p))) {
      this.restart(g);
      wanted = this.wanted(g);
    }
    const wantedSet = new Set(wanted);
    // A cursor group aborts what it drops after the new pages joined: they may wait for the same call.
    const dropped: PageEntry[] = [];
    // oxlint-disable-next-line unicorn/no-useless-spread -- snapshot: the collection can be changed while it is iterated (callbacks unsubscribe, the loop body deletes)
    for (const [page, e] of [...g.entries]) {
      // A page in flight inside the kept margin of any window is not aborted by a small scroll
      // (the same margin as eviction); it is delivered and evicted later if nobody comes back.
      if (
        e.status === "loading" &&
        !wantedSet.has(page) &&
        !(g.kind === "paged" && this.inKeptMargin(g, page))
      ) {
        if (g.cursor) dropped.push(e);
        else e.controller.abort();
        g.entries.delete(page);
      }
    }
    for (const page of wanted) {
      if (g.kind !== "paged") {
        let loading = 0;
        for (const e of g.entries.values()) if (e.status === "loading") loading++;
        if (loading >= PRINT_FETCH_CONCURRENCY) break;
      }
      const e = g.entries.get(page);
      if (!e) this.start(g, page);
      else if (e.status === "failed" && retry?.has(page)) this.start(g, page);
      else if (retry?.has(page) && this.isShort(g, page, e)) this.start(g, page); // the total grew after it loaded
      else if (e.status === "loaded" && e.rows === undefined && this.needsRows(g, page))
        this.start(g, page);
      else if (
        g.cursor &&
        g.kind !== "paged" &&
        e.status === "loaded" &&
        e.rows &&
        this.rowsToRead(g, page) !== undefined
      )
        this.start(g, page); // read for a smaller cap: read on
    }
    for (const e of dropped) e.controller.abort();
    if (g.cursor && g.kind !== "paged") this.confirmMore(g, g.cursor);
  }

  /**
   * A print or "full" group at its row cap: whether rows follow is part of what it shows, so it reads on
   * until that is known. One question at a time.
   */
  private confirmMore(g: Group, chain: CursorChain): void {
    let needed: Consumer | undefined;
    for (const c of g.consumers) {
      if (!c.demand || !this.printHealthy(g, c)) continue;
      if (chain.pager.moreAfter(c.maxRows) !== "unknown" || chain.unanswered.has(c.maxRows))
        continue;
      let loaded = g.total !== undefined && c.maxRows <= g.total;
      for (let p = 0, n = this.printNeed(c, g.total); loaded && p < n; p++) {
        const e = g.entries.get(p);
        loaded = e !== undefined && (e.status === "loaded" || this.covers(g, p, e, c.maxRows));
      }
      if (!loaded) continue;
      if (chain.confirm?.count === c.maxRows) return;
      needed ??= c;
    }
    chain.confirm?.controller.abort();
    chain.confirm = undefined;
    if (!needed) return;
    const { maxRows: count, blockId } = needed;
    const controller = new AbortController();
    chain.confirm = { count, controller };
    const settled = (): boolean => {
      if (this.groups.get(g.key) !== g || chain.confirm?.controller !== controller) return false;
      chain.confirm = undefined;
      return true;
    };
    chain.pager.hasMore(
      count,
      controller.signal,
      () => {
        if (!settled()) return;
        g.total = cursorTotal(chain);
        this.bump(g);
        this.pump(g);
        this.notify(g);
      },
      (error, call) => {
        if (!settled()) return;
        // Every row up to the cap is here and a cursor follows: only the question failed. The rows
        // stay, more follow in an unknown number, and it is not asked again.
        chain.unanswered.add(count);
        this.report(g, blockId, error, call);
        this.bump(g);
        this.pump(g);
        this.notify(g);
      },
    );
  }

  private start(g: Group, page: number): void {
    const previous = g.entries.get(page);
    const blockId = this.initiator(g, page);
    const bounded = g.cursor !== undefined && g.kind !== "paged";
    const limit = bounded ? this.rowsToRead(g, page) : undefined;
    const entry: PageEntry = {
      status: "loading",
      rows: bounded ? previous?.rows : undefined,
      rowStates: undefined,
      error: undefined,
      controller: new AbortController(),
      blockId,
    };
    g.entries.set(page, entry);
    if (previous) {
      this.bump(g);
    }
    if (g.cursor) {
      this.startCursor(g, g.cursor, page, entry, limit);
      return;
    }
    const { sourceKey, pageSize, sort, filters } = g;
    const seed = this.seedFor({ sourceKey, page, pageSize, sort, filters }, g.kind, false);
    if (seed) seed.used = true;
    const resolver = seed
      ? () => Promise.resolve(seed.result)
      : resolverOf(this.options, g.sourceKey);
    if (!resolver) {
      this.fail(g, page, entry, new MissingResolverError(g.sourceKey));
      return;
    }
    const query: ResolverQuery = {
      sourceKey: g.sourceKey,
      page,
      pageSize: g.pageSize,
      ...(g.sort.length > 0 ? { sort: g.sort.map((s) => ({ ...s })) } : {}),
      purpose: g.kind === "print" ? "print" : "screen",
      ...(g.filters.length > 0 ? { filters: structuredClone(g.filters) } : {}),
      signal: entry.controller.signal,
    };
    let promise: Promise<ResolverResult>;
    try {
      promise = Promise.resolve(resolver(query));
    } catch (error) {
      promise = Promise.reject(error);
    }
    promise.then(
      (result) => this.onResult(g, page, entry, result),
      (error) => this.onFailure(g, page, entry, error),
    );
  }

  /** `limit`: how many rows of the page are needed (all of them when undefined). */
  private startCursor(
    g: Group,
    chain: CursorChain,
    page: number,
    entry: PageEntry,
    limit: number | undefined,
  ): void {
    if (!cursorResolverOf(this.options, g.sourceKey)) {
      this.fail(g, page, entry, new MissingResolverError(g.sourceKey));
      return;
    }
    chain.pager.read(
      page,
      entry.controller.signal,
      (result) => this.onCursorPage(g, chain, page, entry, result),
      (error, call) => {
        if (error instanceof CursorChangedError) chain.changed.add(page);
        this.onFailure(g, page, entry, error, call);
      },
      limit,
    );
  }

  private onCursorPage(
    g: Group,
    chain: CursorChain,
    page: number,
    entry: PageEntry,
    result: CursorPage,
  ): void {
    if (!this.isCurrent(g, page, entry)) return; // stale (aborted, evicted, group gone): dropped
    chain.changed.delete(page);
    entry.status = "loaded";
    entry.rows = result.rows;
    g.total = cursorTotal(chain);
    for (const [datasetKey, m] of this.members(g))
      this.validateRows(datasetKey, m.columns, result.rows, m.blockId);
    if (g.kind !== "paged" && !this.needsRows(g, page)) entry.rows = undefined;
    this.bump(g);
    const entering = this.walkAhead(g);
    if (entering.size > 0) this.evict(g);
    this.pump(g, entering);
    this.notify(g);
  }

  private isCurrent(g: Group, page: number, entry: PageEntry): boolean {
    return (
      this.groups.get(g.key) === g &&
      g.entries.get(page) === entry &&
      !entry.controller.signal.aborted
    );
  }

  private onResult(g: Group, page: number, entry: PageEntry, result: ResolverResult): void {
    if (!this.isCurrent(g, page, entry)) return; // stale (aborted, evicted, group gone): dropped
    const parsed = normalizeResult(result, g.pageSize);
    if (parsed instanceof Error) {
      this.onFailure(g, page, entry, parsed);
      return;
    }
    // A short page (fewer rows than the announced total allows) is decided here, once, as a
    // failed page: the existing retry paths refetch it.
    const expected = Math.max(0, Math.min(g.pageSize, parsed.total - page * g.pageSize));
    if (parsed.rows.length < expected) {
      this.onFailure(
        g,
        page,
        entry,
        new Error(
          `The resolver returned ${parsed.rows.length} rows for page ${page}, but its total (${parsed.total}) requires ${expected}`,
        ),
      );
      return;
    }
    entry.status = "loaded";
    entry.rows = parsed.rows;
    g.total = parsed.total;
    // Pages are shared per sourceKey, but cells are checked against EACH dataset's own columns.
    for (const [datasetKey, m] of this.members(g))
      this.validateRows(datasetKey, m.columns, parsed.rows, m.blockId);
    if (g.kind !== "paged" && !this.needsRows(g, page)) entry.rows = undefined; // only the total was wanted
    this.bump(g);
    this.pump(g);
    this.notify(g);
  }

  private onFailure(g: Group, page: number, entry: PageEntry, error: unknown, call?: object): void {
    if (!this.isCurrent(g, page, entry)) return; // aborted requests are never failures
    this.fail(g, page, entry, error, call);
    if (g.kind !== "paged") this.pump(g); // pages nobody healthy needs any more are aborted
    this.notify(g);
  }

  private fail(g: Group, page: number, entry: PageEntry, error: unknown, call?: object): void {
    entry.status = "failed";
    entry.error = error;
    this.bump(g);
    this.report(g, entry.blockId, error, call);
  }

  /** Tells the app why a read failed. `call`: a cursor call, told once however many waited for it. */
  private report(g: Group, blockId: string, error: unknown, call?: object): void {
    if (error instanceof MissingResolverError) {
      for (const [datasetKey, m] of this.members(g))
        this.reportMissingResolver(datasetKey, g.sourceKey, m.blockId);
      return;
    }
    if (error instanceof CursorError) {
      for (const [datasetKey, m] of this.members(g))
        this.reportCursor(error, datasetKey, g.sourceKey, m.blockId);
      return;
    }
    if (call) {
      if (this.toldCalls.has(call)) return;
      this.toldCalls.add(call);
    }
    this.tellResolverError(blockId, g.sourceKey, error);
  }

  private tellResolverError(blockId: string, sourceKey: string, error: unknown): void {
    try {
      this.options.onResolverError(blockId, sourceKey, error);
    } catch {
      // a throwing callback must not break the store
    }
  }

  /** The datasets (and one block of each) that currently use a group's pages. */
  private members(g: Group): Map<string, { columns: readonly Column[]; blockId: string }> {
    const out = new Map<string, { columns: readonly Column[]; blockId: string }>();
    for (const c of g.consumers) {
      if (out.has(c.datasetKey)) continue;
      const ds = this.dataset(c.datasetKey);
      if (ds?.type === "ref") out.set(c.datasetKey, { columns: ds.columns, blockId: c.blockId });
    }
    return out;
  }

  /** `cursor_invalid` / `cursor_repeated`: the reading stopped at a cursor the store refused. */
  private reportCursor(
    error: CursorError,
    datasetKey: string,
    sourceKey: string,
    blockId: string,
  ): void {
    this.reportOnce({
      code: error.code,
      severity: "warning",
      category: "semantic",
      path: ["datasets", datasetKey, "paging"],
      message: `Dataset "${datasetKey}" (source "${sourceKey}"): ${error.message}; reading stopped there.`,
      ...(blockId ? { blockId } : {}),
    });
  }

  private reportMissingResolver(datasetKey: string, sourceKey: string, blockId: string): void {
    this.reportOnce({
      code: "resolver_missing",
      severity: "error",
      category: "semantic",
      path: ["datasets", datasetKey, "sourceKey"],
      message: `Dataset "${datasetKey}" needs the resolver "${sourceKey}", but none is registered; its blocks cannot show data.`,
      ...(blockId ? { blockId } : {}),
    });
  }

  private bump(g: Group): void {
    g.version = g.dataVersion = ++this.clock;
  }

  private notify(g: Group): void {
    const called = new Set<() => void>();
    // oxlint-disable-next-line unicorn/no-useless-spread -- snapshot: the collection can be changed while it is iterated (callbacks unsubscribe, the loop body deletes)
    for (const c of [...g.consumers]) if (c.attached) c.emit(called);
  }

  private evict(g: Group): void {
    if (g.kind !== "paged") return;
    // oxlint-disable-next-line unicorn/no-useless-spread -- snapshot: the collection can be changed while it is iterated (callbacks unsubscribe, the loop body deletes)
    for (const [page, e] of [...g.entries]) {
      if (e.status === "loading") continue; // pump aborts the ones nobody keeps
      if (!this.inKeptMargin(g, page)) {
        g.entries.delete(page);
        g.dataVersion = ++this.clock;
      }
    }
  }

  // -------------------------------------------------------------------------
  // operations behind the ref state
  // -------------------------------------------------------------------------

  private liveGroup(c: Consumer): Group | undefined {
    return c.group && this.groups.get(c.group.key) === c.group && c.group.consumers.has(c)
      ? c.group
      : undefined;
  }

  ensureRange(c: Consumer, start: number, end: number): void {
    if (c.kind !== "paged") return;
    // Public API: normalise the bounds (NaN / negative / infinite / huge) and cap the span.
    const s = Math.floor(bound(start, 0));
    const e = Math.max(
      s + 1,
      Math.ceil(bound(end, end === Number.POSITIVE_INFINITY ? Number.MAX_SAFE_INTEGER : s + 1)),
    );
    let first = pageOf(s, c.pageSize);
    let last = Math.min(pageOf(e - 1, c.pageSize), first + MAX_RANGE_PAGES - 1);
    const g = this.liveGroup(c);
    if (g?.total !== undefined && g.total > 0) {
      const lastPage = pageCount(g.total, g.pageSize) - 1;
      last = Math.min(last, lastPage);
      first = Math.min(first, last);
    }
    // The snapshot is read-only: remember the range and apply it when the screen purpose returns
    // (the table's effect runs before the block flips the purpose back).
    if (c.purpose !== "screen") c.pendingWindow = { first, last };
    else this.applyWindow(c, { first, last });
  }

  private applyWindow(c: Consumer, asked: { first: number; last: number }): void {
    const before = c.windowPages();
    const g = this.liveGroup(c);
    const next = g ? this.clampToTail(g, asked) : asked;
    c.asked = asked;
    c.window = next;
    if (!g) return; // not attached yet: remembered, applied on attach
    const entering = new Set<number>();
    for (let p = next.first; p <= next.last; p++)
      if (p < before.first || p > before.last) entering.add(p);
    this.evict(g);
    this.pump(g, entering);
    this.notify(g);
  }

  retry(c: Consumer): void {
    if (c.kind === "print" || c.purpose !== "screen") return;
    const ds = this.dataset(c.datasetKey);
    if (ds?.type === "url" || ds?.type === "none") {
      if (this.urls.get(c.datasetKey)?.status !== "failed") return;
      this.urls.delete(c.datasetKey);
      this.fetchWhole(c, ds);
      return;
    }
    const g = this.liveGroup(c);
    if (!g) return;
    if (c.kind === "full") {
      // As on attach: forget the failed pages it needs, so the pump asks for them again.
      this.dropFailed(g, c);
      this.pump(g, this.windowSet(c));
      this.notify(g);
      return;
    }
    const pages = this.windowSet(c);
    if (g.total === undefined) pages.add(0);
    const failed: number[] = [];
    for (const [page, e] of g.entries) if (e.status === "failed") failed.push(page);
    const chain = g.cursor;
    this.pump(g, pages);
    // A group started over holds none of the failed pages: page 0 of the new read stands for them.
    c.restarted =
      g.cursor === chain ? failed.filter((page) => g.entries.get(page)?.status === "loading") : [0];
    this.notify(g);
  }

  /** What the pages of the last retry are doing now: judged from the pages, whatever is rendered. */
  retryOutcome(c: Consumer): RetryOutcome {
    const url = this.urls.get(c.datasetKey);
    if (url)
      return url.status === "loading" ? "waiting" : url.status === "failed" ? "failed" : "done";
    const g = this.liveGroup(c);
    if (!g) return "done";
    let failed = false;
    for (const page of c.restarted) {
      const status = g.entries.get(page)?.status;
      if (status === "loading") return "waiting";
      if (status === "failed") failed = true;
    }
    return failed ? "failed" : "done";
  }

  getRow(c: Consumer, index: number): RowState {
    const g = this.liveGroup(c) ?? this.groupOf(c);
    if (!g || !Number.isInteger(index) || index < 0) return PENDING;
    if (g.total !== undefined && index >= g.total) return PENDING;
    let entry = g.entries.get(pageOf(index, g.pageSize));
    // Past a failed tail nothing can be asked (the cursor of the next page was never read): those rows
    // are failed too, so the table shows the retry button instead of loading rows forever.
    if (!entry && g.cursor && pageOf(index, g.pageSize) > cursorTail(g.cursor)) {
      const tail = g.entries.get(cursorTail(g.cursor));
      if (tail?.status === "failed") entry = tail;
    }
    if (!entry || entry.status === "loading") return PENDING;
    if (entry.status === "failed")
      return (entry.failedState ??= { state: "failed", error: entry.error });
    const offset = index - pageOf(index, g.pageSize) * g.pageSize;
    const row = entry.rows?.[offset];
    // Short pages fail at ingestion; this only covers a total that grew after the page loaded.
    if (!row)
      return (entry.shortState ??= {
        state: "failed",
        error: new Error("The page holds fewer rows than the dataset total now announces"),
      });
    const states = (entry.rowStates ??= []);
    return (states[offset] ??= { state: "loaded", row });
  }

  /** The group a consumer would use, even before it attaches (a read never adds a live group). */
  private groupOf(c: Consumer): Group | undefined {
    const ds = this.dataset(c.datasetKey);
    if (ds?.type !== "ref") return undefined;
    const key = groupKey(c, ds.sourceKey, ds.cursor);
    return this.groups.get(key) ?? this.prepare(c, ds.sourceKey, ds.cursor, key);
  }

  // -------------------------------------------------------------------------
  // reading states (pure: no fetching, no reporting)
  // -------------------------------------------------------------------------

  read(c: Consumer, purpose: Purpose, maxRows: number, partial = false): DatasetState | undefined {
    const ds = this.dataset(c.datasetKey);
    if (!ds) return undefined;
    if (ds.type === "url" || ds.type === "none")
      return this.readUrl(c, ds, purpose, maxRows, partial);
    return ds.type === "inline"
      ? this.readInline(c, ds, purpose, maxRows)
      : this.readRef(c, ds, purpose, maxRows, partial);
  }

  /** Not for an export, whose rows go to the caller: these arrays are shared between draws. */
  private drawnRowsOf(rows: Row[], replica: DataRequest["replica"]): Row[] {
    if (!replica) return rows;
    let byColumn = this.replicaGroups.get(rows);
    if (!byColumn) this.replicaGroups.set(rows, (byColumn = new Map()));
    let group = byColumn.get(replica.by);
    if (!group) byColumn.set(replica.by, (group = groupReplicaRows(rows, replica.by)));
    return group(replica.value);
  }

  private sortedInline(c: Consumer, ds: { columns: Column[]; rows: Row[] }): InlineResult {
    // The consumer's filtered, transformed, then sorted rows (m3.md 3.14, A-14: the filters of M2 run
    // first, then the block's transform: filter, sort, limit, pick; then the table's own sort). A result lives as long as a consumer holds it
    // (the consumer keeps a strong reference); the shared map only holds WeakRefs, so a live entry
    // can never be evicted and a dead one is collected. Same (dataset, locale, sort, filters, transform)
    // across consumers still shares one array.
    const memoKey = `${this.locale ?? ""}\u0000${sortKey(c.orderBy)}\u0000${c.filterKey}\u0000${c.transformKey}\u0000${c.replica ? JSON.stringify(c.replica) : ""}`;
    if (c.inlineSorted?.memoKey === memoKey) return c.inlineSorted.result;
    const shared = `${c.datasetKey}\u0000${memoKey}`;
    let result = this.inlineSorted.get(shared)?.deref();
    if (!result) {
      const filtered = filterRows(this.drawnRowsOf(ds.rows, c.replica), ds.columns, c.filters);
      // `pick` narrows only the columns that are shown; the rows keep every cell, and the sort below
      // reads the dataset's own columns, so a group key that `pick` hides still orders the rows.
      const kept = applyTransform({ columns: ds.columns, rows: filtered }, c.transform, {
        locale: this.locale,
      });
      const sorted = sortRows(kept.rows, ds.columns, c.orderBy, { locale: this.locale });
      result = { ...sorted, columns: kept.columns as Column[] };
      if (this.inlineSorted.size >= 32)
        for (const [k, ref] of this.inlineSorted)
          if (ref.deref() === undefined) this.inlineSorted.delete(k);
      this.inlineSorted.set(shared, new WeakRef(result));
      this.scheduleMismatch(c.datasetKey, ds.columns, result.mismatchColumns, c.blockId);
    }
    c.inlineSorted = { memoKey, result };
    return result;
  }

  private readInline(
    c: Consumer,
    ds: { columns: Column[]; rows: Row[] },
    purpose: Purpose,
    maxRows: number,
  ): DatasetState {
    const { rows, columns } = this.sortedInline(c, ds);
    if (purpose === "screen") {
      return c.memo("screen", [rows, columns], () => {
        const state: InlineDatasetState = {
          kind: "inline",
          status: rows.length > 0 ? "ready" : "empty",
          columns,
          rows,
          total: rows.length,
          sort: c.sort,
          setSort: c.setSortFn,
        };
        if (columns !== ds.columns) registerAllColumns(state, ds.columns);
        return state;
      }) as DatasetState;
    }
    const limit = Math.max(0, maxRows);
    return c.memo(`print:${limit}`, [rows, columns], () => {
      const slice = limit >= rows.length ? rows : rows.slice(0, limit);
      const missing = findMismatchColumns(
        slice,
        ds.columns,
        this.reportedColumns.get(c.datasetKey),
      );
      if (missing.length > 0) this.scheduleMismatch(c.datasetKey, ds.columns, missing, c.blockId);
      const state: PrintDatasetState = {
        kind: "print",
        status: rows.length === 0 ? "empty" : "ready",
        columns,
        rows: slice,
        total: rows.length,
        omitted: rows.length - slice.length,
        complete: true,
      };
      if (columns !== ds.columns) registerAllColumns(state, ds.columns);
      return state;
    }) as DatasetState;
  }

  private readRef(
    c: Consumer,
    ds: { columns: Column[]; sourceKey: string },
    purpose: Purpose,
    maxRows: number,
    partial: boolean,
  ): DatasetState {
    const g = this.groupOf(c);
    if (purpose === "screen") {
      return c.memo("screen", [g?.version ?? 0], () => {
        const total = g?.total;
        const first = g?.entries.get(0);
        const status: RefDatasetState["status"] =
          total === undefined
            ? first?.status === "failed"
              ? "error"
              : "loading"
            : total === 0
              ? "empty"
              : "ready";
        const state: RefDatasetState = {
          kind: "ref",
          status,
          columns: ds.columns,
          total,
          sort: c.sort,
          setSort: c.setSortFn,
          getRow: c.getRow,
          ensureRange: c.ensureRange,
          retry: c.retry,
          ...(status === "error" ? { error: first?.error } : {}),
        };
        registerRetryProbe(state, () => this.retryOutcome(c));
        return state;
      }) as DatasetState;
    }
    const limit = Math.max(0, maxRows);
    if (purpose === "snapshot") {
      return c.memo(`snapshot:${limit}`, [g?.dataVersion ?? 0], () =>
        this.snapshotState(g, ds.columns, limit),
      ) as DatasetState;
    }
    const printed = c.memo(`print:${limit}`, [g?.version ?? 0], () => {
      const state = this.printState(g, ds.columns, limit);
      if (c.kind === "full" && state.status === "error") registerFullRetry(state, c.retry);
      return state;
    }) as PrintDatasetState;
    if (!partial || printed.status === "ready" || printed.status === "empty") return printed;
    return c.memo(`partial:${limit}`, [g?.version ?? 0], () =>
      this.snapshotState(g, ds.columns, limit),
    ) as DatasetState;
  }

  /** Synchronous view: rows already in the screen cache, contiguous from index 0, up to maxRows. */
  private snapshotState(g: Group | undefined, columns: Column[], limit: number): PrintDatasetState {
    const rows: Row[] = [];
    const total = g?.total;
    if (g && total !== undefined) {
      // Cut to min(maxRows, total), and each page to the rows its announced size allows
      // (a naive resolver may return more rows than the total says).
      const cap = Math.min(limit, total);
      for (let page = 0; rows.length < cap; page++) {
        const e = g.entries.get(page);
        if (!e?.rows) break;
        const allowed = Math.max(0, Math.min(g.pageSize, total - page * g.pageSize));
        const n = Math.min(e.rows.length, allowed);
        for (let i = 0; i < n && rows.length < cap; i++) rows.push(e.rows[i] as Row);
        if (n < allowed) break; // a hole: stop at the first missing row
      }
    }
    const first = g?.entries.get(0);
    const status: PrintDatasetState["status"] =
      total === undefined
        ? first?.status === "failed"
          ? "error"
          : "loading"
        : total === 0
          ? "empty"
          : "ready";
    const exact = g === undefined || totalIsExact(g);
    const state: PrintDatasetState = {
      kind: "print",
      status,
      columns,
      rows,
      total: exact ? (total ?? 0) : rows.length,
      omitted: Math.max(0, (total ?? 0) - rows.length),
      complete: false,
      ...(status === "error" ? { error: first?.error } : {}),
    };
    if (!exact && state.omitted > 0) registerOmittedUnknown(state);
    return state;
  }

  private printState(g: Group | undefined, columns: Column[], limit: number): PrintDatasetState {
    const loading: PrintDatasetState = {
      kind: "print",
      status: "loading",
      columns,
      rows: [],
      total: 0,
      omitted: 0,
      complete: true,
    };
    if (!g) return loading;
    const total = g.total;
    const first = g.entries.get(0);
    if (total === undefined)
      return first?.status === "failed"
        ? { ...loading, status: "error", error: first.error }
        : loading;
    if (total === 0) return { ...loading, status: "empty" };
    const need = Math.min(limit, total);
    const count = need <= 0 ? 0 : pageCount(need, g.pageSize);
    for (let page = 0; page < count; page++) {
      const e = g.entries.get(page);
      if (e?.status === "failed" && !this.covers(g, page, e, limit))
        return { ...loading, status: "error", total, error: e.error };
    }
    const rows: Row[] = [];
    for (let page = 0; page < count; page++) {
      const e = g.entries.get(page);
      if (!e?.rows || (g.cursor && !this.covers(g, page, e, limit))) return { ...loading, total };
      for (const row of e.rows) rows.push(row); // a loop: no spread arguments, nothing can overflow the stack
    }
    // At the cap it is not ready before it is known whether rows follow (`confirmMore`).
    if (
      g.cursor &&
      limit <= rows.length &&
      g.cursor.pager.moreAfter(limit) === "unknown" &&
      !g.cursor.unanswered.has(limit)
    )
      return { ...loading, total };
    const slice = rows.length > need ? rows.slice(0, need) : rows;
    const exact = totalIsExact(g);
    const state: PrintDatasetState = {
      kind: "print",
      status: "ready",
      columns,
      rows: slice,
      total: exact ? total : slice.length,
      omitted: total - slice.length,
      complete: true,
    };
    // The total is rows read + 1: `omitted` only says there is more, never how much.
    if (!exact && state.omitted > 0) registerOmittedUnknown(state);
    return state;
  }

  // -------------------------------------------------------------------------
  // diagnostics (R2): never during render
  // -------------------------------------------------------------------------

  private reportOnce(d: RendererDiagnostic): void {
    const key = `${d.code}|${d.path.join(".")}`;
    if (this.reported.has(key)) return;
    this.reported.add(key);
    try {
      this.options.report(d);
    } catch {
      // a throwing callback must not break the store
    }
  }

  private reportCut(code: RendererDiagnostic["code"], datasetKey: string, message: string): void {
    this.reportOnce({
      code,
      severity: "warning",
      category: "semantic",
      path: ["datasets", datasetKey, "rows"],
      message,
    });
  }

  private reportMismatch(
    datasetKey: string,
    columns: readonly Column[],
    index: number,
    blockId: string,
  ): void {
    let done = this.reportedColumns.get(datasetKey);
    if (!done) this.reportedColumns.set(datasetKey, (done = new Set()));
    if (done.has(index)) return;
    done.add(index);
    const column = columns[index];
    if (!column) return;
    this.reportOnce({
      code: "cell_type_mismatch",
      severity: "warning",
      category: "semantic",
      path: ["datasets", datasetKey, "columns", index],
      message: `Dataset "${datasetKey}": column "${column.key}" has cells that do not match its type "${column.type}"; they are shown as missing.`,
      ...(blockId ? { blockId } : {}),
    });
  }

  /** Called from callbacks (page loaded, subscribe). */
  private validateRows(
    datasetKey: string,
    columns: readonly Column[],
    rows: readonly Row[],
    blockId: string,
  ): void {
    for (const i of findMismatchColumns(rows, columns, this.reportedColumns.get(datasetKey)))
      this.reportMismatch(datasetKey, columns, i, blockId);
  }

  private validateHead(
    datasetKey: string,
    columns: readonly Column[],
    rows: readonly Row[],
    blockId: string,
  ): void {
    if (this.headValidated.has(datasetKey)) return;
    this.headValidated.add(datasetKey);
    this.validateRows(
      datasetKey,
      columns,
      rows.length > INLINE_VALIDATE_ROWS ? rows.slice(0, INLINE_VALIDATE_ROWS) : rows,
      blockId,
    );
  }

  /** Mismatches found while computing a state (render): reported later, from a scheduled callback. */
  private scheduleMismatch(
    datasetKey: string,
    columns: readonly Column[],
    indexes: number[],
    blockId: string,
  ): void {
    const done = this.reportedColumns.get(datasetKey);
    const fresh = indexes.filter((i) => !done?.has(i));
    if (fresh.length === 0) return;
    this.pendingMismatch.push({ datasetKey, columns, indexes: fresh, blockId });
    if (this.mismatchScheduled) return;
    this.mismatchScheduled = true;
    this.scheduler.microtask(() => {
      this.mismatchScheduled = false;
      for (const p of this.pendingMismatch.splice(0))
        for (const i of p.indexes) this.reportMismatch(p.datasetKey, p.columns, i, p.blockId);
    });
  }
}
