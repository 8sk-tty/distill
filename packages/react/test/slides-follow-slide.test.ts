import { describe, expect, test } from "bun:test";
import type { OkBlockNode } from "@8sk-tty/distill-schema";
import { followSlide, holdsSwitch } from "../src/slides/follow-slide.ts";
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
