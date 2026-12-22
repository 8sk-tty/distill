/** The slide plan function (m4.md §3.1): groups, rows, breaks, continuation totals. */
import { describe, expect, test } from "bun:test";
import { clampSlide, resolveSlide } from "../src/slides/plan/index.ts";
import {
  codes,
  grid,
  idOf,
  ids,
  md,
  pageBreak,
  parts,
  plan,
  section,
  stack,
  switchOf,
} from "./slides-plan-helpers.ts";

const half = { layout: { colSpan: 6 } };

describe("groups", () => {
  test("each top-level section is a group; consecutive other blocks share one", () => {
    const result = plan([md("a"), md("b"), section("s1", [md("c")]), md("d")], {
      heights: { a: 100, b: 100, c: 100, d: 100 },
    });
    expect(ids(result)).toEqual([["a", "b"], ["c"], ["d"]]);
    expect(result.slides.map((s) => s.section?.block.id)).toEqual([undefined, "s1", undefined]);
    expect(parts(result)).toEqual(["1/1", "1/1", "1/1"]);
  });

  test("sections inside a grid, vertical stack or switch candidate are top-level", () => {
    const result = plan(
      [
        grid("g", [md("a"), section("s1", [md("b")]), md("c")]),
        stack("v", "vertical", [section("s2", [md("d")])]),
        switchOf("w", [section("s3", [md("e")]), section("s4", [md("f")])]),
      ],
      { heights: { a: 50, b: 50, c: 50, d: 50, e: 50, f: 50 } },
    );
    expect(ids(result)).toEqual([["a"], ["b"], ["c"], ["d"], ["e"]]);
  });

  test("a section under a horizontal stack is not top-level", () => {
    const result = plan([stack("h", "horizontal", [section("s1", [md("a")]), md("b")])], {
      heights: { a: 50, b: 50 },
    });
    expect(result.slides).toHaveLength(1);
    expect(result.slides[0]!.section).toBeUndefined();
  });

  test("a switch counts as the selected candidate", () => {
    const children = [switchOf("w", [md("a"), md("b")])];
    expect(ids(plan(children))).toEqual([["a"]]);
    expect(ids(plan(children, { selection: { w: "b" } }))).toEqual([["b"]]);
  });

  test("blocks hidden in slides and empty sections are left out", () => {
    const result = plan([
      md("a", { visibility: ["report"] }),
      section("s1", []),
      section("s2", [md("b", { visibility: ["dashboard"] })]),
      md("c", { visibility: ["slides"] }),
    ]);
    expect(ids(result)).toEqual([["c"]]);
  });

  test("a document with nothing to show has no slides", () => {
    expect(plan([section("s1", [])]).slides).toEqual([]);
  });
});

describe("rows", () => {
  test("spans make rows; a row is as tall as its tallest cell and is never divided", () => {
    const result = plan([md("a", half), md("b", half), md("c", half), md("d")], {
      heights: { a: 100, b: 300, c: 100, d: 120 },
    });
    expect(ids(result)).toEqual([["a", "b", "c"], ["d"]]);
    expect(result.slides[0]!.items.map((i) => [i.x, i.y, i.width])).toEqual([
      [0, 0, 576],
      [592, 0, 576],
      [0, 316, 576],
    ]);
  });

  test("layout.slides colSpan and order win over the base ones", () => {
    const result = plan(
      [
        md("a", { layout: { colSpan: 12, slides: { colSpan: 6, order: 2 } } }),
        md("b", { layout: { colSpan: 12, slides: { colSpan: 6, order: 1 } } }),
      ],
      { heights: { a: 100, b: 100 } },
    );
    expect(result.slides[0]!.items.map((i) => [idOf(i.node), i.x])).toEqual([
      ["b", 0],
      ["a", 592],
    ]);
  });

  test("rows go to a continuation when the next one does not fit (16px gap)", () => {
    const fits = plan([md("a"), md("b")], { heights: { a: 260, b: 260 } });
    expect(ids(fits)).toEqual([["a", "b"]]);
    const over = plan([section("s", [md("a"), md("b"), md("c")])], {
      heights: { a: 260, b: 261, c: 260 },
    });
    expect(ids(over)).toEqual([["a"], ["b"], ["c"]]);
    expect(parts(over)).toEqual(["1/3", "2/3", "3/3"]);
    expect(over.slides.every((s) => s.section?.block.id === "s")).toBe(true);
  });

  test("a full-width nested section is divided into rows, its heading with the first one", () => {
    const result = plan([section("s", [md("a"), section("t", [md("b"), md("c")])])], {
      heights: { a: 400, b: 100, c: 100 },
    });
    // 400 + 16 + heading + 100 is more than 536: the heading moves with the first row.
    expect(ids(result)).toEqual([["a"], ["b", "c"]]);
    expect(result.slides[1]!.items[0]!.headings.map((h) => h.block.id)).toEqual(["t"]);
    expect(result.slides[1]!.items[0]!.y).toBeGreaterThan(0);
  });

  test("a container sharing a row is one cell with the height of its content", () => {
    const result = plan([grid("g", [md("a"), md("b")], half), md("c", half), md("d")], {
      heights: { a: 100, b: 100, c: 50, d: 320 },
    });
    expect(ids(result)).toEqual([["g", "c"], ["d"]]);
    expect(result.slides[0]!.items[0]!.height).toBe(216);
  });

  test("a row taller than the content area stays on one slide and is reported", () => {
    const result = plan([md("a"), md("b"), md("c")], { heights: { a: 100, b: 700, c: 100 } });
    expect(ids(result)).toEqual([["a"], ["b"], ["c"]]);
    expect(codes(result)).toEqual(["slide_block_overflow:b"]);
    expect(result.diagnostics[0]).toMatchObject({
      severity: "warning",
      category: "semantic",
      path: ["root", "children", 1],
    });
  });
});

describe("page_break", () => {
  const heights = { a: 100, b: 100, c: 100 };

  test("moves to the next slide; consecutive ones merge; leading and trailing do nothing", () => {
    const result = plan(
      [
        section("s", [
          pageBreak("p0"),
          md("a"),
          pageBreak("p1"),
          pageBreak("p2"),
          md("b"),
          pageBreak("p3"),
        ]),
      ],
      { heights },
    );
    expect(ids(result)).toEqual([["a"], ["b"]]);
    expect(parts(result)).toEqual(["1/2", "2/2"]);
  });

  test("works in a full-width nested vertical stack and between loose blocks", () => {
    const result = plan(
      [stack("v", "vertical", [md("a"), pageBreak("p"), md("b")]), pageBreak("q"), md("c")],
      { heights },
    );
    expect(ids(result)).toEqual([["a"], ["b"], ["c"]]);
  });

  test("does nothing under a horizontal stack or as a switch candidate", () => {
    const row = plan([stack("h", "horizontal", [md("a"), pageBreak("p"), md("b")])], { heights });
    expect(row.slides).toHaveLength(1);
    const picked = plan([md("a"), switchOf("w", [pageBreak("p"), md("b")])], { heights });
    expect(picked.slides).toHaveLength(1);
  });

  test("a container holding only page breaks breaks where it is written", () => {
    const result = plan([md("a"), grid("g", [pageBreak("p")]), md("b")], { heights });
    expect(ids(result)).toEqual([["a"], ["b"]]);
  });
});

describe("state.slide", () => {
  test("out of range, negative or not an integer is 0", () => {
    for (const slide of [undefined, -1, 3, 1.5, Number.NaN, Number.POSITIVE_INFINITY])
      expect(resolveSlide(slide, 3)).toBe(0);
    expect(resolveSlide(2, 3)).toBe(2);
    expect(resolveSlide(0, 0)).toBe(0);
  });

  test("after planning again the slide is clamped to min(slide, N - 1)", () => {
    expect(clampSlide(5, 3)).toBe(2);
    expect(clampSlide(1, 3)).toBe(1);
    expect(clampSlide(4, 0)).toBe(0);
  });
});

describe("widths and chart height", () => {
  test("the only child of a horizontal stack takes the whole width", () => {
    const result = plan([stack("h", "horizontal", [md("a", half)])]);
    expect(result.slides[0]!.items[0]!.width).toBe(1168);
  });

  test("a chart beside a taller block still reaches the bottom", () => {
    const chart = {
      id: "c",
      type: "chart",
      dataset: "d",
      props: { chartType: "bar", x: "n", series: [{ field: "n" }] },
      ...half,
    };
    const result = plan([chart, md("a", half)], { heights: { c: 320, a: 400 } });
    expect(result.slides[0]!.items[0]!.height).toBe(536);
  });
});
