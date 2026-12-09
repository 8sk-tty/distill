import { describe, expect, test } from "bun:test";
import { planGrid } from "../src/layout/plan.ts";
import { resolveSpan } from "../src/layout/span.ts";
import { invalidNode, okNode } from "./layout-helpers.ts";

const nodes = [
  okNode("a", { layout: { colSpan: 8 } }),
  okNode("b", { layout: { colSpan: 4 } }),
  okNode("c", { layout: { colSpan: 6 } }),
  okNode("d", { layout: { colSpan: 6 } }),
  okNode("e"),
  invalidNode("root.children[5]", { id: "bad" }),
];
const idOf = (n: { status: string; block?: { id: string }; id?: string; path: string }) =>
  n.status === "ok" ? n.block?.id : (n.id ?? n.path);

describe("planGrid on screen (dashboard)", () => {
  test("wide: 12 columns, spans from layout (default 12; invalid nodes take the full row)", () => {
    const plan = planGrid(nodes, "dashboard", "wide");
    expect(plan.kind).toBe("grid");
    if (plan.kind !== "grid") return;
    expect(plan.cells.map((c) => [idOf(c.node as never), c.width.span])).toEqual([
      ["a", 8],
      ["b", 4],
      ["c", 6],
      ["d", 6],
      ["e", 12],
      ["bad", 12],
    ]);
    for (const c of plan.cells) expect(c.width.kind).toBe("grid");
  });
  test("medium: 1-6 become half (6), 7-12 become full (12)", () => {
    const plan = planGrid(nodes, "dashboard", "medium");
    if (plan.kind !== "grid") throw new Error("expected a grid plan");
    expect(plan.cells.map((c) => c.width.span)).toEqual([12, 6, 6, 6, 12, 12]);
  });
  test("narrow: every cell is the full 12", () => {
    const plan = planGrid(nodes, "dashboard", "narrow");
    if (plan.kind !== "grid") throw new Error("expected a grid plan");
    expect(plan.cells.map((c) => c.width.span)).toEqual([12, 12, 12, 12, 12, 12]);
  });
  test("an empty grid has no cells", () => {
    expect(planGrid([], "dashboard", "wide")).toEqual({ kind: "grid", columns: 12, cells: [] });
  });
});

describe("planGrid: shared width objects and nesting in a half-width cell", () => {
  test("cells and rows reuse the shared frozen widths (same identity every call)", () => {
    const a = planGrid(nodes, "dashboard", "wide");
    const b = planGrid(nodes, "dashboard", "wide");
    if (a.kind !== "grid" || b.kind !== "grid") throw new Error("expected grid plans");
    a.cells.forEach((c, i) => expect(c.width).toBe(b.cells[i]?.width as never));
    expect(a.cells[0]?.width).toBe(resolveSpan({ colSpan: 8 }, "dashboard", "wide") as never);
    const f = planGrid(nodes, "report", "wide");
    const g = planGrid(nodes, "report", "wide");
    if (f.kind !== "flow" || g.kind !== "flow") throw new Error("expected flow plans");
    expect(f.rows.flat().map((c) => c.width)).toEqual(g.rows.flat().map((c) => c.width));
    f.rows.flat().forEach((c, i) => expect(c.width).toBe(g.rows.flat()[i]?.width as never));
  });
  const FULL = { kind: "flow", width: "full" } as const;
  const HALF = { kind: "flow", width: "half" } as const;
  test("a grid that is itself flow half gives every child half, one per row, no pairing", () => {
    for (const [mode, tier] of [
      ["report", "wide"],
      ["report", "medium"],
      ["dashboard", "print"],
      ["report", "print"],
    ] as const) {
      const plan = planGrid(nodes, mode, tier, HALF);
      if (plan.kind !== "flow") throw new Error("expected a flow plan");
      expect(plan.stacked).toBe(true);
      expect(plan.rows.length).toBe(nodes.length);
      for (const row of plan.rows) {
        expect(row.length).toBe(1);
        expect(row[0]?.width).toEqual(HALF);
      }
      expect(plan.rows.map((r) => r[0]?.node)).toEqual(nodes);
    }
  });
  test("a flow-full parent behaves as today (pairing, not stacked)", () => {
    const plan = planGrid(nodes, "report", "wide", FULL);
    if (plan.kind !== "flow") throw new Error("expected a flow plan");
    expect(plan.stacked).toBe(false);
    expect(plan.rows.map((r) => r.length)).toEqual([1, 2, 1, 1, 1]);
  });
  test("a screen 12-column grid is unchanged by the parent width", () => {
    const plain = planGrid(nodes, "dashboard", "wide");
    expect(planGrid(nodes, "dashboard", "wide", { kind: "grid", span: 6 })).toEqual(plain);
    expect(planGrid(nodes, "dashboard", "wide", HALF)).toEqual(plain);
    expect(planGrid(nodes, "dashboard", "medium", { kind: "grid", span: 12 })).toEqual(
      planGrid(nodes, "dashboard", "medium"),
    );
  });
  test("the root grid (a grid width, e.g. in the print tree) is not stacked", () => {
    const plan = planGrid(nodes, "report", "print", { kind: "grid", span: 12 });
    if (plan.kind !== "flow") throw new Error("expected a flow plan");
    expect(plan.stacked).toBe(false);
  });
});

describe("planGrid in the report flow", () => {
  test("report on wide / medium: halves pair front to back, a full block sits alone", () => {
    for (const tier of ["wide", "medium"] as const) {
      const plan = planGrid(nodes, "report", tier);
      expect(plan.kind).toBe("flow");
      if (plan.kind !== "flow") return;
      // a(8)=full | b(4) c(6) = half pair | d(6) = lone half, then e full breaks | e full | bad full
      expect(
        plan.rows.map((r) => r.map((c) => `${idOf(c.node as never)}:${c.width.width}`)),
      ).toEqual([["a:full"], ["b:half", "c:half"], ["d:half"], ["e:full"], ["bad:full"]]);
    }
  });
  test("report on narrow: one block per row, all full", () => {
    const plan = planGrid(nodes, "report", "narrow");
    if (plan.kind !== "flow") throw new Error("expected a flow plan");
    expect(plan.rows.every((r) => r.length === 1 && r[0]?.width.width === "full")).toBe(true);
    expect(plan.rows.length).toBe(nodes.length);
  });
  test("print tier is a flow whatever the prop mode (target=print with mode=dashboard)", () => {
    const plan = planGrid(nodes, "dashboard", "print");
    expect(plan.kind).toBe("flow");
  });
  test("hidden blocks are not planned: the caller filters with visibleNodes first", () => {
    // planGrid trusts its input (R3 filtering happens in the frame); order is preserved.
    const plan = planGrid(
      [okNode("x", { layout: { colSpan: 3 } }), okNode("y", { layout: { colSpan: 3 } })],
      "report",
      "print",
    );
    if (plan.kind !== "flow") throw new Error("expected a flow plan");
    expect(plan.rows.map((r) => r.length)).toEqual([2]);
  });
});
