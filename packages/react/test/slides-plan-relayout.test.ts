/** Rows that do not fit one slide are laid out again, and what is still cut is flagged (m10-rc2.md §4). */
import { describe, expect, test } from "bun:test";
import { overflowAfterRender, planSlides } from "../src/slides/plan/index.ts";
import {
  CONTENT_HEIGHT_PX,
  CONTENT_WIDTH_PX,
  SWITCH_CONTROL_PX,
} from "../src/slides/plan/constants.ts";
import { ownNotes } from "../src/slides/plan/rows.ts";
import {
  box,
  codes,
  grid,
  idOf,
  ids,
  md,
  pageBreak,
  parse,
  plan,
  section,
  stack,
  switchOf,
  table,
} from "./slides-plan-helpers.ts";

const HALF = (CONTENT_WIDTH_PX - 16) / 2;
const half = { layout: { colSpan: 6 } };
const facts = (rows: number) => ({
  tables: () => ({ rows, omitted: 0, filtered: false }),
});
const itemsOf = (result: ReturnType<typeof plan>, id: string) =>
  result.slides.flatMap((s) => s.items.filter((i) => idOf(i.node) === id));
const covered = (result: ReturnType<typeof plan>, id: string) =>
  itemsOf(result, id).flatMap((i) => (i.table ? [[i.table.start, i.table.end]] : []));
const clipped = (result: ReturnType<typeof plan>) =>
  result.slides.flatMap((s) => s.items.filter((i) => i.clipped).map((i) => idOf(i.node)));
/** A container with a source, which takes a line under its last row. */
const sourced = { source: "Source line" };

describe("a row that does not fit is laid out again", () => {
  test("a tall table beside another block takes the full width and several slides", () => {
    const result = plan([table("t", half), md("side", half)], {
      ...facts(30),
      heights: { side: 100 },
    });
    expect(itemsOf(result, "t").map((i) => i.width)).toEqual(
      itemsOf(result, "t").map(() => CONTENT_WIDTH_PX),
    );
    expect(covered(result, "t")).toEqual([
      [0, 12],
      [12, 24],
      [24, 30],
    ]);
    expect(ids(result).at(-1)).toEqual(["t", "side"]);
    expect(clipped(result)).toEqual([]);
    expect(codes(result)).toEqual([]);
  });

  test("a tall table in a horizontal stack is opened the same way", () => {
    const row = stack("row", "horizontal", [md("side"), table("t")], sourced);
    const result = plan([row], { ...facts(30), heights: { side: 100 } });
    expect(covered(result, "t").at(-1)![1]).toBe(30);
    expect(clipped(result)).toEqual([]);
    expect(codes(result)).toEqual([]);
    // The stack's note goes under its last row only.
    const noted = result.slides.map((s) => s.items.some((i) => i.footers.length > 0));
    expect(noted).toEqual(noted.map((_, i) => i === noted.length - 1));
  });

  test("a tall table in a switch's container: control first, source last", () => {
    const sw = switchOf("sw", [grid("g", [md("a"), table("t")]), md("other")], sourced);
    const result = plan([sw], { ...facts(30), heights: { a: 100 } });
    expect(covered(result, "t").at(-1)![1]).toBe(30);
    expect(result.slides.length).toBeGreaterThan(1);
    expect(clipped(result)).toEqual([]);
    const items = result.slides.flatMap((s) => s.items);
    expect(items.map((i) => (i.switches?.length ?? 0) > 0)).toEqual(items.map((_, i) => i === 0));
    expect(items.map((i) => i.footers.some((f) => idOf(f) === "sw"))).toEqual(
      items.map((_, i) => i === items.length - 1),
    );
  });

  test("the source of an opened switch is drawn in one place, at the width the plan reserved", () => {
    const candidate = grid("g", [table("t"), md("a", half), md("b", half)]);
    const result = plan([switchOf("sw", [candidate, md("other")], sourced)], {
      ...facts(30),
      heights: { a: 100, b: 100 },
    });
    const last = result.slides.at(-1)!.items;
    expect(last.map((i) => idOf(i.node)).slice(-2)).toEqual(["a", "b"]);
    for (const item of last.slice(-2)) {
      const note = item.footers.find((f) => idOf(f) === "sw")!;
      // Not under each cell: the box its frame gives is shared.
      expect(ownNotes(item).map(idOf)).toEqual([]);
      expect(item.frames!.get(note)).toEqual({ x: 0, width: CONTENT_WIDTH_PX });
    }
  });

  test("the source of a switch that is not opened stays under its block", () => {
    const result = plan([switchOf("sw", [md("a"), md("other")], sourced), md("b")], {});
    expect(ownNotes(result.slides[0]!.items[0]!).map(idOf)).toEqual(["sw"]);
  });

  test("a single table a switch selects keeps its control on every part", () => {
    const result = plan([switchOf("sw", [table("t"), md("b")])], facts(30));
    const items = itemsOf(result, "t");
    expect(items.length).toBeGreaterThan(1);
    expect(items.every((i) => i.switches?.length === 1)).toBe(true);
    expect(items[0]!.height).toBeGreaterThan(SWITCH_CONTROL_PX);
  });

  test("a page break in a switch candidate still does nothing", () => {
    const candidate = box("grid", "g", [md("a"), pageBreak("p"), md("b")]);
    const result = plan([switchOf("sw", [candidate, md("other")])], {
      heights: { a: 100, b: 500 },
    });
    expect(ids(result)).toEqual([["a"], ["b"]]);
    const small = plan([switchOf("sw", [candidate, md("other")])], {
      heights: { a: 10, b: 10 },
    });
    expect(ids(small)).toEqual([["g"]]);
  });

  const broken = (direction: "vertical" | "horizontal") => {
    const column = stack("col", "vertical", [md("a"), pageBreak("p"), table("t")], half);
    const inner =
      direction === "vertical"
        ? grid("g", [column, md("side", half)])
        : stack("g", "horizontal", [column, md("side")]);
    return inner;
  };
  const measured = { ...facts(30), heights: { a: 100, side: 100 } };

  for (const direction of ["vertical", "horizontal"] as const)
    test(`a page break two levels into a switch candidate does nothing (${direction})`, () => {
      const result = plan([switchOf("sw", [broken(direction), md("other")])], measured);
      expect(ids(result)[0]).toEqual(["a", "t"]);
    });

  test("a page break anywhere inside a horizontal stack does nothing", () => {
    const result = plan([broken("horizontal")], measured);
    expect(ids(result)[0]).toEqual(["a", "t"]);
  });

  test("a page break in a stack that is a grid cell works once the cell is opened", () => {
    const result = plan([broken("vertical")], measured);
    expect(ids(result)[0]).toEqual(["a"]);
  });

  test("a column beside another block is opened, its lower table on the next slide", () => {
    const column = stack("col", "vertical", [md("a"), table("t")], half);
    const result = plan([column, md("side", half)], {
      ...facts(10),
      heights: { a: 200, side: 100 },
    });
    expect(covered(result, "t")).toEqual([[0, 10]]);
    expect(ids(result)[0]).toEqual(["a"]);
    expect(clipped(result)).toEqual([]);
  });

  /** `img` gets higher when widened, `long` and `full` lower. */
  const byWidth = (heights: Record<string, (width: number) => number>) =>
    planSlides({
      document: parse(Object.keys(heights).map((id) => md(id, half))),
      measure: {
        block: (node, width) =>
          node.status === "ok" ? Math.round(heights[node.block.id]!(width)) : undefined,
      },
    });

  test("a cell that fits as it is keeps its width: an image gets higher when widened", () => {
    const result = byWidth({ img: (w) => w * 0.8, long: () => 900 });
    expect(itemsOf(result, "img")[0]!.width).toBe(HALF);
    expect(clipped(result)).toEqual(["long"]);
  });

  test("a cell that does not fit as it is takes the full width, unless that cuts more", () => {
    const result = byWidth({
      full: (w) => (700 * HALF) / w,
      long: (w) => (1400 * HALF) / w,
    });
    expect(itemsOf(result, "full")[0]!.width).toBe(CONTENT_WIDTH_PX);
    expect(itemsOf(result, "long")[0]!.width).toBe(CONTENT_WIDTH_PX);
    expect(clipped(result)).toEqual(["long"]);
    // An image too high as it is would be cut more at the full width.
    const image = byWidth({ img: (w) => w * 1.2, side: () => 100 });
    expect(itemsOf(image, "img")[0]!.width).toBe(HALF);
    expect(clipped(image)).toEqual(["img"]);
  });

  test("a row that fits stays side by side", () => {
    const result = plan([table("t", half), md("side", half)], {
      ...facts(5),
      heights: { side: 100 },
    });
    expect(result.slides).toHaveLength(1);
    expect(itemsOf(result, "t")[0]!.width).toBe(HALF);
  });
});

describe("a cell is measured with the headings and notes it is drawn with", () => {
  /** `near` fits bare at half width, but with no room to spare; the other cell opens the row. */
  const measured = (children: ReturnType<typeof md>[]) =>
    planSlides({
      document: parse(children),
      measure: {
        block: (node, width) => {
          if (node.status !== "ok") return undefined;
          if (node.block.id === "long") return 900;
          if (node.block.id !== "near") return undefined;
          return width === HALF ? CONTENT_HEIGHT_PX - 10 : 200;
        },
      },
    });
  const nearOf = (result: ReturnType<typeof plan>) => itemsOf(result, "near")[0]!;

  test("the first cell, under a section title", () => {
    // A nested section: its heading is above the row (a top-level one is the slide's title).
    const inner = section("s", [md("near", half), md("long", half)]);
    const result = measured([section("outer", [inner])]);
    expect(nearOf(result).width).toBe(CONTENT_WIDTH_PX);
    expect(clipped(result)).toEqual(["long"]);
  });

  test("the last cell, above a source", () => {
    const row = grid("g", [md("long", half), md("near", half)], sourced);
    const result = measured([row]);
    expect(nearOf(result).width).toBe(CONTENT_WIDTH_PX);
    expect(clipped(result)).toEqual(["long"]);
  });
});

describe("what is still cut", () => {
  test("a text higher than a slide is flagged and reported", () => {
    const result = plan([md("long")], { heights: { long: 900 } });
    expect(clipped(result)).toEqual(["long"]);
    expect(codes(result)).toEqual(["slide_block_overflow:long"]);
  });

  test("measurement after drawing skips only what is planned as cut", () => {
    const result = plan([md("long")], { heights: { long: 900 } });
    expect(overflowAfterRender(result, () => 900)).toEqual([]);
  });
});

describe("templates", () => {
  const template = (name: string) => ({ layout: { slides: { template: name } } });

  test("a cover stays, with the rows inside it laid out again", () => {
    const covering = section(
      "c",
      [md("long"), grid("g", [table("t", half), md("side", half)])],
      template("cover"),
    );
    const result = plan([covering], { ...facts(30), heights: { long: 900, side: 100 } });
    expect(result.slides[0]!.template).toBe("cover");
    expect(clipped(result)).toEqual(["long"]);
    expect(covered(result, "t").at(-1)![1]).toBe(30);
    expect(codes(result)).toEqual(["slide_block_overflow:long"]);
  });

  for (const name of ["hero", "two-column"] as const)
    test(`${name} is left out for a section it would cut`, () => {
      const s = section("s", [grid("g", [md("a"), table("t")]), md("b")], template(name));
      const result = plan([s], { ...facts(30), heights: { a: 100, b: 100 } });
      expect(result.slides.every((slide) => slide.template === undefined)).toBe(true);
      expect(clipped(result)).toEqual([]);
      expect(codes(result)).toEqual(["slide_template_ignored:s"]);
    });

  for (const name of ["hero", "two-column"] as const)
    test(`${name} stays where nothing is cut`, () => {
      const s = section("s", [md("a"), md("b")], template(name));
      const result = plan([s], { heights: { a: 100, b: 100 } });
      expect(result.slides[0]!.template).toBe(name);
      expect(codes(result)).toEqual([]);
    });
});
