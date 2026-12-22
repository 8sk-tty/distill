import { describe, expect, test } from "bun:test";
import type { OkBlockNode } from "@8sk-tty/distill-schema";
import { followSlide, followTarget, holdsSwitch } from "../src/slides/follow-slide.ts";
import type { PlannedSlide } from "../src/slides/plan/index.ts";

const node = (path: string) => ({ path }) as OkBlockNode;

/** A slide with controls above its heading and on its items. */
const slide = (own: string[] = [], items: string[][] = []) =>
  ({
    switches: own.map(node),
    items: items.map((switches) => ({ switches: switches.map(node) })),
  }) as unknown as PlannedSlide;

describe("followSlide", () => {
  test("keeps the drawn slide when it has the control, even if an earlier one does too", () => {
    const slides = [slide(["sw"]), slide([], [["sw"]])];
    expect(followSlide(slides, 1, holdsSwitch("sw"))).toBe(1);
  });

  test("goes to the first slide with the control, on the slide or on an item", () => {
    expect(followSlide([slide(), slide(["sw"])], 0, holdsSwitch("sw"))).toBe(1);
    expect(followSlide([slide([], [[], ["sw"]]), slide()], 1, holdsSwitch("sw"))).toBe(0);
  });

  test("is undefined when no slide has it", () => {
    expect(followSlide([slide(["other"]), slide()], 0, holdsSwitch("sw"))).toBeUndefined();
  });

  test("follows the inner switch that was used, not the outer one", () => {
    const slides = [slide(["outer"]), slide([], [["inner", "outer"]])];
    expect(followSlide(slides, 0, holdsSwitch("inner"))).toBe(1);
  });

  test("a slide without switches is passed over", () => {
    const bare = { items: [{}] } as unknown as PlannedSlide;
    expect(followSlide([bare, slide(["sw"])], 0, holdsSwitch("sw"))).toBe(1);
  });
});

describe("followTarget", () => {
  const item = (path: string, table?: { start: number; end: number }, switches: string[] = []) => ({
    node: node(path),
    table,
    switches: switches.map(node),
  });
  const of = (...items: ReturnType<typeof item>[]) => ({ items }) as unknown as PlannedSlide;
  const slides = [of(item("intro", undefined, ["sw"])), of(item("text"))];
  const used = { path: "sw", asked: 1 };
  const late = { path: "text", asked: 1 };

  test("a used switch wins over a late settle that comes with it", () => {
    expect(followTarget(slides, 1, 1, used, late)).toBe(0);
  });

  test("the late settle applies when no switch was used", () => {
    expect(followTarget(slides, 0, 1, undefined, late)).toBe(1);
  });

  test("neither moves a reader whose asked slide changed since", () => {
    expect(followTarget(slides, 1, 0, used, late)).toBeUndefined();
  });

  test("a used switch that no longer counts leaves the late settle", () => {
    expect(followTarget(slides, 0, 1, { path: "sw", asked: 0 }, late)).toBe(1);
  });

  test("finds the part of a split table that has the row being read", () => {
    const parts = [of(item("t", { start: 0, end: 5 })), of(item("t", { start: 5, end: 9 }))];
    expect(followTarget(parts, 0, 1, undefined, { path: "t", start: 6, asked: 1 })).toBe(1);
    expect(followTarget(parts, 1, 1, undefined, { path: "t", start: 40, asked: 1 })).toBe(1);
  });
});
