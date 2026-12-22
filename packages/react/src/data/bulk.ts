// Fetches several datasets before any block frame exists (m4.md 3.1: a slide plan needs every
// table's row count, also of slides that are not rendered). React-free; the hook is `useBulkDataset`
// in ./index.tsx. The consumers are ordinary ones, so a block mounted later with the same request
// reads the rows from the shared cache.
import type { DataRequest } from "../internal/contracts.ts";
import type { DatasetState } from "../types.ts";
import type { DataStore } from "./store.ts";

export interface BulkDatasets {
  /** Every request has a state that is not "loading" (a failed table is settled: "error"). */
  settled: boolean;
  /** In the order of the requests; undefined for a dataset the document does not have. */
  states: readonly (DatasetState | undefined)[];
}

export const NO_DATASETS: BulkDatasets = { settled: true, states: [] };

export function bulkDatasets(store: DataStore, requests: readonly DataRequest[]) {
  const consumers = requests.map((request) => ({
    consumer: store.createConsumer(request),
    request,
  }));
  let last: BulkDatasets = NO_DATASETS;
  return {
    subscribe(listener: () => void): () => void {
      const offs = consumers.map(({ consumer }) => consumer.subscribe(listener));
      return () => {
        for (const off of offs) off();
      };
    },
    /** The same object until a state changes (`useSyncExternalStore`). */
    getSnapshot(): BulkDatasets {
      const states = consumers.map(({ consumer, request }) =>
        consumer.read(request.purpose, request.maxRows),
      );
      if (states.length === last.states.length && states.every((s, i) => s === last.states[i]))
        return last;
      last = {
        // A dataset the document does not have gives no state: nothing to wait for.
        settled: states.every((s) => s?.status !== "loading"),
        states,
      };
      return last;
    },
  };
}
