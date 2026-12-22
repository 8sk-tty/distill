import { describe, expect, test } from "bun:test";
import { TableSlide } from "../src/blocks/table/slide.tsx";
import type { Column, Row, Target } from "../src/types.ts";
import { print, render, type TableTestProps } from "./table-harness.tsx";

const columns: Column[] = [
  { key: "name", type: "string" },
  ...Array.from({ length: 8 }, (_, i): Column => ({ key: `c${i}`, type: "number" })),
];
const rows: Row[] = [{ name: "alpha", c0: 11, c1: 22 }];
const data = print(rows, { columns });
const sparklines = (count: number) =>
  Array.from({ length: count }, (_, i) => ({ key: `s${i}`, columns: ["c0", "c1"] }));

const draw = (props: TableTestProps, span: number, target: Target = "screen") =>
  render(data, props, { component: TableSlide, span, target });
const cols = (html: string) => html.match(/<colgroup>.*?<\/colgroup>/g) ?? [];
const figureCell = (html: string) => html.match(/<td[^>]*>(?=<svg)/)?.[0] ?? "";

describe("slide table with sparklines", () => {
  test("draws the figures and hides their source columns", () => {
    const html = draw({ sparklines: sparklines(1) }, 12);
    expect(html.match(/<svg[^>]*role="img"/g)).toHaveLength(1);
    expect(html).not.toContain(">c0<");
  });

  // 9 data and 2 sparkline columns: 33px per data column on half a slide, 99px on the full width.
  test("gives fixed widths only when they fit the slide table, in both tables", () => {
    const props = { sparklines: sparklines(2), totalRow: { values: { name: "x" } } };
    const half = draw(props, 6);
    expect(cols(half)).toHaveLength(0);
    expect(figureCell(half)).toContain("ds:px-1");
    const full = draw(props, 12);
    expect(cols(full)).toHaveLength(2);
    expect(cols(full)[0]).toBe(cols(full)[1]!);
    expect(figureCell(full)).toContain("ds:px-3");
  });

  // A stack of 5 in the full width: a span of 2 when measured and on screen, 2.4 on a printed slide.
  test("decides the same widths where the plan is made and where the slide is printed", () => {
    const props = { sparklines: sparklines(1), columns: ["name", "s0"] };
    const screen = draw(props, 2, "screen");
    const printed = draw(props, 2.4, "print");
    expect(cols(printed)).toEqual(cols(screen));
    expect(figureCell(printed)).toBe(figureCell(screen));
  });
});
