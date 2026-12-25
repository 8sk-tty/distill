// Where every text of a cartesian, scatter, waterfall or pie chart goes, worked out from the data and the scales before anything is
// drawn: the labels are drawn at these places (data-labels.tsx), and label-placement.ts decides from them which are
// written. No React and no DOM: widths are estimates (`shownWidth`).
import type { ChartSlice } from "./adapter.ts";
import { shownWidth } from "./adapters/heatmap-logic.ts";
import { waterfallPlacements, type WaterfallBar } from "./adapters/models.ts";
import { placeTexts, textBox, type TextBox } from "./label-placement.ts";
import { keptInside, labelStep } from "./label-thinning.ts";
import { categoryPlaces, type ChartRow, X_KEY } from "./logic.ts";
import type { AxisId, PlannedSeries } from "./plan.ts";

type Anchor = "start" | "middle" | "end";

const FONT_SIZE = 11;
/** Annotations and reference lines. */
const NOTE_SIZE = 12;
/** A stacked segment, a bar or a slice's rim under this many px has no room for its value. */
const MIN_ROOM = 14;
/** A number badge's radius. */
const BADGE = 8;
/** Rounding of the scales must not cut a point that sits on the plot's edge. */
const EDGE = 1e-6;

/** What the drawn chart's scales and plot area say. */
export interface LayoutFrame {
  plot: { x: number; y: number; width: number; height: number };
  /** The place of an x value: the start, middle or end of its category's band. */
  x(value: unknown, position: "start" | "middle" | "end"): number;
  y(axis: AxisId): ((value: number) => number) | undefined;
}

export interface LayoutInput {
  series: readonly Pick<
    PlannedSeries,
    "index" | "field" | "dataKey" | "kind" | "axis" | "stackId" | "hidden"
  >[];
  rows: readonly ChartRow[];
  /** A value as its series writes it. */
  format(series: number, value: number): string;
  /** `dataLabels` is on and not dropped for a narrow chart. */
  labelled: boolean;
  /** The drawn value axes' bounds from the document. */
  axes: Readonly<
    Partial<Record<AxisId, { min?: number | undefined; max?: number | undefined } | undefined>>
  >;
  annotations: readonly {
    x: string | number;
    text: string;
    series?: string | undefined;
    y?: number | undefined;
    axis: AxisId;
    anchor: Anchor;
    lift: number;
  }[];
  /** A narrow chart draws an annotation's number badge instead of its text. */
  numbered: boolean;
  references: readonly {
    index: number;
    axis: "x" | AxisId;
    value: string | number;
    text: string;
  }[];
  /** The chart's width. */
  width: number;
  /**
   * A plot that works its value labels out itself (scatter, waterfall; `series` and `rows` are then empty), and the
   * annotations whose place goes with them.
   */
  own?: (frame: LayoutFrame) => OwnTexts;
}

export interface ValueLabel {
  /** `series index:row index`, or for a waterfall `row index:value` / `row index:cumulative`. */
  key: string;
  /** The middle of the text, and its baseline. */
  x: number;
  y: number;
  width: number;
  text: string;
}

export interface OwnTexts {
  /** The first to keep its place first. */
  values: readonly ValueLabel[];
  annotations?: LayoutInput["annotations"];
}

export interface ChartTexts {
  /** The value labels that are written, by their `key`, in the order they took their places. */
  values: ReadonlyMap<string, { x: number; y: number; text: string }>;
  /** The reference lines (by index) whose text goes to the other side of its line. */
  flipped: ReadonlySet<number>;
}

/** The part of a stacked segment inside the plot: an axis `min` / `max` cuts what lies past it. */
function visiblePart(from: number, to: number, plot: LayoutFrame["plot"]) {
  const top = Math.max(Math.min(from, to), plot.y);
  const bottom = Math.min(Math.max(from, to), plot.y + plot.height);
  return { top, height: bottom - top };
}

/** Every category's place on the x axis, in axis order: a row without a category has none. */
function placesOf(rows: readonly ChartRow[]) {
  const places = categoryPlaces(rows.map((row) => row[X_KEY]));
  const values: unknown[] = [];
  places.positions.forEach((at, i) => {
    if (at >= 0) values[at] = places.values[i];
  });
  return { positions: places.positions, values };
}

/**
 * The middle of each bar series' slot, measured from the start of its category's band, and the slot's width. A copy
 * of `combineAllBarPositions` of Recharts 3.11.3 for how `cartesian.tsx` draws bars (no `barSize`, the default gaps,
 * `maxBarSize` 48): series of one `stackId` share a slot, the stacks come first. Recharts takes the series in the order
 * they registered, which `switchedKey` (data-labels.tsx) keeps the series' own. e2e/tests/m10-label-layout.spec.ts and
 * m10-label-legend.spec.ts compare these places with the drawn bars.
 */
function barSlots(series: LayoutInput["series"], band: number) {
  const bars = series.filter((s) => !s.hidden && s.kind === "bar");
  const groups: unknown[] = [
    ...new Set(bars.flatMap((s) => (s.stackId === undefined ? [] : [s.stackId]))),
    ...bars.filter((s) => s.stackId === undefined),
  ];
  const n = groups.length;
  const outer = band * 0.1;
  const gap = band - 2 * outer - (n - 1) * 4 <= 0 ? 0 : 4;
  let original = (band - 2 * outer - (n - 1) * gap) / n;
  if (original > 1) original = Math.round(original);
  const size = Math.min(original, 48);
  return new Map(
    bars.map((s) => {
      const i = groups.indexOf(s.stackId ?? s);
      const centre = outer + (n * (original - size)) / 2 + (size + gap) * i + size / 2;
      return [s.index, { centre, size }];
    }),
  );
}

/** The value labels that fit their own series: where each would go, series in document order. */
function valueLabels(p: LayoutInput, frame: LayoutFrame) {
  const { plot } = frame;
  const bottom = plot.y + plot.height;
  const out: ValueLabel[] = [];
  if (!p.labelled || p.rows.length === 0) return out;
  const places = placesOf(p.rows);
  const first = places.values[0];
  const band = frame.x(first, "end") - frame.x(first, "start");
  const slots = barSlots(p.series, band);
  const visible = p.series.filter((s) => !s.hidden);

  visible.forEach((s, order) => {
    const yOf = frame.y(s.axis);
    if (yOf === undefined) return;
    const axis = p.axes[s.axis];
    const clipped = axis?.min !== undefined || axis?.max !== undefined;
    const base = Math.min(Math.max(0, axis?.min ?? -Infinity), axis?.max ?? Infinity);
    const stacked = s.stackId !== undefined || s.dataKey !== s.field;
    // the series Recharts has stacked under this one
    const below = visible
      .slice(0, order)
      .filter((o) => o.kind === s.kind && o.stackId !== undefined && o.stackId === s.stackId);
    const slot = slots.get(s.index);
    const xOf = (place: number) => {
      const value = places.values[place];
      return slot === undefined ? frame.x(value, "middle") : frame.x(value, "start") + slot.centre;
    };

    // Only the points with a value are thinned over, so the first of them is always written.
    const valued = new Set<number>();
    let widest = 0;
    p.rows.forEach((row, i) => {
      const value = row[s.field];
      if (typeof value !== "number") return;
      widest = Math.max(widest, shownWidth(p.format(s.index, value), FONT_SIZE));
      if (places.positions[i]! >= 0) valued.add(places.positions[i]!);
    });
    const sorted = [...valued].sort((a, b) => a - b);
    const step = labelStep(sorted.map(xOf), widest, plot.x, plot.x + plot.width, p.width);
    const kept = new Set(sorted.filter((_, n) => n % step === 0));

    p.rows.forEach((row, i) => {
      const value = row[s.field];
      const place = places.positions[i]!;
      if (typeof value !== "number" || !kept.has(place)) return;
      if (slot !== undefined && slot.size < MIN_ROOM) return;
      let y: number;
      if (stacked && s.kind !== "line") {
        const under = below.reduce((sum, o) => sum + (Number(row[o.field]) || 0), 0);
        const part = visiblePart(yOf(under), yOf(under + value), plot);
        if (!(part.height >= MIN_ROOM)) return;
        y = part.top + part.height / 2 + 4;
      } else if (s.kind === "bar") {
        const end = yOf(value);
        const from = yOf(base);
        // Recharts gives no label to a bar that is wholly outside the plot
        const seen =
          end === from
            ? end >= plot.y - EDGE && end <= bottom + EDGE
            : Math.max(end, from) > plot.y && Math.min(end, from) < bottom;
        if (clipped && !seen) return;
        if (end > from) {
          // a negative bar: below its end, or inside the bar where that would reach the category names
          y = end + 15 <= bottom ? end + 12 : Math.min(end, bottom) - 4;
        } else {
          // a bar past the axis `max` is seen up to the plot's top: its label goes there
          y = Math.max(end, plot.y) - 4;
        }
      } else {
        // a stacked line has no segment to fill: its label is above the point, as a plain line's
        if (stacked && !(Math.abs(yOf(0) - yOf(value)) >= MIN_ROOM)) return;
        const at = (row as Record<string, unknown>)[s.dataKey];
        if (typeof at !== "number") return;
        const point = yOf(at);
        if (clipped && !(point >= plot.y - EDGE && point <= bottom + EDGE)) return;
        y = point - 8;
      }
      const x = xOf(place);
      if (!Number.isFinite(x) || !Number.isFinite(y)) return;
      const text = p.format(s.index, value);
      const width = shownWidth(text, FONT_SIZE);
      out.push({
        key: `${s.index}:${i}`,
        x: keptInside(x, width, width / 2, plot.x, plot.x + plot.width, p.width),
        // the baseline: the text's box reaches about 11px above it
        y: Math.max(FONT_SIZE, y),
        width,
        text,
      });
    });
  });
  return out;
}

/** Recharts' size of a scatter point without a z axis, in px². */
const POINT_AREA = 64;

/** The y value above each point of a scatter or bubble plot: series in document order, points in row order. */
export function pointTexts(
  sets: readonly {
    series: number;
    axis: AxisId;
    /** How far the shape reaches upwards, as a share of its radius (a triangle reaches further than a circle). */
    rise: number;
    /** The y axis of the set has a `min` or a `max`: Recharts then clips what lies outside. */
    clipped: boolean;
    format(value: number): string;
    points: readonly { rowIndex: number; x: number; y: number; area?: number | undefined }[];
  }[],
  frame: LayoutFrame,
  chartWidth: number,
): ValueLabel[] {
  const { plot } = frame;
  return sets.flatMap((set) => {
    const yOf = frame.y(set.axis);
    if (yOf === undefined) return [];
    return set.points.flatMap((point) => {
      const radius = Math.sqrt((point.area ?? POINT_AREA) / Math.PI);
      const cx = frame.x(point.x, "middle");
      const cy = yOf(point.y);
      if (!Number.isFinite(cx) || !Number.isFinite(cy)) return [];
      // Recharts writes no label for a symbol whose box is wholly outside a clipped axis (`isClippedAway`)
      if (set.clipped && (cy + radius <= plot.y || cy - radius >= plot.y + plot.height)) return [];
      const text = set.format(point.y);
      const width = shownWidth(text, FONT_SIZE);
      const x = keptInside(cx, width, width / 2, plot.x, plot.x + plot.width, chartWidth);
      const y = Math.max(FONT_SIZE, cy - radius * set.rise - 4);
      return [{ key: `${set.series}:${point.rowIndex}`, x, y, width, text }];
    });
  });
}

/**
 * The numbers above a waterfall's bars (`waterfallPlacements` leaves out a row without a bar and what does not fit
 * first), and its annotations on a bar, each lifted over what stands above that bar.
 */
export function stepTexts(
  bars: readonly (Pick<WaterfallBar, "kind" | "base" | "delta" | "valueText" | "cumulativeText"> & {
    at: ChartRow[string];
  })[],
  bounds: { min?: number | undefined; max?: number | undefined },
  axis: AxisId,
  notes: readonly Omit<LayoutInput["annotations"][number], "lift">[],
  frame: LayoutFrame,
): { values: ValueLabel[]; annotations: LayoutInput["annotations"][number][] } {
  const yOf = frame.y(axis);
  if (yOf === undefined) return { values: [], annotations: [] };
  const places = categoryPlaces(bars.map((bar) => bar.at));
  const slot = frame.plot.width / Math.max(1, places.count);
  const placed = waterfallPlacements(bars, bounds, slot);
  const values = placed.flatMap((label, i) => {
    if (label?.at === undefined || (places.positions[i] ?? -1) < 0) return [];
    const x = frame.x(places.values[i], "middle");
    const y = yOf(label.at);
    if (!Number.isFinite(x) || !Number.isFinite(y)) return [];
    const parts = [
      ["value", label.value, y - 4],
      ["cumulative", label.cumulative, y - 18],
    ] as const;
    return parts.flatMap(([part, text, baseline]) =>
      text === undefined
        ? []
        : [{ key: `${i}:${part}`, x, y: baseline, width: shownWidth(text, FONT_SIZE), text }],
    );
  });
  const annotations = notes.flatMap((note) => {
    const i = bars.findIndex((bar) => String(bar.at) === String(note.x));
    // the place its bar and numbers have: with a repeated category, the row's index
    return (places.positions[i] ?? -1) < 0 || note.y === undefined
      ? []
      : [{ ...note, x: places.values[i] as string | number, axis, lift: placed[i]?.lift ?? 0 }];
  });
  return { values, annotations };
}

/** The box of each annotation's text, or of its number badge (`marks.tsx`). */
function noteBoxes(
  annotations: LayoutInput["annotations"],
  numbered: boolean,
  frame: LayoutFrame,
): TextBox[] {
  return annotations.flatMap((a) => {
    const x = frame.x(a.x, "middle");
    const onPoint = a.y !== undefined && a.series !== undefined;
    const cy = onPoint ? frame.y(a.axis)?.(a.y!) : frame.plot.y;
    if (cy === undefined || !Number.isFinite(x) || !Number.isFinite(cy)) return [];
    // a category's note hangs from the plot's top, or sits above it when raised
    const hung = !onPoint && a.lift === 0;
    if (numbered) {
      const at = hung ? cy + 10 : cy - 14 - a.lift;
      return [{ left: x - BADGE, right: x + BADGE, top: at - BADGE, bottom: at + BADGE }];
    }
    const baseline = hung ? cy + 12 : cy - 10 - a.lift;
    return [textBox(x, baseline, shownWidth(a.text, NOTE_SIZE), a.anchor, NOTE_SIZE)];
  });
}

/** Each reference line's text where Recharts draws it, and on the other side of its line. */
function referenceBoxes(p: LayoutInput, frame: LayoutFrame) {
  const { plot } = frame;
  /** From the point Recharts hangs a text from down to its baseline (`verticalAnchor="start"`). */
  const hang = 0.71 * NOTE_SIZE;
  return p.references.flatMap((line) => {
    const size = shownWidth(line.text, NOTE_SIZE);
    const at = (x: number, baseline: number, anchor: Anchor) =>
      textBox(x, baseline, size, anchor, NOTE_SIZE);
    let box: TextBox;
    let other: TextBox;
    if (line.axis === "x") {
      const x = frame.x(line.value, "middle");
      if (!Number.isFinite(x)) return [];
      box = at(x + 5, plot.y + 5 + hang, "start");
      other = at(x - 5, plot.y + 5 + hang, "end");
    } else {
      const y = frame.y(line.axis)?.(line.value as number);
      if (y === undefined || !Number.isFinite(y)) return [];
      const end = line.axis === "secondary";
      const x = end ? plot.x + plot.width - 5 : plot.x + 5;
      box = at(x, y + 5 + hang, end ? "end" : "start");
      other = at(x, y - 5, end ? "end" : "start");
    }
    // the other side only where the whole text stays between the plot's sides, off the axes' text, and in the chart
    const fits = other.top >= 0 && other.left >= plot.x && other.right <= plot.x + plot.width;
    return [{ index: line.index, box, other: fits ? other : undefined }];
  });
}

/** The texts of a cartesian, scatter or waterfall chart: which values are written and where, and which reference texts change sides. */
export function chartTexts(p: LayoutInput, frame: LayoutFrame): ChartTexts {
  const own = p.own?.(frame);
  const labels = own?.values ?? valueLabels(p, frame);
  const references = referenceBoxes(p, frame);
  const placed = placeTexts({
    fixed: noteBoxes([...p.annotations, ...(own?.annotations ?? [])], p.numbered, frame),
    references,
    values: labels.map((l) => textBox(l.x, l.y, l.width, "middle", FONT_SIZE)),
  });
  return {
    values: new Map(labels.filter((_, i) => placed.kept[i]).map((l) => [l.key, l])),
    flipped: new Set(references.filter((_, i) => placed.flipped[i]).map((r) => r.index)),
  };
}

/**
 * The values of a pie or donut, each outside its slice, by the slice's key: `pie.tsx` draws the circle from 12
 * o'clock, clockwise, with an outer radius of 70% inside a margin of 8px. The slice drawn first keeps its place.
 */
export function pieTexts(
  slices: readonly Pick<ChartSlice, "key" | "value" | "valueText">[],
  width: number,
  height: number,
): Map<string, { x: number; y: number; anchor: Anchor; text: string }> {
  const radius = (0.7 * Math.min(width - 16, height - 16)) / 2;
  const total = slices.reduce((sum, s) => sum + s.value, 0);
  const radians = Math.PI / 180;
  let before = 0;
  const labels = slices.flatMap((slice) => {
    const share = total > 0 ? slice.value / total : 0;
    // counterclockwise from the right, as Recharts counts
    const angle = -(90 - 360 * (before + share / 2)) * radians;
    before += share;
    if (!(share * 360 * radians * radius >= MIN_ROOM)) return [];
    const cos = Math.cos(angle);
    const sin = Math.sin(angle);
    const anchor: Anchor = cos > 0.3 ? "start" : cos < -0.3 ? "end" : "middle";
    const size = shownWidth(slice.valueText, FONT_SIZE);
    const lead = anchor === "start" ? 0 : anchor === "end" ? size : size / 2;
    const x = keptInside(width / 2 + (radius + 6) * cos, size, lead, 0, width, width);
    const y = Math.max(FONT_SIZE, height / 2 + (radius + 6) * sin + 4 + 4 * sin);
    return [{ key: slice.key, x, y, anchor, size, text: slice.valueText }];
  });
  const { kept } = placeTexts({
    fixed: [],
    references: [],
    values: labels.map((l) => textBox(l.x, l.y, l.size, l.anchor, FONT_SIZE)),
  });
  return new Map(labels.filter((_, i) => kept[i]).map((l) => [l.key, l]));
}
