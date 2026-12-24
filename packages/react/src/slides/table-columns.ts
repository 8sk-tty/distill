// What a table shows, asked by both the table and whatever reserves room for it (the slide planner,
// a replica's placeholder).
import { sparklineOf } from "../blocks/table/sparkline/column.ts";
import type { Column } from "../types.ts";

/** A table showing only sparklines has nothing to export: it draws no CSV button and reserves no room for one. */
export const onlySparklineColumns = (displayed: readonly Column[]): boolean =>
  displayed.length > 0 && displayed.every((column) => sparklineOf(column));

/**
 * Whether a table has a CSV button on screen: the developer turns export on (`csvExport`), a document
 * can only turn it off. Asked by the button and by whatever reserves its room.
 */
export const offersCsv = (
  csvExport: boolean,
  block: { props?: { csv?: boolean | undefined } | undefined },
  displayed: readonly Column[],
): boolean => csvExport && block.props?.csv !== false && !onlySparklineColumns(displayed);
