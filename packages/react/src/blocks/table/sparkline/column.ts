// A sparkline as a displayed column of the table (m4.md §3.10): it is carried on the column itself, so the
// screen, print and card views place it like any other column.
import type { TableBlock } from "@8sk-tty/distill-schema";
import type { Column } from "../../../types.ts";

export type SparklineSpec = NonNullable<NonNullable<TableBlock["props"]>["sparklines"]>[number];

export interface SparklineColumn extends Column {
  type: "string";
  sparkline: { kind: "line" | "bar"; columns: Column[] };
}

/** What makes the column a sparkline; undefined for a data column. */
export function sparklineOf(column: Column): SparklineColumn["sparkline"] | undefined {
  return (column as Partial<SparklineColumn>).sparkline;
}

/**
 * `described`: every column the dataset declares (`pick` may have narrowed the displayable ones). A source
 * that is not declared (`url` data without a column list) is read as a number.
 */
export function sparklineColumn(
  spec: SparklineSpec,
  described: readonly Column[],
): SparklineColumn {
  return {
    key: spec.key,
    ...(spec.label === undefined ? {} : { label: spec.label }),
    type: "string",
    sparkline: {
      kind: spec.kind ?? "line",
      columns: spec.columns.map(
        (key) => described.find((c) => c.key === key) ?? { key, type: "number" },
      ),
    },
  };
}
