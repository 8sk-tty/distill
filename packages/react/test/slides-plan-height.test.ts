/** Computed heights (m4.md §3.1 「計算だけの高さ」) and the overflow check against real ones. */
import { describe, expect, test } from "bun:test";
import { blockHeight } from "../src/slides/plan/heights.ts";
import { computedHeight, overflowAfterRender, planSlides } from "../src/slides/plan/index.ts";
import { kpis, md, parse, plan, type Raw } from "./slides-plan-helpers.ts";

const heightOf = (block: Raw, width = 1168) => {
  const { root } = parse([block]);
  if (root.status !== "ok") throw new Error("root");
  return computedHeight(root.children[0]!, width);
};

// markdown: card 34 + lines × 26, with (width - 34) / 16 characters a line.
const perLine = Math.floor((1168 - 34) / 16);

describe("computed heights", () => {
  test("chart is 320", () => {
    const chart = {
      id: "c",
      type: "chart",
      dataset: "d",
      props: { chartType: "bar", x: "n", series: [{ field: "n" }] },
    };
    expect(heightOf(chart)).toBe(320);
  });

  test.each([
    { legend: "auto" },
    { legend: "top" },
    { legend: "bottom" },
    { legend: "none" },
    { dataLabels: true },
  ])("a chart is 320 with %o: legend and labels are drawn inside the card", (options) => {
    const chart = {
      id: "c",
      type: "chart",
      dataset: "d",
      props: { chartType: "bar", x: "n", series: [{ field: "n" }], ...options },
    };
    expect(heightOf(chart)).toBe(320);
  });

  test("text wraps by code points: surrogate pairs and full-width count once", () => {
    for (const char of ["a", "あ", "𠮷", "😀"]) {
      expect(heightOf(md("m", {}, char.repeat(perLine)))).toBe(34 + 26);
      expect(heightOf(md("m", {}, char.repeat(perLine + 1)))).toBe(34 + 52);
    }
  });

  test("paragraphs, headings and list items each take their own lines", () => {
    expect(heightOf(md("m", {}, "one\ntwo\n\nthree\n# head\n- a\n- b"))).toBe(
      34 + 5 * 26 + 8 + 16 + 8 + 2,
    );
  });

  test("a narrower column has fewer characters a line", () => {
    const text = "a".repeat(perLine);
    expect(heightOf(md("m", {}, text), 576)).toBe(34 + 3 * 26);
  });

  test("insight uses the summary only", () => {
    const insight = {
      id: "i",
      type: "insight",
      props: { summary: "s", highlights: [{ text: "h".repeat(500) }], concerns: [{ text: "c" }] },
    };
    expect(heightOf(insight)).toBe(34 + 26);
  });

  test("callout counts its body with the smaller font", () => {
    const callout = { id: "c", type: "callout", props: { body: "x\ny" } };
    expect(heightOf(callout)).toBe(24 + 2 * 23);
  });

  test("kpi_grid: card height × rows, columns from the width", () => {
    // (1168 + 8) / 152 → 7 columns.
    const one = heightOf(kpis("k", 7));
    expect(heightOf(kpis("k", 8)) - one).toBe(128 + 8);
    expect(heightOf(kpis("k", 2), 144)).toBe(2 * 128 + 8);
  });

  test("image keeps its ratio, else 240", () => {
    const image = (props: Raw) => ({
      id: "i",
      type: "image",
      props: { src: "https://example.com/a.png", alt: "a", ...props },
    });
    expect(heightOf(image({ width: 2336, height: 600 }))).toBe(300);
    expect(heightOf(image({}))).toBe(240);
  });

  test("other blocks use layout.minHeight, else 240", () => {
    const custom = { id: "x", type: "custom", name: "n" };
    expect(heightOf(custom)).toBe(240);
    expect(heightOf({ ...custom, layout: { minHeight: 90 } })).toBe(90);
  });
});

describe("real height over the estimate", () => {
  const result = plan([md("a"), md("b")], { heights: { a: 100, b: 100 } });

  test("content that leaves the slide is reported, content that still fits is not", () => {
    const alone = plan([md("a")], { heights: { a: 100 } });
    expect(overflowAfterRender(alone, (item) => item.height + 437)).toHaveLength(1);
    expect(overflowAfterRender(alone, (item) => item.height + 436)).toEqual([]);
    expect(overflowAfterRender(result, () => 500)).toMatchObject([
      { code: "slide_block_overflow", blockId: "a" },
      { code: "slide_block_overflow", blockId: "b" },
    ]);
  });
});

describe("notices of what the limits cut (m9.md 3.1)", () => {
  const notices = () => ["Only the first 100 rows are used"];
  const chart = {
    id: "c",
    type: "chart",
    dataset: "d",
    props: { chartType: "bar", x: "n", series: [{ field: "n" }] },
  };

  test.each([
    ["chart", chart],
    ["markdown", { id: "m", type: "markdown", dataset: "d", props: { content: "a" } }],
  ] as const)("a %s is planned taller by its notice", (_, block) => {
    const { root } = parse([block]);
    if (root.status !== "ok") throw new Error("root");
    const node = root.children[0]!;
    expect(blockHeight(node, 1168, notices())).toBeGreaterThan(blockHeight(node, 1168));
  });

  test("the planner asks for them", () => {
    const table = { id: "t", type: "table", dataset: "d", props: {} };
    const height = (input: Partial<Parameters<typeof planSlides>[0]>) =>
      planSlides({
        document: parse([table]),
        tables: () => ({ rows: 1, omitted: 0, filtered: false, toolbar: false }),
        ...input,
      }).slides[0]!.items[0]!.height;
    expect(height({ notices })).toBeGreaterThan(height({}));
  });
});

describe("very long lists", () => {
  // More than an engine takes as the arguments of one call.
  const LONG = 1_100_000;
  const nodeOf = (block: Raw) => ({ status: "ok", path: "root", block, children: [] }) as never;

  test("a kpi_grid of any number of items has a height", () => {
    const items = Array.from({ length: LONG }, () => ({ label: "", value: 0 }));
    const node = nodeOf({ id: "k", type: "kpi_grid", props: { items } });
    expect(blockHeight(node, 1168)).toBeGreaterThan(0);
  });
});
