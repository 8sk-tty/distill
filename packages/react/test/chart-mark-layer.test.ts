/**
 * The pure parts of the operable marks (blocks/chart/mark-layer.tsx): where the arrow keys go and which way the
 * click box of a thin bar grows. The rest is in e2e/tests/cross-filter.spec.ts.
 */
import { describe, expect, test } from "bun:test";
import { hitBox, hitGrowth, neighbour } from "../src/blocks/chart/mark-layer.tsx";
import { belowOf } from "../src/blocks/chart/stack-below.ts";

type Place = readonly [line: number, at: number];

const ARROWS = [
  [0, -1],
  [0, 1],
  [-1, 0],
  [1, 0],
] as const;

/** Stand-ins for the `<g>` of each mark: `neighbour` reads only the two places. */
const marksAt = (places: readonly Place[]) =>
  places.map(([line, at]) => ({
    getAttribute: (name: string) => String(name === "data-line" ? line : at),
  })) as unknown as SVGGElement[];

function reachable(places: readonly Place[], start: number): number {
  const all = marksAt(places);
  const seen = new Set([all[start]!]);
  for (const from of seen)
    for (const step of ARROWS) {
      const to = neighbour(all, from, step);
      if (to) seen.add(to);
    }
  return seen.size;
}

describe("the arrow keys reach every mark from every other", () => {
  const check = (places: readonly Place[]) => {
    for (let i = 0; i < places.length; i++)
      expect([JSON.stringify(places), i, reachable(places, i)]).toEqual([
        JSON.stringify(places),
        i,
        places.length,
      ]);
  };

  test("two series with no row in common", () => {
    check([
      [0, 0],
      [1, 1],
    ]);
  });

  test("a line in the middle that has no mark in the columns of the others", () => {
    check([
      [0, 0],
      [0, 9],
      [1, 7],
      [2, 0],
      [2, 9],
    ]);
  });

  test("random sparse places, as a line, scatter or heatmap chart has them", () => {
    // a small fixed generator, so that a failure repeats
    let seed = 1;
    const random = (n: number) => (seed = (seed * 48271) % 2147483647) % n;
    for (let round = 0; round < 300; round++) {
      const lines = 1 + random(5);
      const columns = 1 + random(7);
      const places: Place[] = [];
      for (let line = 0; line < lines; line++)
        for (let at = 0; at < columns; at++) if (random(3) === 0) places.push([line, at]);
      if (places.length > 0) check(places);
    }
  });

  test("in a full grid the arrows go to the adjacent place", () => {
    const places: Place[] = [0, 1, 2].flatMap((line) => [0, 1, 2].map((at): Place => [line, at]));
    const all = marksAt(places);
    const go = (step: (typeof ARROWS)[number]) => {
      const to = neighbour(all, all[4]!, step);
      return to && all.indexOf(to);
    };
    expect(ARROWS.map(go)).toEqual([3, 5, 1, 7]);
    expect(neighbour(all, all[2]!, [0, 1])).toBeUndefined();
  });
});

/** What segments of these values come to when the next one is stacked on them. */
const over = (...values: number[]) => {
  const fields = [...values, 0].map((_, i) => `s${i}`);
  const series = fields.map((field, index) => ({ field, index, hidden: false, stackId: "a" }));
  return belowOf(series)(Object.fromEntries(values.map((v, i) => [`s${i}`, v])), values.length);
};

describe("which way the click box of a thin bar grows", () => {
  test("away from the baseline", () => {
    expect(hitGrowth(5, over())).toBe("up");
    expect(hitGrowth(-5, over())).toBe("down");
    expect(hitGrowth(0, over())).toBe("up");
    expect(hitGrowth(0.5, over(50))).toBe("up");
    expect(hitGrowth(-0.5, over(-50))).toBe("down");
  });

  test("never over a segment stacked before it", () => {
    // a positive value after a negative sum lies over that bar, and so does the other way round
    expect(hitGrowth(0.5, over(-50))).toBe("down");
    expect(hitGrowth(-0.5, over(50))).toBe("up");
    expect(hitGrowth(0, over(-50))).toBe("down");
    expect(hitGrowth(0, over(50))).toBe("up");
    expect(hitGrowth(0, over(50, -100))).toBe("down");
    // inside what is stacked, neither side is free
    expect(hitGrowth(0, over(50, -20))).toBe("none");
  });

  test("the box", () => {
    // Recharts gives a negative bar a negative height from its far end
    const negative = { x: 0, y: 102, width: 10, height: -2 };
    expect(hitBox(negative, "down")).toEqual({ x: 0, y: 100, width: 10, height: 8 });
    expect(hitBox(negative, "up")).toEqual({ x: 0, y: 94, width: 10, height: 8 });
    expect(hitBox(negative, "none")).toEqual({ x: 0, y: 100, width: 10, height: 2 });
  });
});

describe("what lies below a segment of a stack", () => {
  /** The straight way: every series looks for the ones before it and adds them up. */
  const slow = (series: readonly TestSeries[], row: Record<string, unknown>, s: TestSeries) => {
    let [sum, low, high] = [0, 0, 0];
    if (s.stackId !== undefined)
      for (const o of series.slice(0, s.index)) {
        if (o.hidden || o.stackId !== s.stackId) continue;
        sum += Number(row[o.field]) || 0;
        low = Math.min(low, sum);
        high = Math.max(high, sum);
      }
    return { sum, low, high };
  };
  interface TestSeries {
    field: string;
    index: number;
    hidden: boolean;
    stackId: string | undefined;
  }

  test("is what adding up the series before it gives, for stacks of any mix", () => {
    let seed = 7;
    const next = (n: number) => (seed = (seed * 48271) % 2147483647) % n;
    for (let round = 0; round < 200; round++) {
      const series = Array.from({ length: 1 + next(8) }, (_, index): TestSeries => ({
        // now and then two series of one field
        field: `f${next(6)}`,
        index,
        hidden: next(5) === 0,
        stackId: [undefined, "primary:bar", "secondary:bar", "primary:area"][next(4)],
      }));
      const below = belowOf(series);
      for (let r = 0; r < 4; r++) {
        const row = Object.fromEntries(
          Array.from({ length: 6 }, (_, i) => [
            `f${i}`,
            next(6) === 0 ? null : (next(2001) - 1000) / 10,
          ]),
        );
        for (const s of series)
          if (!s.hidden) expect(below(row, s.index)).toEqual(slow(series, row, s));
      }
    }
  });

  test("a row is added up once for all the series of a stack", () => {
    const fields = Array.from({ length: 100 }, (_, i) => `f${i}`);
    let reads = 0;
    const row = {};
    for (const field of fields)
      Object.defineProperty(row, field, {
        get: () => {
          reads++;
          return 1;
        },
      });
    const below = belowOf(
      fields.map((field, index) => ({ field, index, hidden: false, stackId: "a" })),
    );
    fields.forEach((_, index) => expect(below(row, index).sum).toBe(index));
    expect(reads).toBe(100);
  });
});
