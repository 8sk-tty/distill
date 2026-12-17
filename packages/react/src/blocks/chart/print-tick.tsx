// The x-axis tick label of a printed chart (target="print"): the `<Text>` Recharts draws by default (the label is the
// formatted value followed by the axis unit), kept inside the chart's svg. Recharts moves the first / last label in
// from the edge using a width it measures in a hidden span in the body's font; the label itself is drawn in the
// document's font (`.ds-root`), and where the two widths differ (Times New Roman against the system sans on Linux:
// 55.7px estimated, 64.5px drawn for "Jun 1, 2026") the last label overruns the svg's right edge and its final glyph is
// cut off the page. The drawn width is the one that matters, so the label measures itself and moves in by the overrun;
// a label that fits is not moved. Moved in, an edge label can land on its neighbour (Recharts chose the visible labels
// from its narrower estimate): the edge labels are kept (`preserveStartEnd`), and a label between them that comes
// within `TICK_GAP` of an edge label hides itself. The measure runs again when a web font arrives after the first
// layout (`watchFonts`). Screen charts keep Recharts' own ticks (a cut there is not a page box).
import { useEffect, useLayoutEffect, useRef, useState, type ComponentProps } from "react";
import { flushSync } from "react-dom";
import { Text } from "recharts";
import { TICK } from "./logic.ts";

type TextAnchor = "start" | "middle" | "end";

/** The horizontal extent of a label, in the svg's units. */
export interface Span {
  left: number;
  right: number;
}

/** The space two labels keep between them: the `minTickGap` Recharts itself uses. */
export const TICK_GAP = 5;

// useLayoutEffect warns on the server in React 18; effects do not run there anyway.
const useIsomorphicLayoutEffect = typeof window === "undefined" ? useEffect : useLayoutEffect;

/** How far a label of `width` reaches to the left of its `x`, by its anchor. */
const reachBefore = (anchor: TextAnchor, width: number): number =>
  anchor === "middle" ? width / 2 : anchor === "end" ? width : 0;

/** The box a label of `width` takes when drawn at `x` with `anchor`. */
export function tickSpan(at: { x: number; width: number; anchor: TextAnchor }): Span {
  const left = at.x - reachBefore(at.anchor, at.width);
  return { left, right: left + at.width };
}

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
  const before = reachBefore(anchor, width);
  const left = x - before;
  if (left + width > chartWidth) return Math.max(chartWidth - width, 0) + before;
  return left < 0 ? before : x;
}

/**
 * Which of the `others` the label `kept` comes within `gap` of (their indexes): the labels that have to give way so
 * that `kept`, an edge label that Recharts keeps, stays readable. A box that is not measured (NaN) is never named.
 */
export function overlappedTicks(kept: Span, others: readonly Span[], gap = TICK_GAP): number[] {
  const named: number[] = [];
  others.forEach((o, i) => {
    if (o.left < kept.right + gap && kept.left < o.right + gap) named.push(i);
  });
  return named;
}

/**
 * Calls `onChange` when `document.fonts.ready` resolves and on every `loadingdone`, until the returned function is
 * called (after which nothing is called, even by a `fonts.ready` that resolves later). Without `document.fonts` it
 * does nothing.
 */
export function watchFonts(
  doc: Pick<Document, "fonts"> | undefined,
  onChange: () => void,
): () => void {
  const fonts = doc?.fonts;
  if (!fonts) return () => {};
  let live = true;
  const fire = () => {
    if (live) onChange();
  };
  void fonts.ready?.then(fire, () => {});
  fonts.addEventListener?.("loadingdone", fire);
  return () => {
    live = false;
    fonts.removeEventListener?.("loadingdone", fire);
  };
}

/** The group that holds every label of one Recharts axis; its first and last `<text>` are the edge labels. */
const LABELS = ".recharts-cartesian-axis-tick-labels";

/** What is drawn now, read from the `<text>` (in the svg's units; NaN where there is no layout). */
const drawnSpan = (t: SVGTextElement): Span => {
  const box = t.getBBox?.();
  return box ? { left: box.x, right: box.x + box.width } : { left: Number.NaN, right: Number.NaN };
};

/** Whether `text`, a label of an axis that is not its first or last, comes within `TICK_GAP` of an edge label. */
function coveredByEdge(text: SVGTextElement): boolean {
  const all = [...(text.closest(LABELS)?.querySelectorAll("text") ?? [])];
  const first = all[0];
  const last = all[all.length - 1];
  if (!first || !last || text === first || text === last) return false;
  const mine = drawnSpan(text);
  return [first, last].some((edge) => overlappedTicks(drawnSpan(edge), [mine]).length > 0);
}

// The labels of one axis tell each other that an edge label has its final place (its `x` is in the DOM): the labels
// between check themselves against it. A label that mounts anew (Recharts keys them by position) checks itself.
const listeners = new WeakMap<Element, Set<() => void>>();
const listen = (axis: Element, fn: () => void): (() => void) => {
  const set = listeners.get(axis) ?? new Set<() => void>();
  set.add(fn);
  listeners.set(axis, set);
  return () => void set.delete(fn);
};
const edgePlaced = (axis: Element | null | undefined): void =>
  listeners.get(axis!)?.forEach((fn) => fn());

/** What Recharts hands a function `tick`: the text props, the tick (`payload`), the unit and the formatter; no label. */
interface RechartsTick extends ComponentProps<typeof Text> {
  index: number;
  payload: { value: string | number };
  tickFormatter?: (value: string | number, index: number) => string;
  unit?: string | number;
}
type TickProps = ComponentProps<typeof Text> & { chartWidth: number };

/** The label of one tick; the muted small text of `TICK`, kept inside 0..`chartWidth`, hidden when an edge label covers it. */
export function PrintTick({ chartWidth, x, ...rest }: TickProps) {
  const ref = useRef<SVGTextElement>(null);
  const [movedX, setMovedX] = useState<number | undefined>(undefined);
  const [covered, setCovered] = useState(false);
  const given = Number(x);
  const anchor: TextAnchor =
    rest.textAnchor === "start" || rest.textAnchor === "end" ? rest.textAnchor : "middle";
  useIsomorphicLayoutEffect(() => {
    const text = ref.current;
    if (!text) return;
    const axis = text.closest(LABELS);
    const fit = () => {
      const width = text.getComputedTextLength?.() ?? 0;
      const next = clampTickX({ x: given, width, anchor, chartWidth });
      setMovedX(next === given ? undefined : next);
      setCovered(width > 0 && coveredByEdge(text));
    };
    fit();
    // The first layout can be in a fallback font. `flushSync`: the commit is done inside the callback, before the
    // print pipeline's own wait on `document.fonts.ready` (and its two frames) goes on, so print never sees the old x.
    const stopFonts = watchFonts(document, () => {
      flushSync(fit);
      edgePlaced(axis);
    });
    const stopAxis = axis ? listen(axis, () => setCovered(coveredByEdge(text))) : () => {};
    return () => {
      stopFonts();
      stopAxis();
    };
  }, [given, anchor, chartWidth, rest.children]);
  // After this label's own place is final, the labels beside it check themselves against it.
  useIsomorphicLayoutEffect(() => {
    edgePlaced(ref.current?.closest(LABELS));
  }, [movedX, given]);
  return <Text {...rest} ref={ref} x={movedX ?? x} visibility={covered ? "hidden" : undefined} />;
}

/** `tick` of the print x-axis of a chart `chartWidth` wide (a function Recharts calls, not a component). */
export const printTick = (chartWidth: number) => (tick: RechartsTick) => (
  <PrintTick {...tick} {...TICK} chartWidth={chartWidth}>
    {`${tick.tickFormatter ? tick.tickFormatter(tick.payload.value, tick.index) : tick.payload.value}${tick.unit || ""}`}
  </PrintTick>
);
