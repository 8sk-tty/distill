// CSV import of the Playground (m5.md 3.7): decoding, RFC 4180 parsing, limits, type inference and the dataset
// written into the editor's JSON.
import { describe, expect, test } from "bun:test";
import { addDataset, hasDataset, MAX_DATASET_TEXT } from "../src/csv/document.ts";
import { columnKeys, inferType, readTable, toDataset } from "../src/csv/infer.ts";
import {
  decodeCsv,
  MAX_BYTES,
  MAX_CELLS,
  MAX_COLUMNS,
  MAX_ROWS,
  parseCsv,
} from "../src/csv/parse.ts";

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

  test("in a one-column file an empty line is a row; a lone carriage return is text", () => {
    expect(rows("a\n\nb")).toEqual([["a"], [""], ["b"]]);
    expect(rows("a\rb")).toEqual([["a\rb"]]);
  });

  test("in a file of two or more columns, blank lines are skipped", () => {
    const expected = [
      ["a", "b"],
      ["1", "2"],
      ["3", "4"],
    ];
    expect(rows("a,b\n\n1,2\n\n\n3,4\n\n\n")).toEqual(expected);
    expect(rows("a,b\r\n\r\n1,2\r\n3,4\r\n\r\n")).toEqual(expected);
  });

  test("a quoted empty value or empty values between commas are not a blank line", () => {
    expect(rows('a,b\n""\n,\n""')).toEqual([["a", "b"], [""], ["", ""], [""]]);
  });

  test("the header width decides whether blank lines are skipped", () => {
    expect(rows("a\n\n1,2\n")).toEqual([["a"], [""], ["1", "2"]]);
  });

  test("blank lines before the header are skipped, whatever the header width", () => {
    expect(rows("\na,b\n1,2\n")).toEqual([
      ["a", "b"],
      ["1", "2"],
    ]);
    expect(rows("\r\n\r\na\r\n1\r\n")).toEqual([["a"], ["1"]]);
    // Blank lines after the header of a one-column file are still rows.
    expect(rows("\na\n\n1\n")).toEqual([["a"], [""], ["1"]]);
    expect(rows('\n""\nx\n')).toEqual([[""], ["x"]]);
  });

  test("a file of only blank lines has no rows", () => {
    for (const text of ["\n", "\r\n", "\n\n\n", "\r\n\r\n"]) expect(rows(text)).toEqual([]);
  });

  test("blank lines before the header still count as lines", () => {
    expect(parseCsv('\n\r\na,b\n1,"open\n')).toEqual({
      ok: false,
      error: { code: "unclosed_quote", line: 4 },
    });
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

  test("skipped blank lines still count as lines", () => {
    for (const eol of ["\n", "\r\n"])
      expect(parseCsv(["a,b", "", "1,2", "", '3,"open', ""].join(eol))).toEqual({
        ok: false,
        error: { code: "unclosed_quote", line: 5 },
      });
  });

  test("a blank line does not count towards the row limit", () => {
    expect(rows(`a,b\n${"1,2\n".repeat(MAX_ROWS)}\n`)).toHaveLength(MAX_ROWS + 1);
  });

  test("limits cells: data rows times the width of the widest record", () => {
    const header = `${",".repeat(MAX_COLUMNS - 1)}\n`;
    const tooMany = { ok: false, error: { code: "too_many_cells" } } as const;
    expect(rows(header + "1\n".repeat(1_000))).toHaveLength(1_001);
    expect(parseCsv(header + "1\n".repeat(1_001))).toEqual(tooMany);
    // The width may come from a data row, not the header.
    expect(parseCsv(`a\n${header}${"1\n".repeat(1_000)}`)).toEqual(tooMany);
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

  test("the limit values", () => {
    expect([MAX_BYTES, MAX_ROWS, MAX_COLUMNS, MAX_CELLS]).toEqual([
      5 * 1024 * 1024,
      50_000,
      500,
      500_000,
    ]);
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
    [["6.02e23", "1e20", "-1E+300"], "number"],
    [["9007199254740993.0"], "number"],
    [["-0", "0"], "number"],
    [["9007199254740991", "-9007199254740991"], "number"],
    [["9007199254740993"], "string"],
    [["-9007199254740992"], "string"],
    [["1", "12345678901234567891"], "string"],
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

  test("an integer beyond the safe range does not fit a chosen number type", () => {
    const table = readTable([["id"], ["9007199254740991"], ["9007199254740993"]]);
    expect(table.types).toEqual(["string"]);
    expect(toDataset(table, ["number"]).rows).toEqual([{ id: 9007199254740991 }, { id: null }]);
  });

  test("a number with an exponent or a fraction fits a chosen number type", () => {
    const table = readTable([["v"], ["6.02e23"], ["1e20"], ["1.5"], ["100000000000000000000"]]);
    expect(toDataset(table, ["number"]).rows).toEqual([
      { v: 6.02e23 },
      { v: 1e20 },
      { v: 1.5 },
      { v: null },
    ]);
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
  /** The new text of an import that must succeed. */
  const added = (text: string, name: string, data = dataset) => {
    const result = addDataset(text, name, data);
    if (!result.ok) throw new Error(result.reason);
    return result.text;
  };
  /** The dataset as written at `indent`, continuation lines included. */
  const written = (indent: string, unit = "  ", eol = "\n") =>
    JSON.stringify(dataset, null, unit).replaceAll("\n", eol + indent);

  // Text a parse-and-stringify round trip would change: a large integer, odd spacing, duplicate keys.
  const other = '  "id": 12345678901234567891,\n  "x":[1,2,   3],\n  "dup": 1,  "dup": 2';

  test("adds datasets to a document without them, leaving the rest byte for byte", () => {
    expect(added(`{\n${other}\n}\n`, "sales")).toBe(
      `{\n${other},\n  "datasets": {\n    "sales": ${written("    ")}\n  }\n}\n`,
    );
    expect(added("{}", "sales")).toBe(
      `{\n  "datasets": {\n    "sales": ${written("    ")}\n  }\n}`,
    );
  });

  test("fills empty datasets", () => {
    for (const empty of ["{}", "{ }", "{\n  }"])
      expect(added(`{\n  "datasets": ${empty},\n${other}\n}`, "sales")).toBe(
        `{\n  "datasets": {\n    "sales": ${written("    ")}\n  },\n${other}\n}`,
      );
  });

  test("adds after the other datasets", () => {
    const head = `{\n  "datasets": {\n    "other": {"type":"url",  "id": 12345678901234567891}`;
    expect(added(`${head}\n  },\n${other}\n}`, "sales")).toBe(
      `${head},\n    "sales": ${written("    ")}\n  },\n${other}\n}`,
    );
  });

  test("replaces only the dataset of the same name", () => {
    const before = `{\n${other},\n  "datasets": {\n    "sales": `;
    const after = `,\n    "other": [1,2]\n  }\n}`;
    const text = `${before}{ "type": "url" }${after}`;
    expect(hasDataset(text, "sales")).toBe(true);
    expect(added(text, "sales")).toBe(`${before}${written("    ")}${after}`);
  });

  test("of duplicate keys, writes to the one JSON.parse reads: the last", () => {
    const text = '{"datasets":{"a":1},"datasets":{"a":2,"a":3}}';
    const next = added(text, "a");
    expect(next).toBe(`{"datasets":{"a":1},"datasets":{"a":2,"a":${written("    ")}}}`);
    expect(JSON.parse(next).datasets.a).toEqual(dataset);
  });

  test("follows the document's indentation and line breaks", () => {
    expect(added('{\n    "version": "1"\n}', "s")).toBe(
      `{\n    "version": "1",\n    "datasets": {\n        "s": ${written("        ", "    ")}\n    }\n}`,
    );
    expect(added('{\r\n\t"datasets": {}\r\n}', "s")).toBe(
      `{\r\n\t"datasets": {\r\n\t\t"s": ${written("\t\t", "\t", "\r\n")}\r\n\t}\r\n}`,
    );
  });

  test.each(["__proto__", "constructor"])("%s is a dataset name like any other", (name) => {
    expect(hasDataset('{"datasets":{}}', name)).toBe(false);
    for (const text of ["{}", '{"datasets":{}}', '{"datasets":{"b":1}}']) {
      const next = added(text, name);
      expect(hasDataset(next, name)).toBe(true);
      expect(next).toContain(`"${name}": {`);
      expect(added(next, name)).toBe(next);
    }
  });

  test("keeps a __proto__ key that the document already has", () => {
    const next = added('{"__proto__":1,"datasets":{"__proto__":2}}', "a");
    expect(next).toContain('"__proto__":1');
    expect(next).toContain('"__proto__":2');
  });

  test("refuses text that is not a JSON object with object datasets", () => {
    for (const text of ["{", "[]", "1", "null", '{"datasets":[1]}', '{"datasets":null}'])
      expect(addDataset(text, "a", dataset)).toEqual({ ok: false, reason: "document" });
  });

  test("accepts a dataset whose text is as long as the limit and refuses one more", () => {
    const sized = (length: number) => ({
      type: "inline" as const,
      columns: [{ key: "a", type: "string" as const }],
      rows: [{ a: "x".repeat(length) }],
    });
    const overhead = JSON.stringify(sized(0), null, 2).replaceAll("\n", "\n    ").length;
    expect(addDataset("{}", "a", sized(MAX_DATASET_TEXT - overhead)).ok).toBe(true);
    expect(addDataset("{}", "a", sized(MAX_DATASET_TEXT - overhead + 1))).toEqual({
      ok: false,
      reason: "too_large",
    });
  });

  test("refuses long keys repeated over many rows without writing them out", () => {
    const keys = Array.from({ length: 10 }, (_, i) => `${i}`.padEnd(100, "k"));
    const table = readTable([keys, ...Array.from({ length: 50_000 }, () => ["1"])]);
    const data = toDataset(table, table.types);
    const stringify = JSON.stringify;
    let wroteDataset = false;
    JSON.stringify = ((value: unknown, ...rest: []) => {
      if (value === data) wroteDataset = true;
      return stringify(value, ...rest);
    }) as typeof JSON.stringify;
    try {
      expect(addDataset("{}", "a", data)).toEqual({ ok: false, reason: "too_large" });
    } finally {
      JSON.stringify = stringify;
    }
    expect(wroteDataset).toBe(false);
  });
});
