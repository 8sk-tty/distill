// The cues besides colour of the palette presets (docs/design/v1/m7.md 3.1). Pure: the chart turns a `pattern`
// kind into the id of a `<pattern>` it writes itself (pattern-defs.tsx), an adapter draws `dash` and `marker`.
// The default preset and a custom colour list have none.
import type { PalettePreset } from "@8sk-tty/distill-schema";
import type { ChartStyle } from "./adapter.ts";

export type MarkKind = "line" | "area" | "bar" | "slice" | "point";
export type PatternKind = "diagonal" | "dots" | "grid";
export type ToneName = "increase" | "decrease" | "total";

export interface MarkCue {
  dash?: string;
  marker?: NonNullable<ChartStyle["marker"]>;
  pattern?: PatternKind;
}

const MARKERS = ["circle", "square", "triangle", "diamond", "cross"] as const;
// Step 0 is the plain one: a solid line and a filled shape.
const DASHES = [undefined, "6 3", "2 3", "8 3 2 3"];
const PATTERNS = [undefined, "diagonal", "dots", "grid"] as const;

/** `colorIndex` is the series' index; for a pie slice its index over `sliceLookCount` looks. */
export function markCue(
  preset: PalettePreset | undefined,
  colorIndex: number,
  kind: MarkKind,
): MarkCue {
  if (preset !== "colorblind" && preset !== "grayscale") return {};
  const i = colorIndex;
  const marker = kind === "line" || kind === "point" ? MARKERS[i % MARKERS.length] : undefined;
  if (preset === "colorblind") return marker === undefined ? {} : { marker };
  // four grays: each time they repeat, the dash and the pattern move one step further
  const step = ((i % 4) + Math.floor(i / 4)) % 4;
  const dash = kind === "line" || kind === "area" ? DASHES[step] : undefined;
  const pattern = kind === "line" || kind === "point" ? undefined : PATTERNS[step];
  return {
    ...(dash === undefined ? {} : { dash }),
    ...(marker === undefined ? {} : { marker }),
    ...(pattern === undefined ? {} : { pattern }),
  };
}

/**
 * How many pie slices in a row look different: each gray comes with each pattern in grayscale, elsewhere the
 * colours alone.
 */
export function sliceLookCount(preset: PalettePreset | undefined, colorCount: number): number {
  return preset === "grayscale" ? colorCount * PATTERNS.length : colorCount;
}

/** The waterfall's tones: increase, decrease and total apart without colour (grayscale). */
export function toneCue(preset: PalettePreset | undefined, tone: ToneName): MarkCue {
  if (preset !== "grayscale" || tone === "increase") return {};
  return { pattern: tone === "decrease" ? "diagonal" : "dots" };
}
