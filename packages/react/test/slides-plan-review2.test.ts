/** Second review round: notes of sections and wrappers, breaks, wrapping, overlap after rendering. */
import { describe, expect, test } from "bun:test";
import { SWITCH_CONTROL_PX } from "../src/slides/plan/constants.ts";
import { computedHeight, overflowAfterRender } from "../src/slides/plan/index.ts";
import {
  codes,
  grid,
  idOf,
  ids,
  kpis,
  md,
  pageBreak,
  parse,
  plan,
  section,
  stack,
  switchOf,
  table,
  type Raw,
} from "./slides-plan-helpers.ts";

const heightOf = (block: Raw, width = 1168) => {
  const { root } = parse([block]);
  if (root.status !== "ok") throw new Error("root");
  return computedHeight(root.children[0]!, width);
};

const half = { layout: { colSpan: 6 } };
const three = { footnote: "a\nb\nc" }; // 6 + 3 * 17 = 57px
const template = (name: string, extra: Raw = {}) => ({
  layout: { slides: { template: name } },
  ...extra,
});
const chart = (id: string): Raw => ({
  id,
  type: "chart",
  dataset: "d",
  props: { chartType: "bar", x: "n", series: [{ field: "n" }] },
});
const facts = (rows: number) => () => ({ rows, omitted: 0, filtered: false });
const footers = (result: ReturnType<typeof plan>) =>
  result.slides.map((s) => s.items.map((i) => i.footers.map(idOf)));

describe("#1 notes of a top-level section", () => {
  test("they are under the last row and counted", () => {
    const result = plan([section("s", [md("a"), md("b")], three)], {
      heights: { a: 260, b: 260 },
    });
    expect(ids(result)).toEqual([["a"], ["b"]]);
    expect(footers(result)).toEqual([[[]], [["s"]]]);
  });

  test("cover and kpi-chart carry them", () => {
    for (const [name, children] of [
      ["cover", [md("a")]],
      ["kpi-chart", [kpis("k", 1), md("a")]],
    ] as const) {
      const result = plan([section("s", [...children], template(name, three))]);
      expect(footers(result).flat().at(-1)).toEqual(["s"]);
    }
  });

  test("hero leaves room for them", () => {
    const result = plan([section("s", [md("a")], template("hero", three))]);
    const item = result.slides[0]!.items[0]!;
    expect([item.height, item.footerHeight]).toEqual([536 - 57, 57]);
    expect(codes(result)).toEqual([]);
  });

  test("two-column puts them under both columns, or with the rest", () => {
    const both = plan([section("s", [md("a"), md("b")], template("two-column", three))], {
      heights: { a: 100, b: 100 },
    });
    expect(footers(both)).toEqual([[["s"], ["s"]]]);
    const more = plan([section("s", [md("a"), md("b"), md("c")], template("two-column", three))], {
      heights: { a: 100, b: 250, c: 230 },
    });
    expect(ids(more)).toEqual([["a", "b"], ["c"]]);
    expect(footers(more)).toEqual([[[], []], [["s"]]]);
  });
});

describe("#2 notes of replaced and opened wrappers", () => {
  const sw = (children: Raw[]) => switchOf("sw", children, { source: "Finance DB" });

  test("a switch keeps its source under the chart it shows", () => {
    const result = plan([sw([chart("c"), chart("c2")])]);
    const item = result.slides[0]!.items[0]!;
    expect(item.footers.map(idOf)).toEqual(["sw"]);
    expect([item.height, item.footerHeight]).toEqual([536 - 23, 23]);
  });

  test("in a shared row only its own cell carries them", () => {
    const result = plan([grid("g", [{ ...sw([md("x")]), ...half }, md("y", half)])]);
    expect(footers(result)).toEqual([[["sw"], []]]);
  });

  test("in a horizontal stack they add to the height", () => {
    const children = [stack("h", "horizontal", [sw([md("x")]), md("y")]), md("z")];
    const result = plan(children, { heights: { x: 100, y: 50, z: 400 } });
    expect(result.slides).toHaveLength(2);
  });

  test("wrappers opened because they hold a section", () => {
    const inGrid = plan([grid("g", [section("s", [md("a")], three)], three)]);
    expect(footers(inGrid)).toEqual([[["s", "g"]]]);
    const inSwitch = plan([sw([section("s", [md("a")])])]);
    expect(footers(inSwitch)).toEqual([[["sw"]]]);
    const after = plan([grid("g", [section("s", [md("a")]), md("b")], three), md("z")]);
    expect(footers(after)).toEqual([[[]], [["g"], []]]);
  });
});

describe("#3 an empty cover", () => {
  const cover = () => section("c", [], template("cover"));

  test("still has its title slide", () => {
    for (const deck of [
      [cover(), section("s", [md("a")])],
      [grid("g", [cover()]), section("s", [md("a")])],
    ]) {
      const result = plan(deck);
      expect(result.slides.map((s) => s.template)).toEqual(["cover", undefined]);
      expect(result.slides[0]!.items).toEqual([]);
      expect(codes(result)).toEqual([]);
    }
    expect(plan([cover()]).slides).toHaveLength(1);
  });

  test("not when hidden or below another section", () => {
    const hidden = section("c", [], { visibility: ["dashboard"], ...template("cover") });
    expect(plan([hidden]).slides).toEqual([]);
    expect(plan([section("s", [md("a"), cover()])]).slides).toHaveLength(1);
  });
});

describe("#4 small images", () => {
  const image = (width: number, height: number): Raw => ({
    id: "img",
    type: "image",
    title: "not drawn",
    props: { src: "https://example.com/a.png", alt: "a", width, height },
  });

  test("are not enlarged, and have no title", () => {
    expect(heightOf(image(200, 200))).toBe(200);
    expect(heightOf(image(2336, 1060))).toBe(530);
  });
});

describe("#5 breaks that do nothing in slides", () => {
  const slides = (children: Raw[]) => plan(children).slides.length;

  test("under a horizontal stack or in a switch candidate", () => {
    const inner = grid("in", [md("x"), pageBreak("p"), md("y")]);
    expect(slides([md("a"), stack("h", "horizontal", [pageBreak("p")]), md("b")])).toBe(1);
    expect(slides([stack("h", "horizontal", [inner])])).toBe(1);
    const candidate = switchOf("sw", [grid("g2", [pageBreak("p")])]);
    expect(slides([md("a"), candidate, md("b")])).toBe(1);
  });

  test("and add no height inside a composite cell", () => {
    const inner = grid("g", [md("a", half), pageBreak("p"), md("b", half)]);
    const at = (children: Raw[]) =>
      plan(children, { heights: { a: 100, b: 100, c: 50 } }).slides[0]!.items[0]!.height;
    // The switch's control keeps its own slot above the candidate (SL1b review #4).
    expect(at([switchOf("sw", [inner])])).toBe(SWITCH_CONTROL_PX + 100);
    expect(at([stack("h", "horizontal", [inner, md("c")])])).toBe(100);
  });

  test("in a section that a switch shows", () => {
    const shown = section("s", [md("a"), pageBreak("p"), grid("g", [md("b"), pageBreak("q")])]);
    expect(ids(plan([switchOf("sw", [shown])]))).toEqual([["a", "b"]]);
  });
});

describe("#6 a split table that fits", () => {
  test("is not reported as clipped", () => {
    const footnote = Array.from({ length: 20 }, () => "n").join("\n");
    const result = plan([grid("g", [table("t")], { footnote })], { tables: facts(4) });
    expect(codes(result)).toEqual([]);
  });
});

describe("#7 markdown callouts", () => {
  test("take the height of their markdown", () => {
    const rows = Array.from({ length: 20 }, () => "| a | 1 |").join("\n");
    const body = `| k | v |\n| - | - |\n${rows}`;
    const callout = { id: "c", type: "callout", props: { body, format: "markdown" } };
    expect(heightOf(callout)).toBeGreaterThan(21 * 29);
  });
});

describe("#8 hard line breaks", () => {
  test("two spaces or a backslash end the line", () => {
    for (const end of ["  ", "\\"]) {
      const content = Array.from({ length: 15 }, () => "x").join(`${end}\n`);
      expect(heightOf(md("m", {}, content))).toBe(34 + 15 * 26);
    }
  });
});

describe("#9 wrapped titles", () => {
  const long = "あ".repeat(45);
  const grows = (block: Raw, width: number) =>
    heightOf({ ...block, title: long }, width) - heightOf({ ...block, title: "t" }, width);

  test("block, callout and kpi_grid titles", () => {
    expect(grows(md("m"), 280)).toBe(2 * 22);
    expect(grows({ id: "c", type: "callout", props: { body: "x" } }, 280)).toBeGreaterThan(0);
    expect(grows(kpis("k", 1), 280)).toBeGreaterThan(0);
  });

  test("a table title", () => {
    const at = (title: string) =>
      plan([table("t", { title, layout: { colSpan: 3 } })], { tables: facts(2) }).slides[0]!
        .items[0]!.height;
    expect(at(long) - at("t")).toBe(2 * 22);
  });

  test("a nested section heading", () => {
    const at = (title: string) =>
      plan([section("s", [section("n", [md("a")], { title, ...half })])]).slides[0]!.items[0]!.y;
    expect(at(long)).toBeGreaterThan(at("t"));
  });

  test("KPI labels", () => {
    const full = (label: string) => ({
      id: "k",
      type: "kpi_grid",
      props: {
        items: [
          { label, value: 1, target: { value: 1, achievement: 1 }, sparkline: { values: [1, 2] } },
        ],
      },
    });
    expect(heightOf(full("あ".repeat(60)), 144)).toBeGreaterThan(heightOf(full("a"), 144));
  });
});

describe("#10 overlap after rendering", () => {
  const taller = (result: ReturnType<typeof plan>, id: string, by: number) =>
    overflowAfterRender(result, (item) => item.height + (idOf(item.node) === id ? by : 0)).map(
      (d) => d.blockId,
    );

  test("a block that runs into the next row is reported", () => {
    const result = plan([md("a"), md("b")], { heights: { a: 100, b: 100 } });
    expect(taller(result, "a", 16)).toEqual([]);
    expect(taller(result, "a", 17)).toEqual(["a"]);
  });

  test("the heading above the next row counts", () => {
    const result = plan([section("s", [md("a"), section("n", [md("b")])])], {
      heights: { a: 100, b: 100 },
    });
    expect(taller(result, "a", 17)).toEqual(["a"]);
  });

  test("only blocks under it, not the other column", () => {
    const result = plan([section("s", [md("a"), md("b"), md("c")], template("two-column"))], {
      heights: { a: 300, b: 100, c: 100 },
    });
    expect(taller(result, "a", 100)).toEqual([]);
    expect(taller(result, "b", 100)).toEqual(["b"]);
  });
});

describe("#11 two-column with a break after its first child", () => {
  test("is not applied, and the break works", () => {
    const result = plan([section("s", [md("a"), pageBreak("p"), md("b")], template("two-column"))]);
    expect(ids(result)).toEqual([["a"], ["b"]]);
    expect(codes(result)).toEqual(["slide_template_ignored:s"]);
  });
});

describe("#13 the gap of a stack that holds a section", () => {
  test("is kept between its other children", () => {
    const children = [md("a"), md("b"), section("s", [md("x")])];
    const result = plan([stack("v", "vertical", children, { props: { gap: "none" } })], {
      heights: { a: 268, b: 268 },
    });
    expect(ids(result)).toEqual([["a", "b"], ["x"]]);
  });
});

describe("#14 the width of headings and notes", () => {
  test("those of a multi-column row are measured at the container's width", () => {
    const note = { footnote: "x".repeat(84) };
    const result = plan([grid("g", [md("a", half), md("b", half)], note)]);
    expect(result.slides[0]!.items[0]!.footerHeight).toBe(6 + 17);
  });
});
