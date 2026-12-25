// Column widths on paper and slides (m8.md 3.10): equal widths until a number or a date would be cut.
import { describe, expect, test } from "bun:test";
import { fitColumns, textWidthPx, valueWidthsPx } from "../src/blocks/table/fit-columns.ts";
import type { Column, Formatters } from "../src/types.ts";

const PAGE = 718;
const AMOUNT = "$1,234,567.89";
const DATE = "Jan 12, 2026";

const text = (key: string): Column => ({ key, type: "string" });
const date: Column = { key: "d", type: "date" };
const amounts = (n: number): Column[] =>
  Array.from({ length: n }, (_, i) => ({ key: `n${i}`, type: "number" }));
/** One short text, one date, the rest amounts. */
const table = (count: number) => [text("t"), date, ...amounts(count - 2)];
const widthsOf = (columns: readonly Column[], amount = AMOUNT) =>
  columns.map((c) =>
    c.type === "number" ? textWidthPx(amount) : c.type === "date" ? textWidthPx(DATE) : 0,
  );
const fit = (columns: readonly Column[], a4 = true, availableWidth = PAGE) =>
  fitColumns({ columns, valueWidths: widthsOf(columns), availableWidth, a4 });
const percent = (col: string | number) => Number(String(col).replace("%", ""));

describe("fitColumns", () => {
  test("leaves a table alone while equal widths cut nothing", () => {
    expect(fit(table(4))).toBeUndefined();
    expect(fit(table(5))).toBeUndefined();
  });

  test("leaves a table of text columns alone, however many", () => {
    expect(fit(Array.from({ length: 20 }, (_, i) => text(`t${i}`)))).toBeUndefined();
  });

  test("leaves a date alone that wraps under equal widths", () => {
    const columns = [date, ...Array.from({ length: 7 }, (_, i) => text(`t${i}`))];
    expect(fit(columns)).toBeUndefined();
  });

  test("gives each number and date column its longest value and text columns the rest", () => {
    const columns = table(6);
    const result = fit(columns)!;
    expect(result.tight).toBe(false);
    for (const [i, column] of columns.entries()) {
      const need = column.type === "string" ? 56 + 24 : widthsOf(columns)[i]! + 24;
      expect(result.widths[i]!).toBeGreaterThanOrEqual(need);
    }
    expect(result.cols.reduce<number>((sum, col) => sum + percent(col), 0)).toBeCloseTo(100, 5);
  });

  test("tightens padding and font when the values do not fit otherwise (A4 only)", () => {
    const columns = table(7);
    const result = fit(columns)!;
    expect(result.tight).toBe(true);
    for (const [i, column] of columns.entries())
      if (column.type !== "string")
        expect(result.widths[i]!).toBeGreaterThanOrEqual((widthsOf(columns)[i]! * 12) / 14 + 8);
    expect(fit(columns, false)).toBeUndefined();
  });

  test("gives up when even tight cells cannot hold the values", () => {
    expect(fit(table(14))).toBeUndefined();
  });

  test("keeps a sparkline column at its fixed width", () => {
    const spark = { key: "s", type: "number", sparkline: { fields: ["n0"] } } as Column;
    const columns = [...table(6), spark];
    const result = fit(columns, true, 800)!;
    expect(result.cols.at(-1)).toBe(result.widths.at(-1)!);
  });
});

describe("valueWidthsPx", () => {
  const format = { cell: (v: unknown) => (v == null ? "" : String(v)) } as unknown as Formatters;

  test("takes the longest printed value of rows and extra (total, subtotal) rows", () => {
    const columns = [text("t"), ...amounts(1)];
    const widths = valueWidthsPx(columns, [{ n0: "1" }, { n0: "22" }], [{ n0: "333333" }], format);
    expect(widths[0]).toBe(0);
    // extra rows are bold
    expect(widths[1]).toBeGreaterThan(textWidthPx("333333"));
  });
});
