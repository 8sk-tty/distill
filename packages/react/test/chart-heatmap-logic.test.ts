// The pure parts of the heatmap (m4.md 3.9): the cells, their density and text colour, and the width below which the
// chart scrolls instead of shrinking. Shared by the Renderer (width, colour strip) and the adapter (cells).
import { describe, expect, test } from "bun:test";
import {
  CELL_MIN,
  cellDensity,
  cellTextRole,
  heatmapGrid,
  heatmapMinWidth,
} from "../src/blocks/chart/adapters/heatmap-logic.ts";

const rows = [
  { h: "09", d: "Mon", v: 1 },
  { h: "10", d: "Mon", v: null },
  { h: "09", d: "Tue", v: 5 },
  { h: "09", d: "Mon", v: 99 },
  { h: null, d: "Tue", v: 3 },
  { h: "10", d: null, v: 3 },
];

describe("heatmapGrid", () => {
  const grid = heatmapGrid(rows, "h", "d", "v");
  test("x and y in order of first appearance; a row without x or y is left out", () => {
    expect(grid.xs).toEqual(["09", "10"]);
    expect(grid.ys).toEqual(["Mon", "Tue"]);
  });
  test("a duplicate (x, y) uses the first row, a null cell stays a cell", () => {
    expect(grid.cells).toEqual([
      { x: "09", y: "Mon", value: 1, rowIndex: 0 },
      { x: "10", y: "Mon", value: null, rowIndex: 1 },
      { x: "09", y: "Tue", value: 5, rowIndex: 2 },
    ]);
  });
  test("min and max of the drawn cells (not of skipped or duplicate rows)", () => {
    expect([grid.min, grid.max]).toEqual([1, 5]);
  });
  test("the first row wins even when its value is null", () => {
    const g = heatmapGrid(
      [
        { h: "a", d: "b", v: null },
        { h: "a", d: "b", v: 2 },
      ],
      "h",
      "d",
      "v",
    );
    expect(g.cells).toEqual([{ x: "a", y: "b", value: null, rowIndex: 0 }]);
  });
});

describe("cellDensity", () => {
  test("linear from a visible minimum to 100%", () => {
    expect(cellDensity(0, 0, 10)).toBeCloseTo(0.15);
    expect(cellDensity(5, 0, 10)).toBeCloseTo(0.575);
    expect(cellDensity(10, 0, 10)).toBe(1);
  });
  test("min = max gives one fixed density", () => {
    expect(cellDensity(7, 7, 7)).toBe(0.6);
  });
});

describe("cellTextRole", () => {
  const light = { bg: "#ffffff", fg: "#111111" };
  const dark = { bg: "#111111", fg: "#eeeeee" };
  test("the one of fg / bg with the larger contrast against the blended fill", () => {
    expect(cellTextRole("#1d4ed8", light.fg, light.bg, 1)).toBe("bg");
    expect(cellTextRole("#1d4ed8", light.fg, light.bg, 0.15)).toBe("fg");
    expect(cellTextRole("#93c5fd", dark.fg, dark.bg, 1)).toBe("bg");
    expect(cellTextRole("#93c5fd", dark.fg, dark.bg, 0.15)).toBe("fg");
  });
  test("colours that could not be resolved: by density alone", () => {
    expect(cellTextRole(undefined, undefined, undefined, 0.2)).toBe("fg");
    expect(cellTextRole(undefined, undefined, undefined, 0.9)).toBe("bg");
  });
});

describe("heatmapMinWidth", () => {
  test("room for every cell at CELL_MIN beside the row labels", () => {
    const narrow = heatmapMinWidth(10, ["a"]);
    expect(heatmapMinWidth(20, ["a"]) - narrow).toBe(10 * CELL_MIN);
    expect(narrow).toBeGreaterThan(10 * CELL_MIN);
  });
  test("a longer (or full-width) row label needs more", () => {
    expect(heatmapMinWidth(5, ["Wednesday"])).toBeGreaterThan(heatmapMinWidth(5, ["Mon"]));
    expect(heatmapMinWidth(5, ["水曜日"])).toBeGreaterThan(heatmapMinWidth(5, ["Wed"]));
  });
});
