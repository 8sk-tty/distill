/** `order` and the narrow / medium overrides in `planGrid` (ADR 0002 B: narrow / medium > mode > base). */
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { safeParseDocument, type BlockNode } from "@8sk-tty/distill-schema";
import type { EffectiveMode } from "../src/internal/contracts.ts";
import { visibleNodes } from "../src/layout/index.ts";
import { type GridPlan, planGrid } from "../src/layout/plan.ts";
import { resolveSpan } from "../src/layout/span.ts";
import { sameInputs } from "../src/ready/controller.ts";
import { settleInputs } from "../src/renderer/request.ts";
import type { Tier } from "../src/types.ts";
import { VERSION } from "../src/version.ts";
import { invalidNode, okNode } from "./layout-helpers.ts";

const idOf = (node: BlockNode) => (node.status === "ok" ? node.block.id : node.id);
const idsOf = (plan: GridPlan) => plan.cells.map((cell) => idOf(cell.node));
const ordered = (id: string, order: number, extra: Record<string, unknown> = {}) =>
  okNode(id, { layout: { dashboard: { order }, ...extra } });

describe("order: unordered blocks keep their slot, ordered blocks sort among the ordered slots", () => {
  test("only the slots of ordered blocks are re-arranged", () => {
    const nodes = [
      okNode("a"),
      ordered("b", 3),
      okNode("c"),
      ordered("d", 1),
      invalidNode("root.children[4]", { id: "bad" }),
      ordered("f", 2),
    ];
    expect(idsOf(planGrid(nodes, "dashboard", "wide"))).toEqual(["a", "d", "c", "f", "bad", "b"]);
  });

  test("ties keep document order", () => {
    const nodes = [ordered("x", 1), ordered("y", 0), ordered("z", 1), ordered("w", 0)];
    expect(idsOf(planGrid(nodes, "dashboard", "wide"))).toEqual(["y", "w", "x", "z"]);
  });

  test("tier override > mode override; print uses layout.report", () => {
    const nodes = [
      okNode("p", {
        layout: {
          dashboard: { order: 2 },
          report: { order: 1 },
          narrow: { order: 1 },
          medium: { order: 2 },
        },
      }),
      okNode("q", {
        layout: {
          dashboard: { order: 1 },
          report: { order: 2 },
          narrow: { order: 2 },
          medium: { order: 1 },
        },
      }),
    ];
    const cases: [EffectiveMode, Tier, string[]][] = [
      ["dashboard", "wide", ["q", "p"]],
      ["dashboard", "medium", ["q", "p"]],
      ["dashboard", "narrow", ["p", "q"]],
      ["report", "wide", ["p", "q"]],
      ["report", "medium", ["q", "p"]],
      ["report", "narrow", ["p", "q"]],
      ["dashboard", "print", ["p", "q"]],
      ["report", "print", ["p", "q"]],
    ];
    for (const [mode, tier, expected] of cases)
      expect([mode, tier, idsOf(planGrid(nodes, mode, tier))]).toEqual([mode, tier, expected]);
  });

  test("print ignores narrow / medium order", () => {
    const nodes = [
      okNode("a", { layout: { narrow: { order: 2 }, medium: { order: 2 } } }),
      okNode("b", { layout: { narrow: { order: 1 }, medium: { order: 1 } } }),
    ];
    expect(idsOf(planGrid(nodes, "dashboard", "narrow"))).toEqual(["b", "a"]);
    expect(idsOf(planGrid(nodes, "dashboard", "medium"))).toEqual(["b", "a"]);
    expect(idsOf(planGrid(nodes, "dashboard", "print"))).toEqual(["a", "b"]);
  });

  test("a block hidden at the tier is dropped before ordering, so it holds no slot", () => {
    const nodes = [
      okNode("h", { layout: { narrow: { order: 5, hidden: true } } }),
      okNode("b"),
      okNode("c", { layout: { narrow: { order: 2 } } }),
      okNode("d", { layout: { narrow: { order: 1 } } }),
    ];
    expect(idsOf(planGrid(nodes, "dashboard", "narrow"))).toEqual(["b", "d", "c"]);
  });

  test("the report flow pairs halves after ordering", () => {
    const nodes = [
      okNode("full", { layout: { colSpan: 12, report: { order: 2 } } }),
      okNode("half-1", { layout: { colSpan: 6 } }),
      okNode("half-2", { layout: { colSpan: 6, report: { order: 1 } } }),
    ];
    const plan = planGrid(nodes, "report", "print");
    if (plan.kind !== "flow") throw new Error("expected a flow plan");
    expect(plan.rows.map((row) => row.map((cell) => idOf(cell.node)))).toEqual([
      ["half-2", "half-1"],
      ["full"],
    ]);
  });
});

describe("narrow / medium colSpan", () => {
  const node = okNode("a", {
    layout: { colSpan: 8, medium: { colSpan: 4 }, narrow: { colSpan: 6 } },
  });
  const widthAt = (mode: EffectiveMode, tier: Tier) => planGrid([node], mode, tier).cells[0]?.width;

  test("apply on the dashboard at their tier only", () => {
    expect(widthAt("dashboard", "wide")).toEqual({ kind: "grid", span: 8 });
    expect(widthAt("dashboard", "medium")).toEqual({ kind: "grid", span: 4 });
    expect(widthAt("dashboard", "narrow")).toEqual({ kind: "grid", span: 6 });
  });

  test("snap to half / full in a report on screen", () => {
    expect(widthAt("report", "wide")).toEqual({ kind: "flow", width: "full" });
    expect(widthAt("report", "medium")).toEqual({ kind: "flow", width: "half" });
    expect(widthAt("report", "narrow")).toEqual({ kind: "flow", width: "half" });
  });

  test("print ignores them", () => {
    expect(widthAt("dashboard", "print")).toEqual({ kind: "flow", width: "full" });
    expect(widthAt("report", "print")).toEqual({ kind: "flow", width: "full" });
  });

  test("an overridden width is still the shared object, and readiness inputs stay equal", () => {
    const width = widthAt("dashboard", "medium");
    expect(width).toBe(resolveSpan({ colSpan: 4 }, "dashboard", "wide"));
    expect(widthAt("dashboard", "medium")).toBe(width as never);
    if (node.status !== "ok" || !width) throw new Error("unreachable");
    const inputs = () =>
      settleInputs({
        block: node.block,
        datasetKey: undefined,
        sort: [],
        filters: undefined,
        data: undefined,
        width: widthAt("dashboard", "medium") ?? width,
        mode: "dashboard",
        target: "screen",
        tier: "medium",
      });
    expect(sameInputs(inputs(), inputs())).toBe(true);
  });
});

describe("samples/clean/narrow-overrides.json", () => {
  const file = join(import.meta.dirname, "../../../samples/clean/narrow-overrides.json");
  const parsed = safeParseDocument(JSON.parse(readFileSync(file, "utf8")), {
    rendererVersion: VERSION,
  });
  if (!parsed.success || parsed.document.root.status !== "ok") throw new Error("did not parse");
  const children = parsed.document.root.children;
  const idsAt = (tier: Tier) =>
    idsOf(planGrid(visibleNodes(children, "dashboard", tier), "dashboard", tier));
  const documentOrder = [
    "headline",
    "shown-second",
    "shown-first",
    "wide-only",
    "monthly-table",
    "side-by-side",
    "extras",
    "closing",
  ];

  test("narrow: the charts swap; the hidden note and the emptied section take no cell", () => {
    expect(idsAt("narrow")).toEqual([
      "headline",
      "shown-first",
      "shown-second",
      "monthly-table",
      "side-by-side",
      "closing",
    ]);
  });

  test("wide, medium and print keep the document order with every block", () => {
    for (const tier of ["wide", "medium", "print"] as const)
      expect([tier, idsAt(tier)]).toEqual([tier, documentOrder]);
  });
});
