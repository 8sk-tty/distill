// The body entries of a table on a slide: data rows and group headings, in order. The planner counts
// them (`TableFacts.rows`) and the slide draws a slice of the same list, so the two cannot drift.
// The detail of an open row is never drawn on a slide.
import { buildInlineEntries, type GroupBySpec } from "../blocks/table/display-rows.ts";
import type { DisplayEntry } from "../blocks/table/display-rows.ts";
import { omittedUnknownOf } from "../data/columns.ts";
import type { Column, DatasetState, Row } from "../types.ts";
import type { TableFacts } from "./plan/index.ts";

export function slideTableEntries(input: {
  rows: readonly Row[];
  /** Every column of the dataset. */
  columns: readonly Column[];
  /** `undefined` for ref data, which is not grouped on the client. */
  groupBy: GroupBySpec | undefined;
  showSubtotals: boolean;
}): DisplayEntry[] {
  return buildInlineEntries({ ...input, openDetail: null }).entries;
}

export function slideTableFacts(
  entries: readonly DisplayEntry[],
  data: { omitted: number },
  filtered: boolean,
): TableFacts {
  // An omitted count of unknown size still takes the line that says so.
  const unknown = omittedUnknownOf(data as DatasetState);
  const omitted = unknown ? Math.max(data.omitted, 1) : data.omitted;
  const headings = entries.flatMap((entry, i) => (entry.kind === "heading" ? [i] : []));
  return { rows: entries.length, omitted, filtered, ...(headings.length ? { headings } : {}) };
}
