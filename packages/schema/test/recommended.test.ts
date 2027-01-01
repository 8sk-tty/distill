// The warnings past the recommended sizes, and what is counted for them (m10-rc8.md 3 and 4).
import { describe, expect, test } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import {
  DEFAULT_LIMITS,
  type DiagnosticCode,
  getInitialQueries,
  type ParseOptions,
  safeParseDocument,
} from "../src/index.ts";
import { documentSize, RECOMMENDED } from "../src/internal.ts";
import { parseForQueries } from "../src/parse.ts";

type Json = any; // oxlint-disable-line typescript/no-explicit-any -- documents are edited freely here

const parse = (input: unknown, options: ParseOptions = {}) => {
  const r = safeParseDocument(input, options);
  if (!r.success) throw new Error(JSON.stringify(r.diagnostics.slice(0, 3)));
  return r;
};
const codes = (input: unknown, options?: ParseOptions) =>
  parse(input, options).diagnostics.map((d) => d.code);
const size = (input: unknown, options: ParseOptions = {}) =>
  documentSize(parse(input, options).document, { ...DEFAULT_LIMITS, ...options.limits });

const columns = [
  { key: "region", type: "string" },
  { key: "sales", type: "number" },
];
const inline = (count: number, regions = count): Json => ({
  type: "inline",
  columns,
  rows: Array.from({ length: count }, (_, i) => ({ region: `r${i % regions}`, sales: i })),
});
const url = { type: "url", url: "https://example.com/a.json", columns };
const ref = { type: "ref", sourceKey: "a", columns };
const whole = { ...ref, paging: "none" };

const doc = (d: Json, children: Json[], extra: Json = {}): Json => ({
  version: "1",
  meta: { title: "t" },
  datasets: { d },
  ...extra,
  root: { id: "root", type: "grid", children },
});
const chart = (id: string, series = 1, transform?: Json, chartType = "bar"): Json => ({
  id,
  type: "chart",
  dataset: "d",
  props: {
    chartType,
    x: "region",
    series: Array.from({ length: series }, () => ({ field: "sales" })),
  },
  ...(transform && { transform }),
});
const table = (id: string, props: Json = {}, transform?: Json): Json => ({
  id,
  type: "table",
  dataset: "d",
  props,
  ...(transform && { transform }),
});
const repeat = (id: string, template: Json, props: Json = {}): Json => {
  const { dataset: _dataset, ...rest } = template;
  return { id, type: "repeat", dataset: "d", props: { by: "region", template: rest, ...props } };
};
const text = (id: string): Json => ({ id, type: "markdown", props: { content: "a" } });
const many = (count: number, make: (id: string) => Json) =>
  Array.from({ length: count }, (_, i) => make(`b${i}`));
const markdownTable = (rows: number) => `|a|b|\n|-|-|\n${"|1|2|\n".repeat(rows)}`;
/** `count` rows of nothing: cells are counted by rows and columns, written or not. */
const wide = (rows: number, cols: number): Json => ({
  type: "inline",
  columns: Array.from({ length: cols }, (_, i) => ({ key: `c${i}`, type: "number" })),
  rows: Array.from({ length: rows }, () => ({})),
});

/** Nothing is said at the recommended size; one more gives exactly one warning, in strict mode too. */
function boundary(code: DiagnosticCode, at: Json, over: Json, counted: number): void {
  expect(codes(at, { strict: true })).toEqual([]);
  for (const strict of [false, true]) {
    const r = parse(over, { strict });
    expect(r.diagnostics).toHaveLength(1);
    const [d] = r.diagnostics;
    expect(d).toMatchObject({
      code,
      severity: "warning",
      category: "semantic",
      path: [code === "data_cells_over_recommended" ? "datasets" : "root"],
    });
    expect(d!.message).toContain(`${counted} `);
    expect(r.document.truncated).toBeUndefined();
  }
}

describe("one over the recommended size", () => {
  test("charts", () => {
    const { charts } = RECOMMENDED;
    const at = many(charts, (id) => chart(id));
    boundary(
      "charts_over_recommended",
      doc(inline(2), at),
      doc(inline(2), [...at, chart("one")]),
      charts + 1,
    );
  });

  test("points of all charts", () => {
    const half = RECOMMENDED.chartPoints / 2;
    boundary(
      "chart_points_over_recommended",
      doc(inline(half), [chart("a", 2)]),
      doc(inline(half), [chart("a", 2), chart("b", 1, { limit: 1 })]),
      RECOMMENDED.chartPoints + 1,
    );
  });

  test("table cells", () => {
    // 1 column x (1 header + 199 rows) = 200 cells for each table
    const tables = RECOMMENDED.tableCells / 200;
    const one = (id: string) => table(id, { columns: ["region"] }, { limit: 199 });
    boundary(
      "table_cells_over_recommended",
      doc(inline(300), many(tables, one)),
      doc(inline(300), [
        ...many(tables - 1, one),
        table("t", { columns: ["region"] }, { limit: 200 }),
      ]),
      RECOMMENDED.tableCells + 1,
    );
  });

  test("blocks: the root counts, a repeat is one", () => {
    const { blocks } = RECOMMENDED;
    const at = [repeat("r", table("t"), { max: 2 }), ...many(blocks - 2, text)];
    boundary(
      "blocks_over_recommended",
      doc(inline(2), at),
      doc(inline(2), [...at, text("one")]),
      blocks + 1,
    );
  });

  test("data cells, written or not", () => {
    const rows = RECOMMENDED.dataCells / 500;
    boundary(
      "data_cells_over_recommended",
      doc(wide(rows, 500), []),
      doc(wide(rows + 1, 500), []),
      RECOMMENDED.dataCells + 500,
    );
  });
});

test("all five in one document: one warning each, and it stays valid", () => {
  const input = doc(
    inline(5_001),
    [
      ...many(RECOMMENDED.charts + 1, (id) => chart(id)),
      ...many(50, (i) => table(`t${i}`)),
      ...many(RECOMMENDED.blocks, (i) => text(`x${i}`)),
    ],
    {},
  );
  input.datasets.wide = wide(2_001, 500);
  const r = parse(input, { strict: true });
  expect(r.diagnostics.map((d) => [d.code, d.severity])).toEqual([
    ["charts_over_recommended", "warning"],
    ["chart_points_over_recommended", "warning"],
    ["table_cells_over_recommended", "warning"],
    ["blocks_over_recommended", "warning"],
    ["data_cells_over_recommended", "warning"],
  ]);
});

describe("what is counted", () => {
  test("a repeat counts each replica with its own rows", () => {
    const d = inline(12_000, 24);
    expect(size(doc(d, [repeat("r", chart("c"))]))).toMatchObject({ charts: 24, points: 12_000 });
    expect(size(doc(d, [repeat("r", chart("c"), { values: ["r1"] })]))).toMatchObject({
      charts: 1,
      points: 500,
    });
    // `limit` is per replica
    expect(size(doc(d, [repeat("r", chart("c", 2, { limit: 10 }))])).points).toBe(24 * 10 * 2);
    expect(size(doc(d, [repeat("r", table("t"))])).tableCells).toBe(24 * 2 * 201);
  });

  test("the row details a table opens only on paper are not on screen", () => {
    const rowDetail = { columns: ["region", "sales"], print: "expanded" };
    expect(size(doc(inline(200), [table("t", { rowDetail })])).tableCells).toBe(2 * 201);
  });

  test("a table with sparklines counts the columns it shows", () => {
    const d = wide(200, 13);
    const sources = Array.from({ length: 12 }, (_, i) => `c${i + 1}`);
    const cells = (props: Json, transform?: Json) =>
      size(doc(d, [table("t", props, transform)])).tableCells / 201;
    const line = { key: "line", label: "l", columns: sources };
    // the columns a sparkline reads are not shown
    expect(cells({ sparklines: [line] })).toBe(2);
    const short = { ...line, columns: ["c1", "c2"] };
    expect(cells({ sparklines: [short] }, { pick: ["c0", "c1", "c2"] })).toBe(2);
    expect(cells({ sparklines: [short] })).toBe(12);
    // with `columns`, only what it names is
    expect(cells({ columns: ["c0", "line"], sparklines: [line] })).toBe(2);
    expect(cells({ columns: ["c0", "c1"], sparklines: [line] })).toBe(2);
    expect(cells({ columns: ["c0", "c1", "c2", "line"], sparklines: [line] })).toBe(4);
  });

  test("values written twice are drawn twice", () => {
    const input = doc(inline(12, 3), [repeat("r", chart("c"), { values: ["r0", "r0", "r1"] })]);
    const r = parse(input);
    expect(documentSize(r.document, DEFAULT_LIMITS)).toMatchObject({ charts: 3, points: 12 });
  });

  test("the rows left by `transform.filter`, then `limit`", () => {
    const filter = [{ field: "sales", op: "lt", value: 30 }];
    expect(size(doc(inline(9_000), [chart("a", 1, { filter })])).points).toBe(30);
    expect(size(doc(inline(9_000), [chart("a", 1, { filter, limit: 7 })])).points).toBe(7);
    expect(size(doc(inline(9_000), [table("a", {}, { filter })])).tableCells).toBe(2 * 31);
    const both = [...filter, { field: "region", op: "contains", value: "r1" }];
    expect(size(doc(inline(9_000), [chart("a", 1, { filter: both })])).points).toBe(11);
  });

  test("one dataset shared by many filtered charts does not warn", () => {
    const at = many(20, (id) =>
      chart(id, 1, { filter: [{ field: "region", op: "eq", value: `r${id.slice(1)}` }] }),
    );
    expect(codes(doc(inline(4_000, 20), at))).toEqual([]);
  });

  test("a pie has one point a row, whatever its series", () => {
    expect(size(doc(inline(8), [chart("a", 1, undefined, "donut")])).points).toBe(8);
  });

  test("a chart past `maxPointsPerChart` counts as that many, and is still a chart", () => {
    expect(size(doc(inline(30_000), [chart("a")]))).toMatchObject({ charts: 1, points: 10_000 });
    const limits = { maxPointsPerChart: 100 };
    expect(size(doc(inline(300), [chart("a")]), { limits }).points).toBe(100);
  });

  test("rows that are not in the document: no points, and a full table", () => {
    for (const d of [url, whole]) {
      const r = size(doc(d, [chart("a"), repeat("r", chart("c"), { max: 5 }), table("t")]));
      expect(r).toEqual({ charts: 6, points: 0, unknownCharts: 6, tableCells: 2 * 201 });
    }
    // a transform needs the rows: on a ref it is ignored, here as in the table
    expect(size(doc(ref, [table("t"), table("u", {}, { limit: 3 })])).tableCells).toBe(4 * 201);
    expect(
      codes(
        doc(
          url,
          many(31, (id) => chart(id)),
        ),
      ),
    ).toEqual(["charts_over_recommended"]);
  });

  test("a repeat on rows that are not in the document counts its written values", () => {
    const input = doc(url, [repeat("r", chart("c"), { values: ["r0", "r1"] })]);
    expect(size(input).charts).toBe(2);
    expect(size(input, { limits: { maxRepeatInstances: 1 } }).charts).toBe(1);
  });

  test("repeats within the host's limit", () => {
    const limits = { maxRepeatInstances: 3 };
    for (const d of [url, inline(9)])
      expect(size(doc(d, [repeat("r", chart("c"))]), { limits }).charts).toBe(3);
  });

  test("closed sections and tabs that are not selected", () => {
    const section = {
      id: "s",
      type: "section",
      props: { title: "s", collapsible: true, defaultOpen: false },
      children: [chart("a")],
    };
    expect(size(doc(inline(4), [section])).charts).toBe(1);
  });

  test("markdown tables count as table cells", () => {
    const content = markdownTable(300);
    const input = doc(
      inline(1),
      many(34, (id) => ({ id, type: "markdown", props: { content } })),
    );
    const r = parse(input);
    expect(r.diagnostics.map((d) => d.code)).toEqual(["table_cells_over_recommended"]);
    expect(r.diagnostics[0]!.message).toContain("markdown tables included");
  });

  test("what the limits took away is not counted", () => {
    const limits = { maxCharts: 30 };
    const input = doc(
      inline(2),
      many(40, (id) => chart(id)),
    );
    expect(new Set(codes(input, { limits }))).toEqual(new Set(["charts_limit_exceeded"]));
  });

  test("an invalid block and a broken dataset are not counted", () => {
    const input = doc({ type: "inline", columns: "no", rows: [] }, [chart("a")]);
    expect(size(input).points).toBe(0);
  });
});

describe("the work of counting", () => {
  const never = (value: string) => [{ field: "region", op: "eq", value }];

  test("the same rows and conditions are read once", () => {
    const at = many(25, (id) => chart(id, 1, { filter: never("x") }));
    expect(size(doc(inline(90_000), at)).points).toBe(0);
  });

  test("past the work the rows before the filter count", () => {
    // 11 filters of 90,000 rows fit in 1,000,000 steps; the others count as the whole dataset
    const at = many(13, (id) => chart(id, 1, { filter: never(id) }));
    const { points } = size(doc(inline(90_000), at));
    expect(points).toBe(2 * DEFAULT_LIMITS.maxPointsPerChart);
  });

  test("past the work a replica counts with all rows", () => {
    const at = many(12, (id) => chart(id, 1, { filter: never(id) }));
    const cells = (before: Json[]) => {
      const replicas = repeat("r", table("t", {}, { limit: 150 }), { max: 2 });
      return size(doc(inline(90_000), [...before, replicas])).tableCells;
    };
    expect(cells([])).toBe(2 * 2 * 2);
    expect(cells(at)).toBe(2 * 2 * 151);
  });

  test("a long text looked through costs its length", () => {
    const d = {
      type: "inline",
      columns,
      rows: Array.from({ length: 400 }, () => ({ region: "a".repeat(90_000) })),
    };
    const filter = [{ field: "region", op: "contains", value: "b" }];
    expect(size(doc(d, [chart("a", 1, { filter })])).points).toBe(400);
  });

  test.each(["date", "datetime"])("a condition on a %s column costs more", (type) => {
    // 2 filters of 90,000 rows fit at 4 steps a cell; the third counts as the whole dataset
    const d = {
      type: "inline",
      columns: [{ key: "region", type }, columns[1]],
      rows: Array.from({ length: 90_000 }, () => ({
        region: type === "date" ? "2026-01-01" : "2026-01-01T00:00:00Z",
      })),
    };
    const after = (day: number): Json => ({
      filter: [
        {
          field: "region",
          op: "gt",
          value: `2026-02-1${day}${type === "date" ? "" : "T00:00:00Z"}`,
        },
      ],
    });
    const points = (count: number) =>
      size(
        doc(
          d,
          Array.from({ length: count }, (_, i) => chart(`b${i}`, 1, after(i))),
        ),
      ).points;
    expect(points(2)).toBe(0);
    expect(points(3)).toBe(DEFAULT_LIMITS.maxPointsPerChart);
  });

  test("counted once for a document, and the same when counted again", () => {
    const { document } = parse(doc(inline(50), [chart("a")]));
    const first = documentSize(document, DEFAULT_LIMITS);
    expect(documentSize(document, { ...DEFAULT_LIMITS })).toBe(first);
    expect(documentSize({ ...document }, DEFAULT_LIMITS)).toEqual(first);
    expect(documentSize(document, { ...DEFAULT_LIMITS, maxPointsPerChart: 5 }).points).toBe(5);
    const repeated = parse(doc(inline(9), [repeat("r", chart("c"))])).document;
    expect(documentSize(repeated, DEFAULT_LIMITS).charts).toBe(9);
    expect(documentSize(repeated, { ...DEFAULT_LIMITS, maxRepeatInstances: 3 }).charts).toBe(3);
  });
});

test("the queries of a document are made without counting", () => {
  const input = doc(
    url,
    many(31, (id) => chart(id)),
  );
  expect(codes(input)).toEqual(["charts_over_recommended"]);
  const r = parseForQueries(input, {});
  expect(r.success && r.diagnostics).toEqual([]);
  expect(() => getInitialQueries(input, { mode: "dashboard" })).not.toThrow();
});

test("no sample warns of its size", () => {
  for (const kind of ["clean", "edge"]) {
    const dir = join(import.meta.dir, "../../../samples", kind);
    for (const name of readdirSync(dir).filter((n) => n.endsWith(".json"))) {
      const r = safeParseDocument(JSON.parse(readFileSync(join(dir, name), "utf8")));
      const over = r.diagnostics.filter((d) => d.code.endsWith("_over_recommended"));
      expect([name, over.map((d) => d.code)]).toEqual([name, []]);
    }
  }
});
