/** Cases found in review: what the renderer draws around blocks, breaks, templates, measurement. */
import { describe, expect, test } from "bun:test";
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
const chart = (id: string, extra: Raw = {}): Raw => ({
  id,
  type: "chart",
  dataset: "d",
  props: { chartType: "bar", x: "n", series: [{ field: "n" }] },
  ...extra,
});
const template = (name: string) => ({ layout: { slides: { template: name } } });
const facts = (rows: number) => () => ({ rows, omitted: 0, filtered: false });
const insight = (summary: string, format?: string): Raw => ({
  id: "i",
  type: "insight",
  props: { summary, ...(format ? { format } : {}) },
});
const image = (props: Raw): Raw => ({
  id: "img",
  type: "image",
  props: { src: "https://example.com/a.png", alt: "a", ...props },
});

describe("#1 descriptions", () => {
  test("markdown, insight, callout and kpi_grid count their description, wrapped", () => {
    const blocks = [
      md("m"),
      insight("s"),
      { id: "c", type: "callout", props: { body: "x" } },
      kpis("k", 1),
    ];
    for (const block of blocks) {
      const base = heightOf(block);
      expect(heightOf({ ...block, description: "d" }) - base).toBe(32);
      expect(heightOf({ ...block, description: "d".repeat(300) }) - base).toBeGreaterThan(32);
    }
  });
});

describe("#2 source and footnote", () => {
  const notes = { footnote: "a\nb\nc" };

  test("computed heights include them; a chart stays 320", () => {
    expect(heightOf(md("m", { source: "s" })) - heightOf(md("m"))).toBe(6 + 17);
    expect(heightOf(md("m", notes)) - heightOf(md("m"))).toBe(6 + 3 * 17);
    expect(heightOf(chart("c", notes))).toBe(320);
  });

  test("a table with a footnote that no longer fits is split, each part carrying it", () => {
    const result = plan([table("t", notes)], { tables: facts(12) });
    expect(ids(result)).toEqual([["t"], ["t"]]);
  });

  test("the notes of an opened container are kept below its last row and counted", () => {
    const result = plan([grid("g", [md("a"), md("b")], notes)], { heights: { a: 100, b: 100 } });
    expect(result.slides[0]!.items.map((i) => i.footers.map(idOf))).toEqual([[], ["g"]]);
    const tight = plan([grid("g", [md("a")], notes)], { heights: { a: 520 } });
    expect(codes(tight)).toEqual(["slide_block_overflow:a"]);
  });

  test("an opened container's notes go with the last part of its split table", () => {
    const result = plan([grid("g", [table("t")], notes)], { tables: facts(30) });
    const footers = result.slides.map((s) => s.items[0]!.footers.map(idOf));
    expect(footers.at(-1)).toEqual(["g"]);
    expect(footers.slice(0, -1).flat()).toEqual([]);
  });

  test("a chart that fills its slide leaves room for the notes below it", () => {
    const lone = plan([grid("g", [chart("c")], notes)]);
    expect(lone.slides[0]!.items[0]!.height).toBe(536 - 57);
    expect(lone.slides[0]!.items[0]!.footers.map(idOf)).toEqual(["g"]);
    const beside = plan([grid("g", [chart("c", half), md("a", half)], notes)]);
    const item = beside.slides[0]!.items[0]!;
    expect(item.y + item.height + item.footerHeight).toBe(536);
  });

  test("after rendering, the notes below a block count too", () => {
    const result = plan([grid("g", [md("a")], notes)], { heights: { a: 100 } });
    expect(overflowAfterRender(result, () => 500)).toHaveLength(1);
    expect(overflowAfterRender(result, () => 400)).toEqual([]);
  });

  test("a container kept whole counts its notes", () => {
    const box = (extra: Raw) => grid("g", [md("a")], extra);
    expect(heightOf(box(notes)) - heightOf(box({}))).toBe(6 + 3 * 17);
  });
});

describe("#3 markdown tables and code", () => {
  test("every table row is its own line", () => {
    const rows = Array.from({ length: 20 }, () => "| a | 1 |").join("\n");
    expect(heightOf(md("m", {}, `| k | v |\n| - | - |\n${rows}`))).toBeGreaterThan(500);
  });

  test("every fenced line is its own line, blank and # lines included", () => {
    const code = "```\na\n\n# b\nc\nd\ne\nf\ng\nh\ni\n```";
    expect(heightOf(md("m", {}, code))).toBe(34 + 24 + 10 * 23);
    expect(heightOf(md("m", {}, "~~~\na\nb\nc"))).toBe(34 + 24 + 3 * 23);
  });
});

describe("#4 vertical stack gap", () => {
  const children = () => [md("a"), md("b")];

  test("a stack kept whole uses its gap", () => {
    const at = (gap: string) => heightOf(stack("s", "vertical", children(), { props: { gap } }));
    expect(at("lg") - at("none")).toBe(24);
  });

  test("a full-width stack keeps its gap when opened", () => {
    const wide = plan([stack("s", "vertical", children(), { props: { gap: "lg" } })], {
      heights: { a: 258, b: 258 },
    });
    expect(ids(wide)).toEqual([["a"], ["b"]]);
    const tight = plan([stack("s", "vertical", children(), { props: { gap: "none" } })], {
      heights: { a: 268, b: 268 },
    });
    expect(ids(tight)).toEqual([["a", "b"]]);
    expect(tight.slides[0]!.items[1]!.y).toBe(268);
  });
});

describe("#5 kpi-chart and page breaks", () => {
  const deck = (children: Raw[]) => ids(plan([section("s", children, template("kpi-chart"))]));

  test("a leading break does nothing once the grid moves up", () => {
    expect(deck([pageBreak("p"), kpis("k", 2), chart("c")])).toEqual([["k", "c"]]);
    expect(deck([pageBreak("p"), chart("c"), kpis("k", 2)])).toEqual([["k", "c"]]);
  });

  test("a break between the grid and the rest still splits", () => {
    expect(deck([kpis("k", 2), pageBreak("p"), chart("c")])).toEqual([["k"], ["c"]]);
  });
});

describe("#6 charts and tables are not measured", () => {
  test("a measured chart is planned at 320", () => {
    const result = plan([chart("c"), md("a")], { heights: { c: 420, a: 180 } });
    expect(ids(result)).toEqual([["c", "a"]]);
  });

  test("a measured container holding a chart or table is computed from its children", () => {
    for (const child of [chart("c"), table("t")]) {
      const result = plan([grid("g", [child], half), md("a", half)], {
        heights: { g: 900, a: 100 },
        tables: facts(2),
      });
      expect(codes(result)).toEqual([]);
    }
  });
});

describe("#7 one report per clipped block", () => {
  test("a block the plan already reported is not reported again", () => {
    const result = plan([md("a")], { heights: { a: 700 } });
    expect(codes(result)).toEqual(["slide_block_overflow:a"]);
    expect(overflowAfterRender(result, () => 700)).toEqual([]);
  });

  test("a split table is reported once", () => {
    const result = plan([table("t")], { tables: facts(30) });
    expect(result.slides.length).toBeGreaterThan(1);
    expect(overflowAfterRender(result, () => 900)).toHaveLength(1);
  });
});

describe("#8 image captions", () => {
  test("the caption is under the picture, sized or not", () => {
    expect(heightOf(image({ width: 1168, height: 530, caption: "c" }))).toBe(530 + 6 + 20);
    expect(heightOf(image({ caption: "c" }))).toBe(240 + 6 + 20);
  });
});

describe("#9 markdown insight", () => {
  test("a markdown summary takes its list lines; plain text stays one run", () => {
    const list = Array.from({ length: 8 }, () => "- x").join("\n");
    expect(heightOf(insight(list, "markdown"))).toBe(34 + 8 * 26 + 7 * 2);
    expect(heightOf(insight(list))).toBe(34 + 26);
  });
});

describe("#10 kpi-chart with a switch", () => {
  const run = (candidates: Raw[], selection?: Record<string, string>) =>
    plan(
      [section("s", [chart("c"), switchOf("w", candidates)], template("kpi-chart"))],
      selection ? { selection } : {},
    );

  test("the selected candidate counts as the block", () => {
    const result = run([kpis("x", 2), kpis("y", 2)]);
    expect(codes(result)).toEqual([]);
    expect(ids(result)[0]![0]).toBe("x");
    const chosen = run([md("x"), kpis("y", 2)], { w: "y" });
    expect(codes(chosen)).toEqual([]);
    expect(ids(chosen)[0]![0]).toBe("y");
  });
});

describe("#11 full KPI cards", () => {
  test("the card height follows the fullest item", () => {
    const full = {
      label: "l",
      value: 1,
      comparisons: [1, 2, 3].map((value) => ({ value, kind: "absolute" })),
      target: { value: 2, achievement: 0.5 },
      sparkline: { values: [1, 2] },
    };
    const grid14 = {
      id: "k",
      type: "kpi_grid",
      props: { items: Array.from({ length: 14 }, (_, i) => (i % 7 === 0 ? full : kpiPlain)) },
    };
    expect(heightOf(grid14)).toBeGreaterThanOrEqual(2 * 175 + 8);
    expect(heightOf(kpis("k", 1))).toBe(128);
  });
});
const kpiPlain = { label: "l", value: 1 };

describe("#12 markdown margins", () => {
  test("paragraphs are 8px apart and headings more", () => {
    const paragraphs = Array.from({ length: 18 }, () => "p").join("\n\n");
    expect(heightOf(md("m", {}, paragraphs))).toBe(34 + 18 * 26 + 17 * 8);
    expect(heightOf(md("m", {}, "p\n\n## h"))).toBe(34 + 2 * 26 + 16);
    expect(heightOf(md("m", {}, "p\n\n### h"))).toBe(34 + 2 * 26 + 12);
  });
});

describe("#13 minHeight 0", () => {
  test("0 means no minimum", () => {
    const custom = { id: "x", type: "custom", name: "n", layout: { minHeight: 0 } };
    expect(heightOf(custom)).toBe(240);
  });
});

describe("#14 cover header", () => {
  test("a long title and long meta lines push the children down", () => {
    const result = plan([
      section("s", [md("a")], { title: "あ".repeat(80), ...template("cover") }),
    ]);
    expect(result.slides[0]!.items[0]!.y).toBeGreaterThanOrEqual(4 * 56);
  });
});

describe("#15 a container alone on a narrow row", () => {
  const narrow = { layout: { colSpan: 8 } };

  test("its page break works", () => {
    const result = plan([grid("g", [md("a"), pageBreak("p"), md("b")], narrow)], {
      heights: { a: 100, b: 100 },
    });
    expect(ids(result)).toEqual([["a"], ["b"]]);
  });

  test("its table is split, at its width", () => {
    const result = plan([grid("g", [table("t")], narrow)], { tables: facts(30) });
    expect(result.slides.length).toBeGreaterThan(1);
    expect(result.slides[1]!.items[0]!.width).toBeLessThan(1168);
  });
});
