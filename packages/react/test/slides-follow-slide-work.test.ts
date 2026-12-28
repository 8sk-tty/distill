// Finding the reader's slide searches once per block, not once per part of a block split over slides.
import { expect, test } from "bun:test";
import { followTarget } from "../src/slides/follow-slide.ts";
import type { PlannedSlide } from "../src/slides/plan/index.ts";

let reads = 0;

/** `count` slides, each with one part of the block at `path`, under the switch at `root.children[0]`. */
const parts = (path: string, count: number): PlannedSlide[] => {
  const node = {
    get path() {
      reads++;
      return path;
    },
  };
  const switches = [{ path: "root.children[0]" }];
  return Array.from(
    { length: count },
    (_, i) =>
      ({
        items: [{ node, switches, table: { start: i, end: i + 1 } }],
      }) as unknown as PlannedSlide,
  );
};

test("a split block that is gone is searched for once", () => {
  const before = parts("root.children[1]", 500);
  const after = parts("root.children[2]", 500);
  reads = 0;
  const found = followTarget(after, 0, 1, undefined, undefined, { before, at: 0 });
  expect(found).toBeUndefined();
  expect(reads).toBeLessThan(10_000);
});

test("a split block that is still there keeps the row the reader was on", () => {
  const before = parts("root.children[1]", 500);
  const after = parts("root.children[1]", 500);
  expect(followTarget(after, 0, 1, undefined, undefined, { before, at: 321 })).toBe(321);
});
