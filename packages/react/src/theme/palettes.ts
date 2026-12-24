// The series colours of the palette presets (docs/design/v1/m7.md 3.1), public as `PALETTE_PRESETS` so a host can
// use the same colours. The chart colours themselves come from CSS variables (styles/theme.css and the print pins);
// test/css.test.ts ties them to this table and measures the contrast of every colour.
// `default` is written as `oklch()` in the CSS: the values here are the same colours in sRGB.
import type { PalettePreset } from "@8sk-tty/distill-schema";

export interface PaletteColors {
  readonly light: readonly string[];
  readonly dark: readonly string[];
}

const preset = (light: string[], dark: string[]): PaletteColors =>
  Object.freeze({ light: Object.freeze(light), dark: Object.freeze(dark) });

export const PALETTE_PRESETS: Readonly<Record<PalettePreset, PaletteColors>> = Object.freeze({
  default: preset(
    ["#1570d1", "#da7827", "#00986c", "#be47b8", "#a68e27", "#0092b0", "#7b57c8", "#ad524d"],
    ["#3c8ff4", "#f59145", "#37b78a", "#e068d8", "#dabc43", "#00b2d1", "#a17ff5", "#df7f78"],
  ),
  colorblind: preset(
    ["#0072b2", "#d55e00", "#007a5a", "#b4307d", "#a35f00", "#5c5c5c", "#7a6a00"],
    ["#56b4e9", "#e69f00", "#009e73", "#cc79a7", "#f0e442", "#d55e00", "#bbbbbb"],
  ),
  grayscale: preset(
    ["#1a1a1a", "#4d4d4d", "#6b6b6b", "#878787"],
    ["#f2f2f2", "#c8c8c8", "#a3a3a3", "#858585"],
  ),
});
