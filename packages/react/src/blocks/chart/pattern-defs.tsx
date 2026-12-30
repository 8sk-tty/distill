// The `<pattern>` elements the cues of one chart point at (docs/design/v1/m7.md 3.1). Each chart writes its own,
// outside its figure and in the same tree as the marks, so an id never resolves into a hidden copy. Never
// `display: none` (nothing would be painted). The variables in a pattern resolve here, not at the mark.
import type { CSSProperties } from "react";
import type { PatternKind } from "./cues.ts";

export interface ChartPattern {
  id: string;
  kind: PatternKind;
  /** The CSS colour of the mark. */
  color: string;
  /** Without the card-coloured background: an area lies over the areas before it and must let them show. */
  bare: boolean;
}

/** Strokes of an 8 x 8 tile. */
const PATHS: Record<Exclude<PatternKind, "dots">, string> = {
  diagonal: "M-2 2l4 -4M0 8l8 -8M6 10l4 -4",
  grid: "M0 4h8M4 0v8",
};

function Tile({ kind, color }: { kind: PatternKind; color: string }) {
  if (kind === "dots") return <circle cx={4} cy={4} r={2} style={{ fill: color }} />;
  return <path d={PATHS[kind]} strokeWidth={2.5} style={{ stroke: color }} />;
}

const HIDDEN: CSSProperties = { position: "absolute" };

export function PatternDefs({ patterns }: { patterns: readonly ChartPattern[] }) {
  if (patterns.length === 0) return null;
  return (
    <svg
      width="0"
      height="0"
      aria-hidden="true"
      focusable="false"
      className="ds:align-baseline"
      style={HIDDEN}
    >
      <defs>
        {patterns.map((p) => (
          <pattern key={p.id} id={p.id} patternUnits="userSpaceOnUse" width={8} height={8}>
            {!p.bare && <rect width={8} height={8} style={{ fill: "var(--ds-card)" }} />}
            <Tile kind={p.kind} color={p.color} />
          </pattern>
        ))}
      </defs>
    </svg>
  );
}
