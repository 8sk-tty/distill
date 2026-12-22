// Sparklines in table cells (m4.md §3.10): the per-row scale, and what the table draws for them.
import { describe, expect, test } from "bun:test";
import {
  barPath,
  linePath,
  SPARKLINE_HEIGHT,
  SPARKLINE_WIDTH,
  sparklineValues,
} from "../src/blocks/table/sparkline/scale.ts";
import { renderToString } from "react-dom/server";
import { SparklineColgroup } from "../src/blocks/table/parts.tsx";
import { printWidthPx } from "../src/blocks/table/logic.ts";
import { sparklineColumn } from "../src/blocks/table/sparkline/column.ts";
import type { Column, Row } from "../src/types.ts";
import { inline, print, render, type TableTestProps } from "./table-harness.tsx";

/** Every point of a path, in order (`M`, `L` and the start of each bar). */
const points = (d: string) =>
  [...d.matchAll(/[ML]([\d.]+) ([\d.]+)/g)].map((m) => ({ x: Number(m[1]), y: Number(m[2]) }));
const bars = (d: string) =>
  [...d.matchAll(/M([\d.]+) ([\d.]+)h([\d.]+)v([\d.]+)h-[\d.]+z/g)].map((m) => ({
    y: Number(m[2]),
    height: Number(m[4]),
  }));
const MID = SPARKLINE_HEIGHT / 2;

describe("sparklineValues", () => {
  test("only finite numbers count; anything else is missing", () => {
    const cols = ["a", "b", "c", "d", "e"].map((key): Column => ({ key, type: "number" }));
    const row = { a: 1, b: null, c: "3", d: Number.NaN } as unknown as Row;
    expect(sparklineValues(row, cols)).toEqual([1, null, null, null, null]);
  });
});

describe("linePath", () => {
  test("scales each row between its own minimum and maximum", () => {
    const { d, dot } = linePath([10, 30, 20]);
    const [first, second, third] = points(d);
    expect(first?.y).toBeGreaterThan(third?.y as number);
    expect(third?.y).toBeGreaterThan(second?.y as number);
    expect(second?.y).toBeGreaterThan(0);
    expect(first?.y).toBeLessThan(SPARKLINE_HEIGHT);
    expect(third?.x).toBeLessThan(SPARKLINE_WIDTH);
    expect(dot).toEqual(third as { x: number; y: number });
    expect(linePath([1000, 3000, 2000]).d).toBe(d);
  });
  test("all equal: a flat line at mid height", () => {
    expect(points(linePath([7, 7, 7]).d).map((p) => p.y)).toEqual([MID, MID, MID]);
  });
  test("a missing value cuts the line", () => {
    const { d } = linePath([1, 2, null, 3, 4]);
    expect(d.match(/M/g)).toHaveLength(2);
    expect(points(d)).toHaveLength(4);
  });
  test("a lone value stays visible, and the dot is on the last drawn point", () => {
    const { d, dot } = linePath([1, 2, null, 3, null]);
    const lone = points(d).slice(2);
    expect(lone).toHaveLength(2);
    expect(lone[0]).toEqual(lone[1] as { x: number; y: number });
    expect(dot).toEqual(lone[0] as { x: number; y: number });
  });
  test("no value at all draws nothing", () => {
    expect(linePath([null, null])).toEqual({ d: "", dot: null });
  });
});

describe("barPath", () => {
  test("the range includes 0, so heights are proportional", () => {
    const [a, b] = bars(barPath([5, 10]));
    expect((b?.height as number) / (a?.height as number)).toBeCloseTo(2, 1);
  });
  test("negative values hang below the zero line", () => {
    const [up, down] = bars(barPath([10, -10]));
    expect(up?.height).toBeCloseTo(down?.height as number, 1);
    expect(down?.y).toBeCloseTo((up?.y as number) + (up?.height as number), 1);
  });
  test("a missing value skips its bar; 0 keeps a sliver", () => {
    const drawn = bars(barPath([4, null, 0]));
    expect(drawn).toHaveLength(2);
    expect(drawn[1]?.height).toBeGreaterThanOrEqual(1);
  });
  test("all equal: equal heights; all zero: a flat row at mid height", () => {
    expect(new Set(bars(barPath([5, 5, 5])).map((r) => r.height)).size).toBe(1);
    for (const r of bars(barPath([0, 0]))) expect(r.y + r.height / 2).toBeCloseTo(MID, 1);
  });
  test("60 bars stay inside the figure; no value draws nothing", () => {
    const d = barPath(Array.from({ length: 60 }, (_, i) => i));
    expect(bars(d)).toHaveLength(60);
    for (const m of d.matchAll(/M([\d.]+) [\d.]+h([\d.]+)/g)) {
      expect(Number(m[1]) + Number(m[2])).toBeLessThanOrEqual(SPARKLINE_WIDTH);
    }
    expect(barPath([null, null])).toBe("");
  });
});

const columns: Column[] = [
  { key: "name", label: "Name", type: "string" },
  { key: "m1", label: "Jan", type: "number", format: { style: "currency" } },
  { key: "m2", label: "Feb", type: "number" },
  { key: "m3", label: "Mar", type: "number" },
];
const rows: Row[] = [{ name: "alpha", m1: 11, m2: 22, m3: null }];
const data = inline(rows, columns);
const printData = print(rows, { columns });
const sparklines: TableTestProps["sparklines"] = [
  { key: "trend", label: "Trend", columns: ["m1", "m2", "m3"] },
  { key: "recent", columns: ["m2", "m3"], kind: "bar" },
];
const figures = (html: string) => html.match(/<svg[^>]*role="img"[^>]*>.*?<\/svg>/g) ?? [];

describe("table with sparklines", () => {
  test("each figure is an image named by its label and formatted values", () => {
    const [trend, recent] = figures(render(data, { sparklines }));
    expect(trend).toContain('aria-label="Trend: $11.00, 22, —"');
    expect(recent).toContain('aria-label="recent: 22, —"');
    expect(trend).toContain(`width="${SPARKLINE_WIDTH}"`);
    expect(trend).toContain(`height="${SPARKLINE_HEIGHT}"`);
    expect(trend).not.toContain("<text");
    expect(recent?.match(/<path/g)).toHaveLength(1);
  });
  test("source columns are hidden, and a sparkline header has no sort button", () => {
    const html = render(data, { sparklines });
    expect(html).not.toContain("Jan");
    const headers = html.match(/<th[^>]*>.*?<\/th>/g) ?? [];
    expect(headers).toHaveLength(3);
    expect(headers[0]).toContain("<button");
    expect(headers[1]).not.toContain("<button");
    expect(headers[1]).not.toContain("aria-sort");
    expect(headers[1]).toContain("Trend");
  });
  test("a frozen sparkline column counts like any other", () => {
    const html = render(data, {
      sparklines,
      columns: ["name", "trend", "m1"],
      frozenColumns: 2,
    });
    const headers = html.match(/<th[^>]*>/g) ?? [];
    expect(headers[1]).toContain("data-distill-frozen");
  });
  test("the total row leaves the sparkline cell blank", () => {
    const html = render(data, {
      sparklines,
      totalRow: { values: { trend: 999, m1: 11 } },
    });
    expect(html).not.toContain("999");
    expect(figures(html)).toHaveLength(2);
  });
  test("print draws the same figure, and fixes its column width in both tables", () => {
    const props = { sparklines, totalRow: { values: { name: "x" } } };
    const printed = render(printData, props, { target: "print" });
    expect(figures(printed)).toEqual(figures(render(data, props)));
    expect(printed.match(/<colgroup>/g)).toHaveLength(2);
  });
  test("print keeps equal widths when fixed sparklines would squeeze the data columns", () => {
    const many: Column[] = Array.from({ length: 9 }, (_, i) => ({ key: `c${i}`, type: "number" }));
    const keys = ["s0", "s1", "s2"];
    const wide = (count: number) =>
      render(
        print(rows, { columns: [...columns, ...many] }),
        {
          columns: [...many.map((c) => c.key), ...keys.slice(0, count)],
          sparklines: keys.map((key) => ({ key, columns: ["m1", "m2"] })),
        },
        { target: "print" },
      );
    expect(wide(2)).toContain("<colgroup>");
    expect(wide(3)).not.toContain("<colgroup>");
  });
  test("print without sparklines still has no colgroup", () => {
    expect(render(printData, {}, { target: "print" })).not.toContain("<colgroup>");
  });
  test("cards show `label: figure` and offer no sort by a sparkline", () => {
    const html = render(data, { sparklines, mobile: "cards" }, { tier: "narrow" });
    expect(figures(html)).toHaveLength(2);
    expect(html).toMatch(/<dt[^>]*>Trend/);
    const options = html.match(/<option[^>]*>.*?<\/option>/g)?.join("") ?? "";
    expect(options).toContain("Name");
    expect(options).not.toContain("Trend");
  });
  test("a sparkline as the first column has no title line but stays on the card", () => {
    const html = render(
      data,
      { sparklines, columns: ["trend", "name"], mobile: "cards" },
      { tier: "narrow" },
    );
    expect(figures(html)).toHaveLength(1);
    expect(html.match(/<dt/g)).toHaveLength(2);
  });
  test("a figure shrinks with its cell instead of being clipped", () => {
    const html = render(data, { sparklines });
    for (const figure of figures(html)) expect(figure).toContain("ds:max-w-full");
  });
  test("narrow side padding only where no fixed width can be given", () => {
    const cell = (html: string) => html.match(/<td[^>]*>(?=<svg)/)?.[0];
    expect(cell(render(printData, { sparklines }, { target: "print" }))).toContain("ds:px-3");
    const many = Array.from({ length: 6 }, (_, i) => ({ key: `s${i}`, columns: ["m1", "m2"] }));
    const crowded = cell(render(printData, { sparklines: many }, { target: "print" }));
    expect(crowded).toContain("ds:px-1");
    expect(crowded).not.toContain("ds:px-3");
  });
  test("the CSV button is left out when no data column is displayed", () => {
    const options = { csvExport: true };
    expect(render(data, { sparklines, columns: ["trend", "recent"] }, options)).not.toContain(
      "Export CSV",
    );
    expect(render(data, { sparklines, columns: ["name", "trend"] }, options)).toContain(
      "Export CSV",
    );
  });
});

describe("SparklineColgroup", () => {
  const table = (dataCount: number, sparkCount: number): Column[] => [
    ...Array.from({ length: dataCount }, (_, i): Column => ({ key: `c${i}`, type: "number" })),
    ...Array.from({ length: sparkCount }, (_, i) =>
      sparklineColumn({ key: `s${i}`, columns: ["c0", "c1"] }, []),
    ),
  ];
  const draw = (all: Column[], availableWidth?: number) =>
    renderToString(<SparklineColgroup columns={all} availableWidth={availableWidth} />);

  test("fixed widths only when they fit the width the table gets", () => {
    expect(draw(table(5, 2))).toContain("<colgroup>");
    expect(draw(table(5, 2), 343)).toBe("");
    expect(draw(table(4, 1), 343)).toContain("<colgroup>");
  });
});

test("printWidthPx: the A4 portrait width of a full or half block, in a grid or the report flow", () => {
  expect(printWidthPx({ kind: "flow", width: "full" })).toBe(702);
  expect(printWidthPx({ kind: "flow", width: "half" })).toBe(343);
  expect(printWidthPx({ kind: "grid", span: 12 })).toBe(702);
  expect(printWidthPx({ kind: "grid", span: 6 })).toBe(343);
});
