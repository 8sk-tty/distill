import { expect, test } from "bun:test";
import { swipeStep } from "../src/slides/ui/swipe.ts";

test("a horizontal drag of 50 px or more moves one slide; the rest does not", () => {
  expect(swipeStep(-50, 0)).toBe(1);
  expect(swipeStep(80, 30)).toBe(-1);
  expect(swipeStep(-49, 0)).toBe(0);
  expect(swipeStep(-60, 90)).toBe(0);
  expect(swipeStep(60, -60)).toBe(0);
});
