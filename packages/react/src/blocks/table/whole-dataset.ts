// Whether a table shows all the rows of its dataset. The totals and subtotals written in the document
// are for the whole dataset (ADR 0002 D-5), so they are hidden when it does not.
import { useContext } from "react";
import { isDatasetFiltered } from "../../data/filtered.ts";
import { RenderContext } from "../../renderer/context.ts";
import { useReplica } from "../../renderer/replica.tsx";

/**
 * False while a filter changes the rows of the dataset, and in a replica of a `repeat`, which has the
 * rows of one value (m6.md 3.2). Reads the context without requiring it: outside a renderer there is
 * no filter.
 */
export function useShowsWholeDataset(dataset: string | undefined): boolean {
  const context = useContext(RenderContext);
  const replica = useReplica();
  if (replica !== undefined) return false;
  return context === null || dataset === undefined || !isDatasetFiltered(dataset, context);
}
