// The cues besides colour of the palette presets (docs/design/v1/m7.md 3.1): pure functions of the preset, the
// colour index and the kind of mark. chart-cues-render.test.tsx pins what the chart hands to its adapter.
import { describe, expect, test } from "bun:test";
import { markCue, toneCue, type MarkKind, type PatternKind } from "../src/blocks/chart/cues.ts";

const KINDS: MarkKind[] = ["line", "area", "bar", "slice", "point"];
const range = (n: number) => Array.from({ length: n }, (_, i) => i);
const SHAPES = ["circle", "square", "triangle", "diamond", "cross"];

describe("markCue", () => {
  test("the default preset and a custom list have no cue", () => {
    for (const preset of ["default", undefined] as const)
      for (const kind of KINDS)
        for (const i of range(9)) expect(markCue(preset, i, kind)).toEqual({});
  });

  test("colorblind: five marker shapes on lines and points, nothing else", () => {
    for (const kind of ["line", "point"] as const)
      expect(range(7).map((i) => markCue("colorblind", i, kind))).toEqual(
        [...SHAPES, "circle", "square"].map((marker) => ({ marker })) as never,
      );
    for (const kind of ["area", "bar", "slice"] as const)
      for (const i of range(7)) expect(markCue("colorblind", i, kind)).toEqual({});
  });

  // step = (i % 4 + floor(i / 4)) % 4
  test("grayscale bars and slices: the pattern advances by one each time the four grays repeat", () => {
    const expected: (PatternKind | undefined)[] = [
      undefined,
      "diagonal",
      "dots",
      "grid",
      "diagonal",
      "dots",
      "grid",
      undefined,
      "dots",
      "grid",
      undefined,
      "diagonal",
    ];
    for (const kind of ["bar", "slice"] as const) {
      expect(range(12).map((i) => markCue("grayscale", i, kind).pattern)).toEqual(expected);
      expect(markCue("grayscale", 0, kind)).toEqual({});
      expect(markCue("grayscale", 4, kind)).toEqual({ pattern: "diagonal" });
    }
  });

  test("grayscale lines: dash by the same step, marker by i % 5, never a pattern", () => {
    expect(range(6).map((i) => markCue("grayscale", i, "line"))).toEqual([
      { marker: "circle" },
      { dash: "6 3", marker: "square" },
      { dash: "2 3", marker: "triangle" },
      { dash: "8 3 2 3", marker: "diamond" },
      { dash: "6 3", marker: "cross" },
      { dash: "2 3", marker: "circle" },
    ]);
  });

  test("grayscale areas have the pattern and the dash of their edge, points only the marker", () => {
    expect(markCue("grayscale", 1, "area")).toEqual({ dash: "6 3", pattern: "diagonal" });
    expect(range(6).map((i) => markCue("grayscale", i, "point"))).toEqual(
      [...SHAPES, "circle"].map((marker) => ({ marker })) as never,
    );
  });

  test("grayscale: the colour and the step together differ for the first sixteen series", () => {
    const pairs = range(16).map((i) => `${i % 4}/${markCue("grayscale", i, "bar").pattern}`);
    expect(new Set(pairs).size).toBe(16);
  });
});

describe("toneCue (waterfall)", () => {
  test("grayscale: increase, decrease and total differ without colour", () => {
    expect(toneCue("grayscale", "increase")).toEqual({});
    expect(toneCue("grayscale", "decrease")).toEqual({ pattern: "diagonal" });
    expect(toneCue("grayscale", "total")).toEqual({ pattern: "dots" });
  });

  test("the other presets add none (m7.md 3.1: no pattern)", () => {
    for (const preset of ["default", "colorblind", undefined] as const)
      for (const tone of ["increase", "decrease", "total"] as const)
        expect(toneCue(preset, tone)).toEqual({});
  });
});
