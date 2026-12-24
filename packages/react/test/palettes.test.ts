// The palette presets (docs/design/v1/m7.md 3.1): the public `PALETTE_PRESETS` table. css.test.ts ties it to the
// built stylesheet and measures the contrast of every colour (S17).
import { describe, expect, test } from "bun:test";
import { PALETTE_PRESETS } from "../src/index.ts";

describe("PALETTE_PRESETS", () => {
  test("has one entry per preset name of the schema", () => {
    expect(Object.keys(PALETTE_PRESETS)).toEqual(["default", "colorblind", "grayscale"]);
  });

  test("8 default, 7 colorblind and 4 grayscale colours in each scheme", () => {
    for (const [name, count] of [
      ["default", 8],
      ["colorblind", 7],
      ["grayscale", 4],
    ] as const) {
      expect(PALETTE_PRESETS[name].light).toHaveLength(count);
      expect(PALETTE_PRESETS[name].dark).toHaveLength(count);
    }
  });

  test("colorblind and grayscale are the colours of m7.md", () => {
    expect(PALETTE_PRESETS.colorblind).toEqual({
      light: ["#0072b2", "#d55e00", "#007a5a", "#b4307d", "#a35f00", "#5c5c5c", "#7a6a00"],
      dark: ["#56b4e9", "#e69f00", "#009e73", "#cc79a7", "#f0e442", "#d55e00", "#bbbbbb"],
    });
    expect(PALETTE_PRESETS.grayscale).toEqual({
      light: ["#1a1a1a", "#4d4d4d", "#6b6b6b", "#878787"],
      dark: ["#f2f2f2", "#c8c8c8", "#a3a3a3", "#858585"],
    });
  });

  test("cannot be changed by a host", () => {
    expect(Object.isFrozen(PALETTE_PRESETS)).toBe(true);
    for (const preset of Object.values(PALETTE_PRESETS)) {
      expect(Object.isFrozen(preset)).toBe(true);
      expect(Object.isFrozen(preset.light)).toBe(true);
      expect(Object.isFrozen(preset.dark)).toBe(true);
    }
  });
});
