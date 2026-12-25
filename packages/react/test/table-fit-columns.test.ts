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

const LONG = "Average revenue per active customer";
const labelled = (columns: Column[], label = LONG) =>
  columns.map((c) => (c.type === "number" ? { ...c, label } : c));
/** Every number and date column holds its value in one line (at the tight scale when tight). */
const expectWhole = (result: ReturnType<typeof fitColumns>, columns: readonly Column[]) => {
  expect(result).toBeDefined();
  const [scale, padding] = result!.tight ? [12 / 14, 8] : [1, 24];
  for (const [i, column] of columns.entries())
    if (column.type === "number")
      expect(result!.widths[i]!).toBeGreaterThanOrEqual(widthsOf(columns)[i]! * scale + padding);
};

describe("fitColumns: what is given up for the values", () => {
  for (const a4 of [true, false]) {
    test(`lets long headers go before the values (${a4 ? "A4" : "slide"})`, () => {
      const columns = labelled(table(6));
      const result = fit(columns, a4);
      expectWhole(result, columns);
      expect(result!.tight).toBe(false);
    });

    test(`changes nothing for a table that needs no fit (${a4 ? "A4" : "slide"})`, () => {
      expect(fit(labelled(table(4)), a4)).toBeUndefined();
    });

    test(`never exceeds the available width (${a4 ? "A4" : "slide"})`, () => {
      for (let count = 3; count <= 20; count++)
        for (const columns of [table(count), labelled(table(count))])
          for (const width of [300, PAGE, 1168]) {
            const result = fitColumns({
              columns,
              valueWidths: widthsOf(columns),
              availableWidth: width,
              leadWidth: 200,
              a4,
            });
            const sum = result?.widths.reduce((total, w) => total + w, 0) ?? 0;
            expect(sum).toBeLessThanOrEqual(width + 1e-6);
          }
    });
  }

  test("keeps a wrapped header whole on A4", () => {
    const columns = labelled(table(6));
    const result = fit(columns)!;
    // The rule of `headerMayBeCut` (parts.tsx): 8px a character, five lines.
    for (const [i, column] of columns.entries())
      if (column.type === "number")
        expect(LONG.length * 8).toBeLessThanOrEqual(5 * (result.widths[i]! - 24));
  });

  test("keeps a short header whole where only a long one has to give way", () => {
    const columns = [text("t"), ...amounts(2)];
    columns[1] = { ...columns[1]!, label: `${LONG} ${LONG}` };
    columns[2] = { ...columns[2]!, label: "Conversion" };
    const result = fitColumns({
      columns,
      valueWidths: [0, 260, 30],
      availableWidth: 500,
      a4: false,
    })!;
    expect(result.widths[2]!).toBeGreaterThanOrEqual(textWidthPx("Conversion") + 24);
  });

  test("tightens with wrapped headers on A4", () => {
    const columns = labelled(table(7));
    const result = fit(columns);
    expectWhole(result, columns);
    expect(result!.tight).toBe(true);
  });

  test("lets a datetime wrap on A4 before an amount is cut", () => {
    const at: Column = { key: "at", type: "datetime" };
    const columns = [text("t"), at, ...amounts(6)];
    const whole = textWidthPx("Dec 28, 2026, 11:45 PM");
    const valueWidths = columns.map((c) =>
      c.type === "number" ? textWidthPx(AMOUNT) : c === at ? whole : 0,
    );
    const wrapWidths = columns.map((c) => (c === at ? textWidthPx("2026,") : 0));
    const result = fitColumns({ columns, valueWidths, wrapWidths, availableWidth: PAGE, a4: true });
    expectWhole(result, columns);
    expect(result!.widths[1]!).toBeLessThan(whole);
    expect(result!.widths[1]!).toBeGreaterThanOrEqual(wrapWidths[1]!);
  });

  test("gives the first column the width of its total label or group names", () => {
    const columns = amounts(5);
    const valueWidths = [20, ...Array(4).fill(210)];
    const input = { columns, valueWidths, availableWidth: 1168, a4: false };
    expect(fitColumns({ ...input, leadWidth: 190 })!.widths[0]!).toBeGreaterThanOrEqual(190 + 24);
  });

  test("gives that label up before an amount", () => {
    const columns = [...amounts(3), text("a"), text("b")];
    const input = { columns, valueWidths: widthsOf(columns), availableWidth: 600, a4: false };
    const result = fitColumns({ ...input, leadWidth: 400 });
    expectWhole(result, columns);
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
