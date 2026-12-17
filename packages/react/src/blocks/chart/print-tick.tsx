// The x-axis tick label of a printed chart (target="print"): the same `<Text>` Recharts draws by default, kept inside
// the chart's svg. Recharts moves the first / last label in from the edge using a width it measures in a hidden span
// in the body's font; the label itself is drawn in the document's font (`.ds-root`), and where the two widths differ
// (Times New Roman against the system sans on Linux: 55.7px estimated, 64.5px drawn for "Jun 1, 2026") the last
// label overruns the svg's right edge and its final glyph is cut off the page. The drawn width is the one that
// matters, so the label measures itself and moves in by the overrun; a label that fits is not moved. Screen charts
// keep Recharts' own ticks (a cut there is not a page box).
import { useEffect, useLayoutEffect, useRef, useState, type ComponentProps } from "react";
import { Text } from "recharts";
import { TICK } from "./logic.ts";

type TextAnchor = "start" | "middle" | "end";

// useLayoutEffect warns on the server in React 18; effects do not run there anyway.
const useIsomorphicLayoutEffect = typeof window === "undefined" ? useEffect : useLayoutEffect;

/**
 * Where a label of `width` drawn at `x` with `anchor` has to be so that it lies in 0..`chartWidth`: `x` itself when it
 * already does, else moved in by the overrun. A label wider than the chart starts at 0 (its beginning stays readable).
 * A width of 0 (no layout: not measured) leaves `x` alone.
 */
export function clampTickX(at: {
  x: number;
  width: number;
  anchor: TextAnchor;
  chartWidth: number;
}): number {
  const { x, width, anchor, chartWidth } = at;
  if (!(width > 0)) return x;
  const before = anchor === "middle" ? width / 2 : anchor === "end" ? width : 0;
  const left = x - before;
  if (left + width > chartWidth) return Math.max(chartWidth - width, 0) + before;
  return left < 0 ? before : x;
}

/** What Recharts hands a function `tick`: the text props, the tick (`payload`) and the axis formatter, but not the label. */
interface RechartsTick extends ComponentProps<typeof Text> {
  index: number;
  payload: { value: string | number };
  tickFormatter?: (value: string | number, index: number) => string;
}
type TickProps = ComponentProps<typeof Text> & { chartWidth: number };

/** The label of one tick; the muted small text of `TICK`, kept inside 0..`chartWidth`. */
export function PrintTick({ chartWidth, x, ...rest }: TickProps) {
  const ref = useRef<SVGTextElement>(null);
  const [movedX, setMovedX] = useState<number | undefined>(undefined);
  const given = Number(x);
  const anchor: TextAnchor =
    rest.textAnchor === "start" || rest.textAnchor === "end" ? rest.textAnchor : "middle";
  useIsomorphicLayoutEffect(() => {
    const width = ref.current?.getComputedTextLength?.() ?? 0;
    const next = clampTickX({ x: given, width, anchor, chartWidth });
    setMovedX(next === given ? undefined : next);
  }, [given, anchor, chartWidth, rest.children]);
  return <Text {...rest} ref={ref} x={movedX ?? x} />;
}

/** `tick` of the print x-axis of a chart `chartWidth` wide (a function Recharts calls, not a component). */
export const printTick = (chartWidth: number) => (tick: RechartsTick) => (
  <PrintTick {...tick} {...TICK} chartWidth={chartWidth}>
    {`${tick.tickFormatter ? tick.tickFormatter(tick.payload.value, tick.index) : tick.payload.value}`}
  </PrintTick>
);
