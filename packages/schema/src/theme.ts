import { z } from "zod";

/**
 * The one colour pattern: `#rgb` or `#rrggbb`. The Zod schema and the generated JSON Schema both
 * use it, so no CSS can get in through a colour (m3.md §3.1).
 */
export const COLOR_PATTERN = /^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/;

const colorSchema = z.string().regex(COLOR_PATTERN, "Expected #rgb or #rrggbb");

/** The palette presets a document can name. */
export const PALETTE_PRESET_NAMES = ["default", "colorblind", "grayscale"] as const;
export type PalettePreset = (typeof PALETTE_PRESET_NAMES)[number];

export const COLOR_SCHEMES = ["light", "dark", "auto"] as const;

export const palettePresetSchema = z.enum(PALETTE_PRESET_NAMES);
export const colorSchemeSchema = z.enum(COLOR_SCHEMES);

/** The colours of the chart series, 1 to 12, or the name of a preset. */
export const paletteSchema = z.union([palettePresetSchema, z.array(colorSchema).min(1).max(12)]);

/** `theme` at the top of a document: how the document wants to be coloured (m3.md §3.1). */
export const documentThemeSchema = z.strictObject({
  palette: paletteSchema.optional(),
  colorScheme: colorSchemeSchema.optional(),
});

export type DocumentTheme = z.output<typeof documentThemeSchema>;
