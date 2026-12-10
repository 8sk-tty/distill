/** `resolveLayout` and tier-aware `visibleNodes` (ADR 0002 B: narrow / medium > mode > base). */
import { describe, expect, test } from "bun:test";
import type { Layout } from "@8sk-tty/distill-schema";
import { resolveLayout } from "../src/internal/resolve-layout.ts";
import { resolveSpan, visibleNodes } from "../src/layout/index.ts";
import { invalidNode, okNode } from "./layout-helpers.ts";

const full: Layout = {
  colSpan: 4,
  dashboard: { colSpan: 3, order: 1 },
  report: { colSpan: 8, order: 2 },
  narrow: { colSpan: 6, order: 3, hidden: true },
  medium: { colSpan: 9, order: 4, hidden: true },
};

describe("resolveLayout", () => {
  test("narrow / medium overrides win over the mode override", () => {
    for (const mode of ["dashboard", "report"] as const) {
      expect(resolveLayout(full, mode, "narrow")).toEqual({ span: 6, order: 3, hidden: true });
      expect(resolveLayout(full, mode, "medium")).toEqual({ span: 9, order: 4, hidden: true });
    }
  });
  test("wide uses the mode override and is never hidden", () => {
    expect(resolveLayout(full, "dashboard", "wide")).toEqual({
      span: 3,
      order: 1,
      hidden: false,
    });
    expect(resolveLayout(full, "report", "wide")).toEqual({ span: 8, order: 2, hidden: false });
  });
  test("print uses layout.report whatever the mode, and is never hidden", () => {
    for (const mode of ["dashboard", "report"] as const) {
      expect(resolveLayout(full, mode, "print")).toEqual({ span: 8, order: 2, hidden: false });
    }
  });
  test("a tier override without a field falls back to the mode override for that field", () => {
    const layout: Layout = { dashboard: { order: 5, colSpan: 3 }, narrow: { hidden: false } };
    expect(resolveLayout(layout, "dashboard", "narrow")).toEqual({
      span: 12,
      order: 5,
      hidden: false,
    });
  });
  test("no layout: full width, no order", () => {
    expect(resolveLayout(undefined, "dashboard", "wide")).toEqual({
      span: 12,
      order: undefined,
      hidden: false,
    });
  });
  test("without tier overrides the dashboard span matches resolveSpan", () => {
    for (let colSpan = 1; colSpan <= 12; colSpan++) {
      for (const tier of ["narrow", "medium", "wide"] as const) {
        const width = resolveSpan({ colSpan }, "dashboard", tier);
        expect({ kind: "grid", span: resolveLayout({ colSpan }, "dashboard", tier).span }).toEqual(
          width,
        );
      }
    }
  });
  test("report: narrow is one column, medium and wide keep the declared span", () => {
    expect(resolveLayout({ colSpan: 4 }, "report", "narrow").span).toBe(12);
    expect(resolveLayout({ colSpan: 4 }, "report", "medium").span).toBe(4);
    expect(resolveLayout({ colSpan: 4 }, "report", "wide").span).toBe(4);
  });
});

describe("visibleNodes with a tier", () => {
  const all = okNode("all");
  const noNarrow = okNode("noNarrow", { layout: { narrow: { hidden: true } } });
  const noMedium = okNode("noMedium", { layout: { medium: { hidden: true } } });
  const rep = okNode("rep", { visibility: ["report"], layout: { narrow: { hidden: true } } });
  const bad = invalidNode("root.children[4]");
  const nodes = [all, noNarrow, noMedium, rep, bad];

  test("drops what the tier hides, after the mode filter", () => {
    expect(visibleNodes(nodes, "dashboard", "narrow")).toEqual([all, noMedium, bad]);
    expect(visibleNodes(nodes, "dashboard", "medium")).toEqual([all, noNarrow, bad]);
  });
  test("wide and print hide nothing; without a tier it is the mode filter only", () => {
    const expected = [all, noNarrow, noMedium, bad];
    expect(visibleNodes(nodes, "dashboard", "wide")).toEqual(expected);
    expect(visibleNodes(nodes, "dashboard", "print")).toEqual(expected);
    expect(visibleNodes(nodes, "dashboard")).toEqual(expected);
  });
});
