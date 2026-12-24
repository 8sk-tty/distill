// What the keyboard trace of a chart reads (docs/design/v1/m8.md 3.8): units, order and texts per chart type, the
// position kept when the data changes, and the step of PageUp / PageDown.
import { describe, expect, test } from "bun:test";
import type { ChartAdapterProps, ResolvedField } from "../src/blocks/chart/adapter.ts";
import { categoryPlaces } from "../src/blocks/chart/logic.ts";
import { keptPosition, pageStep, traceUnits } from "../src/blocks/chart/trace.ts";

const num = (v: unknown): string => (typeof v === "number" ? `${v}pt` : String(v));
const field = (key: string, label = key, format = num): ResolvedField => ({
  key,
  label,
  type: undefined,
  format,
});
const series = (key: string, label = key, hidden = false) => ({
  ...field(key, label),
  color: "red",
  style: {},
  hidden,
});
const text = (v: unknown): string => String(v);

const props = (
  chartType: string,
  rows: Record<string, unknown>[],
  more: Record<string, unknown> = {},
): ChartAdapterProps =>
  ({
    chartType,
    rows,
    x: field("x", "月", text),
    series: [series("a", "売上")],
    extra: {},
    formatNumber: (v: number | null) => (v === null ? "—" : v > 0 ? `+${v}` : `${v}`),
    ...more,
  }) as unknown as ChartAdapterProps;

const words = { noValue: "値なし", separator: "、" };
const texts = (p: ChartAdapterProps) => traceUnits(p, words).map((u) => u.text);

describe("bar, line, area, combo: one category, the visible series", () => {
  const two = { series: [series("a", "売上"), series("b", "費用")] };

  test("category, then name and value of each series, in axis order", () => {
    const rows = [
      { x: "1月", a: 120, b: 80 },
      { x: "2月", a: null, b: 90 },
    ];
    expect(texts(props("line", rows, two))).toEqual([
      "1月、売上 120pt、費用 80pt",
      "2月、売上 値なし、費用 90pt",
    ]);
  });

  test("a series switched off in the legend is left out", () => {
    const rows = [{ x: "1月", a: 1, b: 2 }];
    const p = props("bar", rows, { series: [series("a", "売上"), series("b", "費用", true)] });
    expect(texts(p)).toEqual(["1月、売上 1pt"]);
  });

  test("a row without a category has no place; with a repeated category every row has one", () => {
    expect(
      texts(
        props("bar", [
          { x: null, a: 1 },
          { x: "2月", a: 2 },
        ]),
      ),
    ).toEqual(["2月、売上 2pt"]);
    expect(
      texts(
        props("bar", [
          { x: "1月", a: 1 },
          { x: "1月", a: 2 },
        ]),
      ),
    ).toEqual(["1月、売上 1pt", "1月、売上 2pt"]);
  });

  test("no rows, or rows with no point drawn: no unit", () => {
    expect(texts(props("line", []))).toEqual([]);
    expect(texts(props("line", [{ x: "1月", a: null }]))).toEqual([]);
  });
});

describe("pie and donut: one drawn slice", () => {
  const slice = (label: string, percentText?: string, hidden = false) => ({
    key: label,
    label,
    valueText: `${label.length}pt`,
    percentText,
    hidden,
  });

  test("name, value and the ratio only where the JSON has one; hidden slices are left out", () => {
    const p = props("pie", [], {
      slices: [slice("東京", "60%"), slice("大阪"), slice("京都", "1%", true)],
    });
    expect(texts(p)).toEqual(["東京、2pt、60%", "大阪、2pt"]);
  });
});

describe("scatter: one drawn point, series by series", () => {
  const base = {
    x: field("x", "人口"),
    series: [series("a", "利益"), series("b", "損失")],
  };

  test("series order then data order; point name, series, x, y, size; non-numbers have no point", () => {
    const rows = [
      { x: 1, a: 2, b: 3, s: 9, n: "A社" },
      { x: null, a: 4, b: 5, s: 9, n: "B社" },
      { x: 6, a: null, b: 7, s: null, n: null },
    ];
    const p = props("scatter", rows, {
      ...base,
      extra: { size: field("s", "規模"), pointLabel: field("n", "会社", text) },
    });
    expect(texts(p)).toEqual([
      "A社、利益、人口: 1pt、利益: 2pt、規模: 9pt",
      "A社、損失、人口: 1pt、損失: 3pt、規模: 9pt",
      "損失、人口: 6pt、損失: 7pt",
    ]);
  });
});

describe("heatmap: one cell, the top row first, left to right", () => {
  const extra = { y: field("y", "曜日", text) };

  test("x, y, value, with the place of the cell", () => {
    const rows = [
      { x: "9時", y: "月", a: 1 },
      { x: "9時", y: "火", a: 2 },
      { x: "10時", y: "月", a: null },
    ];
    const units = traceUnits(props("heatmap", rows, { extra }), words);
    expect(units.map((u) => u.text)).toEqual([
      "月: 9時、曜日: 月、売上: 1pt",
      "月: 10時、曜日: 月、売上: 値なし",
      "月: 9時、曜日: 火、売上: 2pt",
    ]);
    expect(units.map((u) => u.cell)).toMatchObject([
      { column: 0, row: 0 },
      { column: 1, row: 0 },
      { column: 0, row: 1 },
    ]);
  });
});

describe("funnel: one stage", () => {
  const rows = [
    { x: "閲覧", a: 100, c: null },
    { x: "申込", a: 0, c: 0 },
    { x: "不明", a: null },
    { x: "負", a: -1 },
  ];

  test("zero is a stage, negatives and missing values are not; the conversion only where the JSON has it", () => {
    const p = props("funnel", rows, { extra: { conversion: field("c", "転換率") } });
    expect(texts(p)).toEqual(["閲覧、売上: 100pt", "申込、売上: 0pt、転換率: 0pt"]);
  });
});

describe("funnel: a stage without a category", () => {
  test("is read without a name, not with a bare separator", () => {
    expect(texts(props("funnel", [{ x: null, a: 100 }]))).toEqual(["売上: 100pt"]);
  });
});

describe("many categories", () => {
  test("no text is made before it is read", () => {
    let formatted = 0;
    const count = (v: unknown): string => {
      formatted += 1;
      return String(v);
    };
    const rows = Array.from({ length: 1000 }, (_, i) => ({ x: `c${i}`, a: i }));
    const units = traceUnits(
      props("line", rows, {
        x: field("x", "月", count),
        series: [{ ...series("a", "売上"), format: count }],
      }),
      words,
    );
    expect(units).toHaveLength(1000);
    expect(formatted).toBe(0);
    expect(units[999]!.text).toBe("c999、売上 999");
    expect(formatted).toBe(2);
  });

  test("only the row without a category has a value: no unit", () => {
    const rows = [
      { x: "a", a: null },
      { x: null, a: 5 },
    ];
    expect(texts(props("line", rows))).toEqual([]);
  });

  test("the places on the axis cost one look per row", () => {
    // 50,000 distinct categories: a search per row would be 1.25 billion comparisons, seconds long
    const categories = Array.from({ length: 50_000 }, (_, i) => `c${i}`);
    const start = performance.now();
    const places = categoryPlaces(categories);
    expect(performance.now() - start).toBeLessThan(500);
    expect(places.count).toBe(50_000);
    expect(places.positions[49_999]).toBe(49_999);
  });
});

describe("waterfall: one row", () => {
  test("name, increment, cumulative only from the JSON; a row without a value says so", () => {
    const rows = [
      { x: "期首", a: 100, c: 100 },
      { x: "不明", a: null, c: null },
      { x: "返品", a: -5 },
    ];
    const p = props("waterfall", rows, { extra: { cumulative: field("c", "累計") } });
    expect(texts(p)).toEqual([
      "期首、売上: +100、累計: 100pt",
      "不明、売上: 値なし",
      "返品、売上: -5",
    ]);
  });

  test("no row with a value: no unit", () => {
    expect(texts(props("waterfall", [{ x: "a", a: null }]))).toEqual([]);
  });

  test("a row without a category has no place on the axis, so no unit", () => {
    const rows = [
      { x: "期首", a: 100 },
      { x: null, a: 20 },
    ];
    expect(texts(props("waterfall", rows))).toEqual(["期首、売上: +100"]);
    expect(texts(props("waterfall", [{ x: null, a: 20 }]))).toEqual([]);
  });

  test("with a repeated category the axis goes by row: the nameless row is read without a name", () => {
    const rows = [
      { x: "入金", a: 100 },
      { x: null, a: 20 },
      { x: "入金", a: 5 },
    ];
    expect(texts(props("waterfall", rows))).toEqual([
      "入金、売上: +100",
      "売上: +20",
      "入金、売上: +5",
    ]);
  });
});

describe("the position when the data changes", () => {
  const units = (...keys: string[]) => keys.map((key) => ({ key, text: key }));

  test("the same unit is kept", () => {
    expect(keptPosition(units("a", "b", "c"), 1, units("x", "a", "b"))).toBe(2);
  });

  test("the same occurrence of duplicate names", () => {
    expect(keptPosition(units("a", "b", "a"), 2, units("a", "a", "b"))).toBe(1);
  });

  test("a unit that is gone: the position within the new range", () => {
    expect(keptPosition(units("a", "b", "c"), 2, units("x", "y"))).toBe(1);
    expect(keptPosition(units("a", "b", "c"), 1, units("x", "y", "z"))).toBe(1);
    expect(keptPosition(units("a"), 0, [])).toBe(0);
  });

  test("scatter points are told apart by series and name, else by their number in the series", () => {
    const rows = [
      { x: 1, a: 2, n: "A" },
      { x: 3, a: 4, n: "B" },
    ];
    const of = (list: typeof rows, extra: Record<string, ResolvedField>) =>
      traceUnits(props("scatter", list, { extra }), words);
    const named = { pointLabel: field("n", "n", text) };
    expect(keptPosition(of(rows, named), 1, of([rows[1]!, rows[0]!], named))).toBe(0);
    expect(keptPosition(of(rows, {}), 1, of([rows[1]!, rows[0]!], {}))).toBe(1);
  });
});

test("PageUp / PageDown step by about a tenth, at least by one", () => {
  expect([pageStep(1), pageStep(12), pageStep(31), pageStep(250)]).toEqual([1, 1, 3, 25]);
});
