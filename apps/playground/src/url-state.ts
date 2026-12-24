// URL ⇄ controls. Parameters: sample=<name> mode=dashboard|report|slides width=390|768|1280 (absent = full) strict=1
// palette=<preset> printPalette=<preset> (absent = not passed to the renderer)
import { PALETTE_PRESETS, type Mode } from "@8sk-tty/distill";

export const MODES: readonly Mode[] = ["dashboard", "report", "slides"];
export const WIDTHS = [390, 768, 1280] as const;
export type Width = (typeof WIDTHS)[number];
export type Preset = keyof typeof PALETTE_PRESETS;
export const PRESETS = Object.keys(PALETTE_PRESETS) as readonly Preset[];

export interface UrlState {
  sample: string;
  mode: Mode;
  /** null = full width */
  width: Width | null;
  strict: boolean;
  /** The renderer's `palette` / `printPalette`; null = not passed. */
  palette: Preset | null;
  printPalette: Preset | null;
}

export const DEFAULT_SAMPLE = "clean/monthly-report";

export function readUrlState(search: string, sampleNames: readonly string[]): UrlState {
  const p = new URLSearchParams(search);
  const sample = p.get("sample");
  const mode = p.get("mode");
  const width = Number(p.get("width"));
  return {
    sample:
      sample !== null && sampleNames.includes(sample)
        ? sample
        : sampleNames.includes(DEFAULT_SAMPLE)
          ? DEFAULT_SAMPLE
          : (sampleNames[0] ?? DEFAULT_SAMPLE),
    mode: MODES.find((m) => m === mode) ?? "dashboard",
    width: WIDTHS.find((w) => w === width) ?? null,
    strict: p.get("strict") === "1",
    palette: PRESETS.find((n) => n === p.get("palette")) ?? null,
    printPalette: PRESETS.find((n) => n === p.get("printPalette")) ?? null,
  };
}

/** Replaces the URL without adding history entries; "/" stays readable in `sample`. */
export function writeUrlState(state: UrlState): void {
  const parts = [
    `sample=${encodeURIComponent(state.sample).replaceAll("%2F", "/")}`,
    `mode=${state.mode}`,
  ];
  if (state.width !== null) parts.push(`width=${state.width}`);
  if (state.strict) parts.push("strict=1");
  if (state.palette !== null) parts.push(`palette=${state.palette}`);
  if (state.printPalette !== null) parts.push(`printPalette=${state.printPalette}`);
  history.replaceState(null, "", `${location.pathname}?${parts.join("&")}${location.hash}`);
}
