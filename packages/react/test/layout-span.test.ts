import { describe, expect, test } from "bun:test";
import type { Layout } from "@8sk-tty/distill-schema";
import type { EffectiveMode, SpanWidth } from "../src/internal/contracts.ts";
import { resolveSpan } from "../src/layout/index.ts";
import { planGrid } from "../src/layout/plan.ts";
import type { Tier } from "../src/types.ts";
import { okNode } from "./layout-helpers.ts";

const grid = (span: number): SpanWidth => ({ kind: "grid", span });
const flow = (width: "full" | "half"): SpanWidth => ({ kind: "flow", width });

describe("design ch.9 table (colSpan 1-12 x mode x tier)", () => {
  const spans = Array.from({ length: 12 }, (_, i) => i + 1);
  const expected = (mode: EffectiveMode, tier: Tier, span: number): SpanWidth => {
    if (mode === "dashboard" && tier === "wide") return grid(span);
    if (mode === "dashboard" && tier === "medium") return grid(span <= 6 ? 6 : 12);
    if (mode === "dashboard" && tier === "narrow") return grid(12);
    if (mode === "report" && tier === "narrow") return flow("full");
    return flow(span <= 6 ? "half" : "full"); // report wide / medium, any mode on print
  };
  const tiers: Tier[] = ["wide", "medium", "narrow", "print"];
  const modes: EffectiveMode[] = ["dashboard", "report"];
  for (const mode of modes) {
    for (const tier of tiers) {
      test(`${mode} / ${tier}`, () => {
        for (const span of spans)
          expect([span, resolveSpan({ colSpan: span }, mode, tier)]).toEqual([
            span,
            expected(mode, tier, span),
          ]);
      });
    }
  }
});

describe("identity stability (the renderer compares widths with Object.is)", () => {
  test("the same input gives the very same, frozen object", () => {
    const tiers: Tier[] = ["wide", "medium", "narrow", "print"];
    const modes: EffectiveMode[] = ["dashboard", "report"];
    for (const mode of modes) {
      for (const tier of tiers) {
        for (let span = 1; span <= 12; span++) {
          const a = resolveSpan({ colSpan: span }, mode, tier);
          expect(resolveSpan({ colSpan: span }, mode, tier)).toBe(a);
          expect(Object.isFrozen(a)).toBe(true);
        }
        expect(resolveSpan(undefined, mode, tier)).toBe(resolveSpan({}, mode, tier));
      }
    }
  });
  test("different inputs that mean the same width share the object", () => {
    expect(resolveSpan({ colSpan: 3 }, "report", "wide")).toBe(
      resolveSpan({ colSpan: 6 }, "report", "wide"),
    );
    expect(resolveSpan({ colSpan: 8 }, "dashboard", "medium")).toBe(
      resolveSpan({ colSpan: 12 }, "dashboard", "narrow"),
    );
  });
});

describe("defaults", () => {
  test("no layout / no colSpan means 12 (full)", () => {
    expect(resolveSpan(undefined, "dashboard", "wide")).toEqual(grid(12));
    expect(resolveSpan({}, "dashboard", "wide")).toEqual(grid(12));
    expect(resolveSpan(undefined, "dashboard", "medium")).toEqual(grid(12));
    expect(resolveSpan(undefined, "report", "wide")).toEqual(flow("full"));
    expect(resolveSpan(undefined, "report", "print")).toEqual(flow("full"));
  });
});

describe("precedence (ADR 0002): mode override > base colSpan", () => {
  test("layout.dashboard.colSpan beats the base colSpan in dashboard", () => {
    expect(resolveSpan({ colSpan: 12, dashboard: { colSpan: 4 } }, "dashboard", "wide")).toEqual(
      grid(4),
    );
  });
  test("layout.report.colSpan beats the base colSpan in report", () => {
    expect(resolveSpan({ colSpan: 12, report: { colSpan: 5 } }, "report", "wide")).toEqual(
      flow("half"),
    );
    expect(resolveSpan({ colSpan: 3, report: { colSpan: 9 } }, "report", "medium")).toEqual(
      flow("full"),
    );
  });
  test("the other mode's override is ignored", () => {
    expect(resolveSpan({ colSpan: 6, report: { colSpan: 12 } }, "dashboard", "wide")).toEqual(
      grid(6),
    );
    expect(resolveSpan({ colSpan: 6, dashboard: { colSpan: 12 } }, "report", "wide")).toEqual(
      flow("half"),
    );
  });
  test("a mode override with only `order` falls through to the base colSpan", () => {
    expect(resolveSpan({ colSpan: 5, dashboard: { order: 1 } }, "dashboard", "wide")).toEqual(
      grid(5),
    );
    expect(resolveSpan({ colSpan: 5, report: { order: 1 } }, "report", "wide")).toEqual(
      flow("half"),
    );
  });
  test("layout.narrow / layout.medium apply in planGrid (colSpan and hidden), not in print", () => {
    const layout: Layout = {
      colSpan: 6,
      narrow: { colSpan: 2 },
      medium: { colSpan: 12, hidden: true },
    };
    const widths = (mode: EffectiveMode, tier: Tier) =>
      planGrid([okNode("a", { layout })], mode, tier).cells.map((c) => c.width);
    expect(widths("dashboard", "narrow")).toEqual([grid(2)]);
    expect(widths("dashboard", "medium")).toEqual([]);
    expect(widths("dashboard", "wide")).toEqual([grid(6)]);
    expect(widths("report", "medium")).toEqual([]);
    expect(widths("dashboard", "print")).toEqual([flow("half")]);
  });
  test("layout.slides is ignored", () => {
    expect(
      resolveSpan({ colSpan: 6, slides: { colSpan: 12, template: "hero" } }, "report", "wide"),
    ).toEqual(flow("half"));
  });
  test("a mode override still goes through the tier table", () => {
    expect(resolveSpan({ colSpan: 12, dashboard: { colSpan: 3 } }, "dashboard", "medium")).toEqual(
      grid(6),
    );
    expect(resolveSpan({ colSpan: 12, dashboard: { colSpan: 3 } }, "dashboard", "narrow")).toEqual(
      grid(12),
    );
  });
  test("print tier ALWAYS uses layout.report (design ch.9 lists print under the report row), whatever the mode prop", () => {
    for (const mode of ["dashboard", "report"] as const) {
      expect(resolveSpan({ colSpan: 12, report: { colSpan: 3 } }, mode, "print")).toEqual(
        flow("half"),
      );
      expect(resolveSpan({ colSpan: 3, report: { colSpan: 12 } }, mode, "print")).toEqual(
        flow("full"),
      );
      // layout.dashboard is ignored in print, even with mode="dashboard"
      expect(resolveSpan({ colSpan: 12, dashboard: { colSpan: 3 } }, mode, "print")).toEqual(
        flow("full"),
      );
      expect(resolveSpan({ colSpan: 3, dashboard: { colSpan: 12 } }, mode, "print")).toEqual(
        flow("half"),
      );
    }
  });
  test("a report override with only `order` still falls through to the base colSpan in print", () => {
    expect(resolveSpan({ colSpan: 5, report: { order: 1 } }, "dashboard", "print")).toEqual(
      flow("half"),
    );
  });
});
