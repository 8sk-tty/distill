// Which value labels a plot has drawn, for the annotations (docs/design/v1/m8.md 3.9): while a series draws none,
// as it does while it animates, the answer about it stays what it was.
import { describe, expect, test } from "bun:test";
import { createDrawnLabels } from "../src/blocks/chart/drawn-labels.ts";

/** A commit of React: everything in `change` happens at once, microtasks run after it. */
const commit = async <T>(change: () => T): Promise<T> => {
  const result = change();
  await Promise.resolve();
  return result;
};

/** Labels of `field` at places 0, 2 and 4, as thinning leaves them; returns what takes each back. */
const drawEverySecond = (labels: ReturnType<typeof createDrawnLabels>, field: string) =>
  [0, 2, 4].map((place) => labels.add(field, place));

describe("drawn labels", () => {
  test("a series that has not drawn yet counts as labelled everywhere", () => {
    const labels = createDrawnLabels();
    expect(labels.has(1, ["a"])).toBe(true);
    drawEverySecond(labels, "a");
    expect(labels.has(1, ["a"])).toBe(false);
    expect(labels.has(2, ["a"])).toBe(true);
    // "b" is still to draw
    expect(labels.has(1, ["a", "b"])).toBe(true);
  });

  test("labels taken back one by one in a commit: the answers stay", async () => {
    const labels = createDrawnLabels();
    const back = await commit(() => drawEverySecond(labels, "a"));
    // React reads a store after the commit, so only the answers then are seen
    await commit(() => back.forEach((take) => take()));
    expect(labels.has(2, ["a"])).toBe(true);
    expect(labels.has(1, ["a"])).toBe(false);
  });

  test("one series draws none while another stays", async () => {
    const labels = createDrawnLabels();
    const back = await commit(() => drawEverySecond(labels, "a"));
    await commit(() => void labels.add("b", 0));
    await commit(() => back.forEach((take) => take()));
    expect(labels.has(2, ["a"])).toBe(true);
    expect(labels.has(2, ["a", "b"])).toBe(true);
    expect(labels.has(1, ["a", "b"])).toBe(false);
  });

  test("labels thinned out further, then all taken back: what was drawn last counts", async () => {
    const labels = createDrawnLabels();
    const [at0, at2, at4] = await commit(() => drawEverySecond(labels, "a"));
    await commit(() => at2!());
    await commit(() => {
      at0!();
      at4!();
    });
    expect(labels.has(2, ["a"])).toBe(false);
    expect(labels.has(4, ["a"])).toBe(true);
  });
});
