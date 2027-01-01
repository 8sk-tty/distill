// The limits that add up over the document, or over the parts of one block (m10-rc3.md 2).
import { describe, expect, test } from "bun:test";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import {
  type Diagnostic,
  type DiagnosticCode,
  type DistillLimits,
  getInitialQueries,
  type ParseOptions,
  safeParseDocument,
} from "../src/index.ts";
import { parseForQueries } from "../src/parse.ts";

type Json = any; // oxlint-disable-line typescript/no-explicit-any -- documents are edited freely here

const TOTALS = new Set<DiagnosticCode>([
  "replicas_limit_exceeded",
  "chart_series_limit_exceeded",
  "table_cells_limit_exceeded",
  "markdown_cells_limit_exceeded",
]);

function parse(input: unknown, options: ParseOptions = {}) {
  const r = safeParseDocument(input, options);
  if (!r.success) throw new Error(JSON.stringify(r.diagnostics.slice(0, 3)));
  return r;
}
type Parsed = ReturnType<typeof parse>;

const codes = (diagnostics: Diagnostic[]) => diagnostics.map((d) => d.code);
const child = (r: Parsed, i: number): Json =>
  r.document.root.status === "ok" && r.document.root.children[i];
const limited = (input: unknown, limits: Partial<DistillLimits>) => parse(input, { limits });

const columns = [
  { key: "region", type: "string" },
  { key: "sales", type: "number" },
];
const rowsOf = (count: number, regions = count) =>
  Array.from({ length: count }, (_, i) => ({ region: `r${i % regions}`, sales: i }));
const inline = (count: number, regions?: number): Json => ({
  type: "inline",
  columns,
  rows: rowsOf(count, regions),
});
const url = { type: "url", url: "https://example.com/a.json", columns };
const ref = { type: "ref", sourceKey: "a", columns };

const doc = (datasets: Json, children: Json[], extra: Json = {}): Json => ({
  version: "1",
  meta: { title: "t" },
  datasets,
  ...extra,
  root: { id: "root", type: "grid", children },
});
const table = (id: string, extra: Json = {}): Json => ({
  id,
  type: "table",
  dataset: "d",
  props: {},
  ...extra,
});
const chart = (id: string, series = 1): Json => ({
  id,
  type: "chart",
  dataset: "d",
  props: {
    chartType: "bar",
    x: "region",
    series: Array.from({ length: series }, () => ({ field: "sales" })),
  },
});
const repeat = (id: string, template: Json, props: Json = {}): Json => {
  const { dataset: _dataset, ...rest } = template;
  return { id, type: "repeat", dataset: "d", props: { by: "region", template: rest, ...props } };
};

/** Within `at` nothing is said; past `over` only `code`: a warning, in strict mode an error. */
function boundary(
  code: DiagnosticCode,
  input: Json,
  at: Partial<DistillLimits>,
  over: Partial<DistillLimits>,
): Parsed {
  expect(parse(input, { limits: at, strict: true }).diagnostics).toEqual([]);
  for (const strict of [false, true]) {
    const r = parse(input, { limits: over, strict });
    expect(r.diagnostics.length).toBeGreaterThan(0);
    for (const d of r.diagnostics)
      expect([d.code, d.severity, d.category]).toEqual([
        code,
        strict ? "error" : "warning",
        "semantic",
      ]);
  }
  return limited(input, over);
}

describe("maxTotalReplicas", () => {
  const two = doc({ d: inline(3) }, [repeat("a", table("t")), repeat("b", table("t"))]);

  test("the repeat that does not fit draws what is left", () => {
    const r = boundary(
      "replicas_limit_exceeded",
      two,
      { maxTotalReplicas: 6 },
      { maxTotalReplicas: 5 },
    );
    expect(child(r, 0).block.props.max).toBeUndefined();
    expect(child(r, 1).block.props.max).toBe(2);
    expect(r.diagnostics[0]).toMatchObject({
      blockId: "b",
      path: ["root", "children", 1, "props", "max"],
    });
  });

  test("a repeat with nothing left falls back", () => {
    const r = limited(two, { maxTotalReplicas: 3 });
    expect(child(r, 0).status).toBe("ok");
    expect(child(r, 1)).toMatchObject({
      status: "invalid",
      reason: "replicas_limit_exceeded",
      id: "b",
      type: "repeat",
    });
  });

  test("a repeat whose values are not known yet counts its max, 24 when it is not written", () => {
    const pending = (props: Json) => doc({ d: url }, [repeat("a", table("t"), props)]);
    const max = (props: Json, maxTotalReplicas: number) => {
      const r = limited(pending(props), { maxTotalReplicas });
      // It may have no more values than that: nothing is said.
      expect(r.diagnostics).toEqual([]);
      return child(r, 0).block.props.max;
    };
    expect(max({}, 24)).toBeUndefined();
    expect(max({}, 23)).toBe(23);
    expect(max({ max: 5 }, 5)).toBe(5);
    expect(max({ max: 5 }, 4)).toBe(4);
  });

  test("the first queries ask only for the replicas that are left", () => {
    const input = doc({ d: ref }, [
      repeat("a", table("t"), { values: ["x", "y"] }),
      repeat("b", table("t"), { values: ["z", "w"] }),
    ]);
    const asked = (maxTotalReplicas: number) =>
      getInitialQueries(input, { mode: "dashboard", limits: { maxTotalReplicas } }).length;
    expect(asked(4)).toBe(4);
    expect(asked(3)).toBe(3);
  });

  test("by default 2,000", () => {
    const many = doc(
      { d: inline(100) },
      Array.from({ length: 21 }, (_, i) =>
        repeat(`r${i}`, { id: "m", type: "table", props: { columns: ["sales"] } }, { max: 100 }),
      ),
    );
    const r = parse(many);
    expect(codes(r.diagnostics)).toEqual(["replicas_limit_exceeded"]);
    expect(child(r, 19).status).toBe("ok");
    expect(child(r, 20).reason).toBe("replicas_limit_exceeded");
  });
});

describe("maxSeriesPerChart", () => {
  test("a chart with more series falls back", () => {
    const input = doc({ d: inline(3) }, [chart("a", 3), chart("b", 2)]);
    const r = boundary(
      "chart_series_limit_exceeded",
      input,
      { maxSeriesPerChart: 3 },
      { maxSeriesPerChart: 2 },
    );
    expect(child(r, 0)).toMatchObject({ reason: "chart_series_limit_exceeded", id: "a" });
    expect(child(r, 1).status).toBe("ok");
  });

  test("a repeat of such a chart falls back whole", () => {
    const input = doc({ d: inline(3) }, [repeat("a", chart("c", 3))]);
    const r = limited(input, { maxSeriesPerChart: 2 });
    expect(codes(r.diagnostics)).toEqual(["chart_series_limit_exceeded"]);
    expect(child(r, 0)).toMatchObject({ reason: "chart_series_limit_exceeded", type: "repeat" });
  });

  test("a chart that fell back does not use up maxCharts", () => {
    const input = doc({ d: inline(3) }, [chart("a", 3), chart("b")]);
    const r = limited(input, { maxSeriesPerChart: 2, maxCharts: 1 });
    expect(codes(r.diagnostics)).toEqual(["chart_series_limit_exceeded"]);
    expect(child(r, 1).status).toBe("ok");
  });
});

describe("maxTableCells", () => {
  test("a table whose screen part does not fit falls back and takes nothing", () => {
    // 2 columns × (header + 3 rows) = 8 cells; the third table has one column.
    const input = doc({ d: inline(3) }, [
      table("a"),
      table("b"),
      table("c", { props: { columns: ["sales"] } }),
    ]);
    const r = boundary(
      "table_cells_limit_exceeded",
      input,
      { maxTableCells: 20 },
      { maxTableCells: 15 },
    );
    expect(child(r, 0).status).toBe("ok");
    expect(child(r, 1)).toMatchObject({ reason: "table_cells_limit_exceeded", id: "b" });
    expect(child(r, 2).status).toBe("ok");
  });

  test("the rows printed past 200 are what a full budget cuts first", () => {
    // Screen: 2 × 201 = 402 each. Print: 2 × 100 more each.
    const input = doc({ d: inline(300) }, [table("a"), table("b")]);
    const r = boundary(
      "table_cells_limit_exceeded",
      input,
      { maxTableCells: 1204 },
      { maxTableCells: 1105 },
    );
    expect(child(r, 0).block.print).toBeUndefined();
    expect(child(r, 1).block.print).toEqual({ maxRows: 250 });
    expect(r.diagnostics[0]).toMatchObject({
      blockId: "b",
      path: ["root", "children", 1, "print", "maxRows"],
    });
  });

  test("a written print.maxRows counts, and the other print settings stay", () => {
    const print = { maxRows: 1000, breakBefore: true };
    const input = doc({ d: inline(1000) }, [table("a", { print })]);
    expect(codes(limited(input, { maxTableCells: 2002 }).diagnostics)).toEqual([]);
    const r = limited(input, { maxTableCells: 1002 });
    expect(child(r, 0).block.print).toEqual({ maxRows: 500, breakBefore: true });
    const few = doc({ d: inline(1000) }, [table("a", { print: { maxRows: 10 } })]);
    expect(codes(limited(few, { maxTableCells: 402 }).diagnostics)).toEqual([]);
  });

  test("rows that are not known count as 200 on screen and print.maxRows on paper", () => {
    for (const d of [ref, url]) {
      const input = doc({ d }, [table("a")]);
      expect(child(limited(input, { maxTableCells: 1002 }), 0).block.print).toBeUndefined();
      // It may have no more rows than that: nothing is said until it falls back.
      const lowered = limited(input, { maxTableCells: 1001 });
      expect(child(lowered, 0).block.print).toEqual({ maxRows: 499 });
      expect(lowered.diagnostics).toEqual([]);
      expect(codes(limited(input, { maxTableCells: 401 }).diagnostics)).toEqual([
        "table_cells_limit_exceeded",
      ]);
    }
  });

  test("the replicas of a repeat share the rows of an inline dataset", () => {
    // 3 regions × header + 9 rows = 12 lines of 2 cells, not 3 × (1 + 9).
    const input = doc({ d: inline(9, 3) }, [repeat("a", table("t"))]);
    const r = boundary(
      "table_cells_limit_exceeded",
      input,
      { maxTableCells: 24 },
      { maxTableCells: 23 },
    );
    expect(child(r, 0)).toMatchObject({ reason: "table_cells_limit_exceeded", type: "repeat" });
  });

  test("the rows that replicas share are not counted again on paper", () => {
    // 3 regions × header + 1,000 rows, of which 600 on screen: 1,003 lines of 2 cells.
    const input = doc({ d: inline(1000, 3) }, [repeat("a", table("t"))]);
    const r = boundary(
      "table_cells_limit_exceeded",
      input,
      { maxTableCells: 2006 },
      { maxTableCells: 2005 },
    );
    // 2 × (3 + 3 × 333) = 2,004 cells.
    expect(child(r, 0).block.props.template.print).toEqual({ maxRows: 333 });
  });

  test("a table after a repeat gets what the shared rows leave", () => {
    const input = doc({ d: inline(1000, 3), r: ref }, [
      repeat("a", table("t")),
      table("b", { dataset: "r" }),
    ]);
    expect(codes(limited(input, { maxTableCells: 2006 + 1002 }).diagnostics)).toEqual([]);
    const r = limited(input, { maxTableCells: 2006 + 1001 });
    expect(child(r, 0).block.props.template.print).toBeUndefined();
    expect(child(r, 1).block.print).toEqual({ maxRows: 499 });
  });

  test("a repeat of a ref table counts every replica and lowers the template's print rows", () => {
    const input = doc({ d: ref }, [repeat("a", table("t"), { values: ["x", "y"] })]);
    expect(codes(limited(input, { maxTableCells: 2004 }).diagnostics)).toEqual([]);
    const r = limited(input, { maxTableCells: 2003 });
    expect(r.diagnostics).toEqual([]);
    expect(child(r, 0).block.props.template.print).toEqual({ maxRows: 499 });
  });

  /** The fewest cells the table needs to be drawn without a word. */
  const cells = (extra: Json, d: Json = inline(3)): number => {
    let most = 1;
    while (
      parse(doc({ d }, [table("a", extra)]), { limits: { maxTableCells: most } }).diagnostics.length
    )
      most++;
    return most;
  };

  test("counts the columns drawn: all without a usable `columns`, and the sparklines", () => {
    expect(cells({ props: { columns: ["sales"] } })).toBe(4);
    expect(cells({ props: { columns: [] } })).toBe(8);
    const unknown = doc({ d: inline(3) }, [table("a", { props: { columns: ["nope"] } })]);
    expect(codes(limited(unknown, { maxTableCells: 7 }).diagnostics)).toContain(
      "table_cells_limit_exceeded",
    );
    expect(codes(limited(unknown, { maxTableCells: 8 }).diagnostics)).not.toContain(
      "table_cells_limit_exceeded",
    );
    const two = { ...inline(3), columns: [...columns, { key: "more", type: "number" }] };
    const sparklines = [{ key: "s", columns: ["sales", "more"] }];
    expect(cells({ props: { sparklines } }, two)).toBe(16);
  });

  test("counts the row details only when they are printed", () => {
    const rowDetail = { columns: ["region", "sales"] };
    expect(cells({ props: { rowDetail } })).toBe(8);
    expect(cells({ props: { rowDetail: { ...rowDetail, print: "expanded" } } })).toBe(16);
  });

  test("counts no more rows than transform.limit leaves", () => {
    expect(cells({ transform: { limit: 1 } })).toBe(4);
  });

  test("counts the columns of transform.pick when the table names none", () => {
    const transform = { pick: ["sales"] };
    expect(cells({ transform })).toBe(4);
    expect(cells({ transform, props: { columns: [] } })).toBe(4);
    expect(cells({ transform: { pick: [] } })).toBe(8);
  });

  test("counts the transform written in the template of a repeat", () => {
    // 3 regions × (header + 1 row) of 1 cell.
    const template = table("t", { transform: { limit: 1, pick: ["sales"] } });
    const input = doc({ d: inline(9, 3) }, [repeat("a", template)]);
    expect(codes(limited(input, { maxTableCells: 6 }).diagnostics)).toEqual([]);
    expect(codes(limited(input, { maxTableCells: 5 }).diagnostics)).toEqual([
      "table_cells_limit_exceeded",
    ]);
  });

  test("a value written twice in a repeat draws its rows twice", () => {
    const input = doc({ d: inline(4, 1) }, [repeat("a", table("t"), { values: ["r0", "r0"] })]);
    expect(codes(limited(input, { maxTableCells: 20 }).diagnostics)).toEqual([]);
    expect(codes(limited(input, { maxTableCells: 19 }).diagnostics)).toEqual([
      "table_cells_limit_exceeded",
    ]);
  });

  test("counts after maxTotalReplicas has lowered a repeat", () => {
    const input = doc({ d: ref }, [repeat("a", table("t"), { values: ["x", "y"] })]);
    const r = limited(input, { maxTotalReplicas: 1, maxTableCells: 1002 });
    expect(codes(r.diagnostics)).toEqual(["replicas_limit_exceeded"]);
  });
});

describe("maxMarkdownTableCells", () => {
  /** A markdown table of `rows` rows and `columns` columns: the header makes one row more. */
  const cells = (rows: number, columns: number) =>
    [`|${"a|".repeat(columns)}`, `|${"-|".repeat(columns)}`, ...Array(rows).fill("|a")].join("\n");
  const six = cells(2, 2);
  const markdown = (id: string, content = six): Json => ({
    id,
    type: "markdown",
    props: { content },
  });
  const callout = (id: string, extra: Json = {}): Json => ({
    id,
    type: "callout",
    props: { tone: "info", body: six, ...extra },
  });
  const insight = (id: string, extra: Json): Json => ({
    id,
    type: "insight",
    props: { summary: "s", format: "markdown", ...extra },
  });
  const code = "markdown_cells_limit_exceeded";
  const at = (most: number) => ({ maxMarkdownTableCells: most });

  test("texts exactly at the limit are drawn, and the block that crosses it falls back", () => {
    const input = doc({}, [markdown("a"), markdown("b"), markdown("c", "text")]);
    expect(limited(input, at(12)).diagnostics).toEqual([]);
    const r = limited(input, at(11));
    expect(r.diagnostics.map((d) => [d.code, d.severity, d.path, d.blockId])).toEqual([
      [code, "warning", ["root", "children", 1], "b"],
    ]);
    expect([0, 1, 2].map((i) => child(r, i).status)).toEqual(["ok", "invalid", "ok"]);
    expect(child(r, 1).reason).toBe(code);
  });

  test("a block that fell back is not counted: a smaller one after it still fits", () => {
    const r = limited(doc({}, [markdown("a", cells(9, 2)), markdown("b")]), at(6));
    expect([0, 1].map((i) => child(r, i).status)).toEqual(["invalid", "ok"]);
  });

  test("strict mode reports an error", () => {
    const strict = parse(doc({}, [markdown("a")]), { limits: at(5), strict: true });
    expect(strict.diagnostics.map((d) => [d.code, d.severity])).toEqual([[code, "error"]]);
  });

  test("a callout and an insight count only when their format is markdown", () => {
    const items = [{ text: six }];
    const drawn = [
      callout("a", { format: "markdown" }),
      insight("a", { summary: six }),
      insight("a", { highlights: items }),
      insight("a", { concerns: items }),
    ];
    for (const block of drawn) {
      expect(codes(limited(doc({}, [block]), at(5)).diagnostics)).toEqual([code]);
      expect(limited(doc({}, [block]), at(6)).diagnostics).toEqual([]);
      const { format: _, ...props } = block.props;
      for (const plain of [props, { ...props, format: "text" }])
        expect(limited(doc({}, [{ ...block, props: plain }]), at(1)).diagnostics).toEqual([]);
    }
  });

  test("the texts of one insight add up, without the items that are not drawn", () => {
    const items = [{ text: six }, { text: six }];
    const input = doc({}, [insight("a", { summary: six, highlights: items, concerns: items })]);
    expect(limited(input, at(30)).diagnostics).toEqual([]);
    expect(codes(limited(input, at(29)).diagnostics)).toEqual([code]);
    const fewer = (most: number) => limited(input, { ...at(most), maxInsightItems: 1 });
    expect(codes(fewer(18).diagnostics)).not.toContain(code);
    expect(codes(fewer(17).diagnostics)).toContain(code);
  });

  test("the blocks of a section count one by one", () => {
    const section = {
      id: "s",
      type: "section",
      title: "s",
      props: {},
      children: [markdown("a"), markdown("b")],
    };
    const r = limited(doc({}, [section]), at(6));
    expect(r.diagnostics.map((d) => d.path)).toEqual([["root", "children", 0, "children", 1]]);
  });

  test("by default ten texts at the limit of one text are drawn", () => {
    const full = cells(999, 10);
    const texts = (count: number) =>
      doc(
        {},
        Array.from({ length: count }, (_, i) => markdown(`m${i}`, full)),
      );
    // all drawn, with a word about the size
    const large = "table_cells_over_recommended";
    expect(codes(parse(texts(10)).diagnostics)).toEqual([large]);
    expect(codes(parse(texts(11)).diagnostics)).toEqual([code, large]);
    expect(codes(limited(texts(11), at(110_000)).diagnostics)).toEqual([large]);
  });
});

describe("filter bindings", () => {
  const filter = (bindings: Json[]) =>
    doc({ d: inline(3) }, [table("a")], {
      filters: [{ id: "f", type: "select", label: "f", bindings, options: ["r1"] }],
    });

  test("a binding written twice is one binding and says nothing", () => {
    const same = Array.from({ length: 50_000 }, () => ({ dataset: "d", field: "region" }));
    const r = parse(filter(same));
    expect(r.diagnostics).toEqual([]);
    expect(r.document.filters[0]?.bindings).toHaveLength(1);
    expect(r.document.truncated).toBeUndefined();
  });

  test("a problem names the binding as written, after a repeated one", () => {
    const input = filter([
      { dataset: "d", field: "region" },
      { dataset: "d", field: "region" },
      { dataset: "d", field: "nope" },
    ]);
    const r = parse(input);
    expect(r.diagnostics.map((d) => [d.code, d.path])).toEqual([
      ["filter_binding_invalid", ["filters", 0, "bindings", 2]],
    ]);
  });
});

describe("several totals at once", () => {
  // 3 series on one chart, 4 replicas, two tables of 2 columns × (header + 200 rows), and a text
  // that draws 2 cells.
  const input = doc({ d: inline(3), r: ref }, [
    chart("c", 3),
    repeat("a", table("t"), { values: ["r0", "r1"] }),
    repeat("b", table("t"), { values: ["r0", "r2"] }),
    table("x", { dataset: "r" }),
    table("y", { dataset: "r" }),
    { id: "m", type: "markdown", props: { content: "|a|b|\n|-|-|" } },
  ]);
  // The two repeats draw 4 cells a replica and each ref table 402 on screen.
  const at = {
    maxSeriesPerChart: 3,
    maxTotalReplicas: 4,
    maxTableCells: 2 * 8 + 2 * 1002,
    maxMarkdownTableCells: 2,
  };
  const over = {
    maxSeriesPerChart: 2,
    maxTotalReplicas: 3,
    maxTableCells: 420,
    maxMarkdownTableCells: 1,
  };

  test("a document exactly at every limit says nothing", () => {
    expect(parse(input, { limits: at, strict: true }).diagnostics).toEqual([]);
  });

  test("the parser, the query parse and the first queries agree", () => {
    const r = parse(input, { limits: over });
    expect(new Set(codes(r.diagnostics))).toEqual(TOTALS);
    const strict = parse(input, { limits: over, strict: true });
    expect(strict.diagnostics.map((d) => d.severity)).toEqual(r.diagnostics.map(() => "error"));
    const queried = parseForQueries(input, over);
    expect(queried.success && queried.diagnostics).toEqual(r.diagnostics);
    expect(queried.success && queried.document).toEqual(r.document);
    // Of the two ref tables, the one that still fits is asked for.
    expect(child(r, 4).reason).toBe("table_cells_limit_exceeded");
    const queries = getInitialQueries(input, { mode: "dashboard", limits: over });
    expect(queries.map((q) => q.datasetKey)).toEqual(["r"]);
  });
});

test("the samples stay within every default", () => {
  const dir = join(import.meta.dir, "../../../samples");
  let seen = 0;
  for (const kind of ["clean", "edge"])
    for (const file of readdirSync(join(dir, kind)).filter((f) => f.endsWith(".json"))) {
      const r = safeParseDocument(JSON.parse(readFileSync(join(dir, kind, file), "utf8")));
      expect(codes(r.diagnostics).filter((c) => TOTALS.has(c))).toEqual([]);
      seen++;
    }
  expect(seen).toBeGreaterThan(20);
});
