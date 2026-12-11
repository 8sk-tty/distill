// The rules that close the multi_select list on a press outside, with two fingers down at once.
// A single pointer is covered in a browser by e2e/tests/filters.spec.ts.
import { describe, expect, test } from "bun:test";
import { createPressTracker } from "../src/filters/presses.ts";

const INSIDE = false;
const OUTSIDE = true;

/** Pointer 1 is the first finger down (the primary one), pointer 2 a second one. */
const down = (presses: ReturnType<typeof createPressTracker>, id: 1 | 2, outside: boolean) =>
  presses.down(id, outside, id === 1);

describe("one pointer", () => {
  test("a press outside closes once it has ended", () => {
    const presses = createPressTracker();
    down(presses, 1, OUTSIDE);
    expect(presses.shouldClose()).toBe(false);
    expect(presses.pressingOutside()).toBe(true);
    presses.end(1);
    expect(presses.shouldClose()).toBe(true);
    expect(presses.pressingOutside()).toBe(true);
  });

  test("a press inside never closes", () => {
    const presses = createPressTracker();
    down(presses, 1, INSIDE);
    presses.end(1);
    expect(presses.shouldClose()).toBe(false);
    expect(presses.pressingOutside()).toBe(false);
  });

  test("the next press withdraws a finished one", () => {
    const presses = createPressTracker();
    down(presses, 1, OUTSIDE);
    presses.end(1);
    down(presses, 1, OUTSIDE);
    expect(presses.shouldClose()).toBe(false);
  });
});

describe("two pointers", () => {
  test("lifting the outside one does not close while the other is on the control", () => {
    const presses = createPressTracker();
    down(presses, 1, INSIDE);
    down(presses, 2, OUTSIDE);
    presses.end(2);
    expect(presses.shouldClose()).toBe(false);
    presses.end(1);
    expect(presses.shouldClose()).toBe(false);
  });

  test("the order they landed in does not matter: each keeps its own side", () => {
    const presses = createPressTracker();
    down(presses, 1, OUTSIDE);
    down(presses, 2, INSIDE);
    presses.end(1);
    expect(presses.shouldClose()).toBe(false);
  });

  test("the outside one still closes when it ends after the inside one", () => {
    const presses = createPressTracker();
    down(presses, 1, OUTSIDE);
    down(presses, 2, INSIDE);
    presses.end(2);
    expect(presses.shouldClose()).toBe(false);
    presses.end(1);
    expect(presses.shouldClose()).toBe(true);
  });

  test("a focus move is left alone while either pointer is outside", () => {
    const presses = createPressTracker();
    down(presses, 1, INSIDE);
    down(presses, 2, OUTSIDE);
    expect(presses.pressingOutside()).toBe(true);
  });
});

describe("a press that never ends", () => {
  test("is forgotten when a new primary pointer lands", () => {
    const presses = createPressTracker();
    presses.down(7, INSIDE, true);
    presses.down(8, OUTSIDE, true);
    presses.end(8);
    expect(presses.shouldClose()).toBe(true);
  });

  test("is forgotten when the keyboard takes over", () => {
    const presses = createPressTracker();
    down(presses, 1, OUTSIDE);
    presses.reset();
    expect(presses.pressingOutside()).toBe(false);
    expect(presses.shouldClose()).toBe(false);
  });

  test("the end of an unknown pointer changes nothing", () => {
    const presses = createPressTracker();
    down(presses, 1, OUTSIDE);
    presses.end(1);
    presses.end(9);
    expect(presses.shouldClose()).toBe(true);
  });
});
