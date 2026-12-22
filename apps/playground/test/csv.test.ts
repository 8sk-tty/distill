// CSV import of the Playground (m5.md 3.7): decoding, RFC 4180 parsing, limits, type inference and the dataset
// written into the editor's JSON.
import { describe, expect, test } from "bun:test";
import { addDataset, hasDataset } from "../src/csv/document.ts";
import { columnKeys, inferType, readTable, toDataset } from "../src/csv/infer.ts";
import { decodeCsv, MAX_BYTES, MAX_COLUMNS, MAX_ROWS, parseCsv } from "../src/csv/parse.ts";

const rows = (text: string) => {
  const r = parseCsv(text);
  if (!r.ok) throw new Error(r.error.code);
  return r.rows;
};
const bytes = (...b: number[]) => new Uint8Array(b);

describe("decodeCsv", () => {
  test("reads UTF-8 and drops the BOM", () => {
    const utf8 = new TextEncoder().encode("名前,値");
    expect(decodeCsv(bytes(0xef, 0xbb, 0xbf, ...utf8))).toEqual({
      text: "名前,値",
      encoding: "UTF-8",
    });
  });

  test("falls back to Shift_JIS when the bytes are not UTF-8", () => {
    expect(decodeCsv(bytes(0x93, 0xfa, 0x95, 0x74))).toEqual({
      text: "日付",
      encoding: "Shift_JIS",
    });
  });
});

describe("parseCsv", () => {
  test("splits on commas, CRLF and LF, without a trailing empty row", () => {
    expect(rows("a,b\r\n1,2\n3,4\n")).toEqual([
      ["a", "b"],
      ["1", "2"],
      ["3", "4"],
    ]);
  });

  test("keeps commas, newlines and doubled quotes inside a quoted value", () => {
    expect(rows('a,b\n"x,y","line1\r\nline2 ""q"""\n')).toEqual([
      ["a", "b"],
      ["x,y", 'line1\r\nline2 "q"'],
    ]);
  });

  test("keeps empty values, including a last one without a newline", () => {
    expect(rows('a,b,c\n,"",')).toEqual([
      ["a", "b", "c"],
      ["", "", ""],
    ]);
  });

  test("an empty line is a row of one empty value, a lone carriage return is text", () => {
    expect(rows("a\n\nb")).toEqual([["a"], [""], ["b"]]);
    expect(rows("a\rb")).toEqual([["a\rb"]]);
  });

  test("an empty text has no rows", () => {
    expect(rows("")).toEqual([]);
  });

  test("reports the line on which an unclosed quote opens", () => {
    expect(parseCsv('a,b\n"x\ny",2\n3,"open\n4,5\n')).toEqual({
      ok: false,
      error: { code: "unclosed_quote", line: 4 },
    });
  });

  test("limits data rows (the header is not counted)", () => {
    expect(rows(`h\n${"1\n".repeat(MAX_ROWS)}`)).toHaveLength(MAX_ROWS + 1);
    expect(parseCsv(`h\n${"1\n".repeat(MAX_ROWS + 1)}`)).toEqual({
      ok: false,
      error: { code: "too_many_rows" },
    });
  });

  test("limits columns", () => {
    expect(rows(",".repeat(MAX_COLUMNS - 1))[0]).toHaveLength(MAX_COLUMNS);
    expect(parseCsv(",".repeat(MAX_COLUMNS))).toEqual({
      ok: false,
      error: { code: "too_many_columns" },
    });
  });

  test("the limits are those of the design", () => {
    expect([MAX_BYTES, MAX_ROWS, MAX_COLUMNS]).toEqual([5 * 1024 * 1024, 50_000, 500]);
  });
});

describe("columnKeys", () => {
  test("names empty and repeated headers after their position", () => {
    expect(columnKeys(["a", "", "a", "b"])).toEqual(["a", "column_2", "column_3", "b"]);
  });

  test("never repeats a key, even when a header already uses a generated name", () => {
    const keys = columnKeys(["column_2", "", "column_2"]);
    expect(new Set(keys).size).toBe(3);
  });
});

describe("inferType", () => {
  test.each([
    [["1", "-2.5", "1e3", ""], "number"],
    [["1,234"], "string"],
    [["01"], "string"],
    [["+1"], "string"],
    [[".5"], "string"],
    [[" 1"], "string"],
    [["1e999"], "string"],
    [["2026-02-28", "2024-02-29"], "date"],
    [["2026-02-29"], "string"],
    [["2026-1-1"], "string"],
    [["2026-12-23T10:00:00+09:00", "2026-12-23T01:00:00Z"], "datetime"],
    [["2026-12-23T10:00:00"], "string"],
    [["true", "false", ""], "boolean"],
    [["TRUE"], "string"],
    [["1", "a"], "string"],
    [["", ""], "string"],
    [[], "string"],
  ] as const)("%j is %s", (values, type) => {
    expect(inferType(values)).toBe(type);
  });
});

describe("readTable and toDataset", () => {
  test("converts values by column type; empty values and missing cells are null", () => {
    const table = readTable([
      ["n", "b", "d", "s"],
      ["1", "true", "2026-01-01", "x"],
      ["", "", ""],
    ]);
    expect(table.types).toEqual(["number", "boolean", "date", "string"]);
    expect(toDataset(table, table.types)).toEqual({
      type: "inline",
      columns: [
        { key: "n", type: "number" },
        { key: "b", type: "boolean" },
        { key: "d", type: "date" },
        { key: "s", type: "string" },
      ],
      rows: [
        { n: 1, b: true, d: "2026-01-01", s: "x" },
        { n: null, b: null, d: null, s: null },
      ],
    });
  });

  test("a value that does not fit a chosen type becomes null", () => {
    const table = readTable([["v"], ["1"], ["x"]]);
    expect(table.types).toEqual(["string"]);
    expect(toDataset(table, ["number"]).rows).toEqual([{ v: 1 }, { v: null }]);
    expect(toDataset(table, ["string"]).rows).toEqual([{ v: "1" }, { v: "x" }]);
  });

  test("cells beyond the header get generated columns, not dropped", () => {
    expect(readTable([["a"], ["1", "2"]]).keys).toEqual(["a", "column_2"]);
  });

  test("columns named like Object members stay ordinary keys", () => {
    const table = readTable([
      ["__proto__", "constructor"],
      ["x", "y"],
    ]);
    const json = JSON.stringify(toDataset(table, table.types).rows);
    expect(json).toBe('[{"__proto__":"x","constructor":"y"}]');
  });
});

describe("addDataset", () => {
  const dataset = toDataset(readTable([["a"], ["1"]]), ["number"]);

  test("adds the dataset to a document without datasets", () => {
    const next = addDataset('{"version":"1"}', "sales", dataset);
    expect(JSON.parse(next ?? "")).toEqual({ version: "1", datasets: { sales: dataset } });
  });

  test("replaces a dataset of the same name and keeps the others", () => {
    const text = '{"datasets":{"sales":{"type":"url"},"other":{"type":"url"}}}';
    expect(hasDataset(text, "sales")).toBe(true);
    expect(JSON.parse(addDataset(text, "sales", dataset) ?? "").datasets).toEqual({
      sales: dataset,
      other: { type: "url" },
    });
  });

  test("a name such as __proto__ is a dataset name, not the prototype", () => {
    expect(hasDataset('{"datasets":{}}', "__proto__")).toBe(false);
    expect(hasDataset('{"datasets":{}}', "constructor")).toBe(false);
    const next = addDataset('{"datasets":{}}', "__proto__", dataset) ?? "";
    expect(hasDataset(next, "__proto__")).toBe(true);
    expect(next).toContain('"__proto__": {');
  });

  test("keeps a __proto__ key that the document already has", () => {
    const next = addDataset('{"__proto__":1,"datasets":{"__proto__":2}}', "a", dataset);
    expect(next).toContain('"__proto__": 1');
    expect(next).toContain('"__proto__": 2');
  });

  test("returns undefined unless the text is a JSON object with object datasets", () => {
    for (const text of ["{", "[]", "1", "null", '{"datasets":[1]}'])
      expect(addDataset(text, "a", dataset)).toBeUndefined();
  });
});
