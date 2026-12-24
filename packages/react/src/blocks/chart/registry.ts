// Which chart types can be drawn: the adapters' `supports` (docs/design/v1/m6.md 3.1), and what tells one list of
// adapters from another. The built-in Recharts adapter's list lives here, away from its component, so
// `renderer/diagnostics.ts` can ask without loading Recharts.
// Nothing here is exported from the package: a host gives its adapters with the `chartAdapters` prop.
import type { BlockNode } from "@8sk-tty/distill-schema";
import { createContext, useCallback, useContext, useRef } from "react";
import type { ChartAdapter } from "./adapter.ts";
import { idOf } from "./draw.ts";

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

/** Which adapter objects the list holds, in order ("" for none): equal for another array of the same elements. */
export const adaptersKey = (adapters: readonly ChartAdapter[]): string =>
  adapters.map(idOf).join(",");

/** `adaptersKey` of the adapters of this tree. */
export const useAdaptersKey = (): string => adaptersKey(useContext(ChartAdaptersContext));

/**
 * What an adapter is reported once by: its name and component, so a host that makes the object on every render (and
 * sets state in `onError`) is not told without end.
 */
export const adapterIdentity = (a: ChartAdapter): string => `${idOf(a.component)}:${a.name}`;

/** By adapter object: the chart types its `supports` threw for, and has not returned for since. */
const threw = new WeakMap<ChartAdapter, Set<string>>();

/**
 * `supports` is host code that runs above every block boundary: a throw counts as false. It is only noted here (this
 * runs while rendering); the Renderer reports it from an effect (`adapterThrew`).
 */
function asks(adapter: ChartAdapter, chartType: string): boolean {
  try {
    const answer = adapter.supports(chartType);
    threw.get(adapter)?.delete(chartType);
    return answer;
  } catch {
    const types = threw.get(adapter);
    if (types === undefined) threw.set(adapter, new Set([chartType]));
    else types.add(chartType);
    return false;
  }
}

/** The chart types a document asks for, repeat templates included. */
function chartTypesOf(node: BlockNode, types = new Set<string>()): ReadonlySet<string> {
  if (node.status !== "ok") return types;
  const block = node.block.type === "repeat" ? node.block.props.template : node.block;
  if (block.type === "chart") types.add(block.props.chartType);
  for (const child of node.children) chartTypesOf(child, types);
  return types;
}

/** The chart types this document asks for that the `supports` of this adapter throws for. */
export function thrownTypes(adapter: ChartAdapter, root: BlockNode): string[] {
  const types = threw.get(adapter);
  return types === undefined ? [] : [...chartTypesOf(root)].filter((type) => types.has(type));
}

/**
 * What the frame of a block needs of the adapters: `key`, which changes with the list for a chart and is "" for every
 * other block, and `claim`, what its render event is sent once by (a chart: once per host adapter that draws it).
 */
export function useChartFrame(
  block: { type: string; props?: unknown } | undefined,
  nodePath: string,
): { key: string; claim: string } {
  const adapters = useContext(ChartAdaptersContext);
  if (block?.type !== "chart") return { key: "", claim: nodePath };
  const { chartType } = block.props as { chartType: string };
  const host = adapters.find((a) => asks(a, chartType));
  return {
    key: adaptersKey(adapters),
    claim: host === undefined ? nodePath : `${nodePath}|${adapterIdentity(host)}`,
  };
}

/** Whether `selectChartAdapter` would find one, for callers that must not load the built-in adapter. */
export const chartSupports = (adapters: readonly ChartAdapter[], chartType: string): boolean =>
  adapters.some((a) => asks(a, chartType)) || rechartsSupports(chartType);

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
  return [...adapters, builtIn].find((a) => asks(a, chartType));
}
