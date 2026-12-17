// The x-axis tick labels of a printed chart stay inside the chart's svg (the CI-only failure of PR #40): Recharts
// moves the last label in from the edge by a width it measures in the body's font, the label is drawn in the
// document's font, and where the two differ the drawn label overruns the svg by a few px and is cut. `clampTickX` is
// the correction from the drawn width (measured by `PrintTick` on the real `<text>`); the numbers are the Linux
// measurement of the m3-insight-edit chart (svg 702 wide, last label "Jun 1, 2026"). A label that is moved in can land
// on its neighbour (Recharts chose the visible labels from its narrower estimate): `overlappedTicks` names the ones to
// hide, never the edge label. `watchFonts` re-measures when a web font arrives after the first layout.
import { describe, expect, test } from "bun:test";
import {
  clampTickX,
  overlappedTicks,
  tickSpan,
  watchFonts,
} from "../src/blocks/chart/print-tick.tsx";

describe("clampTickX", () => {
  test("the last label that Recharts left 4.4px past the right edge is moved in until it ends at the edge", () => {
    // Linux: tick at x 674.16, drawn 64.5 wide, centred: right edge 706.41 against the svg's 702.
    const x = clampTickX({ x: 674.1640625, width: 64.5, anchor: "middle", chartWidth: 702 });
    expect(x + 64.5 / 2).toBeCloseTo(702, 6);
  });

  test("a label that fits keeps the place Recharts gave it (darwin: x 666.38, 65.73 wide, right edge 699.25)", () => {
    expect(
      clampTickX({ x: 666.3828125, width: 65.734375, anchor: "middle", chartWidth: 702 }),
    ).toBe(666.3828125);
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

describe("tickSpan", () => {
  test("the box a label of `width` takes at `x`, by its anchor", () => {
    expect(tickSpan({ x: 100, width: 40, anchor: "middle" })).toEqual({ left: 80, right: 120 });
    expect(tickSpan({ x: 100, width: 40, anchor: "start" })).toEqual({ left: 100, right: 140 });
    expect(tickSpan({ x: 100, width: 40, anchor: "end" })).toEqual({ left: 60, right: 100 });
  });
});

describe("overlappedTicks", () => {
  // The last label after the clamp (right edge 702), and labels before it.
  const last = { left: 637.5, right: 702 };

  test("a neighbour that the moved label comes too close to is named; one with room is not", () => {
    const neighbour = { left: 570, right: 635 }; // 2.5px apart: closer than the 5px gap
    const far = { left: 440, right: 505 };
    expect(overlappedTicks(last, [far, neighbour])).toEqual([1]);
  });

  test("a gap of 5px or more is not an overlap (the minTickGap of Recharts)", () => {
    expect(overlappedTicks(last, [{ left: 560, right: 632.5 }])).toEqual([]);
    expect(overlappedTicks(last, [{ left: 560, right: 633 }])).toEqual([0]);
  });

  test("a neighbour on the other side of a first label is named too", () => {
    const first = { left: 0, right: 64 };
    const near = { left: 66, right: 130 };
    const far = { left: 200, right: 260 };
    expect(overlappedTicks(first, [near, far])).toEqual([0]);
  });

  test("a box that is not measured (NaN) is left alone", () => {
    expect(overlappedTicks(last, [{ left: Number.NaN, right: Number.NaN }])).toEqual([]);
  });
});

describe("watchFonts", () => {
  /** What the page has: a `fonts.ready` that resolves when told to, and the `loadingdone` event. */
  const fakeFonts = () => {
    const listeners = new Set<() => void>();
    let resolve!: () => void;
    const ready = new Promise<void>((r) => (resolve = r));
    const doc = {
      fonts: {
        ready,
        addEventListener: (_: string, l: () => void) => listeners.add(l),
        removeEventListener: (_: string, l: () => void) => listeners.delete(l),
      },
    } as unknown as Pick<Document, "fonts">;
    return { doc, resolve, fire: () => [...listeners].forEach((l) => l()), listeners };
  };
  const tick = async () => {
    await Promise.resolve();
    await Promise.resolve();
  };

  test("calls back when fonts.ready resolves, and on every loadingdone", async () => {
    const { doc, resolve, fire } = fakeFonts();
    let calls = 0;
    watchFonts(doc, () => calls++);
    expect(calls).toBe(0);
    resolve();
    await tick();
    expect(calls).toBe(1);
    fire();
    fire();
    expect(calls).toBe(3);
  });

  test("after the stop function nothing is called, not even by a fonts.ready that resolves later", async () => {
    const { doc, resolve, fire, listeners } = fakeFonts();
    let calls = 0;
    const stop = watchFonts(doc, () => calls++);
    stop();
    expect(listeners.size).toBe(0);
    resolve();
    await tick();
    fire();
    expect(calls).toBe(0);
  });

  test("a page without document.fonts, or without a document, is a no-op", () => {
    expect(() => watchFonts(undefined, () => {})()).not.toThrow();
    expect(() => watchFonts({} as unknown as Pick<Document, "fonts">, () => {})()).not.toThrow();
  });
});
