// A-9: a switch whose selected candidate is a section has its control above that section's heading,
// on the candidate's first slide only, with the room reserved by the plan.
import { describe, expect, test } from "bun:test";
import { SWITCH_CONTROL_PX } from "../src/slides/plan/constants.ts";
import { overflowAfterRender } from "../src/slides/plan/plan.ts";
import {
  codes,
  grid,
  idOf,
  ids,
  md,
  plan,
  section,
  switchOf,
  table,
  type Raw,
} from "./slides-plan-helpers.ts";

/** Content height of a titled slide, and what is left of it under one control. */
const FULL = 536;
const UNDER = FULL - SWITCH_CONTROL_PX;

const controls = (result: ReturnType<typeof plan>) =>
  result.slides.map((slide) => (slide.switches ?? []).map(idOf));
const itemControls = (result: ReturnType<typeof plan>) =>
  result.slides.flatMap((slide) => slide.items.map((item) => (item.switches ?? []).map(idOf)));

const switched = (children: Raw[], extra = {}) =>
  switchOf("sw", [section("s", children, extra), section("t", [md("z")])]);

describe("a top-level switch between sections", () => {
  test("its control belongs to the slide, not to a block", () => {
    const result = plan([switched([md("a")])], { heights: { a: 100 } });
    expect(controls(result)).toEqual([["sw"]]);
    expect(itemControls(result)).toEqual([[]]);
  });

  test("the room is taken off the first slide", () => {
    expect(codes(plan([switched([md("a")])], { heights: { a: UNDER } }))).toEqual([]);
    expect(codes(plan([switched([md("a")])], { heights: { a: UNDER + 1 } }))).toEqual([
      "slide_block_overflow:a",
    ]);
  });

  test("a continuation has no control and the whole area", () => {
    const result = plan([switched([md("a"), md("b")])], { heights: { a: UNDER, b: FULL } });
    expect(ids(result)).toEqual([["a"], ["b"]]);
    expect(controls(result)).toEqual([["sw"], []]);
    expect(codes(result)).toEqual([]);
  });

  test("a chart alone on the first slide expands up to what is left", () => {
    const result = plan([
      switchOf("sw", [
        section("s", [
          {
            id: "c",
            type: "chart",
            dataset: "d",
            props: { chartType: "bar", x: "n", series: [{ field: "n" }] },
          },
        ]),
      ]),
    ]);
    expect(result.slides[0]!.items[0]!.height).toBe(UNDER);
  });

  test("a table is split by the smaller first slide", () => {
    const tables = () => ({ rows: 40, omitted: 0, filtered: false });
    const height = (result: ReturnType<typeof plan>) => result.slides[0]!.items[0]!.height;
    const under = plan([switchOf("sw", [section("s", [table("tb")])])], { tables });
    const plain = plan([section("s", [table("tb")])], { tables });
    expect(height(under)).toBeLessThanOrEqual(UNDER);
    expect(height(under)).toBeLessThan(height(plain));
    expect(under.slides.at(-1)!.switches).toBeUndefined();
  });

  test("a block taller than planned is reported against what is left", () => {
    const result = plan([switched([md("a")])], { heights: { a: 100 } });
    expect(overflowAfterRender(result, () => UNDER)).toEqual([]);
    expect(overflowAfterRender(result, () => UNDER + 1)).toHaveLength(1);
  });

  test("nested switches stack their controls, innermost first", () => {
    const nested = (a: number) =>
      plan([switchOf("outer", [switchOf("inner", [section("s", [md("a")])])])], {
        heights: { a },
      });
    expect(controls(nested(10))).toEqual([["inner", "outer"]]);
    const left = FULL - 2 * SWITCH_CONTROL_PX;
    expect(codes(nested(left))).toEqual([]);
    expect(codes(nested(left + 1))).toEqual(["slide_block_overflow:a"]);
  });

  test("a switch that mixes a section and a block follows the selected candidate", () => {
    const mixed = [md("before"), switchOf("sw", [section("s", [md("a")]), md("b")])];
    const asSection = plan(mixed);
    expect(controls(asSection)).toEqual([[], ["sw"]]);
    const asBlock = plan(mixed, { selection: { sw: "b" } });
    expect(ids(asBlock)).toEqual([["before", "b"]]);
    expect(controls(asBlock)).toEqual([[]]);
    expect(itemControls(asBlock)).toEqual([[], ["sw"]]);
  });

  test("a candidate that is a grid of sections: the control is on the first one", () => {
    const result = plan([
      switchOf("sw", [grid("g", [section("s", [md("a")]), section("t", [md("b")])])]),
    ]);
    expect(controls(result)).toEqual([["sw"], []]);
  });

  test("a candidate that gives a block before its first section: the control is on the block", () => {
    const result = plan([switchOf("sw", [grid("g", [md("a"), section("s", [md("b")])])])]);
    expect(controls(result)).toEqual([[], []]);
    expect(itemControls(result)).toEqual([["sw"], []]);
  });

  test("and reaches the first block of a container that is opened into rows", () => {
    const result = plan([
      switchOf("sw", [grid("g", [grid("h", [md("a"), md("b")]), section("s", [md("c")])])]),
    ]);
    expect(itemControls(result)).toEqual([["sw"], [], []]);
  });
});

test("a switch between sections inside a section keeps its control on the block", () => {
  const result = plan(
    [section("top", [switchOf("sw", [section("s", [md("a")]), section("t", [md("b")])])])],
    { heights: {} },
  );
  expect(controls(result)).toEqual([[]]);
  expect(itemControls(result)).toEqual([["sw"]]);
});

describe("templates under a control", () => {
  const under = (template: string, children: Raw[], heights: Record<string, number>) =>
    plan([switchOf("sw", [section("s", children, { layout: { slides: { template } } })])], {
      heights,
    });

  test("hero fills what is left", () => {
    const result = under("hero", [md("a")], { a: 100 });
    expect(controls(result)).toEqual([["sw"]]);
    expect(result.slides[0]!.items[0]!.height).toBe(UNDER);
  });

  test("two-column sends what no longer fits the right column on", () => {
    const result = under("two-column", [md("l"), md("r1"), md("r2")], {
      l: 100,
      r1: 250,
      r2: 220,
    });
    expect(ids(result)).toEqual([["l", "r1"], ["r2"]]);
    expect(controls(result)).toEqual([["sw"], []]);
  });

  test("cover keeps the control above its own heading", () => {
    const result = under("cover", [md("a")], { a: 100 });
    expect(controls(result)).toEqual([["sw"]]);
    expect(result.slides[0]!.titleArea).toBe(false);
  });

  test("kpi-chart", () => {
    const result = under("kpi-chart", [md("a")], { a: 100 });
    // No kpi_grid: the default layout, still under the control.
    expect(controls(result)).toEqual([["sw"]]);
  });
});
