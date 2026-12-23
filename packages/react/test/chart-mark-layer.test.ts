/**
 * The pure parts of the operable marks (blocks/chart/mark-layer.tsx): where the arrow keys go and which way the
 * click box of a thin bar grows. The rest is in e2e/tests/cross-filter.spec.ts.
 */
import { describe, expect, test } from "bun:test";
import { hitBox, hitGrowth, neighbour } from "../src/blocks/chart/mark-layer.tsx";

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

describe("which way the click box of a thin bar grows", () => {
  test("away from the baseline", () => {
    expect(hitGrowth(5, [])).toBe("up");
    expect(hitGrowth(-5, [])).toBe("down");
    expect(hitGrowth(0, [])).toBe("up");
    expect(hitGrowth(0.5, [50])).toBe("up");
    expect(hitGrowth(-0.5, [-50])).toBe("down");
  });

  test("never over a segment stacked before it", () => {
    // a positive value after a negative sum lies over that bar, and so does the other way round
    expect(hitGrowth(0.5, [-50])).toBe("down");
    expect(hitGrowth(-0.5, [50])).toBe("up");
    expect(hitGrowth(0, [-50])).toBe("down");
    expect(hitGrowth(0, [50])).toBe("up");
    expect(hitGrowth(0, [50, -100])).toBe("down");
    // inside what is stacked, neither side is free
    expect(hitGrowth(0, [50, -20])).toBe("none");
  });

  test("the box", () => {
    // Recharts gives a negative bar a negative height from its far end
    const negative = { x: 0, y: 102, width: 10, height: -2 };
    expect(hitBox(negative, "down")).toEqual({ x: 0, y: 100, width: 10, height: 8 });
    expect(hitBox(negative, "up")).toEqual({ x: 0, y: 94, width: 10, height: 8 });
    expect(hitBox(negative, "none")).toEqual({ x: 0, y: 100, width: 10, height: 2 });
  });
});
