// mode="slides" fixes: settle inputs with a slide scope (chart only), print chart sizes on the
// 12-column grid (m4.md 3.1), and insight refs that must not write the open sections.
import { describe, expect, test } from "bun:test";
import { parseDocument } from "@8sk-tty/distill-schema";
import { printChartSize, slidesPrintChartSize } from "../src/blocks/chart/logic.ts";
import { revealBlock } from "../src/blocks/insight/reveal.ts";
import { CONTENT_WIDTH_PX, HALF_WIDTH_PX, PAIR_GAP_PX } from "../src/internal/geometry.ts";
import { nestedWidth } from "../src/layout/span.ts";
import { settleInputs } from "../src/renderer/request.ts";
import type { EffectiveMode } from "../src/internal/contracts.ts";

const inputs = (type: string, slide?: { last: boolean; height?: number; width?: number }) =>
  settleInputs({
    block: { id: "b", type } as never,
    datasetKey: undefined,
    sort: [],
    filters: undefined,
    data: undefined,
    width: { kind: "grid", span: 12 },
    mode: "slides",
    target: "screen",
    tier: "wide",
    slide,
  }).slice(1);

describe("settle inputs and the slide scope", () => {
  test("a chart's inputs change with the slide height and width", () => {
    const base = inputs("chart", { last: true, height: 320 });
    expect(inputs("chart", { last: true, height: 536 })).not.toEqual(base);
    expect(inputs("chart", { last: true, height: 320, width: 400 })).not.toEqual(base);
    expect(inputs("chart")).toHaveLength(base.length);
  });

  test("a block that never reports again keeps the same inputs", () => {
    expect(inputs("markdown", { last: true, height: 536, width: 400 })).toEqual(inputs("markdown"));
  });
});

describe("print chart size on slides", () => {
  const grid = (span: number) => ({ kind: "grid", span }) as const;

  test("charts that share a row fit side by side, with any stack gap up to 24", () => {
    for (const count of [2, 3, 4]) {
      const { width } = slidesPrintChartSize(grid(12 / count), undefined);
      for (const gap of [PAIR_GAP_PX, 24])
        expect(width * count + gap * (count - 1)).toBeLessThanOrEqual(CONTENT_WIDTH_PX);
    }
  });

  test("a full row is the full width, a narrow one the half height", () => {
    expect(slidesPrintChartSize(grid(12), undefined)).toEqual({
      width: CONTENT_WIDTH_PX,
      height: 300,
    });
    const narrow = slidesPrintChartSize(grid(3), undefined);
    expect(narrow.width).toBeLessThan(HALF_WIDTH_PX);
    expect(narrow.height).toBe(240);
  });

  test("a fractional span keeps its width, and is never less than a pixel", () => {
    const column = (CONTENT_WIDTH_PX - 24 * 6) / 7;
    expect(slidesPrintChartSize(grid(12 / 7), undefined).width).toBe(Math.floor(column));
    expect(slidesPrintChartSize(grid(0.25), undefined).width).toBe(1);
  });

  test("the slide's own size wins", () => {
    expect(slidesPrintChartSize(grid(3), { width: 500 })).toEqual({ width: 500, height: 300 });
    expect(slidesPrintChartSize(grid(12), { width: 200, height: 180 })).toEqual({
      width: 200,
      height: 180,
    });
  });

  test("the report sizes are unchanged", () => {
    expect(printChartSize({ kind: "flow", width: "half" }).width).toBe(HALF_WIDTH_PX);
  });

  test("a grid inside a cell takes its share of the cell, only on printed slides", () => {
    expect(nestedWidth(grid(6), grid(12), "slides", "print")).toEqual(grid(6));
    expect(nestedWidth(grid(6), grid(6), "slides", "print")).toEqual(grid(3));
    expect(nestedWidth(grid(3), grid(2), "slides", "print")).toEqual(grid(0.5));
    expect(nestedWidth(grid(3), grid(6), "slides", "print")).toEqual(grid(1.5));
    expect(nestedWidth(grid(6), grid(12), "slides", "screen")).toEqual(grid(12));
    expect(nestedWidth(grid(6), grid(12), "dashboard", "print")).toEqual(grid(12));
  });
});

describe("insight refs", () => {
  const section = (id: string, children: unknown[] = []) => ({
    id,
    type: "section",
    title: id,
    props: { collapsible: true },
    children,
  });
  const document = parseDocument({
    version: "1",
    meta: { title: "t" },
    root: { id: "root", type: "grid", children: [section("a"), section("b", [section("c")])] },
  });
  const opened = (mode: EffectiveMode) => {
    const ids: string[] = [];
    revealBlock("c", {
      document,
      mode,
      setOpenSection: (id) => ids.push(id),
      domId: undefined,
      root: { getElementById: () => null },
    });
    return ids;
  };

  test("open the sections around the target, except on slides where all are open", () => {
    expect(opened("dashboard")).toEqual(["b"]);
    expect(opened("slides")).toEqual([]);
  });
});
