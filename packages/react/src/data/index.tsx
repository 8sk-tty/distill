// Data layer entry (T1.4): thin React wrappers over the React-free store in ./store.ts.
import type { Row } from "../types.ts";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from "react";
import type {
  CollectRows,
  DataRequest,
  DataStoreOptions,
  UseDataset,
} from "../internal/contracts.ts";
import { RenderContext, useRenderContext } from "../renderer/context.ts";
import type { SortSpec } from "../types.ts";
import { bulkDatasets, bulkKey, NO_DATASETS, type BulkDatasets } from "./bulk.ts";
import { consumerKey } from "./keys.ts";
import { resolveStore, type DataStore } from "./store.ts";

const DataContext = createContext<DataStore | null>(null);

/** useLayoutEffect warns on the server in React 18; the store only needs the update before passive effects. */
const useIsomorphicLayoutEffect = typeof window === "undefined" ? useEffect : useLayoutEffect;

const noopUnsubscribe = () => {};
const noopSubscribe = () => noopUnsubscribe;
const noState = () => undefined;
const noDatasets = () => NO_DATASETS;

/**
 * One store per `datasets` object identity (= per parsed document). `resolvers`,
 * `onResolverError` and `report` are read through the store's latest-ref at call time: a new
 * identity of any of them causes no refetch and no new store (R1).
 */
export function DataProvider({
  options,
  children,
}: {
  options: DataStoreOptions;
  children: ReactNode;
}) {
  // Sort strings with the renderer's effective locale (deterministic across machines). Outside a
  // renderer the store falls back to a fixed default locale.
  let locale: string | undefined;
  try {
    // oxlint-disable-next-line react/rules-of-hooks, react/hooks -- useRenderContext calls useContext before it throws, so the hook order is the same on every render; the catch only covers "outside a renderer"
    locale = useRenderContext().formatters.locale;
  } catch {
    locale = undefined;
  }
  // The store lives in React state and is derived from the `datasets` identity by a pure function.
  // Nothing is written to a ref during render, so a discarded concurrent render cannot replace the
  // store the committed tree is using (setState during render of the own component is the
  // sanctioned "derive state from props" pattern: React re-renders immediately with the new value).
  const [held, setHeld] = useState(() => resolveStore(undefined, options, { locale }));
  const next = resolveStore(held, options, { locale });
  if (next !== held) setHeld(next);
  const store: DataStore = next.store;
  useIsomorphicLayoutEffect(() => {
    store.setOptions(options);
    store.setLocale(locale);
  }, [store, options, locale]);
  return <DataContext.Provider value={store}>{children}</DataContext.Provider>;
}

const noProvider: CollectRows = () =>
  Promise.reject(new Error("useCollectRows needs a DataProvider"));

/** The rows of a dataset of the surrounding provider, for an export (ADR 0002 D-6). */
export function useCollectRows(): CollectRows {
  return useContext(DataContext)?.collectRows ?? noProvider;
}

/**
 * Subscribes the calling block to its dataset. The consumer is keyed by VALUE (block, dataset,
 * sort, filters, print maxRows): the frame builds a new request, `sort` array and `setSort` on every
 * render, none of which may restart anything. Subscribing happens in the effect phase through
 * `useSyncExternalStore`, so a discarded render fetches nothing and StrictMode's simulated
 * unmount / remount makes one resolver call per page.
 */
export const useDataset: UseDataset = (request) => {
  const store = useContext(DataContext);
  const setSortRef = useRef<((sort: SortSpec[]) => void) | undefined>(request?.setSort);
  useIsomorphicLayoutEffect(() => {
    setSortRef.current = request?.setSort;
  });
  const stableSetSort = useCallback((sort: SortSpec[]) => setSortRef.current?.(sort), []);

  // A print tree (`target="print"`, the print copy, the page preview) offers no retry. The Ctrl+P
  // snapshot of a screen view has the print target too, but must keep the consumer (keys.ts): a
  // snapshot read offers no retry by itself.
  const printTarget = useContext(RenderContext)?.target === "print";
  const print = printTarget && request?.purpose !== "snapshot";
  const key = request ? consumerKey(request) : undefined;
  const consumer = useMemo(
    () =>
      store && request
        ? store.createConsumer({ ...request, setSort: stableSetSort }, { print })
        : null,
    // Keyed by value on purpose: a new request object with equal values keeps the consumer.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [store, key, print, stableSetSort],
  );

  const purpose = request?.purpose ?? "screen";
  const maxRows = request?.maxRows ?? 0;
  const subscribe = useMemo(
    () => (consumer ? (listener: () => void) => consumer.subscribe(listener) : noopSubscribe),
    [consumer],
  );
  const getSnapshot = consumer ? () => consumer.read(purpose, maxRows) : noState;
  const state = useSyncExternalStore(subscribe, getSnapshot, getSnapshot);

  useEffect(() => {
    consumer?.setPurpose(purpose);
  }, [consumer, purpose]);

  return state;
};

/**
 * The unfiltered rows of a `url` dataset, once a block that reads it has fetched them; `undefined`
 * until then, and for any other dataset. It never starts a fetch.
 */
export function useFetchedRows(datasetId: string): readonly Row[] | undefined {
  const store = useContext(DataContext);
  const subscribe = useCallback(
    (listener: () => void) => store?.subscribeFetched(listener) ?? noopUnsubscribe,
    [store],
  );
  const getSnapshot = () => store?.fetchedRows(datasetId);
  return useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
}

/**
 * What the limits cut from the `url` datasets among `datasetIds`, once their rows are here: the JSON
 * of `[id, rows cut, values blanked, rows in use]` entries (a string, so an unchanged answer is the
 * same snapshot). It never starts a fetch.
 */
export function useUrlCuts(datasetIds: readonly string[]): string {
  const store = useContext(DataContext);
  const subscribe = useCallback(
    (listener: () => void) => store?.subscribeFetched(listener) ?? noopUnsubscribe,
    [store],
  );
  const getSnapshot = () =>
    JSON.stringify(
      datasetIds.flatMap((id) => {
        const cut = store?.cutOf(id);
        const rows = store?.fetchedRows(id);
        return cut && rows ? [[id, cut.rows, cut.values, rows.length]] : [];
      }),
    );
  return useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
}

/**
 * The pre-plan bulk fetch (./bulk.ts): holds one consumer per request while mounted. Keyed by
 * value like `useDataset`; `setSort` of the requests is never called.
 */
export function useBulkDataset(requests: readonly DataRequest[]): BulkDatasets {
  const store = useContext(DataContext);
  const key = bulkKey(requests);
  // `requests` is a new array each render; `key` is its value.
  /* oxlint-disable react-hooks/exhaustive-deps */
  const bulk = useMemo(
    () => (store && requests.length > 0 ? bulkDatasets(store, requests) : null),
    [store, key],
  );
  /* oxlint-enable react-hooks/exhaustive-deps */
  useEffect(() => bulk?.setPurposes(requests.map((r) => r.purpose)));
  const subscribe = bulk?.subscribe ?? noopSubscribe;
  const getSnapshot = bulk?.getSnapshot ?? noDatasets;
  return useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
}
