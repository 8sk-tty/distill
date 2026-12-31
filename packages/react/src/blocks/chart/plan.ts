// What a cartesian chart draws (m3.md 3.10), as plain data: which Recharts chart it is, one entry per series (kind, axis,
// stack), the axes that are drawn, the reference lines and annotations that survive, and which annotations match
// nothing. No React and no Recharts, so every rule is tested with `bun test`; `cartesian.tsx` only renders the plan.
import type { Column, Format } from "@8sk-tty/distill-schema";
import type { Formatters } from "../../types.ts";
import type { BlockDiagnosticInput } from "../diagnostic-path.ts";
import { waterfallSteps } from "./derived.ts";
import {
  stackDataKey,
  toFiniteNumber,
  X_KEY,
  type AnnotationProp,
  type ChartProps,
  type ChartRow,
  type ReferenceLineProp,
} from "./logic.ts";

export type SeriesKind = "bar" | "line" | "area";
export type AxisId = "primary" | "secondary";
type ConfiguredSeries = ChartProps["series"][number];

export interface PlannedSeries {
  field: string;
  /** Position in `props.series`: the colour, the label and the legend entry follow it, hidden or not. */
  index: number;
  kind: SeriesKind;
  axis: AxisId;
  hidden: boolean;
  /** Series that add up share one group: same axis, same kind (bar and area only draw by Recharts' `stackId`). */
  stackGroup: string | undefined;
  /** Recharts' `stackId` (bar / area). A line is stacked by its cumulative values instead (`lineStackGroups`). */
  stackId: string | undefined;
  /** The key the series is drawn from: the cumulative value for a stacked line, else its own field. */
  dataKey: string;
}

export interface AxisPlan {
  id: AxisId;
  label: string | undefined;
  min: number | undefined;
  max: number | undefined;
  /** `axes[id].format`, else the format of the first DRAWN series on this axis. */
  format: Format | undefined;
}

/** One end of a Recharts axis domain: a number, `"auto"`, or a function of the data's own bound. */
export type DomainEnd = number | "auto" | ((dataBound: number) => number);

/** Tick targets used to pick a round step: about the count Recharts draws on a Y axis. */
const NICE_STEPS = 4;

/** The smallest 1 / 2 / 5 × 10^k at or above `raw` (a positive, finite span per step). */
function niceStep(raw: number): number {
  const exp = Math.floor(Math.log10(raw));
  const base = 10 ** exp;
  const f = raw / base;
  const nice = f <= 1 + 1e-9 ? 1 : f <= 2 + 1e-9 ? 2 : f <= 5 + 1e-9 ? 5 : 10;
  return nice * base;
}

/** A multiple of a step, without floating-point noise (0.1 * 3 → 0.3). */
const clean = (n: number) => Number(n.toPrecision(12));

/** The top of an axis whose minimum is given: the data's top rounded up to a round step, always above `min`. */
function niceTop(min: number, dataMax: number): number {
  const span = dataMax - min;
  if (!(span > 0)) return min + 1;
  const step = niceStep(span / NICE_STEPS);
  return clean(Math.ceil(dataMax / step - 1e-9) * step);
}

/** The bottom of an axis whose maximum is given: zero (bars grow from it), or a round step below negative data. */
function niceBottom(max: number, dataMin: number): number {
  if (!(dataMin < 0)) return 0;
  const span = max - dataMin;
  if (!(span > 0)) return dataMin;
  const step = niceStep(span / NICE_STEPS);
  return clean(Math.floor(dataMin / step + 1e-9) * step);
}

/** Exactly one of `axes[id].min` / `max` is given: the axis keeps that end exact and rounds the other one. */
export const isOneSided = (axis: Pick<AxisPlan, "min" | "max">): boolean =>
  (axis.min === undefined) !== (axis.max === undefined);

/**
 * `axes[id].min / max` as a Recharts domain. A given side is exact. With neither given, Recharts' default `[0, "auto"]`
 * applies (bars grow from zero; `"auto"` rounds the top up). With both given the author's numbers are the domain.
 * With ONE given, Recharts' own rounding would break the exact side: the `"auto"` keyword rounds the ticks outward and
 * widens the domain past the author's bound, and a domain without it draws raw ticks that start at the data's own
 * minimum (-37.3, -3.9, 29.4…). So the open side is a round number computed here (`niceTop` / `niceBottom`: the data's
 * bound at a 1 / 2 / 5 × 10^k step, and a `max`-only axis keeps zero for data from zero up so bars still grow from it
 * and negatives are not clipped), and the plot sets `niceTicks="none"` (see `isOneSided`) so the ticks are the round
 * values inside that exact domain.
 */
export function domainOf(axis: AxisPlan): [DomainEnd, DomainEnd] {
  const { min, max } = axis;
  if (min !== undefined && max !== undefined) return [min, max];
  if (min !== undefined) return [min, (dataMax: number) => niceTop(min, dataMax)];
  if (max !== undefined) return [(dataMin: number) => niceBottom(max, dataMin), max];
  return [(dataMin: number) => Math.min(0, dataMin), "auto"];
}

export interface SeriesPlan {
  /** `bar` / `line` / `area`: the plain Recharts chart of that name. `composed`: mixed kinds or two axes. */
  kind: SeriesKind | "composed";
  series: PlannedSeries[];
  /** Only an axis that a drawn series is read on. */
  axes: Partial<Record<AxisId, AxisPlan>>;
  /** Drawn line series that stack, grouped by axis (series order): feeds `withLineStacks`. */
  lineStackGroups: string[][];
}

export const axisOf = (s: Pick<ConfiguredSeries, "field" | "axis">): AxisId =>
  s.axis === "secondary" ? "secondary" : "primary";

/**
 * The format the values of a series' field are written with: the series' own, else its column's. Of a field or a
 * column that is there twice, the first one counts.
 */
export function seriesFormats(
  cp: Pick<ChartProps, "series">,
  columns: readonly Column[],
): (field: string) => Format | undefined {
  const own = new Map<string, Format | undefined>();
  for (const s of cp.series) if (!own.has(s.field)) own.set(s.field, s.format);
  const column = new Map<string, Format | undefined>();
  for (const c of columns) if (!column.has(c.key)) column.set(c.key, c.format);
  return (field) => own.get(field) ?? column.get(field);
}

export const kindOf = (s: ConfiguredSeries, chartType: string): SeriesKind => {
  if (s.type === "bar" || s.type === "line" || s.type === "area") return s.type;
  return chartType === "line" || chartType === "area" ? chartType : "bar";
};

/**
 * The plan of the series and axes. The chart class is decided from ALL configured series, so switching a series off
 * in the legend never swaps the class (which would remount the plot); an axis is drawn only for a series that is drawn.
 */
export function planSeries(input: {
  cp: Pick<ChartProps, "chartType" | "stacked" | "series" | "axes">;
  hidden: readonly string[];
  columns: readonly Column[];
}): SeriesPlan {
  const { cp, hidden, columns } = input;
  const kinds = cp.series.map((s) => kindOf(s, cp.chartType));
  const distinct = new Set(kinds);
  const dual = cp.series.some((s) => axisOf(s) === "secondary");
  const kind: SeriesPlan["kind"] =
    distinct.size > 1 || dual ? "composed" : (kinds[0] ?? kindOf({ field: "" }, cp.chartType));

  const lineGroups = new Map<string, string[]>();
  const series = cp.series.map((s, index): PlannedSeries => {
    const k = kinds[index] ?? "bar";
    const axis = axisOf(s);
    const isHidden = hidden.includes(s.field);
    // Scatter points stand at their own values: `stacked` does not move them (nor their marks).
    const stackGroup = cp.stacked && cp.chartType !== "scatter" ? `${axis}:${k}` : undefined;
    if (stackGroup !== undefined && k === "line" && !isHidden) {
      const group = lineGroups.get(stackGroup);
      if (group === undefined) lineGroups.set(stackGroup, [s.field]);
      else group.push(s.field);
    }
    return {
      field: s.field,
      index,
      kind: k,
      axis,
      hidden: isHidden,
      stackGroup,
      stackId: k === "line" ? undefined : stackGroup,
      dataKey: stackGroup !== undefined && k === "line" ? stackDataKey(s.field) : s.field,
    };
  });

  const axes: SeriesPlan["axes"] = {};
  const formatOf = seriesFormats(cp, columns);
  for (const id of ["primary", "secondary"] as const) {
    const first = series.find((s) => s.axis === id && !s.hidden);
    if (first === undefined) continue;
    const options = cp.axes[id];
    axes[id] = {
      id,
      label: options?.label,
      min: options?.min,
      max: options?.max,
      format: options?.format ?? formatOf(first.field),
    };
  }
  return { kind, series, axes, lineStackGroups: [...lineGroups.values()] };
}

// ---------------------------------------------------------------------------
// Reference lines and annotations
// ---------------------------------------------------------------------------

export interface ReferenceLinePlan {
  /** Index in `props.referenceLines` (a stable key). */
  index: number;
  axis: "x" | AxisId;
  /** A number on a y axis; on x, the row's own x value (what Recharts places on the category axis). */
  value: number | string;
  /** The document's label; absent = the value formatted (`referenceLineLabel`). */
  label: string | undefined;
  tone: ReferenceLineProp["tone"];
}

export interface AnnotationPlan {
  /** 1-based number among the annotations that are drawn (the figure's mark and the list below it). */
  n: number;
  /** Index in `props.annotations`. */
  index: number;
  /** The matching row's own x value. */
  x: string | number;
  series: string | undefined;
  /** The value the mark sits at (the top of the stack for a stacked series); absent = the top of the band. */
  y: number | undefined;
  axis: AxisId;
  text: string;
}

export interface MarksPlan {
  referenceLines: ReferenceLinePlan[];
  annotations: AnnotationPlan[];
  /** A drawn y axis (primary when none is drawn): x reference lines and annotations without a series hang on it. */
  anchorAxis: AxisId;
  /** Indices (in `props.annotations`) of annotations that match no row / no series value: reported, not drawn. */
  unmatched: number[];
}

const sameX = (a: unknown, b: unknown): boolean => String(a) === String(b);

/** The x of a row when it has one (a null category is no place to put a mark). */
const xOf = (row: ChartRow): string | number | undefined => {
  const v = row[X_KEY];
  return typeof v === "string" || typeof v === "number" ? v : undefined;
};

/** Whether `value` is inside the explicit `min` / `max` of an axis; a side that is not given is open. */
const withinBounds = (axis: AxisPlan, value: number): boolean =>
  (axis.min === undefined || value >= axis.min) && (axis.max === undefined || value <= axis.max);

/**
 * `withinBounds` for a value that was added up: float noise (0.1 + 0.2 against a max of 0.3) is not
 * outside. The tolerance is relative to `scale`, the size of the numbers that made the value, so a sum
 * that should be 0 still counts as 0. Nothing is rounded.
 */
const withinSummedBounds = (axis: AxisPlan, value: number, scale: number): boolean => {
  const slack = (bound: number) => 1e-9 * Math.max(Math.abs(bound), scale);
  return (
    (axis.min === undefined || value >= axis.min - slack(axis.min)) &&
    (axis.max === undefined || value <= axis.max + slack(axis.max))
  );
};

/**
 * Which reference lines and annotations are drawn. A line or an annotation point outside an explicit min / max (an
 * axis with no bound on that side follows the data and the lines, so it never skips), on an axis that is not drawn,
 * or on an x that no row has is skipped without a warning (the author set the range). The x axis of a scatter is
 * numeric, so a line there needs no row: the axis grows to it. An annotation that matches no
 * row or no value of its series is `unmatched`, except when there are no rows at all: nothing is compared then (an
 * empty or loading dataset), the same as the pie / donut state check.
 * `rows` carry the series' own values (a cumulative key beside them is ignored).
 * Waterfall: the mark sits on the top of the row's bar between the running totals (`totals`: which rows are
 * totals), and that is what the bounds are checked against. Scatter: several rows may share an x, so the mark takes
 * the first of them that has a value for the series.
 */
export function planMarks(input: {
  cp: ChartProps;
  series: SeriesPlan;
  rows: readonly ChartRow[];
  totals?: readonly boolean[];
}): MarksPlan {
  const { cp, series, rows, totals = [] } = input;

  const anchorAxis: AxisId =
    series.axes.primary === undefined && series.axes.secondary !== undefined
      ? "secondary"
      : "primary";

  const referenceLines: ReferenceLinePlan[] = [];
  cp.referenceLines.forEach((line, index) => {
    if (line.axis === "x") {
      if (cp.chartType === "scatter") {
        const at = toFiniteNumber(line.value);
        if (at !== undefined)
          referenceLines.push({ index, axis: "x", value: at, label: line.label, tone: line.tone });
        return;
      }
      const row = rows.find((r) => sameX(r[X_KEY], line.value));
      const x = row === undefined ? undefined : xOf(row);
      if (row === undefined || x === undefined) return;
      referenceLines.push({ index, axis: "x", value: x, label: line.label, tone: line.tone });
      return;
    }
    const axis = series.axes[line.axis];
    const value = toFiniteNumber(line.value);
    if (axis === undefined || value === undefined || !withinBounds(axis, value)) return;
    referenceLines.push({ index, axis: line.axis, value, label: line.label, tone: line.tone });
  });

  const annotations: AnnotationPlan[] = [];
  const unmatched: number[] = [];
  /** Per waterfall field: its steps, and the largest running total up to each row. Read once, not per annotation. */
  const waterfalls = new Map<
    string,
    { steps: ReturnType<typeof waterfallSteps>; reach: number[] }
  >();
  const waterfallOf = (field: string) => {
    let found = waterfalls.get(field);
    if (found === undefined) {
      const steps = waterfallSteps(
        rows.map((r) => toFiniteNumber(r[field]) ?? null),
        totals,
      );
      let max = 0;
      found = { steps, reach: steps.map((s) => (max = Math.max(max, Math.abs(s?.end ?? 0)))) };
      waterfalls.set(field, found);
    }
    return found;
  };
  cp.annotations.forEach((a, index) => {
    if (rows.length === 0) return; // nothing to match against: not drawn, not reported
    const atX = (r: ChartRow) => sameX(r[X_KEY], a.x);
    const valued =
      cp.chartType === "scatter" && a.series !== undefined
        ? rows.find((r) => atX(r) && typeof r[a.series as string] === "number")
        : undefined;
    const row = valued ?? rows.find(atX);
    const raw = row === undefined ? undefined : xOf(row);
    if (row === undefined || raw === undefined) return void unmatched.push(index);
    if (a.series === undefined) {
      annotations.push({
        n: annotations.length + 1,
        index,
        x: raw,
        series: undefined,
        y: undefined,
        axis: anchorAxis,
        text: a.text,
      });
      return;
    }
    const target = series.series.find((s) => s.field === a.series);
    const own = target === undefined ? undefined : row[target.field];
    if (target === undefined || typeof own !== "number") return void unmatched.push(index);
    if (target.hidden) return; // switched off: not in the picture, and nothing is wrong with it
    // The mark sits on the top of what is drawn for the series: a stack adds up the drawn series up to it.
    let y = own;
    let scale = Math.abs(own);
    if (target.stackGroup !== undefined) {
      y = 0;
      for (const s of series.series) {
        if (s.stackGroup !== target.stackGroup || s.hidden || s.index > target.index) continue;
        const v = row[s.field];
        if (typeof v !== "number") continue;
        y += v;
        scale = Math.max(scale, Math.abs(v));
      }
    }
    if (cp.chartType === "waterfall") {
      const { steps, reach } = waterfallOf(target.field);
      const at = rows.indexOf(row);
      const step = steps[at];
      if (step !== undefined) y = Math.max(step.start, step.end);
      // Only the running totals up to this bar made its value: a later one must not widen the tolerance.
      scale = reach[at] ?? 0;
    }
    // An explicit bound clips the axis, so a point outside it would be drawn over the legend or the title.
    const axis = series.axes[target.axis];
    if (axis !== undefined && !withinSummedBounds(axis, y, scale)) return;
    annotations.push({
      n: annotations.length + 1,
      index,
      x: raw,
      series: a.series,
      y,
      axis: target.axis,
      text: a.text,
    });
  });
  return { referenceLines, annotations, anchorAxis, unmatched };
}

/** The label of a reference line: the document's, else the value formatted with the axis format (x: the x format). */
export function referenceLineLabel(
  line: Pick<ReferenceLinePlan, "axis" | "value"> & { label?: string | undefined },
  fmt: {
    format: Pick<Formatters, "number">;
    axisFormat: Format | undefined;
    formatX: (v: unknown) => string;
  },
): string {
  if (line.label !== undefined) return line.label;
  if (line.axis === "x") return fmt.formatX(line.value);
  return fmt.format.number(typeof line.value === "number" ? line.value : null, fmt.axisFormat);
}

/** `chart_annotation_unmatched`, one per unmatched annotation, each at its own field. */
export function annotationUnmatchedDiagnostics(
  blockId: string,
  annotations: readonly AnnotationProp[],
  unmatched: readonly number[],
): BlockDiagnosticInput[] {
  return unmatched.flatMap((index): BlockDiagnosticInput[] => {
    const a = annotations[index];
    if (a === undefined) return [];
    const where =
      a.series === undefined
        ? `no row has x ${JSON.stringify(a.x)}`
        : `no value of series "${a.series}" at x ${JSON.stringify(a.x)}`;
    return [
      {
        code: "chart_annotation_unmatched",
        field: ["props", "annotations", index],
        message: `Chart "${blockId}": annotation ${index + 1} ("${a.text}") is left out: ${where}.`,
      },
    ];
  });
}
