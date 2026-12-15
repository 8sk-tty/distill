// The HTML legend above / below the figure. Split out of `index.tsx` (M3 T3a).
import type { ReactElement } from "react";

export interface LegendItem {
  key: string;
  label: string;
  /** CSS colour of the swatch. */
  color: string;
}

/** One swatch and name per series (static: no toggling yet). */
export function ChartLegend({ items }: { items: readonly LegendItem[] }): ReactElement {
  return (
    <ul
      data-distill-chart-legend=""
      className="ds:m-0 ds:flex ds:list-none ds:flex-wrap ds:gap-x-4 ds:gap-y-1 ds:p-0 ds:text-sm ds:text-muted-fg"
    >
      {items.map((item) => (
        <li key={item.key} className="ds:inline-flex ds:items-center ds:gap-1.5">
          <span
            aria-hidden="true"
            style={{ width: 10, height: 10, borderRadius: 2, background: item.color }}
          />
          {item.label}
        </li>
      ))}
    </ul>
  );
}
