// The drawn reference lines and annotation marks of the cartesian plot (m3.md 3.10), from the plan in `plan.ts`
// (which of them exist, their numbers). Functions that return Recharts elements (not components): Recharts reads
// its children's props from the chart. All text is SVG text of plain strings, never HTML.
import type { Format } from "@8sk-tty/distill-schema";
import { ReferenceDot, ReferenceLine } from "recharts";
import type { Formatters } from "../../types.ts";
import { GRID, MUTED } from "./logic.ts";
import {
  referenceLineLabel,
  type AnnotationPlan,
  type AxisId,
  type ReferenceLinePlan,
} from "./plan.ts";

const TONE_COLOR: Record<ReferenceLinePlan["tone"], string> = {
  neutral: "var(--ds-tone-neutral-fg)",
  positive: "var(--ds-tone-success-fg)",
  negative: "var(--ds-tone-danger-fg)",
  warning: "var(--ds-tone-warning-fg)",
};

/** Where an annotation's text sits against its mark: it starts / ends at the plot's first / last category. */
export type TextAnchor = "start" | "middle" | "end";

const HALO = {
  stroke: "var(--ds-card)",
  strokeWidth: 3,
  paintOrder: "stroke",
} as const;

export function referenceLineElements(
  lines: readonly ReferenceLinePlan[],
  fmt: {
    format: Formatters;
    formatX: (v: unknown) => string;
    /** The format of each drawn y axis (what its ticks are written with). */
    axisFormats: Partial<Record<AxisId, Format | undefined>>;
    /** A drawn Y axis: a vertical line has no axis of its own, but Recharts looks one up by id to know its length. */
    anchorAxis: AxisId;
  },
) {
  return lines.map((line) => {
    const color = TONE_COLOR[line.tone];
    const text = referenceLineLabel(line, {
      format: fmt.format,
      formatX: fmt.formatX,
      axisFormat: line.axis === "x" ? undefined : fmt.axisFormats[line.axis],
    });
    const label = {
      value: text,
      position: line.axis === "secondary" ? "insideTopRight" : "insideTopLeft",
      fill: color,
      fontSize: 12,
      ...HALO,
    } as const;
    const common = {
      stroke: color,
      strokeDasharray: "4 3",
      strokeWidth: 1.5,
      // A line outside an explicit min / max never gets here (`planMarks` skips it), so what is left either lies
      // inside the domain or sits beyond the data on an axis side that is open: the axis grows to it. "discard"
      // would drop a target line above or below the data.
      ifOverflow: "extendDomain",
      label,
    } as const;
    return line.axis === "x" ? (
      <ReferenceLine
        key={`ref:${line.index}`}
        x={line.value}
        yAxisId={fmt.anchorAxis}
        {...common}
      />
    ) : (
      <ReferenceLine
        key={`ref:${line.index}`}
        y={line.value as number}
        yAxisId={line.axis}
        {...common}
      />
    );
  });
}

interface MarkShape {
  /** The text drawn in the figure (wide); absent = a number badge (narrow). */
  text: string | undefined;
  n: number;
  anchor: TextAnchor;
}

/** The mark of an annotation on a series: a ringed dot, with the text above it or a number badge above it. */
function pointShape({ text, n, anchor }: MarkShape) {
  return function PointMark(props: { cx?: number; cy?: number }) {
    const { cx, cy } = props;
    if (cx === undefined || cy === undefined) return <g />;
    return (
      <g data-distill-chart-annotation={n}>
        <circle cx={cx} cy={cy} r={4} fill="var(--ds-card)" stroke="var(--ds-fg)" strokeWidth={2} />
        {text === undefined ? (
          <Badge x={cx} y={cy - 14} n={n} />
        ) : (
          <text x={cx} y={cy - 10} textAnchor={anchor} fontSize={12} fill="var(--ds-fg)" {...HALO}>
            {text}
          </text>
        )}
      </g>
    );
  };
}

/**
 * The mark of an annotation on a category (no series): a faint rule down the plot, the text or badge at the top.
 * Recharts gives a vertical ReferenceLine shape `y1` = the bottom of the plot and `y2` = the top, so the label hangs
 * from `min(y1, y2)` (the top), never from `y1`. Exported for the render test.
 */
export function bandShape({ text, n, anchor }: MarkShape) {
  return function BandMark(props: { x1?: number; x2?: number; y1?: number; y2?: number }) {
    const { x1, y1, y2 } = props;
    if (x1 === undefined || y1 === undefined || y2 === undefined) return <g />;
    const top = Math.min(y1, y2);
    return (
      <g data-distill-chart-annotation={n}>
        <line x1={x1} x2={x1} y1={y1} y2={y2} stroke={GRID} strokeWidth={1} strokeDasharray="2 3" />
        {text === undefined ? (
          <Badge x={x1} y={top + 10} n={n} />
        ) : (
          <text x={x1} y={top + 12} textAnchor={anchor} fontSize={12} fill="var(--ds-fg)" {...HALO}>
            {text}
          </text>
        )}
      </g>
    );
  };
}

function Badge(p: { x: number; y: number; n: number }) {
  return (
    <g>
      <circle cx={p.x} cy={p.y} r={8} fill="var(--ds-fg)" />
      <text
        x={p.x}
        y={p.y}
        textAnchor="middle"
        dominantBaseline="central"
        fontSize={11}
        fill="var(--ds-card)"
      >
        {p.n}
      </text>
    </g>
  );
}

/**
 * One element per drawn annotation. `numbered`: a narrow screen draws only the number (the list below the figure
 * holds the text); otherwise the text is in the figure. `anchorOf` gives the text anchor of an x (the plot's ends
 * keep the text inside the figure).
 */
export function annotationElements(
  annotations: readonly AnnotationPlan[],
  numbered: boolean,
  anchorOf: (x: string | number) => TextAnchor,
  anchorAxis: AxisId,
) {
  return annotations.map((a) => {
    const shape = {
      text: numbered ? undefined : a.text,
      n: a.n,
      anchor: anchorOf(a.x),
    };
    return a.y === undefined || a.series === undefined ? (
      <ReferenceLine
        key={`note:${a.index}`}
        x={a.x}
        yAxisId={anchorAxis}
        ifOverflow="visible"
        stroke={MUTED}
        shape={bandShape(shape)}
      />
    ) : (
      <ReferenceDot
        key={`note:${a.index}`}
        x={a.x}
        y={a.y}
        yAxisId={a.axis}
        ifOverflow="visible"
        r={4}
        shape={pointShape(shape)}
      />
    );
  });
}
