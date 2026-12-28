import { describe, expect, test } from "bun:test";
import { placeTexts, textBox } from "../src/blocks/chart/label-placement.ts";

/** An 11px value label of `width` whose middle is at `x`. */
const value = (x: number, y: number, width = 20) => textBox(x, y, width, "middle", 11);
const note = (x: number, y: number, width = 40) => textBox(x, y, width, "start", 12);

const kept = (values: ReturnType<typeof value>[], fixed: ReturnType<typeof value>[] = []) =>
  placeTexts({ fixed, references: [], values }).kept;

describe("textBox", () => {
  test("reaches from the baseline up by the font size, 2px more in all", () => {
    expect(textBox(100, 50, 20, "middle", 11)).toEqual({
      left: 90,
      right: 110,
      top: 39,
      bottom: 52,
    });
    expect(textBox(100, 50, 20, "start", 12)).toEqual({
      left: 100,
      right: 120,
      top: 38,
      bottom: 53,
    });
    expect(textBox(100, 50, 20, "end", 12)).toEqual({ left: 80, right: 100, top: 38, bottom: 53 });
  });
});

describe("placeTexts: the value labels", () => {
  test("the one that comes first keeps its place", () => {
    expect(kept([value(50, 50), value(60, 50)])).toEqual([true, false]);
    expect(kept([value(60, 50), value(50, 50)])).toEqual([true, false]);
  });

  test("4px are kept between two boxes side by side", () => {
    expect(kept([value(50, 50), value(74, 50)])).toEqual([true, true]);
    expect(kept([value(50, 50), value(73.9, 50)])).toEqual([true, false]);
  });

  test("one above the other they only must not overlap", () => {
    expect(kept([value(50, 50), value(50, 63)])).toEqual([true, true]);
    expect(kept([value(50, 50), value(50, 62.9)])).toEqual([true, false]);
  });

  test("a label that is left out takes no room", () => {
    expect(kept([value(50, 50), value(60, 50), value(78, 50)])).toEqual([true, false, true]);
  });

  test("a value label gives way to an annotation", () => {
    expect(kept([value(50, 50), value(200, 50)], [note(40, 52)])).toEqual([false, true]);
  });

  test("boxes far apart in a large input are all kept, and overlapping ones not", () => {
    const spread = Array.from({ length: 20_000 }, (_, i) =>
      value((i % 200) * 30, i % 100 === 0 ? i : (i / 200) * 20),
    );
    const same = Array.from({ length: 20_000 }, () => value(50, 50));
    const start = performance.now();
    const apart = kept(spread);
    const piled = kept(same);
    expect(performance.now() - start).toBeLessThan(1_000);
    expect(apart.filter(Boolean).length).toBeGreaterThan(10_000);
    expect(piled.filter(Boolean)).toHaveLength(1);
  });
});

describe("placeTexts: a reference line's text", () => {
  const primary = textBox(10, 100, 60, "start", 12);
  const other = textBox(10, 80, 60, "start", 12);
  const flipped = (fixed: ReturnType<typeof note>[]) =>
    placeTexts({ fixed, references: [{ box: primary, other }], values: [] }).flipped;

  test("stays on its side when no annotation is there", () => {
    expect(flipped([note(200, 100)])).toEqual([false]);
  });

  test("goes to the other side of its line when it meets an annotation", () => {
    expect(flipped([note(20, 100)])).toEqual([true]);
  });

  test("stays when the other side meets an annotation too", () => {
    expect(flipped([note(20, 100), note(20, 80)])).toEqual([false]);
  });

  describe("does not go onto another reference line's text", () => {
    const clear = { box: textBox(10, 80, 60, "start", 12) };
    const crowded = { box: primary, other };
    const notes = [note(20, 100)];

    test("one earlier in the list", () => {
      const placed = placeTexts({ fixed: notes, references: [clear, crowded], values: [] });
      expect(placed.flipped).toEqual([false, false]);
    });

    test("one later in the list", () => {
      const placed = placeTexts({ fixed: notes, references: [crowded, clear], values: [] });
      expect(placed.flipped).toEqual([false, false]);
    });

    test("of two that want the same place, only the first goes there", () => {
      const lower = {
        box: textBox(10, 60, 60, "start", 12),
        other: textBox(10, 80, 60, "start", 12),
      };
      const placed = placeTexts({
        fixed: [note(20, 100), note(20, 60)],
        references: [crowded, lower],
        values: [],
      });
      expect(placed.flipped).toEqual([true, false]);
    });
  });

  test("is never left out, and the value labels give way to it where it is drawn", () => {
    const placed = placeTexts({
      fixed: [note(20, 100)],
      references: [{ box: primary, other }],
      values: [value(30, 80), value(30, 100, 10)],
    });
    expect(placed.flipped).toEqual([true]);
    // the second sits where the text no longer is, but the annotation is still there
    expect(placed.kept).toEqual([false, false]);
  });
});

describe("placeTexts: boxes outside the chart area", () => {
  // Far beyond what a chart can be: the cells of such a box are never walked.
  const FAR = [1e9, 1e282, -1e282, Infinity, -Infinity, Number.NaN];

  test("a box far out, or without finite sides, takes no time and hides nothing inside", () => {
    const fixed = FAR.flatMap((at) => [
      note(at, 50),
      note(50, at),
      { left: 400, right: at, top: 400, bottom: at },
    ]);
    const start = performance.now();
    const placed = placeTexts({
      fixed,
      references: [{ box: note(1e282, 1e282), other: note(-1e282, 50) }],
      values: [value(50, 50), value(1e282, 50), value(50, -1e282), value(200, 200)],
    });
    expect(performance.now() - start).toBeLessThan(1_000);
    expect(placed.kept[0]).toBe(true);
    expect(placed.kept[3]).toBe(true);
  }, 5_000);
});
