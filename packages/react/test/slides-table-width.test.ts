// The width of a table on a slide, in columns of the 12-column grid, from the document tree: the screen, the
// measuring stage and print all ask this, so they draw the same column widths.
import { describe, expect, test } from "bun:test";
import { type OkBlockNode, parseDocument } from "@8sk-tty/distill-schema";
import { shareOfWidth, slideSpanOf } from "../src/slides/table-width.ts";
import { COLUMNS, CONTENT_WIDTH_PX, GAP_PX } from "../src/slides/plan/constants.ts";
import * as deck from "./slides-plan-helpers.ts";

const half = { layout: { colSpan: 6 } };
const table = (extra: object = {}) => ({ id: "t", type: "table", dataset: "ds", ...extra });
let ids = 0;
const note = () => ({ id: `n${ids++}`, type: "markdown", props: { content: "x" } });
const box = (type: string, children: object[], extra: object = {}) => ({
  id: `b${ids++}`,
  type,
  children,
  ...extra,
});
const row = (children: object[]) => box("stack", children, { props: { direction: "horizontal" } });

function spanIn(root: object) {
  const document = parseDocument({
    version: "1",
    meta: { title: "t" },
    datasets: {
      ds: { type: "inline", columns: [{ key: "n", label: "N", type: "number" }], rows: [{ n: 1 }] },
    },
    root,
  });
  return slideSpanOf(document.root, "t", {});
}

describe("slideSpanOf", () => {
  test("a table in a grid takes its share of the grid", () => {
    expect(spanIn(box("grid", [table(half), note()]))).toBe(6);
  });

  test("a nested grid takes a share of a share", () => {
    expect(spanIn(box("grid", [box("grid", [table(half)], half), note()]))).toBe(3);
  });

  test("the columns of a horizontal stack are equal, not rounded; hidden blocks take none", () => {
    const hidden = { ...note(), visibility: ["dashboard"] };
    const others = [note(), note(), note(), note()];
    expect(spanIn(box("grid", [row([table(), ...others, hidden])]))).toBe(2.4);
  });

  test("a vertical stack passes its width on", () => {
    expect(spanIn(box("grid", [box("stack", [table(half)], half), note()]))).toBe(6);
  });

  test("a top-level section is opened across the slide, a nested one is not", () => {
    const section = () => box("section", [table(half)], half);
    expect(spanIn(box("grid", [section()]))).toBe(6);
    expect(spanIn(box("grid", [row([section(), note()])]))).toBe(3);
  });

  test("a table under a root switch", () => {
    expect(spanIn(box("switch", [table()]))).toBe(12);
  });

  test("a switch and its candidate that ask for different spans are left to the planner", () => {
    expect(spanIn(box("grid", [box("switch", [table(), note()], half)]))).toBeUndefined();
    expect(spanIn(box("grid", [box("switch", [table(half), note()], half)]))).toBe(6);
  });

  test("a template that sets widths itself leaves it to the planner", () => {
    for (const template of ["hero", "two-column"]) {
      const layout = { slides: { template } };
      const section = box("section", [table(), note()], { layout });
      expect(spanIn(box("grid", [section]))).toBeUndefined();
    }
  });

  test("a table that is not in the document", () => {
    expect(spanIn(box("grid", [note()]))).toBeUndefined();
  });
});

// The planner is what draws a table that is a slide item of its own: the two must agree.
describe("slideSpanOf and the planner", () => {
  const t = (extra: deck.Raw = {}) => deck.table("t", extra);
  const other = (extra: deck.Raw = {}) => deck.md("m", extra);
  const chartSection = (children: deck.Raw[], extra: deck.Raw = {}) =>
    deck.section("s", children, { layout: { slides: { template: "kpi-chart" } }, ...extra });
  const shapes: Record<string, deck.Raw[]> = {
    "half width in the root grid": [t(half), other(half)],
    "alone and half width in the root grid": [t(half)],
    "in a half-width grid": [deck.grid("g", [t()], half)],
    "half of a half-width grid": [deck.grid("g", [t(half), other(half)], half)],
    "in a half-width vertical stack": [deck.stack("v", "vertical", [t(half)], half)],
    "beside a block in a horizontal stack": [deck.stack("h", "horizontal", [t(), other()])],
    "alone in a half-width horizontal stack": [deck.stack("h", "horizontal", [t()], half)],
    "in a half-width top-level section": [deck.section("s", [t()], half)],
    "half of a half-width top-level section": [deck.section("s", [t(half)], half)],
    "in a section inside a grid": [deck.grid("g", [deck.section("s", [t(half)], half)], half)],
    "beside the KPI grid of a kpi-chart section": [chartSection([deck.kpis("k", 4), t(half)])],
    "as the chart of a kpi-chart section": [chartSection([t(), deck.kpis("k", 4, half)])],
    "in a half-width kpi-chart section": [chartSection([deck.kpis("k", 4), t()], half)],
    "under a switch": [deck.switchOf("w", [t(), other()])],
    "under a half-width switch": [deck.switchOf("w", [t(half), other(half)], half)],
    "under a switch in a half-width grid": [deck.grid("g", [deck.switchOf("w", [t()])], half)],
  };
  for (const [name, children] of Object.entries(shapes))
    test(name, () => {
      const item = deck
        .plan(children, { heights: { m: 40 } })
        .slides.flatMap((slide) => slide.items)
        .find((found) => deck.idOf(found.node) === "t");
      const share = slideSpanOf(deck.parse(children).root, "t", {});
      // A horizontal stack of two is kept whole: the table is not an item of its own there.
      if (name === "beside a block in a horizontal stack") return expect(item).toBeUndefined();
      if (!item || share === undefined) throw new Error("nothing to compare");
      const unit = (CONTENT_WIDTH_PX + GAP_PX) / COLUMNS;
      expect(Math.abs(unit * share - GAP_PX - item.width)).toBeLessThanOrEqual(1);
    });

  // A row that does not fit one slide is opened: the widths are the planner's, not the document's.
  const beside = () => deck.stack("h", "horizontal", [t(), other()]);
  const opened: Record<string, deck.Raw[]> = {
    "widened from beside a block": [beside()],
    "widened from a half-width grid": [deck.grid("g", [beside()], half)],
    "beside a block in an opened grid": [deck.grid("g", [t(half), other(half)], half)],
  };
  for (const [name, children] of Object.entries(opened))
    test(name, () => {
      const items = deck
        .plan(children, {
          heights: { m: 700 },
          tables: () => ({ rows: 40, omitted: 0, filtered: false }),
        })
        .slides.flatMap((slide) => slide.items);
      const item = items.find((found) => deck.idOf(found.node) === "t")!;
      expect(item.opened).toBe(true);
      if (name.startsWith("widened")) expect(item.width).toBe(CONTENT_WIDTH_PX);
      const share = slideSpanOf(
        deck.parse(children).root,
        "t",
        {},
        {
          node: item.node,
          share: shareOfWidth(item.width),
        },
      );
      const unit = (CONTENT_WIDTH_PX + GAP_PX) / COLUMNS;
      expect(unit * share! - GAP_PX).toBeCloseTo(item.width, 6);
    });

  test("what an opened item holds divides its planned width", () => {
    const { root } = deck.parse([deck.grid("g", [t(half), other(half)], half)]);
    const node = (root as OkBlockNode).children[0]!;
    expect(slideSpanOf(root, "t", {})).toBe(3);
    expect(slideSpanOf(root, "t", {}, { node, share: 12 })).toBe(6);
  });
});
