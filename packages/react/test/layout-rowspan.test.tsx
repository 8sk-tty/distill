/**
 * `layout.rowSpan` / `layout.minHeight` (m3.md 3.16): they apply to the dashboard grid at medium and wide
 * widths only. Elsewhere (report, narrow, all three print paths) they are ignored. A server render is always
 * "wide", so the measured tier is stubbed here (measuring itself is covered in the browser).
 */
import { afterEach, describe, expect, spyOn, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { DistillRenderer } from "../src/index.ts";
import * as tierModule from "../src/layout/tier.ts";
import { planGrid } from "../src/layout/plan.ts";
import type { Mode, Tier } from "../src/types.ts";
import { invalidNode, okNode } from "./layout-helpers.ts";

let stub: { mockRestore(): void } | undefined;
afterEach(() => {
  stub?.mockRestore();
  stub = undefined;
});

const tall = (extra: Record<string, unknown> = {}) =>
  okNode("tall", { layout: { colSpan: 6, rowSpan: 3, minHeight: 240, ...extra } });
const plain = okNode("plain");

type Cell = { node: { path: string }; rowSpan: number; minHeight: number };
const cells = (plan: ReturnType<typeof planGrid>) => plan.cells as unknown as Cell[];

describe("planGrid: rowSpan and minHeight per cell", () => {
  test.each(["wide", "medium"] as const)("dashboard %s: the document's values", (tier) => {
    const plan = planGrid([tall(), plain], "dashboard", tier);
    expect(cells(plan).map((c) => [c.rowSpan, c.minHeight])).toEqual([
      [3, 240],
      [1, 0],
    ]);
  });

  test.each([
    ["dashboard", "narrow"],
    ["report", "wide"],
    ["report", "medium"],
    ["report", "narrow"],
    ["dashboard", "print"],
    ["report", "print"],
  ] as const)("%s at %s: ignored (rowSpan 1, minHeight 0)", (mode, tier) => {
    const plan = planGrid([tall(), plain], mode, tier);
    expect(cells(plan).map((c) => [c.rowSpan, c.minHeight])).toEqual([
      [1, 0],
      [1, 0],
    ]);
  });

  test("a value outside the schema's range is clamped (rowSpan 1-6, minHeight 0-1200, whole numbers)", () => {
    const plan = planGrid(
      [
        tall({ rowSpan: 99, minHeight: 5000 }),
        okNode("low", { layout: { rowSpan: 0, minHeight: -5 } }),
        okNode("frac", { layout: { rowSpan: 2.9, minHeight: 100.7 } }),
        okNode("nan", { layout: { rowSpan: Number.NaN, minHeight: Number.NaN } }),
      ],
      "dashboard",
      "wide",
    );
    expect(cells(plan).map((c) => [c.rowSpan, c.minHeight])).toEqual([
      [6, 1200],
      [1, 0],
      [2, 100],
      [1, 0],
    ]);
  });

  test("an invalid node has neither", () => {
    const plan = planGrid([invalidNode("root.children[0]", { id: "bad" })], "dashboard", "wide");
    expect(cells(plan).map((c) => [c.rowSpan, c.minHeight])).toEqual([[1, 0]]);
  });

  test("the cell order is not changed by rowSpan (no `dense`)", () => {
    const nodes = [plain, tall(), okNode("c"), okNode("d")];
    expect(cells(planGrid(nodes, "dashboard", "wide")).map((c) => c.node.path)).toEqual(
      nodes.map((n) => n.path),
    );
  });
});

const doc = {
  version: "1",
  meta: { title: "t" },
  root: {
    id: "root",
    type: "grid",
    children: [
      {
        id: "tall",
        type: "markdown",
        props: { content: "tall" },
        layout: { colSpan: 6, rowSpan: 3, minHeight: 240 },
      },
      { id: "plain", type: "markdown", props: { content: "plain" }, layout: { colSpan: 6 } },
      {
        id: "inside",
        type: "section",
        title: "S",
        layout: { rowSpan: 2 },
        children: [
          {
            id: "nested",
            type: "markdown",
            props: { content: "n" },
            layout: { colSpan: 6, minHeight: 100 },
          },
          { id: "nested-plain", type: "markdown", props: { content: "p" }, layout: { colSpan: 6 } },
        ],
      },
    ],
  },
};

function markup(mode: Mode, tier: Tier): string {
  if (tier !== "print") stub = spyOn(tierModule, "useTier").mockImplementation(() => tier);
  const html = renderToStaticMarkup(
    <DistillRenderer document={doc} mode={mode} target={tier === "print" ? "print" : "screen"} />,
  );
  stub?.mockRestore();
  stub = undefined;
  return html;
}

/** The inline style of the grid cell that holds the block `id`. */
function cellStyle(html: string, id: string): string {
  const m = html.match(new RegExp(`<div style="([^"]*)"><div [^>]*data-distill-block="${id}"`));
  if (!m) throw new Error(`no grid cell for ${id}`);
  return m[1] ?? "";
}

describe("the grid cell on screen", () => {
  test.each(["wide", "medium"] as const)(
    "dashboard %s: grid-row span and the min-height variable",
    (tier) => {
      const style = cellStyle(markup("dashboard", tier), "tall");
      expect(style).toContain("grid-row:span 3");
      expect(style).toContain("--ds-block-min-height:240px");
      expect(style).toContain("min-height:240px");
    },
  );

  test("a cell without values sets the variable to 0px (a nested block must not inherit its parent's)", () => {
    const html = markup("dashboard", "wide");
    const style = cellStyle(html, "plain");
    expect(style).not.toContain("grid-row");
    expect(style).toContain("--ds-block-min-height:0px");
    expect(cellStyle(html, "nested-plain")).toContain("--ds-block-min-height:0px");
    expect(cellStyle(html, "nested")).toContain("--ds-block-min-height:100px");
  });

  test("a section is a block too: its own cell takes the span", () => {
    expect(cellStyle(markup("dashboard", "wide"), "inside")).toContain("grid-row:span 2");
  });

  test.each([
    ["dashboard", "narrow"],
    ["report", "wide"],
    ["report", "medium"],
    ["report", "narrow"],
    ["dashboard", "print"],
    ["report", "print"],
  ] as const)("%s at %s: no grid-row, no pixel min-height, no variable", (mode, tier) => {
    const html = markup(mode, tier);
    expect(html).not.toContain("grid-row");
    expect(html).not.toContain("--ds-block-min-height");
    // The block frame's own content area always writes `min-height:0`; only a pixel height is a leak.
    expect(html).not.toMatch(/min-height:\s*\d+px/);
  });

  test("there is no data-ds-row-span attribute anywhere (rev 3 M2)", () => {
    expect(markup("dashboard", "wide")).not.toContain("data-ds-row-span");
    expect(markup("report", "print")).not.toContain("data-ds-row-span");
  });
});
