// The inline SVG of one sparkline cell (m4.md §3.10): the same figure on screen, in print and on a card, at
// one size, except that a cell narrower than the figure scales it down. No visible numbers: the values are
// its accessible name.
import { memo } from "react";
import { useBlockEnvironment } from "../../../renderer/environment.ts";
import type { Column, Formatters, Row } from "../../../types.ts";
import type { SparklineColumn } from "./column.ts";
import { barPath, linePath, SPARKLINE_HEIGHT, SPARKLINE_WIDTH, sparklineValues } from "./scale.ts";

interface FigureProps {
  row: Row;
  column: Column;
  sparkline: SparklineColumn["sparkline"];
  format: Formatters;
}

function Figure({ row, column, sparkline, format }: FigureProps) {
  const { messages } = useBlockEnvironment();
  const { kind, columns } = sparkline;
  const values = sparklineValues(row, columns);
  const label = `${column.label ?? column.key}: ${columns
    .map((source) => format.cell(row[source.key], source))
    .join(messages.chartAltSeriesSeparator)}`;
  const line = kind === "line" ? linePath(values) : undefined;
  return (
    <svg
      role="img"
      aria-label={label}
      data-distill-sparkline={kind}
      width={SPARKLINE_WIDTH}
      height={SPARKLINE_HEIGHT}
      viewBox={`0 0 ${SPARKLINE_WIDTH} ${SPARKLINE_HEIGHT}`}
      className="ds:inline-block ds:max-w-full ds:shrink-0 ds:align-middle"
    >
      {line ? (
        <>
          <path
            d={line.d}
            strokeWidth={1.5}
            strokeLinecap="round"
            strokeLinejoin="round"
            className="ds:fill-none ds:stroke-(color:--ds-series-1)"
          />
          {line.dot && (
            <circle cx={line.dot.x} cy={line.dot.y} r={2} className="ds:fill-(--ds-series-1)" />
          )}
        </>
      ) : (
        <path d={barPath(values)} className="ds:fill-(--ds-series-1)" />
      )}
    </svg>
  );
}

/** Columns are rebuilt on every table render, so they are compared by what the figure reads from them. */
export const SparklineFigure = memo(
  Figure,
  (a, b) =>
    a.format === b.format &&
    a.column.label === b.column.label &&
    a.column.key === b.column.key &&
    a.sparkline.kind === b.sparkline.kind &&
    a.sparkline.columns.length === b.sparkline.columns.length &&
    a.sparkline.columns.every((source, i) => {
      const other = b.sparkline.columns[i]!;
      return (
        source.key === other.key &&
        source.type === other.type &&
        source.format === other.format &&
        Object.is(a.row[source.key], b.row[source.key])
      );
    }),
);
