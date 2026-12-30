// The mark in front of a legend entry: a square of the colour, or, where the palette preset gives the series or
// slice a cue besides colour (cues.ts), an inline SVG that shows the same shape, dash and pattern as the plot. The
// pattern is the plot's own (`PatternDefs`), so the legend has to be in the same tree as its chart.
// A switched-off entry is hollow, so the state is not carried by colour alone.
import type { CSSProperties, ReactElement } from "react";
import type { ChartStyle } from "./adapter.ts";

export interface LegendCue {
  /** The dash, marker and pattern of the plot's marks. */
  style: ChartStyle;
  /** The entry is a line: its mark is a piece of it, not a single point. */
  line: boolean;
}

/** The marker shapes, centred on 0,0 (the plot's are Recharts' `Symbols` of the same names). */
const MARKERS: Record<Exclude<NonNullable<ChartStyle["marker"]>, "none">, string> = {
  circle: "M-4,0A4,4,0,1,0,4,0A4,4,0,1,0,-4,0Z",
  square: "M-3.5,-3.5h7v7h-7Z",
  triangle: "M0,-4.5L4.5,3.5L-4.5,3.5Z",
  diamond: "M0,-5L3.5,0L0,5L-3.5,0Z",
  cross:
    "M-4.5,-1.5L-1.5,-1.5L-1.5,-4.5L1.5,-4.5L1.5,-1.5L4.5,-1.5L4.5,1.5L1.5,1.5L1.5,4.5L-1.5,4.5L-1.5,1.5L-4.5,1.5Z",
};

const PRINTED: CSSProperties = {
  flex: "none",
  overflow: "visible",
  printColorAdjust: "exact",
  WebkitPrintColorAdjust: "exact",
};

function Svg({ width, children }: { width: number; children: ReactElement | ReactElement[] }) {
  return (
    <svg
      aria-hidden="true"
      focusable="false"
      width={width}
      height={12}
      className="ds:align-baseline"
      style={PRINTED}
    >
      {children}
    </svg>
  );
}

export function LegendMark({
  color,
  hidden,
  cue,
}: {
  color: string;
  hidden: boolean;
  cue?: LegendCue | undefined;
}): ReactElement {
  const { dash, marker, patternId } = cue?.style ?? {};
  const shape = marker === undefined || marker === "none" ? undefined : MARKERS[marker];
  if (patternId !== undefined)
    return (
      <Svg width={16}>
        <rect
          x={0.75}
          y={0.75}
          width={14.5}
          height={10.5}
          rx={2}
          fill={hidden ? "none" : `url(#${patternId})`}
          stroke={color}
          strokeWidth={1.5}
          strokeDasharray={dash}
        />
      </Svg>
    );
  if (cue === undefined || (shape === undefined && dash === undefined))
    return (
      <span
        aria-hidden="true"
        style={{
          width: 10,
          height: 10,
          borderRadius: 2,
          flex: "none",
          background: hidden ? "transparent" : color,
          boxShadow: hidden ? `inset 0 0 0 1.5px ${color}` : undefined,
        }}
      />
    );
  // wide enough for a whole period of the longest dash
  const width = cue.line ? 32 : 12;
  return (
    <Svg width={width}>
      {cue.line ? (
        <line
          x1={0}
          x2={width}
          y1={6}
          y2={6}
          stroke={color}
          strokeWidth={2}
          strokeDasharray={dash}
        />
      ) : (
        <></>
      )}
      {shape === undefined ? (
        <></>
      ) : (
        <path
          d={shape}
          transform={`translate(${width / 2} 6)`}
          fill={hidden ? "var(--ds-card)" : color}
          stroke={color}
          strokeWidth={hidden ? 1.5 : 0}
        />
      )}
    </Svg>
  );
}
