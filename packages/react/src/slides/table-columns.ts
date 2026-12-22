// What a table on a slide shows, asked by both the planner and the table it plans.
import { sparklineOf } from "../blocks/table/sparkline/column.ts";
import type { Column } from "../types.ts";

/** A table showing only sparklines has nothing to export: it draws no CSV button and reserves no room for one. */
export const onlySparklineColumns = (displayed: readonly Column[]): boolean =>
  displayed.length > 0 && displayed.every((column) => sparklineOf(column));
