/** `layout.slides.template` (m4.md §3.3). */
import { describe, expect, test } from "bun:test";
import {
  codes,
  grid,
  idOf,
  ids,
  kpis,
  md,
  pageBreak,
  parts,
  plan,
  section,
  stack,
} from "./slides-plan-helpers.ts";

const template = (name: string) => ({ layout: { slides: { template: name } } });
const boxes = (result: ReturnType<typeof plan>, slide: number) =>
  result.slides[slide]!.items.map((i) => [idOf(i.node), i.x, i.y, i.width, i.height]);

describe("cover", () => {
  test("has no title area and puts children under the cover header", () => {
    const result = plan([section("s", [md("a")], template("cover"))], { heights: { a: 100 } });
    const [slide] = result.slides;
    expect(slide!.template).toBe("cover");
    expect(slide!.titleArea).toBe(false);
    expect(slide!.items[0]!.y).toBeGreaterThan(0);
    expect(codes(result)).toEqual([]);
  });

  test("what does not fit goes to a normal continuation", () => {
    const result = plan([section("s", [md("a"), md("b")], template("cover"))], {
      heights: { a: 300, b: 300 },
    });
    expect(ids(result)).toEqual([["a"], ["b"]]);
    expect(result.slides[1]!.template).toBeUndefined();
    expect(result.slides[1]!.titleArea).toBe(true);
    expect(parts(result)).toEqual(["1/2", "2/2"]);
  });
});

describe("cover without children", () => {
  test("the slide keeps the notes of the section and of its wrappers", () => {
    const cover = section("s", [], { ...template("cover"), source: "a" });
    const [slide] = plan([stack("w", "vertical", [cover], { source: "b" })]).slides;
    expect(slide!.items).toEqual([]);
    expect(slide!.footers!.map(idOf)).toEqual(["s", "w", "root"]);
  });

  test("notes that go under a child are not on the slide itself", () => {
    const [slide] = plan([section("s", [md("a")], template("cover"))]).slides;
    expect(slide!.footers).toBeUndefined();
  });
});

describe("hero", () => {
  test("the first child fills the area; the rest go to a default continuation", () => {
    const result = plan(
      [section("s", [pageBreak("p"), md("a"), md("b"), md("c")], template("hero"))],
      { heights: { a: 100, b: 100, c: 100 } },
    );
    expect(ids(result)).toEqual([["a"], ["b", "c"]]);
    expect(boxes(result, 0)).toEqual([["a", 0, 0, 1168, 536]]);
  });

  test("first means first in slides order", () => {
    const result = plan(
      [
        section(
          "s",
          [
            md("a", { layout: { slides: { order: 2 } } }),
            md("b", { layout: { slides: { order: 1 } } }),
          ],
          template("hero"),
        ),
      ],
      { heights: { a: 100, b: 100 } },
    );
    expect(ids(result)).toEqual([["b"], ["a"]]);
  });
});

describe("two-column", () => {
  test("first child on the left half, the others stacked on the right", () => {
    const result = plan([section("s", [md("a"), md("b"), md("c")], template("two-column"))], {
      heights: { a: 200, b: 100, c: 100 },
    });
    expect(boxes(result, 0)).toEqual([
      ["a", 0, 0, 576, 200],
      ["b", 592, 0, 576, 100],
      ["c", 592, 116, 576, 100],
    ]);
    expect(result.slides).toHaveLength(1);
  });

  test("right overflow continues at full width", () => {
    const result = plan([section("s", [md("a"), md("b"), md("c")], template("two-column"))], {
      heights: { a: 200, b: 300, c: 300 },
    });
    expect(ids(result)).toEqual([["a", "b"], ["c"]]);
    expect(result.slides[1]!.items[0]!.width).toBe(1168);
    expect(parts(result)).toEqual(["1/2", "2/2"]);
  });

  test("one child does not meet the condition", () => {
    const result = plan([section("s", [md("a")], template("two-column"))], { heights: { a: 100 } });
    expect(codes(result)).toEqual(["slide_template_ignored:s"]);
    expect(result.slides[0]!.template).toBeUndefined();
    expect(result.slides[0]!.items[0]!.width).toBe(1168);
  });
});

describe("kpi-chart", () => {
  test("the first kpi_grid goes on top", () => {
    const result = plan([section("s", [md("a"), kpis("k", 2), md("b")], template("kpi-chart"))], {
      heights: { a: 100, k: 100, b: 100 },
    });
    expect(ids(result)).toEqual([["k", "a", "b"]]);
    expect(codes(result)).toEqual([]);
  });

  test("without a kpi_grid it is ignored", () => {
    const result = plan([section("s", [md("a")], template("kpi-chart"))]);
    expect(codes(result)).toEqual(["slide_template_ignored:s"]);
  });
});

describe("a template anywhere else is ignored and reported", () => {
  test("on a block, a container and a nested section", () => {
    const result = plan(
      [
        md("a", template("hero")),
        grid("g", [md("b")], template("cover")),
        section("s", [section("t", [md("c")], template("hero"))]),
        stack("h", "horizontal", [section("u", [md("d")], template("cover"))]),
      ],
      { heights: { a: 10, b: 10, c: 10, d: 10 } },
    );
    expect(codes(result)).toEqual([
      "slide_template_ignored:a",
      "slide_template_ignored:g",
      "slide_template_ignored:t",
      "slide_template_ignored:u",
    ]);
    expect(result.slides.every((s) => s.template === undefined)).toBe(true);
  });
});
