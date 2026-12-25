// The drawn reference lines and annotation marks of the cartesian plot (m3.md 3.10), from the plan in `plan.ts`
// (which of them exist, their numbers). Functions that return Recharts elements (not components): Recharts reads
// its children's props from the chart. All text is SVG text of plain strings, never HTML.
import type { Format } from "@8sk-tty/distill-schema";
import type { ComponentProps } from "react";
import { Label, ReferenceDot, ReferenceLine } from "recharts";
import type { Formatters } from "../../types.ts";
import type { ChartMarks, ChartThemeColors } from "./adapter.ts";
import type { UseChartTexts } from "./data-labels.tsx";
import { referenceLineLabel, type AxisId } from "./plan.ts";

/** Where an annotation's text sits against its mark: it starts / ends at the plot's first / last category. */
export type TextAnchor = "start" | "middle" | "end";

/**
 * `inert`: the chart's marks can be operated, so what is drawn over them takes no pointer and the click reaches the
 * mark underneath. None of these carries a tooltip or a title that would need the pointer.
 */
const pointerEventsOf = (inert: boolean | undefined) => (inert ? "none" : undefined);

/** A card-coloured outline that keeps text readable over gridlines and marks. */
export const halo = (colors: ChartThemeColors) =>
  ({ stroke: colors.card.color, strokeWidth: 3, paintOrder: "stroke" }) as const;

interface ReferenceTextFormat {
  formatX: (v: unknown) => string;
  formatNumber: Formatters["number"];
  /** The format of each drawn y axis (what its ticks are written with). */
  axisFormats: Readonly<Partial<Record<AxisId, Format | undefined>>>;
}

/** What is written beside a reference line. */
export const referenceLineText = (
  line: ChartMarks["referenceLines"][number],
  fmt: ReferenceTextFormat,
): string =>
  referenceLineLabel(line, {
    format: { number: fmt.formatNumber },
    formatX: fmt.formatX,
    axisFormat: line.axis === "x" ? undefined : fmt.axisFormats[line.axis],
  });

type LineTextPosition =
  | "insideTopLeft"
  | "insideTopRight"
  | "insideBottomLeft"
  | "insideBottomRight";

/**
 * A reference line's text, on the other side of its line where the chart's layout says so. The text reads the layout,
 * not the line: Recharts registers a line again on every render of it, which changes the scales, so a line that
 * rendered on each change of a scale would loop.
 */
function PlacedLineText({
  index,
  useTexts,
  other,
  text,
}: {
  index: number;
  useTexts: UseChartTexts;
  other: LineTextPosition;
  text: ComponentProps<typeof Label> & { position: LineTextPosition };
}) {
  const flipped = useTexts()?.flipped.has(index);
  return <Label {...text} position={flipped ? other : text.position} />;
}

export function referenceLineElements(
  lines: ChartMarks["referenceLines"],
  fmt: ReferenceTextFormat & {
    /** A drawn Y axis: a vertical line has no axis of its own, but Recharts looks one up by id to know its length. */
    anchorAxis: AxisId;
    colors: ChartThemeColors;
    inert?: boolean;
    /** The layout of the chart's texts (cartesian); absent: every text stays where it is by default. */
    useTexts?: UseChartTexts;
  },
) {
  const pointerEvents = pointerEventsOf(fmt.inert);
  return lines.map((line) => {
    const { color } = line;
    const label = {
      value: referenceLineText(line, fmt),
      position: line.axis === "secondary" ? "insideTopRight" : "insideTopLeft",
      fill: color,
      fontSize: 12,
      ...halo(fmt.colors),
      ...(pointerEvents && { pointerEvents }),
    } as const;
    const common = {
      stroke: color,
      strokeDasharray: "4 3",
      strokeWidth: 1.5,
      // A line outside an explicit min / max never gets here (`planMarks` skips it), so what is left either lies
      // inside the domain or sits beyond the data on an axis side that is open: the axis grows to it. "discard"
      // would drop a target line above or below the data. The same goes for x on a scatter, whose x axis is numeric.
      ifOverflow: "extendDomain",
      ...(pointerEvents && { pointerEvents }),
    } as const;
    const at =
      line.axis === "x"
        ? { x: line.value, yAxisId: fmt.anchorAxis }
        : { y: line.value as number, yAxisId: line.axis };
    const key = `ref:${line.index}`;
    // a horizontal line's text goes above it, a vertical line's to its left
    const other: LineTextPosition =
      line.axis === "x"
        ? "insideTopRight"
        : line.axis === "secondary"
          ? "insideBottomRight"
          : "insideBottomLeft";
    return (
      <ReferenceLine
        key={key}
        {...at}
        {...common}
        label={
          fmt.useTexts ? (
            <PlacedLineText index={line.index} useTexts={fmt.useTexts} other={other} text={label} />
          ) : (
            label
          )
        }
      />
    );
  });
}

interface MarkShape {
  /** The text drawn in the figure (wide); absent = a number badge (narrow). */
  text: string | undefined;
  n: number;
  anchor: TextAnchor;
  colors: ChartThemeColors;
  inert?: boolean;
  /** Raises the text or badge, not the dot: a value label sits there. On a category, above the plot's top. */
  lift?: number;
}

/** The mark of an annotation on a series: a ringed dot, with the text above it or a number badge above it. */
export function pointShape({ text, n, anchor, colors, inert, lift = 0 }: MarkShape) {
  return function PointMark(props: { cx?: number; cy?: number }) {
    const { cx, cy } = props;
    if (cx === undefined || cy === undefined) return <g />;
    return (
      <g data-distill-chart-annotation={n} pointerEvents={pointerEventsOf(inert)}>
        <circle
          cx={cx}
          cy={cy}
          r={4}
          fill={colors.card.color}
          stroke={colors.fg.color}
          strokeWidth={2}
        />
        {text === undefined ? (
          <Badge x={cx} y={cy - 14 - lift} n={n} colors={colors} />
        ) : (
          <text
            x={cx}
            y={cy - 10 - lift}
            textAnchor={anchor}
            fontSize={12}
            fill={colors.fg.color}
            {...halo(colors)}
          >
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
 * from `min(y1, y2)` (the top), never from `y1`. With value labels (`lift`) it goes above the plot instead, clear of
 * the label of a mark that reaches the top. Exported for the render test.
 */
export function bandShape({ text, n, anchor, colors, inert, lift = 0 }: MarkShape) {
  return function BandMark(props: { x1?: number; x2?: number; y1?: number; y2?: number }) {
    const { x1, y1, y2 } = props;
    if (x1 === undefined || y1 === undefined || y2 === undefined) return <g />;
    const top = Math.min(y1, y2);
    return (
      <g data-distill-chart-annotation={n} pointerEvents={pointerEventsOf(inert)}>
        <line
          x1={x1}
          x2={x1}
          y1={y1}
          y2={y2}
          stroke={colors.border.color}
          strokeWidth={1}
          strokeDasharray="2 3"
        />
        {text === undefined ? (
          <Badge x={x1} y={lift > 0 ? top - 14 - lift : top + 10} n={n} colors={colors} />
        ) : (
          <text
            x={x1}
            y={lift > 0 ? top - 10 - lift : top + 12}
            textAnchor={anchor}
            fontSize={12}
            fill={colors.fg.color}
            {...halo(colors)}
          >
            {text}
          </text>
        )}
      </g>
    );
  };
}

function Badge(p: { x: number; y: number; n: number; colors: ChartThemeColors }) {
  return (
    <g>
      <circle cx={p.x} cy={p.y} r={8} fill={p.colors.fg.color} />
      <text
        x={p.x}
        y={p.y}
        textAnchor="middle"
        dominantBaseline="central"
        fontSize={11}
        fill={p.colors.card.color}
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
  annotations: ChartMarks["annotations"],
  numbered: boolean,
  anchorOf: (x: string | number) => TextAnchor,
  anchorAxis: AxisId,
  colors: ChartThemeColors,
  inert?: boolean,
  /** How far a note is raised to clear the value labels (`pointShape`, `bandShape`). */
  liftOf?: (a: ChartMarks["annotations"][number]) => number,
) {
  return annotations.map((a) => {
    const shape = {
      text: numbered ? undefined : a.text,
      n: a.n,
      anchor: anchorOf(a.x),
      colors,
      inert,
      lift: liftOf?.(a) ?? 0,
    };
    return a.y === undefined || a.series === undefined ? (
      <ReferenceLine
        key={`note:${a.index}`}
        x={a.x}
        yAxisId={anchorAxis}
        ifOverflow="visible"
        stroke={colors.mutedFg.color}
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
