// The x-axis tick labels of a printed chart stay inside the chart's svg (the CI-only failure of PR #40): Recharts
// moves the last label in from the edge by a width it measures in the body's font, the label is drawn in the
// document's font, and where the two differ the drawn label overruns the svg by a few px and is cut. `clampTickX` is
// the correction from the drawn width (measured by `PrintTick` on the real `<text>`); the numbers are the Linux
// measurement of the m3-insight-edit chart (svg 702 wide, last label "Jun 1, 2026"). Recharts also chose which labels
// to show from its narrower estimate, so the drawn ones can touch (and a clamped edge label can land on its
// neighbour): `placeTicks` plans a whole axis in one pass, keeps the first and the last label, and hides a label that
// comes within `TICK_GAP` of the previous kept one or of the last; a box that is not measured is never hidden.
// `watchFonts` re-measures when a web font arrives after the first layout.
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import * as printTick from "../src/blocks/chart/print-tick.tsx";
import {
  clampTickX,
  placeTicks,
  TICK_GAP,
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

describe("placeTicks", () => {
  // A chart 702 wide; labels 64.5 wide (Linux, "Jun 1, 2026"), drawn centred.
  const at = (x: number, width = 64.5) => ({ x, width, anchor: "middle" as const });
  const hiddenOf = (xs: number[], width?: number) =>
    placeTicks(
      xs.map((x) => at(x, width)),
      702,
    ).map((p) => p.hidden);

  test("labels that are apart are all kept, and each keeps the place Recharts gave it", () => {
    const placed = placeTicks([at(40), at(200), at(360), at(520), at(660)], 702);
    expect(placed.map((p) => p.hidden)).toEqual([false, false, false, false, false]);
    expect(placed.map((p) => p.x)).toEqual([40, 200, 360, 520, 660]);
  });

  test("the first and the last label are clamped into the chart, and never hidden", () => {
    // The last one: Linux, x 674.16 drawn 64.5 wide, right edge 706.4 against 702.
    const placed = placeTicks([at(20), at(300), at(674.1640625)], 702);
    expect(placed[0]).toEqual({ x: 32.25, hidden: false });
    expect(placed[2]!.x + 64.5 / 2).toBeCloseTo(702, 6);
    expect(placed[2]!.hidden).toBe(false);
  });

  test("two labels in the middle that overlap: the second one is hidden", () => {
    // Recharts chose them from a ~16% narrower estimate: 50px apart, 64.5px wide.
    expect(hiddenOf([40, 250, 300, 500, 660])).toEqual([false, false, true, false, false]);
  });

  test("a hidden label is not what the next one is measured against: the previous kept label is", () => {
    // 100 overlaps the first label (hidden); 120 overlaps the hidden 100 but clears the first one (gap 15.5): kept.
    expect(hiddenOf([40, 100, 120, 400, 660])).toEqual([false, true, false, false, false]);
    // 105 overlaps the first label itself (gap 0.5): hidden.
    expect(hiddenOf([40, 100, 105, 400, 660])).toEqual([false, true, true, false, false]);
  });

  test("a label that comes within the gap of the last label (moved in by the clamp) is hidden", () => {
    // The last label ends at 702 (left 637.5); the middle one ends at 635: 2.5px.
    expect(hiddenOf([40, 300, 602.5, 674.16])).toEqual([false, false, true, false]);
    expect(hiddenOf([40, 300, 590, 674.16])).toEqual([false, false, false, false]);
  });

  test("the gap is 5px: 5px apart is kept, closer is hidden", () => {
    // 250 is kept (217.75..282.25); 319.5 starts at 287.25, exactly 5px on.
    expect(hiddenOf([40, 250, 319.5, 500, 660])[2]).toBe(false);
    expect(hiddenOf([40, 250, 319.4, 500, 660])[2]).toBe(true);
  });

  test("the first and the last label are both kept when they overlap each other (a chart narrower than two labels)", () => {
    expect(placeTicks([at(40), at(100)], 140).map((p) => p.hidden)).toEqual([false, false]);
  });

  test("a label that is not measured (width 0 or NaN: no layout yet) is never hidden, moved, or measured against", () => {
    const none = placeTicks([at(40, 0), at(60, 0), at(80, 0), at(700, 0)], 702);
    expect(none).toEqual([
      { x: 40, hidden: false },
      { x: 60, hidden: false },
      { x: 80, hidden: false },
      { x: 700, hidden: false },
    ]);
    const mixed = placeTicks([at(40), at(60, Number.NaN), at(80, 0), at(400), at(660)], 702);
    expect(mixed.map((p) => p.hidden)).toEqual([false, false, false, false, false]);
    // No kept label before it to measure against (the first one is unmeasured): kept.
    expect(placeTicks([at(40, 0), at(60), at(300), at(660)], 702).map((p) => p.hidden)).toEqual([
      false,
      false,
      false,
      false,
    ]);
  });

  test("when the boxes get measured later, the labels that overlap are hidden then (the plan is made again from scratch)", () => {
    const xs = [40, 250, 300, 500, 660];
    expect(hiddenOf(xs, 0)).toEqual([false, false, false, false, false]);
    expect(hiddenOf(xs, 64.5)[2]).toBe(true);
    // ...and a label hidden on one measurement is shown again when the next one says it fits (a narrower font).
    expect(hiddenOf(xs, 40)[2]).toBe(false);
  });

  test("one label, or none, is fine", () => {
    expect(placeTicks([], 702)).toEqual([]);
    expect(placeTicks([at(40)], 702)).toEqual([{ x: 40, hidden: false }]);
  });
});

describe("placeAxis (the pass over the labels that registered)", () => {
  // A label that is the empty string draws no `<text>`, so it never registers with its axis. The axis is planned
  // from the labels that did, by their index in the full range 0..count-1: the first and the last label of the axis
  // are the real ones (index 0 and count - 1), not the first and the last that happened to register.
  type Slots = Parameters<typeof printTick.placeAxis>[0];
  const WIDTH = 64.5;
  /** Slots at `xs` (by index; `undefined` = the label did not register); `hidden[i]` is what `place` was told. */
  const axis = (xs: (number | undefined)[]) => {
    const hidden: Record<number, boolean> = {};
    const slots = new Map<number, unknown>();
    xs.forEach((x, i) => {
      if (x === undefined) return;
      slots.set(i, {
        text: { getComputedTextLength: () => WIDTH },
        x,
        anchor: "middle",
        chartWidth: 702,
        place: (p: { hidden: boolean }) => (hidden[i] = p.hidden),
      });
    });
    return { slots: slots as Slots, hidden, count: xs.length };
  };

  test("a label with no `<text>` (an empty-string category) does not stop the others from being planned", () => {
    // Index 2 is empty. 1 (x 250) and 3 (x 300) overlap each other (64.5 wide), so 3 is hidden.
    const { slots, hidden, count } = axis([40, 250, undefined, 300, 660]);
    printTick.placeAxis(slots, count);
    expect(hidden).toEqual({ 0: false, 1: false, 3: true, 4: false });
  });

  test("the empty label at the start: the first label that registered is a middle one, and can give way", () => {
    // Index 0 is empty. 1 (x 40) and 2 (x 60) overlap: 2 is hidden. 1 is not kept as "the first" for its own sake.
    const { slots, hidden, count } = axis([undefined, 40, 60, 400, 660]);
    printTick.placeAxis(slots, count);
    expect(hidden[1]).toBe(false);
    expect(hidden[2]).toBe(true);
    // Index 1 is not the real first label, so one that overlaps the real last label gives way too.
    const nearLast = axis([undefined, 300, 640, 660]);
    printTick.placeAxis(nearLast.slots, nearLast.count);
    expect(nearLast.hidden).toEqual({ 1: false, 2: true, 3: false });
  });

  test("the empty label at the end: the last label that registered is a middle one, and can give way", () => {
    // Index 3 is empty. 2 (x 300) overlaps the kept 1 (x 250): hidden, although it is the last that registered.
    const { slots, hidden, count } = axis([40, 250, 300, undefined]);
    printTick.placeAxis(slots, count);
    expect(hidden).toEqual({ 0: false, 1: false, 2: true });
  });

  test("every label that registered is told its place; all of them empty is a no-op", () => {
    const { slots, hidden, count } = axis([40, undefined, 360, undefined, 660]);
    printTick.placeAxis(slots, count);
    expect(Object.keys(hidden)).toEqual(["0", "2", "4"]);
    expect(() => printTick.placeAxis(new Map(), 5)).not.toThrow();
  });

  test("a full axis is planned as before", () => {
    const { slots, hidden, count } = axis([40, 250, 300, 500, 660]);
    printTick.placeAxis(slots, count);
    expect(hidden).toEqual({ 0: false, 1: false, 2: true, 3: false, 4: false });
  });
});

describe("replanAxis (the pass when a label has gone: its text became the empty string)", () => {
  // A label that turns into the empty string on a re-render draws no `<text>` any more, and its effect has nothing to
  // register: the labels next to it are not re-run (their own inputs are the same), so nobody plans the axis again and a
  // neighbour that was hidden for the gone label stays hidden. The label that is gone runs the pass instead, from the
  // slots that are left, as long as every `<text>` the axis still holds has registered.
  type AxisRecord = Parameters<typeof printTick.replanAxis>[1];
  const WIDTH = 64.5;
  const slot = (x: number, told: boolean[]) => ({
    text: { getComputedTextLength: () => WIDTH },
    x,
    anchor: "middle" as const,
    chartWidth: 702,
    place: (p: { hidden: boolean }) => told.push(p.hidden),
  });
  const fakeAxis = (texts: number) => ({ querySelectorAll: () => ({ length: texts }) }) as never;

  test("the neighbour that was hidden for the gone label is shown again", () => {
    // "Feb" (index 1, x 250) was drawn next to "Mar" (index 2, x 300), which was hidden. "Feb" is now empty: two
    // `<text>` are left (index 0 and 2), both registered.
    const first: boolean[] = [];
    const third: boolean[] = [];
    const record = {
      slots: new Map([
        [0, slot(40, first)],
        [2, slot(300, third)],
      ]),
      count: 3,
    } as unknown as AxisRecord;
    printTick.replanAxis(fakeAxis(2), record);
    expect(first).toEqual([false]);
    expect(third).toEqual([false]);
  });

  test("not while a label that is still drawn has not registered again (its own effect completes the axis)", () => {
    const told: boolean[] = [];
    const record = { slots: new Map([[0, slot(40, told)]]), count: 3 } as unknown as AxisRecord;
    printTick.replanAxis(fakeAxis(2), record);
    expect(told).toEqual([]);
  });

  test("an axis with no label left is a no-op", () => {
    const record = { slots: new Map(), count: 3 } as unknown as AxisRecord;
    expect(() => printTick.replanAxis(fakeAxis(0), record)).not.toThrow();
  });
});

describe("the e2e check uses the same gap", () => {
  test("e2e/fixtures/print-structure.ts names the TICK_GAP of the component", () => {
    const fixture = readFileSync(
      join(import.meta.dir, "../../../e2e/fixtures/print-structure.ts"),
      "utf8",
    );
    expect(/const TICK_GAP = (\d+);/.exec(fixture)?.[1]).toBe(String(TICK_GAP));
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
