// Fetches several datasets before any block frame exists (m4.md 3.1: a slide plan needs every
// table's row count, also of slides that are not rendered). React-free; the hook is `useBulkDataset`
// in ./index.tsx. The consumers are ordinary ones, so a block mounted later with the same request
// reads the rows from the shared cache.
import type { DataRequest } from "../internal/contracts.ts";
import type { DatasetState } from "../types.ts";
import { consumerKey } from "./keys.ts";
import type { DataStore, Purpose } from "./store.ts";

export interface BulkDatasets {
  /** Every request has a state that is not "loading" (a failed table is settled: "error"). */
  settled: boolean;
  /** In the order of the requests; undefined for a dataset the document does not have. */
  states: readonly (DatasetState | undefined)[];
}

export const NO_DATASETS: BulkDatasets = { settled: true, states: [] };

/**
 * The identity of a set of requests. `purpose` is left out unless `consumerKey` has it (print):
 * a screen <-> snapshot switch must keep the consumers, or their pages in flight are aborted.
 */
export function bulkKey(requests: readonly DataRequest[]): string {
  return JSON.stringify(requests.map(consumerKey));
}

export function bulkDatasets(store: DataStore, requests: readonly DataRequest[]) {
  const consumers = requests.map((request) => ({
    consumer: store.createConsumer(request),
    request,
  }));
  let last: BulkDatasets = NO_DATASETS;
  let purposes: readonly Purpose[] = requests.map((r) => r.purpose);
  return {
    /** The purposes now, in the order of the requests (same `bulkKey`, so same consumers). */
    setPurposes(next: readonly Purpose[]): void {
      purposes = next;
      consumers.forEach(({ consumer }, i) => consumer.setPurpose(next[i]!));
    },
    subscribe(listener: () => void): () => void {
      // One function for every table: the store calls it once per change, however many tables the
      // change touches. Registering a table can also report a change; those wait for the last one.
      let subscribing = true;
      let missed = false;
      const changed = () => {
        if (subscribing) missed = true;
        else listener();
      };
      const offs = consumers.map(({ consumer }) => consumer.subscribe(changed));
      subscribing = false;
      if (missed) listener();
      return () => {
        for (const off of offs) off();
      };
    },
    /** The same object until a state changes (`useSyncExternalStore`). */
    getSnapshot(): BulkDatasets {
      const states = consumers.map(({ consumer, request }, i) => {
        // A complete request waits for every row, also while a Ctrl+P snapshot is on.
        const purpose = request.complete && purposes[i] === "snapshot" ? "screen" : purposes[i]!;
        return consumer.read(purpose, request.maxRows);
      });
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
