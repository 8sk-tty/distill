// The x-axis tick label of a printed chart (target="print"): the `<Text>` Recharts draws by default, kept inside the
// chart's svg and apart from its neighbours. Recharts moves the first / last label in from the edge, and picks which
// labels to show, using widths it measures in a hidden span in the body's font; the label itself is drawn in the
// document's font (`.ds-root`), and where the two widths differ (Times New Roman against the system sans on Linux:
// 55.7px estimated, 64.5px drawn for "Jun 1, 2026") the last label overruns the svg's right edge and its final glyph is
// cut off the page, and labels Recharts took for apart can touch. The drawn width is the one that matters, so the
// labels of one axis report to it and `placeTicks` plans them all in one pass: each label inside 0..chart width, the
// first and the last kept (`preserveStartEnd`), and a label that comes within `TICK_GAP` of the previous kept label or of
// the last one hidden. A label that is not measured (no layout yet) is never moved or hidden; the pass runs again when
// a web font arrives after the first layout (`watchFonts`), and from scratch, so a label hidden on one measurement is
// shown again when the next one says it fits. A label that is the empty string draws no `<text>`, so it never reports:
// the axis is planned from the labels that did, by their index in the full range 0..count-1 (the first and the last
// kept are the real first and last, and a label that is only the first or last to report can give way like any other).
// A label that turns into the empty string on a re-render has no `<text>` left to report with, and its neighbours are not
// re-run: the label that is gone plans the axis again itself (`replanAxis`), so a neighbour hidden for it is shown.
// Screen charts keep Recharts' own ticks (a cut there is not a page box).
import { useRef, useState, type ComponentProps } from "react";
import { flushSync } from "react-dom";
import { Text } from "recharts";
import { useIsomorphicLayoutEffect } from "../../layout/tier.ts";
import { TICK } from "./logic.ts";

type TextAnchor = "start" | "middle" | "end";

/** The horizontal extent of a label, in the svg's units. */
export interface Span {
  left: number;
  right: number;
}

/** The space two labels keep between them: the `minTickGap` Recharts itself uses (e2e/fixtures/print-structure.ts has the same). */
export const TICK_GAP = 5;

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

/** A label as Recharts places it: its `x`, its anchor and the width it is drawn with (0 or NaN: not measured). */
export interface TickBox {
  x: number;
  width: number;
  anchor: TextAnchor;
}

/** Where a label ends up: its `x` (inside the chart) and whether it gives way to a neighbour. */
export interface Placed {
  x: number;
  hidden: boolean;
}

const measured = (width: number): boolean => width > 0 && width < Number.POSITIVE_INFINITY;
const near = (a: Span, b: Span, gap: number): boolean =>
  a.left < b.right + gap && b.left < a.right + gap;

/**
 * One pass over the labels of an axis, in order. Every label is clamped into 0..`chartWidth` (`clampTickX`). The first
 * and the last label are kept (even when they touch each other: nothing between them can fix that); a label between
 * them is hidden when it comes within `gap` of the previous kept label (a hidden label is not measured against) or of
 * the last one. A label that is not measured is neither moved, hidden, nor measured against.
 */
export function placeTicks(
  boxes: readonly TickBox[],
  chartWidth: number,
  gap = TICK_GAP,
): Placed[] {
  const xs = boxes.map((b) => clampTickX({ ...b, chartWidth }));
  const spans = boxes.map((b, i) =>
    measured(b.width) ? tickSpan({ x: xs[i]!, width: b.width, anchor: b.anchor }) : undefined,
  );
  const last = boxes.length - 1;
  let kept = spans[0];
  return boxes.map((_, i) => {
    const span = spans[i];
    if (i === 0 || i === last || !span) return { x: xs[i]!, hidden: false };
    const hidden = [kept, spans[last]].some(
      (other) => other !== undefined && near(span, other, gap),
    );
    if (!hidden) kept = span;
    return { x: xs[i]!, hidden };
  });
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

/** The group that holds every label of one Recharts axis. */
const LABELS = ".recharts-cartesian-axis-tick-labels";

/** What a label tells its axis: where Recharts put it, the `<text>` to measure, and how to hand it its place. */
export interface Slot extends Omit<TickBox, "width"> {
  text: SVGTextElement;
  chartWidth: number;
  place: (placed: Placed) => void;
}

/** The labels that are drawn now, by their index in the axis, and how many labels the axis has (one entry per axis group). */
export interface Axis {
  slots: Map<number, Slot>;
  count: number;
}
const axes = new WeakMap<Element, Axis>();

/** What a label that did not report stands for in the pass: no width, so it is never moved, hidden or measured against. */
const ABSENT: TickBox = { x: 0, width: 0, anchor: "middle" };

/**
 * The pass: measure every drawn label (not the guess Recharts made), plan them together, and tell each its place.
 * The axis is `count` labels long; an index with no slot (an empty label, which draws no `<text>`) takes its place in
 * the range as a label of width 0, so the first and last kept are the axis's own and the others can give way.
 */
export function placeAxis(slots: ReadonlyMap<number, Slot>, count: number): void {
  if (slots.size === 0) return;
  const length = Math.max(count, Math.max(...slots.keys()) + 1);
  const placed = placeTicks(
    Array.from({ length }, (_, i): TickBox => {
      const slot = slots.get(i);
      return slot
        ? { x: slot.x, anchor: slot.anchor, width: slot.text.getComputedTextLength?.() ?? 0 }
        : ABSENT;
    }),
    [...slots.values()][0]!.chartWidth,
  );
  slots.forEach((slot, i) => slot.place(placed[i]!));
}

/** The labels that will report on this axis: the `<text>` elements it holds (an empty label draws none). */
const drawn = (axis: Element): number => axis.querySelectorAll("text").length;

/**
 * Plan the axis again, from the labels that are registered, once every `<text>` it holds has registered. Whoever
 * completes the axis calls this: the last label to register, the font watcher, and a label that has gone (its text
 * became the empty string: nobody else re-runs, and a neighbour hidden for it would stay hidden).
 */
export function replanAxis(axis: Element, record: Axis): void {
  if (record.slots.size >= drawn(axis)) placeAxis(record.slots, record.count);
}

/** What Recharts hands a function `tick`: the text props, the tick (`payload`), its place in the axis and the formatter. */
interface RechartsTick extends ComponentProps<typeof Text> {
  index: number;
  visibleTicksCount: number;
  payload: { value: string | number };
  tickFormatter?: (value: string | number, index: number) => string;
}
type TickProps = ComponentProps<typeof Text> & {
  chartWidth: number;
  index: number;
  visibleTicksCount: number;
};

const same = (a: Placed | undefined, b: Placed): boolean =>
  a !== undefined && a.x === b.x && a.hidden === b.hidden;

/** The label of one tick; the muted small text of `TICK`, placed by the pass over its axis (`placeTicks`). */
export function PrintTick({ chartWidth, x, index, visibleTicksCount, ...rest }: TickProps) {
  const ref = useRef<SVGTextElement>(null);
  // The axis this label last reported to: when the label turns into the empty string its `<text>` is gone and so is the
  // way to find the axis, but its neighbours have to be planned again.
  const lastAxis = useRef<Element | null>(null);
  const [placed, setPlaced] = useState<Placed | undefined>(undefined);
  const given = Number(x);
  const anchor: TextAnchor =
    rest.textAnchor === "start" || rest.textAnchor === "end" ? rest.textAnchor : "middle";
  // The label reports to its axis when what the pass reads from it changes; the one that completes the axis (every
  // `<text>` it holds has reported) runs the pass (all the others have reported by then: this runs in tree order,
  // after every cleanup of the commit).
  useIsomorphicLayoutEffect(() => {
    const text = ref.current;
    const axis = text?.closest(LABELS);
    if (!text || !axis) {
      // The label is the empty string now (no `<text>`): the others were not touched, so plan them without it. This
      // runs after every cleanup and DOM change of the commit, so `drawn` counts what is left.
      const gone = lastAxis.current;
      lastAxis.current = null;
      const record = gone ? axes.get(gone) : undefined;
      if (gone && record) replanAxis(gone, record);
      return;
    }
    lastAxis.current = axis;
    const record = axes.get(axis) ?? { slots: new Map<number, Slot>(), count: visibleTicksCount };
    axes.set(axis, record);
    record.count = visibleTicksCount;
    const { slots } = record;
    const slot: Slot = {
      text,
      x: given,
      anchor,
      chartWidth,
      place: (next) => setPlaced((prev) => (same(prev, next) ? prev : next)),
    };
    slots.set(index, slot);
    replanAxis(axis, record);
    return () => {
      if (slots.get(index) === slot) slots.delete(index);
    };
  }, [index, visibleTicksCount, given, anchor, chartWidth, rest.children]);
  // Every label watches the fonts, and only the first `<text>` of the axis acts (the first label may be an empty one,
  // and which label is first can change). The first layout can be in a fallback font. `flushSync`: the commit is done
  // inside the callback, before the print pipeline's own wait on `document.fonts.ready` (and its two frames) goes on,
  // so print never sees the old places.
  useIsomorphicLayoutEffect(() => {
    const text = ref.current;
    const axis = text?.closest(LABELS);
    if (!text || !axis) return;
    return watchFonts(document, () => {
      const record = axes.get(axis);
      if (record && axis.querySelector("text") === text) {
        flushSync(() => replanAxis(axis, record));
      }
    });
  }, [rest.children]);
  return (
    <Text
      {...rest}
      ref={ref}
      x={placed?.x ?? x}
      visibility={placed?.hidden ? "hidden" : undefined}
    />
  );
}

/** `tick` of the print x-axis of a chart `chartWidth` wide (a function Recharts calls, not a component). */
export const printTick = (chartWidth: number) => (tick: RechartsTick) => (
  <PrintTick {...tick} {...TICK} chartWidth={chartWidth}>
    {`${tick.tickFormatter ? tick.tickFormatter(tick.payload.value, tick.index) : tick.payload.value}`}
  </PrintTick>
);
