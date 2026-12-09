import { describe, expect, test } from "bun:test";
import { pairForReport } from "../src/layout/pair.ts";
import { type GridPlan, planGrid } from "../src/layout/plan.ts";
import { invalidNode, okNode } from "./layout-helpers.ts";

const nodes = [
  okNode("a", { layout: { colSpan: 8 } }),
  okNode("b", { layout: { colSpan: 4 } }),
  okNode("c", { layout: { colSpan: 6 } }),
  okNode("d", { layout: { colSpan: 6 } }),
  okNode("e"),
  invalidNode("root.children[5]", { id: "bad" }),
];
const cellsOf = (plan: GridPlan) => plan.cells as { node: { path: string }; span: number }[];

describe("planGrid: ONE flat cell list for every layout (the DOM tree must not change shape)", () => {
  test("cells carry the column span inside the container's columns (12 / 2 / 1)", () => {
    const grid = planGrid(nodes, "dashboard", "wide");
    expect([grid.columns, cellsOf(grid).map((c) => c.span)]).toEqual([12, [8, 4, 6, 6, 12, 12]]);
    const flow = planGrid(nodes, "report", "wide");
    expect([flow.columns, cellsOf(flow).map((c) => c.span)]).toEqual([2, [2, 1, 1, 1, 2, 2]]);
    const stacked = planGrid(nodes, "report", "wide", { kind: "flow", width: "half" });
    expect([stacked.columns, cellsOf(stacked).map((c) => c.span)]).toEqual([1, [1, 1, 1, 1, 1, 1]]);
  });

  test("the cell key list (node paths) is the same on screen and in print for the same nodes", () => {
    const keys = (mode: "dashboard" | "report", tier: "wide" | "medium" | "narrow" | "print") =>
      cellsOf(planGrid(nodes, mode, tier)).map((c) => c.node.path);
    const screen = keys("dashboard", "wide");
    expect(screen).toEqual(nodes.map((n) => n.path));
    const others = [
      ["dashboard", "medium"],
      ["dashboard", "narrow"],
      ["report", "wide"],
      ["report", "narrow"],
      ["dashboard", "print"],
      ["report", "print"],
    ] as const;
    for (const [mode, tier] of others)
      expect([mode, tier, keys(mode, tier)]).toEqual([mode, tier, screen]);
  });

  test("auto placement of the 2-column flow equals pairForReport (full breaks a pair, odd half stays left)", () => {
    let seed = 99;
    const rand = () => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff;
    for (let n = 0; n < 300; n++) {
      const list = Array.from({ length: Math.floor(rand() * 12) }, (_, i) =>
        okNode(`n${i}`, { layout: { colSpan: rand() < 0.55 ? 6 : 12 } }),
      );
      const plan = planGrid(list, "report", "print");
      if (plan.kind !== "flow") throw new Error("expected flow");
      // CSS grid auto placement (row-major, sparse): a span-2 cell that does not fit moves to the next row.
      const rows: string[][] = [];
      let used = 0;
      for (const c of cellsOf(plan)) {
        if (used === 0 || used + c.span > 2) {
          rows.push([]);
          used = 0;
        }
        rows[rows.length - 1]?.push(c.node.path);
        used += c.span;
        if (used >= 2) used = 0;
      }
      const expected = pairForReport(
        plan.rows.flat().map((r) => ({ item: r.node.path, width: r.width.width })),
      ).map((r) => [...r]);
      expect(rows).toEqual(expected);
      expect(plan.rows.map((r) => r.map((c) => c.node.path))).toEqual(expected);
    }
  });
});

describe("planGrid drops a switch that renders nothing, before pairing", () => {
  const half = { colSpan: 6 };
  const tabsSwitch = (
    id: string,
    props: Record<string, unknown>,
    children = [okNode(`${id}-a`), okNode(`${id}-b`)],
  ) => okNode(id, { type: "switch", layout: half, props: { control: "tabs", ...props } }, children);
  const pathsOf = (plan: GridPlan) => cellsOf(plan).map((c) => c.node.path);

  test("printAs hide: dropped in the report flow, so the neighbours pair (no empty half slot)", () => {
    const list = [
      okNode("a", { layout: half }),
      tabsSwitch("sw", { printAs: "hide" }),
      okNode("c", { layout: half }),
    ];
    const report = planGrid(list, "report", "wide");
    if (report.kind !== "flow") throw new Error("expected flow");
    expect(report.rows.map((r) => r.map((c) => c.node.path))).toEqual([
      ["root.children[a]", "root.children[c]"],
    ]);
    expect(planGrid(list, "dashboard", "print").cells.length).toBe(2);
  });
  test("printAs hide still shows its control on the dashboard screen", () => {
    const list = [
      okNode("a", { layout: half }),
      tabsSwitch("sw", { printAs: "hide" }),
      okNode("c", { layout: half }),
    ];
    expect(planGrid(list, "dashboard", "wide").cells.length).toBe(3);
  });
  test("no children / no visible candidates: dropped everywhere", () => {
    const empty = tabsSwitch("e", {}, []);
    const hiddenKids = tabsSwitch("h", {}, [okNode("h1", { visibility: ["dashboard"] })]);
    for (const [mode, tier] of [
      ["dashboard", "wide"],
      ["report", "wide"],
      ["report", "print"],
    ] as const) {
      expect(pathsOf(planGrid([empty], mode, tier))).toEqual([]);
    }
    expect(pathsOf(planGrid([hiddenKids], "report", "wide"))).toEqual([]);
    expect(pathsOf(planGrid([hiddenKids], "dashboard", "wide")).length).toBe(1);
  });
  test("a switch that shows something stays (default printAs all / current, explicit current)", () => {
    expect(planGrid([tabsSwitch("t", {})], "report", "wide").cells.length).toBe(1);
    expect(planGrid([tabsSwitch("s", { control: "select" })], "report", "wide").cells.length).toBe(
      1,
    );
    expect(
      planGrid([tabsSwitch("c", { printAs: "current" })], "report", "print").cells.length,
    ).toBe(1);
  });
  test("the default printAs counts only the VISIBLE candidates (6+ tabs -> current, still shown)", () => {
    const kids = Array.from({ length: 6 }, (_, i) => okNode(`k${i}`));
    expect(planGrid([tabsSwitch("many", {}, kids)], "report", "wide").cells.length).toBe(1);
  });
});
