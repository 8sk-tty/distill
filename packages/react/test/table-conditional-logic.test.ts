// Conditional formats of the table (m3.md 3.11), the pure part: which tone / bar a cell gets.
import { describe, expect, test } from "bun:test";
import {
  barFraction,
  compileFormats,
  TONE_TOKEN,
  type FormatRule,
} from "../src/blocks/table/conditional.ts";
import type { Column } from "../src/types.ts";

const columns: Column[] = [
  { key: "status", label: "Status", type: "string" },
  { key: "sales", label: "Sales", type: "number" },
  { key: "cost", label: "Cost", type: "number" },
];

const rule = (partial: Partial<FormatRule> & Pick<FormatRule, "column" | "when">): FormatRule => ({
  ...partial,
});

describe("compileFormats", () => {
  test("nothing to apply: undefined", () => {
    expect(compileFormats(undefined, columns)).toBeUndefined();
    expect(compileFormats([], columns)).toBeUndefined();
  });

  test("a tone rule colours the matching cell only", () => {
    const formats = compileFormats(
      [rule({ column: "sales", when: { op: "gt", value: 100 }, tone: "positive" })],
      columns,
    )!;
    expect(formats.cell({ sales: 150 }, "sales")).toEqual({ tone: "positive" });
    expect(formats.cell({ sales: 50 }, "sales")).toEqual({});
    expect(formats.cell({ sales: 150 }, "cost")).toEqual({});
    expect(formats.row({ sales: 150 })).toBeUndefined();
  });

  test("a missing cell matches nothing (except eq null)", () => {
    const formats = compileFormats(
      [
        rule({ column: "sales", when: { op: "lt", value: 100 }, tone: "negative" }),
        rule({ column: "cost", when: { op: "eq", value: null as never }, tone: "warning" }),
      ],
      columns,
    )!;
    expect(formats.cell({}, "sales")).toEqual({});
    expect(formats.cell({ sales: null }, "sales")).toEqual({});
    expect(formats.cell({}, "cost")).toEqual({ tone: "warning" });
  });

  test("the first matching rule of a cell wins", () => {
    const formats = compileFormats(
      [
        rule({ column: "sales", when: { op: "gt", value: 100 }, tone: "positive" }),
        rule({ column: "sales", when: { op: "gt", value: 10 }, tone: "warning" }),
      ],
      columns,
    )!;
    expect(formats.cell({ sales: 500 }, "sales").tone).toBe("positive");
    expect(formats.cell({ sales: 50 }, "sales").tone).toBe("warning");
  });

  test("between includes both ends", () => {
    const formats = compileFormats(
      [rule({ column: "sales", when: { op: "between", value: [10, 20] }, tone: "neutral" })],
      columns,
    )!;
    expect(formats.cell({ sales: 10 }, "sales").tone).toBe("neutral");
    expect(formats.cell({ sales: 20 }, "sales").tone).toBe("neutral");
    expect(formats.cell({ sales: 20.5 }, "sales").tone).toBeUndefined();
  });

  test("a text column compares as text", () => {
    const formats = compileFormats(
      [rule({ column: "status", when: { op: "eq", value: "late" }, tone: "negative" })],
      columns,
    )!;
    expect(formats.cell({ status: "late" }, "status").tone).toBe("negative");
    expect(formats.cell({ status: "ok" }, "status").tone).toBeUndefined();
  });

  test("a row rule colours every cell of the row; a cell rule on top overrides it", () => {
    const formats = compileFormats(
      [
        rule({
          column: "status",
          when: { op: "eq", value: "late" },
          tone: "negative",
          target: "row",
        }),
        rule({ column: "sales", when: { op: "gt", value: 100 }, tone: "positive" }),
      ],
      columns,
    )!;
    const row = { status: "late", sales: 500, cost: 1 };
    expect(formats.row(row)).toBe("negative");
    expect(formats.cell(row, "cost")).toEqual({ tone: "negative" });
    expect(formats.cell(row, "sales")).toEqual({ tone: "positive" }); // the cell rule wins
    expect(formats.cell({ status: "ok", sales: 500 }, "cost")).toEqual({});
  });

  test("the first matching row rule wins", () => {
    const formats = compileFormats(
      [
        rule({ column: "sales", when: { op: "gt", value: 100 }, tone: "positive", target: "row" }),
        rule({ column: "sales", when: { op: "gt", value: 10 }, tone: "warning", target: "row" }),
      ],
      columns,
    )!;
    expect(formats.row({ sales: 500 })).toBe("positive");
    expect(formats.row({ sales: 50 })).toBe("warning");
    expect(formats.row({ sales: 5 })).toBeUndefined();
  });

  test("a bar rule gives the fraction of the JSON min..max", () => {
    const formats = compileFormats(
      [
        rule({
          column: "sales",
          when: { op: "gte", value: 0 },
          style: "bar",
          min: 0,
          max: 200,
        }),
      ],
      columns,
    )!;
    expect(formats.cell({ sales: 50 }, "sales")).toEqual({ bar: 0.25 });
    expect(formats.cell({ sales: 400 }, "sales")).toEqual({ bar: 1 });
  });

  // m3.md 3.11: rules are read top-down and a cell uses only the first one that hits it; a cell rule
  // overrides the row's rule, and the row's tone is what a cell with no hit of its own gets.
  describe("a cell uses the first matching cell rule only (bar or tone)", () => {
    const bar = rule({
      column: "sales",
      when: { op: "gt", value: 0 },
      style: "bar",
      min: 0,
      max: 100,
    });
    const negative = rule({ column: "sales", when: { op: "lt", value: 50 }, tone: "negative" });
    const late = rule({
      column: "status",
      when: { op: "eq", value: "late" },
      tone: "warning",
      target: "row",
    });

    test("the bar first: the bar only, not the tone of a later tone rule", () => {
      const formats = compileFormats([bar, negative], columns)!;
      expect(formats.cell({ sales: 30 }, "sales")).toEqual({ bar: 0.3 });
    });

    test("the tone first: the tone only, not the bar of a later bar rule", () => {
      const formats = compileFormats([negative, bar], columns)!;
      expect(formats.cell({ sales: 30 }, "sales")).toEqual({ tone: "negative" });
      // 60 misses the tone rule, so the bar is the first (and only) hit
      expect(formats.cell({ sales: 60 }, "sales")).toEqual({ bar: 0.6 });
    });

    test("a cell hit overrides the row's tone, a bar included", () => {
      const formats = compileFormats([late, bar], columns)!;
      expect(formats.cell({ status: "late", sales: 30 }, "sales")).toEqual({ bar: 0.3 });
    });

    test("no hit on the cell: the row's tone", () => {
      const formats = compileFormats([late, bar], columns)!;
      expect(formats.cell({ status: "late", sales: -5 }, "sales")).toEqual({ tone: "warning" });
      expect(formats.cell({ status: "ok", sales: -5 }, "sales")).toEqual({});
      expect(formats.cell({ status: "late", sales: 30 }, "cost")).toEqual({ tone: "warning" });
    });

    test("a rule of another cell does not count", () => {
      const cost = rule({ column: "cost", when: { op: "gt", value: 0 }, tone: "positive" });
      const formats = compileFormats([cost, bar], columns)!;
      expect(formats.cell({ sales: 30, cost: 1 }, "sales")).toEqual({ bar: 0.3 });
      expect(formats.cell({ sales: 30, cost: 1 }, "cost")).toEqual({ tone: "positive" });
    });
  });

  test("a rule that cannot apply (bad column, bar without max) is skipped, not thrown", () => {
    const formats = compileFormats(
      [
        rule({ column: "nope", when: { op: "eq", value: 1 }, tone: "positive" }),
        rule({ column: "sales", when: { op: "gt", value: 1 }, style: "bar" }),
        rule({ column: "sales", when: { op: "gt", value: 1 } }), // tone style without a tone
      ],
      columns,
    );
    expect(formats).toBeUndefined();
  });

  test("a bar rule on a row target is skipped", () => {
    expect(
      compileFormats(
        [
          rule({
            column: "sales",
            when: { op: "gt", value: 1 },
            style: "bar",
            max: 5,
            target: "row",
          }),
        ],
        columns,
      ),
    ).toBeUndefined();
  });
});

describe("barFraction", () => {
  test("(value - min) / (max - min), clamped to 0..1", () => {
    expect(barFraction(50, 0, 100)).toBe(0.5);
    expect(barFraction(-5, 0, 100)).toBe(0);
    expect(barFraction(500, 0, 100)).toBe(1);
    expect(barFraction(15, 10, 20)).toBe(0.5);
  });
  test("a range without width, or a value that is not a number, is 0", () => {
    expect(barFraction(5, 10, 10)).toBe(0);
    expect(barFraction(5, 20, 10)).toBe(0);
    expect(barFraction(Number.NaN, 0, 10)).toBe(0);
  });
  test("a numeric string counts (a number column may arrive as text)", () => {
    expect(barFraction("5", 0, 10)).toBe(0.5);
  });
});

describe("TONE_TOKEN", () => {
  test("every tone of the schema maps to a --ds-tone-* token", () => {
    expect(TONE_TOKEN).toEqual({
      positive: "success",
      negative: "danger",
      warning: "warning",
      neutral: "neutral",
      emphasis: "emphasis",
    });
  });
});
