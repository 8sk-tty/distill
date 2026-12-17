// The x-axis tick labels of a printed chart stay inside the chart's svg (the CI-only failure of PR #40): Recharts
// moves the last label in from the edge by a width it measures in the body's font, the label is drawn in the
// document's font, and where the two differ the drawn label overruns the svg by a few px and is cut. `clampTickX` is
// the correction from the drawn width (measured by `PrintTick` on the real `<text>`); the numbers are the Linux
// measurement of the m3-insight-edit chart (svg 702 wide, last label "Jun 1, 2026").
import { describe, expect, test } from "bun:test";
import { clampTickX } from "../src/blocks/chart/print-tick.tsx";

describe("clampTickX", () => {
  test("the last label that Recharts left 4.4px past the right edge is moved in until it ends at the edge", () => {
    // Linux: tick at x 674.16, drawn 64.5 wide, centred: right edge 706.41 against the svg's 702.
    const x = clampTickX({ x: 674.1640625, width: 64.5, anchor: "middle", chartWidth: 702 });
    expect(x + 64.5 / 2).toBeCloseTo(702, 6);
  });

  test("a label that fits keeps the place Recharts gave it (darwin: x 666.38, 65.73 wide, right edge 699.25)", () => {
    expect(clampTickX({ x: 666.3828125, width: 65.734375, anchor: "middle", chartWidth: 702 })).toBe(
      666.3828125,
    );
  });

  test("a label past the left edge is moved in until it starts at 0", () => {
    expect(clampTickX({ x: 10, width: 64, anchor: "middle", chartWidth: 702 })).toBe(32);
  });

  test("start and end anchors are clamped by the side the text grows to", () => {
    expect(clampTickX({ x: 690, width: 40, anchor: "start", chartWidth: 702 })).toBe(662);
    expect(clampTickX({ x: 20, width: 40, anchor: "end", chartWidth: 702 })).toBe(40);
    expect(clampTickX({ x: 600, width: 40, anchor: "start", chartWidth: 702 })).toBe(600);
  });

  test("a label wider than the chart keeps its start (the reader sees the beginning)", () => {
    expect(clampTickX({ x: 300, width: 800, anchor: "middle", chartWidth: 702 })).toBe(400);
  });

  test("an unmeasured label (width 0, no layout) is left where it is", () => {
    expect(clampTickX({ x: 700, width: 0, anchor: "middle", chartWidth: 702 })).toBe(700);
  });
});
