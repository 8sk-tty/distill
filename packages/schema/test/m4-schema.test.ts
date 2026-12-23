import { describe, expect, test } from "bun:test";
import Ajv2020 from "ajv/dist/2020.js";
import {
  documentSchema,
  safeParseDocument,
  toJSONSchema,
  type BlockNode,
  type DiagnosticCode,
} from "../src/index.ts";

// M4 stage 0 (m4.md §4 and §6): the schema additions that stage 1 builds on. `report.toc`, `section.props.notes`,
// the new chart props, `table.props.sparklines` and the codes `chart_props_invalid` / `sparkline_invalid`.
const zod = documentSchema();
const validate = new Ajv2020({ allErrors: true, validateFormats: false }).compile(toJSONSchema());

/** Zod (strict) and Ajv must give the same answer on the structure of the document. */
function verdict(input: unknown): boolean {
  const z = zod.safeParse(input).success;
  const a = validate(input) as boolean;
  expect({ zod: z, ajv: a }).toEqual({ zod: z, ajv: z });
  return z;
}

const DATASET = {
  type: "inline",
  columns: [
    { key: "name", type: "string" },
    { key: "day", type: "date" },
    { key: "a", type: "number" },
    { key: "b", type: "number" },
    { key: "c", type: "number" },
    { key: "rate", type: "number" },
    { key: "total", type: "boolean" },
  ],
  rows: [{ name: "x", day: "2026-01-01", a: 1, b: 2, c: 3, rate: 0.5, total: false }],
};

function doc(extra: object, ...children: object[]) {
  return {
    version: "1",
    meta: { title: "t" },
    datasets: { d: DATASET },
    ...extra,
    root: { id: "root", type: "grid", children },
  };
}

const chart = (props: object, id = "c") => ({ id, type: "chart", dataset: "d", props });
const table = (props: object, id = "t") => ({ id, type: "table", dataset: "d", props });
const section = (props: object, id = "s") => ({ id, type: "section", props, children: [] });

const codesOf = (r: ReturnType<typeof safeParseDocument>) =>
  r.diagnostics.map((d) => d.code).sort();
const walk = (n: BlockNode, out: BlockNode[] = []): BlockNode[] => {
  out.push(n);
  if (n.status === "ok") for (const c of n.children) walk(c, out);
  return out;
};
const nodeOf = (r: ReturnType<typeof safeParseDocument>, id: string) => {
  if (!r.success) throw new Error("expected success");
  return walk(r.document.root).find((n) => (n.status === "ok" ? n.block.id : n.id) === id);
};
const propsOf = (r: ReturnType<typeof safeParseDocument>, id: string) => {
  const n = nodeOf(r, id);
  if (n?.status !== "ok") throw new Error(`${id} is not ok`);
  return (n.block as { props: Record<string, unknown> }).props;
};

describe("report.toc / tocDepth (m4.md §3.8)", () => {
  test.each([
    [{ toc: true }],
    [{ toc: false }],
    [{ toc: true, tocDepth: 1 }],
    [{ toc: true, tocDepth: 2 }],
    [{ toc: true, tocDepth: 3 }],
    [{ tocDepth: 3 }],
  ])("accepts %j", (report) => {
    expect(verdict(doc({ report }))).toBe(true);
  });

  test.each([
    [{ tocDepth: 0 }],
    [{ tocDepth: 4 }],
    [{ tocDepth: 2.5 }],
    [{ tocDepth: -1 }],
    [{ tocDepth: "2" }],
    [{ toc: "yes" }],
    [{ toc: 1 }],
  ])("rejects %j", (report) => {
    expect(verdict(doc({ report }))).toBe(false);
  });

  test("the schema gives no default: a document without toc stays without it", () => {
    const r = safeParseDocument(doc({ report: { cover: true } }), { strict: true });
    expect(r.success && r.document.report).toEqual({ cover: true });
  });

  test("a bad value costs only itself in tolerant mode and fails in strict mode", () => {
    const input = doc({ report: { toc: true, tocDepth: 4, cover: true } });
    const tolerant = safeParseDocument(input, { strict: false });
    expect(tolerant.success && tolerant.document.report).toEqual({ toc: true, cover: true });
    expect(codesOf(tolerant)).toEqual(["field_dropped"]);
    const strict = safeParseDocument(input, { strict: true });
    expect(strict.diagnostics.some((d) => d.severity === "error")).toBe(true);
  });
});

describe("section.props.notes (m4.md §3.5, §4)", () => {
  const withNotes = (notes: unknown) => doc({}, section({ notes }));
  const emoji = "😀"; // one code point, two UTF-16 code units

  test("1 to 2000 code points are valid, counted as code points", () => {
    expect(verdict(withNotes("a"))).toBe(true);
    expect(verdict(withNotes("a".repeat(2000)))).toBe(true);
    expect(verdict(withNotes(emoji.repeat(2000)))).toBe(true);
    expect(verdict(withNotes(`${"a".repeat(1000)}\n${emoji.repeat(999)}`))).toBe(true);
  });

  test("0 and 2001 code points are not", () => {
    expect(verdict(withNotes(""))).toBe(false);
    expect(verdict(withNotes("a".repeat(2001)))).toBe(false);
    expect(verdict(withNotes(emoji.repeat(2001)))).toBe(false);
    expect(verdict(withNotes(`${"a".repeat(1000)}\n${emoji.repeat(1000)}`))).toBe(false);
  });

  test("a line feed is the only control character allowed", () => {
    expect(verdict(withNotes("one\ntwo\n\nthree"))).toBe(true);
    for (const c of [
      "\r",
      "\t",
      "\u0000",
      "\u0008",
      "\u000B",
      "\u000C",
      "\u001B",
      "\u007F",
      "\u0085",
      "\u009F",
    ])
      expect([c, verdict(withNotes(`a${c}b`))]).toEqual([c, false]);
    // A CRLF is not allowed either: the notes break paragraphs on LF only.
    expect(verdict(withNotes("a\r\nb"))).toBe(false);
  });

  test("line and paragraph separators and bidi controls are rejected", () => {
    for (const c of [
      "\u2028",
      "\u2029",
      "\u202A",
      "\u202B",
      "\u202C",
      "\u202D",
      "\u202E",
      "\u2066",
      "\u2067",
      "\u2068",
      "\u2069",
      "\u200E",
      "\u200F",
      "\u061C",
    ])
      expect([c.codePointAt(0), verdict(withNotes(`a${c}b`))]).toEqual([c.codePointAt(0), false]);
  });

  test("a non-string is rejected", () => {
    expect(verdict(withNotes(5))).toBe(false);
    expect(verdict(withNotes(null))).toBe(false);
  });

  test("in tolerant mode a bad note costs only itself; the section keeps its other props", () => {
    const input = doc({}, section({ numbered: false, notes: "a".repeat(2001) }));
    const r = safeParseDocument(input, { strict: false });
    expect(r.success).toBe(true);
    expect(propsOf(r, "s")).toEqual({ numbered: false });
    expect(codesOf(r)).toEqual(["field_dropped"]);
  });
});

describe("chart props for the new chart types (m4.md §3.9)", () => {
  const props = (chartType: string, extra: object) => ({
    chartType,
    x: "name",
    series: [{ field: "a" }],
    ...extra,
  });

  test("the new props are plain column names, all optional", () => {
    expect(verdict(doc({}, chart(props("heatmap", { x: "name", y: "day" }))))).toBe(true);
    expect(
      verdict(doc({}, chart(props("scatter", { x: "a", size: "b", pointLabel: "name" })))),
    ).toBe(true);
    expect(verdict(doc({}, chart(props("funnel", { conversion: "rate" }))))).toBe(true);
    expect(
      verdict(doc({}, chart(props("waterfall", { cumulative: "b", totalFlag: "total" })))),
    ).toBe(true);
    for (const key of ["y", "size", "pointLabel", "conversion", "cumulative", "totalFlag"]) {
      expect([key, verdict(doc({}, chart(props("heatmap", { [key]: "" }))))]).toEqual([key, false]);
      expect([key, verdict(doc({}, chart(props("heatmap", { [key]: 3 }))))]).toEqual([key, false]);
    }
  });

  test("the four new chart types are in the enum", () => {
    for (const chartType of ["scatter", "heatmap", "funnel", "waterfall"])
      expect(verdict(doc({}, chart({ chartType, x: "a", series: [{ field: "b" }] })))).toBe(true);
  });

  describe("valid combinations give no diagnostic", () => {
    const valid: [string, object][] = [
      [
        "scatter",
        {
          chartType: "scatter",
          x: "a",
          series: [{ field: "b" }, { field: "c" }],
          size: "rate",
          pointLabel: "name",
        },
      ],
      ["heatmap", { chartType: "heatmap", x: "name", y: "day", series: [{ field: "a" }] }],
      [
        "heatmap with a date x and a string y",
        { chartType: "heatmap", x: "day", y: "name", series: [{ field: "a" }] },
      ],
      ["funnel", { chartType: "funnel", x: "name", series: [{ field: "a" }], conversion: "rate" }],
      ["funnel without conversion", { chartType: "funnel", x: "name", series: [{ field: "a" }] }],
      [
        "waterfall",
        {
          chartType: "waterfall",
          x: "name",
          series: [{ field: "a" }],
          cumulative: "b",
          totalFlag: "total",
        },
      ],
    ];
    test.each(valid)("%s", (_name, p) => {
      for (const strict of [false, true]) {
        const r = safeParseDocument(doc({}, chart(p)), { strict });
        expect(r.diagnostics).toEqual([]);
        expect(nodeOf(r, "c")?.status).toBe("ok");
      }
    });
  });

  describe("chart_props_invalid: the chart falls back", () => {
    const invalid: [string, object][] = [
      ["heatmap without y", { chartType: "heatmap", x: "name", series: [{ field: "a" }] }],
      ["scatter with a string x", { chartType: "scatter", x: "name", series: [{ field: "a" }] }],
      ["scatter with a date x", { chartType: "scatter", x: "day", series: [{ field: "a" }] }],
      [
        "scatter with a string series",
        { chartType: "scatter", x: "a", series: [{ field: "name" }] },
      ],
      [
        "heatmap with a number x",
        { chartType: "heatmap", x: "a", y: "name", series: [{ field: "b" }] },
      ],
      [
        "heatmap with a number y",
        { chartType: "heatmap", x: "name", y: "a", series: [{ field: "b" }] },
      ],
      [
        "heatmap with a string series",
        { chartType: "heatmap", x: "name", y: "day", series: [{ field: "name" }] },
      ],
      ["funnel with a number x", { chartType: "funnel", x: "a", series: [{ field: "b" }] }],
      [
        "funnel with a string series",
        { chartType: "funnel", x: "name", series: [{ field: "name" }] },
      ],
      ["waterfall with a date x", { chartType: "waterfall", x: "day", series: [{ field: "a" }] }],
      [
        "scatter with a string size",
        { chartType: "scatter", x: "a", series: [{ field: "b" }], size: "name" },
      ],
      [
        "scatter with a number pointLabel",
        { chartType: "scatter", x: "a", series: [{ field: "b" }], pointLabel: "c" },
      ],
      [
        "funnel with a string conversion",
        { chartType: "funnel", x: "name", series: [{ field: "a" }], conversion: "name" },
      ],
      [
        "waterfall with a string cumulative",
        { chartType: "waterfall", x: "name", series: [{ field: "a" }], cumulative: "name" },
      ],
      [
        "waterfall with a number totalFlag",
        { chartType: "waterfall", x: "name", series: [{ field: "a" }], totalFlag: "b" },
      ],
    ];
    test.each(invalid)("%s", (_name, p) => {
      for (const strict of [false, true]) {
        const r = safeParseDocument(
          doc({}, chart(p), { id: "sibling", type: "markdown", props: { content: "x" } }),
          { strict },
        );
        expect(codesOf(r)).toEqual(["chart_props_invalid"]);
        expect(r.diagnostics[0]?.severity).toBe(strict ? "error" : "warning");
        const n = nodeOf(r, "c");
        expect(n?.status).toBe("invalid");
        expect(n?.status === "invalid" && n.reason).toBe("chart_props_invalid");
        expect(nodeOf(r, "sibling")?.status).toBe("ok");
      }
    });

    test("the diagnostic carries the block id and the props path", () => {
      const r = safeParseDocument(
        doc({}, chart({ chartType: "heatmap", x: "name", series: [{ field: "a" }] })),
        { strict: false },
      );
      expect(r.diagnostics[0]).toMatchObject({
        code: "chart_props_invalid",
        blockId: "c",
        path: ["root", "children", 0, "props"],
      });
    });
  });

  describe("chart_option_ignored: a prop that does not fit the chart type", () => {
    const base = { x: "name", series: [{ field: "a" }] };
    const cases: [string, string, string][] = [
      ["bar", "y", "name"],
      ["line", "size", "b"],
      ["area", "pointLabel", "name"],
      ["pie", "conversion", "rate"],
      ["donut", "cumulative", "b"],
      ["bar", "totalFlag", "total"],
      ["scatter", "conversion", "rate"],
      ["heatmap", "size", "b"],
      ["funnel", "y", "day"],
      ["waterfall", "pointLabel", "name"],
      ["waterfall", "conversion", "rate"],
      ["funnel", "cumulative", "b"],
      ["scatter", "totalFlag", "total"],
    ];
    test.each(cases)("%s with %s", (chartType, key, column) => {
      // scatter reads a number x; heatmap needs its own y so that only the option under test is wrong
      const extra =
        chartType === "scatter"
          ? { x: "a", series: [{ field: "b" }] }
          : chartType === "heatmap"
            ? { y: "day" }
            : {};
      for (const strict of [false, true]) {
        const r = safeParseDocument(
          doc({}, chart({ chartType, ...base, ...extra, [key]: column })),
          { strict },
        );
        expect(codesOf(r)).toEqual(["chart_option_ignored"]);
        expect(r.diagnostics[0]).toMatchObject({
          path: ["root", "children", 0, "props", key],
          severity: strict ? "error" : "warning",
        });
        if (!strict) {
          expect(nodeOf(r, "c")?.status).toBe("ok");
          expect(propsOf(r, "c")).not.toHaveProperty(key);
        }
      }
    });

    test("an ignored prop needs no column", () => {
      const r = safeParseDocument(doc({}, chart({ chartType: "bar", ...base, y: "nowhere" })), {
        strict: false,
      });
      expect(codesOf(r)).toEqual(["chart_option_ignored"]);
    });

    test.each(["heatmap", "funnel", "waterfall"])(
      "%s with 2 series keeps the first",
      (chartType) => {
        const extra = chartType === "heatmap" ? { y: "day" } : {};
        for (const strict of [false, true]) {
          const r = safeParseDocument(
            doc(
              {},
              chart({ chartType, x: "name", series: [{ field: "a" }, { field: "b" }], ...extra }),
              { id: "sibling", type: "markdown", props: { content: "x" } },
            ),
            { strict },
          );
          expect(codesOf(r)).toEqual(["chart_option_ignored"]);
          expect(r.diagnostics[0]?.path).toEqual(["root", "children", 0, "props", "series", 1]);
          if (!strict) expect(propsOf(r, "c").series).toEqual([{ field: "a" }]);
        }
      },
    );

    test("scatter keeps all of its series", () => {
      const r = safeParseDocument(
        doc({}, chart({ chartType: "scatter", x: "a", series: [{ field: "b" }, { field: "c" }] })),
        { strict: true },
      );
      expect(r.diagnostics).toEqual([]);
    });
  });

  describe("column_not_found", () => {
    test("a missing conversion column drops only that display", () => {
      const input = doc(
        {},
        chart({ chartType: "funnel", x: "name", series: [{ field: "a" }], conversion: "gone" }),
      );
      const r = safeParseDocument(input, { strict: false });
      expect(codesOf(r)).toEqual(["column_not_found"]);
      expect(r.diagnostics[0]).toMatchObject({
        severity: "warning",
        path: ["root", "children", 0, "props", "conversion"],
      });
      expect(nodeOf(r, "c")?.status).toBe("ok");
      expect(propsOf(r, "c")).toEqual({ chartType: "funnel", x: "name", series: [{ field: "a" }] });
      expect(safeParseDocument(input, { strict: true }).diagnostics[0]?.severity).toBe("error");
    });

    test.each([
      ["scatter", "pointLabel"],
      ["waterfall", "cumulative"],
      ["waterfall", "totalFlag"],
    ])("a missing %s %s column drops only that display", (chartType, key) => {
      const x = chartType === "scatter" ? "a" : "name";
      const r = safeParseDocument(
        doc({}, chart({ chartType, x, series: [{ field: "b" }], [key]: "gone" })),
        { strict: false },
      );
      expect(codesOf(r)).toEqual(["column_not_found"]);
      expect(nodeOf(r, "c")?.status).toBe("ok");
      expect(propsOf(r, "c")).not.toHaveProperty(key);
    });

    test.each([
      ["heatmap", { x: "name", y: "gone", series: [{ field: "a" }] }],
      ["scatter", { x: "a", size: "gone", series: [{ field: "b" }] }],
    ])("a missing %s y / size column makes the chart fall back", (chartType, p) => {
      const r = safeParseDocument(doc({}, chart({ chartType, ...p })), { strict: false });
      expect(codesOf(r)).toEqual(["column_not_found"]);
      expect(nodeOf(r, "c")?.status).toBe("invalid");
    });

    test("a transform pick that leaves out a column the chart reads is dropped on its own", () => {
      const block = {
        ...chart({ chartType: "heatmap", x: "name", y: "day", series: [{ field: "a" }] }),
        transform: { pick: ["name", "a"], limit: 5 },
      };
      const r = safeParseDocument(doc({}, block), { strict: false });
      expect(codesOf(r)).toEqual(["transform_invalid"]);
      expect(nodeOf(r, "c")?.status).toBe("ok");
    });
  });

  test("an invalid value for a new prop is dropped in tolerant mode", () => {
    const r = safeParseDocument(
      doc(
        {},
        chart({ chartType: "heatmap", x: "name", y: "day", series: [{ field: "a" }], size: 3 }),
      ),
      { strict: false },
    );
    expect(nodeOf(r, "c")?.status).toBe("ok");
    expect(propsOf(r, "c")).not.toHaveProperty("size");
    expect(r.diagnostics.some((d) => d.severity === "error")).toBe(false);
  });
});

describe("table.props.sparklines (m4.md §3.10)", () => {
  const spark = (extra: object = {}) => ({ key: "trend", columns: ["a", "b", "c"], ...extra });
  const withSparklines = (sparklines: unknown, extra: object = {}) =>
    doc({}, table({ sparklines, ...extra }));

  test("a minimal and a full entry are valid", () => {
    expect(verdict(withSparklines([spark()]))).toBe(true);
    expect(verdict(withSparklines([spark({ label: "Trend", kind: "bar" })]))).toBe(true);
    expect(verdict(withSparklines([spark({ kind: "line" })]))).toBe(true);
  });

  test("the schema gives no default kind", () => {
    const r = safeParseDocument(withSparklines([spark()]), { strict: true });
    expect(r.diagnostics).toEqual([]);
    expect((propsOf(r, "t").sparklines as object[])[0]).toEqual(spark());
  });

  test("10 sparklines are valid and 11 are a structural error", () => {
    const many = (n: number) =>
      Array.from({ length: n }, (_, i) => ({ key: `t${i}`, columns: ["a", "b"] }));
    expect(verdict(withSparklines(many(10)))).toBe(true);
    expect(verdict(withSparklines(many(11)))).toBe(false);
  });

  test.each([
    ["no key", { columns: ["a", "b"] }],
    ["an empty key", { key: "", columns: ["a", "b"] }],
    ["no columns", { key: "t" }],
    ["a bad kind", spark({ kind: "area" })],
    ["an empty label", spark({ label: "" })],
    ["an unknown key", spark({ color: "red" })],
    ["a non-string column", spark({ columns: ["a", 3] })],
  ])("%s is a structural error", (_name, entry) => {
    expect(verdict(withSparklines([entry]))).toBe(false);
  });

  test("11 sparklines: the table drops them in tolerant mode and fails in strict mode", () => {
    const many = Array.from({ length: 11 }, (_, i) => ({ key: `t${i}`, columns: ["a", "b"] }));
    const tolerant = safeParseDocument(withSparklines(many, { columns: ["name"] }), {
      strict: false,
    });
    expect(nodeOf(tolerant, "t")?.status).toBe("ok");
    expect(propsOf(tolerant, "t")).toEqual({ columns: ["name"] });
    expect(codesOf(tolerant)).toEqual(["field_dropped"]);
    expect(
      safeParseDocument(withSparklines(many), { strict: true }).diagnostics.some(
        (d) => d.severity === "error",
      ),
    ).toBe(true);
  });

  describe("sparkline_invalid: only that sparkline is dropped", () => {
    const invalid: [string, object][] = [
      ["one column", spark({ columns: ["a"] })],
      ["no column", spark({ columns: [] })],
      ["61 columns", spark({ columns: Array.from({ length: 61 }, () => "a") })],
      ["a string column", spark({ columns: ["a", "name"] })],
      ["a date column", spark({ columns: ["a", "day"] })],
      ["an unknown column", spark({ columns: ["a", "gone"] })],
      ["a key that is a dataset column", spark({ key: "rate" })],
      ["a key that is a dataset column that is not shown", spark({ key: "total" })],
    ];
    test.each(invalid)("%s", (_name, entry) => {
      const keep = { key: "ok", columns: ["a", "b"] };
      for (const strict of [false, true]) {
        const r = safeParseDocument(withSparklines([entry, keep], { columns: ["name", "ok"] }), {
          strict,
        });
        expect(codesOf(r)).toEqual(["sparkline_invalid"]);
        expect(r.diagnostics[0]).toMatchObject({
          severity: strict ? "error" : "warning",
          blockId: "t",
          path: ["root", "children", 0, "props", "sparklines", 0],
        });
        if (!strict) {
          expect(nodeOf(r, "t")?.status).toBe("ok");
          expect(propsOf(r, "t").sparklines).toEqual([keep]);
        }
      }
    });

    test("60 columns are valid", () => {
      const r = safeParseDocument(
        withSparklines([spark({ columns: Array.from({ length: 60 }, () => "a") })]),
        { strict: true },
      );
      expect(r.diagnostics).toEqual([]);
    });

    test("2 columns are valid", () => {
      const r = safeParseDocument(withSparklines([spark({ columns: ["a", "b"] })]), {
        strict: true,
      });
      expect(r.diagnostics).toEqual([]);
    });

    test("a repeated key drops the later sparkline", () => {
      const r = safeParseDocument(withSparklines([spark(), spark({ columns: ["b", "c"] })]), {
        strict: false,
      });
      expect(codesOf(r)).toEqual(["sparkline_invalid"]);
      expect(r.diagnostics[0]?.path).toEqual(["root", "children", 0, "props", "sparklines", 1]);
    });

    test("the property is removed when no sparkline is left", () => {
      const r = safeParseDocument(withSparklines([spark({ columns: ["a"] })]), { strict: false });
      expect(propsOf(r, "t")).not.toHaveProperty("sparklines");
    });

    test("the index is the written one, even when an earlier entry was removed as a structural error", () => {
      const r = safeParseDocument(
        withSparklines([{ key: "", columns: ["a", "b"] }, spark({ columns: ["a"] })]),
        { strict: false },
      );
      expect(r.diagnostics.find((d) => d.code === "sparkline_invalid")?.path).toEqual([
        "root",
        "children",
        0,
        "props",
        "sparklines",
        1,
      ]);
    });

    test("a transform pick that leaves out a source column drops the sparkline", () => {
      const block = {
        ...table({ sparklines: [spark({ columns: ["a", "b"] })] }),
        transform: { pick: ["name", "a"] },
      };
      const r = safeParseDocument(doc({}, block), { strict: false });
      expect(codesOf(r)).toEqual(["sparkline_invalid"]);
    });
  });

  // A url dataset declares its columns (v0.5), so its sparklines are checked as for an inline one.
  describe("on a url dataset", () => {
    const onUrl = (sparklines: unknown) => ({
      ...doc({}, { id: "t", type: "table", dataset: "remote", props: { sparklines } }),
      datasets: {
        remote: {
          type: "url",
          url: "https://example.com/data.csv",
          format: "csv",
          columns: ["a", "b", "x", "y"].map((key) => ({ key, type: "number" })),
        },
      },
    });

    test("valid sparklines raise nothing", () => {
      const r = safeParseDocument(onUrl([spark({ columns: ["x", "y"] })]), { strict: true });
      expect(codesOf(r).filter((c) => c === "sparkline_invalid")).toEqual([]);
      expect(propsOf(r, "t").sparklines).toEqual([spark({ columns: ["x", "y"] })]);
    });

    test.each([
      ["one column", spark({ columns: ["a"] })],
      ["no column", spark({ columns: [] })],
      ["61 columns", spark({ columns: Array.from({ length: 61 }, () => "a") })],
    ])("%s drops only that sparkline", (_name, entry) => {
      const keep = { key: "ok", columns: ["a", "b"] };
      for (const strict of [false, true]) {
        const r = safeParseDocument(onUrl([entry, keep]), { strict });
        expect(r.diagnostics.filter((d) => d.code === "sparkline_invalid")).toMatchObject([
          { path: ["root", "children", 0, "props", "sparklines", 0], blockId: "t" },
        ]);
        expect(propsOf(r, "t").sparklines).toEqual([keep]);
      }
    });

    test("a repeated key drops the later sparkline, in strict mode too", () => {
      const r = safeParseDocument(
        onUrl([
          { key: "t", columns: [] },
          { key: "t", columns: ["a"] },
          { key: "t", columns: ["a", "b"] },
        ]),
        { strict: true },
      );
      const bad = r.diagnostics.filter((d) => d.code === "sparkline_invalid");
      expect(bad.map((d) => d.path.at(-1))).toEqual([0, 1]);
      expect(bad.every((d) => d.severity === "error")).toBe(true);
      expect(propsOf(r, "t").sparklines).toEqual([{ key: "t", columns: ["a", "b"] }]);
    });
  });

  describe("with props.columns and defaultSort", () => {
    test("props.columns may name a sparkline key", () => {
      const r = safeParseDocument(
        withSparklines([spark()], { columns: ["name", "trend", "rate"] }),
        { strict: true },
      );
      expect(r.diagnostics).toEqual([]);
      expect(propsOf(r, "t").columns).toEqual(["name", "trend", "rate"]);
    });

    test("the source columns are not shown unless props.columns lists them, and that is no problem", () => {
      const r = safeParseDocument(withSparklines([spark()], { columns: ["name"] }), {
        strict: true,
      });
      expect(r.diagnostics).toEqual([]);
    });

    test("the key of a dropped sparkline is not a column", () => {
      const r = safeParseDocument(
        withSparklines([spark({ columns: ["a"] })], { columns: ["name", "trend"] }),
        { strict: false },
      );
      expect(codesOf(r)).toEqual(["sparkline_invalid", "table_reference_removed"]);
      expect(propsOf(r, "t").columns).toEqual(["name"]);
    });

    test("a sparkline is not sortable: defaultSort on its key is removed", () => {
      const r = safeParseDocument(
        withSparklines([spark()], {
          columns: ["name", "trend"],
          defaultSort: [
            { field: "trend", dir: "asc" },
            { field: "name", dir: "desc" },
          ],
        }),
        { strict: false },
      );
      expect(codesOf(r)).toEqual(["table_reference_removed"]);
      expect(propsOf(r, "t").defaultSort).toEqual([{ field: "name", dir: "desc" }]);
    });
  });
});

describe("DiagnosticCode (m4.md §4)", () => {
  test("chart_props_invalid and sparkline_invalid are codes", () => {
    const codes: DiagnosticCode[] = ["chart_props_invalid", "sparkline_invalid"];
    expect(codes).toHaveLength(2);
  });

  test("both are semantic: Zod and Ajv accept the document that triggers them", () => {
    expect(
      verdict(doc({}, chart({ chartType: "heatmap", x: "name", series: [{ field: "a" }] }))),
    ).toBe(true);
    expect(verdict(doc({}, table({ sparklines: [{ key: "rate", columns: ["a"] }] })))).toBe(true);
  });
});

describe("defaultSort on a sparkline source column that is hidden (m4.md §3.10)", () => {
  const sortOf = (props: object) => {
    const r = safeParseDocument(
      doc(
        {},
        table({
          sparklines: [{ key: "trend", columns: ["a", "b"] }],
          defaultSort: [
            { field: "a", dir: "asc" },
            { field: "name", dir: "asc" },
          ],
          ...props,
        }),
      ),
      { strict: false },
    );
    return {
      sort: (propsOf(r, "t").defaultSort as { field: string }[]).map((x) => x.field),
      removed: r.diagnostics.filter((d) => d.path.at(-1) === "defaultSort").map((d) => d.code),
    };
  };

  test("without props.columns the source is dropped from the sort, with a diagnostic", () => {
    expect(sortOf({})).toEqual({ sort: ["name"], removed: ["table_reference_removed"] });
  });
  test("props.columns that empties behaves the same", () => {
    expect(sortOf({ columns: ["nope"] })).toEqual({
      sort: ["name"],
      removed: ["table_reference_removed"],
    });
  });
  test("a source column that props.columns lists stays sortable", () => {
    expect(sortOf({ columns: ["name", "a", "trend"] })).toEqual({
      sort: ["a", "name"],
      removed: [],
    });
  });
  test("an invalid sparkline hides nothing", () => {
    expect(sortOf({ sparklines: [{ key: "trend", columns: ["a"] }] })).toEqual({
      sort: ["a", "name"],
      removed: [],
    });
  });
});
