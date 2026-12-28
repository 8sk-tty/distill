// m10-rc3.md 2.2: how often the slides may measure and plan again before computed heights stand.
import { describe, expect, test } from "bun:test";
import { mayMeasure } from "../src/slides/deck.tsx";

/** The updates in a row after which React gives up. */
const REACT_LIMIT = 50;
/** `maxDepth` as the parser sets it by default. */
const DEEPEST = 32;

describe("measuring passes", () => {
  test("a deck that is not cut has 5, and one more for each level", () => {
    expect(mayMeasure(7, 0, 3)).toBe(true);
    expect(mayMeasure(8, 0, 3)).toBe(false);
    expect(mayMeasure(36, 0, DEEPEST)).toBe(true);
  });

  test("a deck that is cut has 25 of its own", () => {
    expect(mayMeasure(0, 24, 3)).toBe(true);
    expect(mayMeasure(0, 25, 3)).toBe(false);
  });

  test("the two together stay well under what React allows, at any depth", () => {
    for (let passes = 0; passes < 60; passes++)
      for (let cut = 0; cut < 60; cut++)
        if (mayMeasure(passes, cut, DEEPEST))
          expect(passes + cut + 1).toBeLessThan(REACT_LIMIT - 5);
  });
});
