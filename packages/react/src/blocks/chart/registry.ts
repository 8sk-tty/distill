// Which chart types can be drawn: the adapters' `supports` (docs/design/v1/m6.md 3.1). The built-in Recharts adapter's
// list lives here, away from its component, so `renderer/diagnostics.ts` can ask without loading Recharts.
// Nothing here is exported from the package: a host gives its adapters with the `chartAdapters` prop.
import { createContext, useCallback, useContext, useRef } from "react";
import type { ChartAdapter } from "./adapter.ts";

export const RECHARTS_CHART_TYPES = [
  "bar",
  "line",
  "area",
  "pie",
  "donut",
  "heatmap",
  "funnel",
  "waterfall",
  "scatter",
] as const;

export const rechartsSupports = (chartType: string): boolean =>
  (RECHARTS_CHART_TYPES as readonly string[]).includes(chartType);

/** The same array while its elements are the same, so that an array literal made on every render changes nothing. */
export function useStableArray<T>(next: readonly T[]): readonly T[] {
  const ref = useRef(next);
  const prev = ref.current;
  if (prev !== next && (prev.length !== next.length || prev.some((v, i) => !Object.is(v, next[i]))))
    ref.current = next;
  return ref.current;
}

/** The `chartAdapters` of the Renderer, asked before the built-in one. */
export const ChartAdaptersContext = createContext<readonly ChartAdapter[]>([]);

/** Whether `selectChartAdapter` would find one, for callers that must not load the built-in adapter. */
export const chartSupports = (adapters: readonly ChartAdapter[], chartType: string): boolean =>
  adapters.some((a) => a.supports(chartType)) || rechartsSupports(chartType);

/** `chartSupports` for the adapters of this tree. */
export function useChartSupports(): (chartType: string) => boolean {
  const adapters = useContext(ChartAdaptersContext);
  return useCallback((chartType: string) => chartSupports(adapters, chartType), [adapters]);
}

/** The first adapter that supports the type, else the built-in one, else nothing (`unsupported_chart_type`). */
export function selectChartAdapter(
  adapters: readonly ChartAdapter[],
  builtIn: ChartAdapter,
  chartType: string,
): ChartAdapter | undefined {
  return [...adapters, builtIn].find((a) => a.supports(chartType));
}
