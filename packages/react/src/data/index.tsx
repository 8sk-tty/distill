// STUB (stage 0). Owner from stage 1: T1.4. Keep the exported signatures.
import { createContext, useContext, type ReactNode } from "react";
import type { DataStoreOptions, UseDataset } from "../internal/contracts.ts";

const DataContext = createContext<DataStoreOptions | null>(null);

export function DataProvider({ options, children }: { options: DataStoreOptions; children: ReactNode }) {
  return <DataContext.Provider value={options}>{children}</DataContext.Provider>;
}

export const useDataset: UseDataset = (request) => {
  const store = useContext(DataContext);
  if (!request || !store) return undefined;
  const entry = store.datasets[request.datasetKey];
  if (entry?.status !== "ok") return undefined;
  const ds = entry.dataset;
  if (ds.type === "inline") {
    if (request.purpose !== "screen") {
      const rows = ds.rows.slice(0, request.maxRows);
      return { kind: "print", status: rows.length ? "ready" : "empty", columns: ds.columns, rows, total: ds.rows.length, omitted: ds.rows.length - rows.length, complete: true };
    }
    return { kind: "inline", status: ds.rows.length ? "ready" : "empty", columns: ds.columns, rows: ds.rows, total: ds.rows.length, sort: request.sort, setSort: request.setSort };
  }
  if (ds.type === "ref") {
    return {
      kind: "ref", status: "loading", columns: ds.columns, total: undefined, sort: request.sort, setSort: request.setSort,
      getRow: () => ({ state: "pending" }), ensureRange: () => {}, retry: () => {},
    };
  }
  return undefined;
};
