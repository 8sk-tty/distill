// CSV export of inline datasets from the table block (ADR 0002 D-6).
import { describe, expect, test } from "bun:test";
import { renderToString } from "react-dom/server";
import { csvFileName, toCsv } from "../src/blocks/table/csv.ts";
import { Table } from "../src/blocks/table/index.tsx";
import { csvExportErrorEvent } from "../src/blocks/table/csv-export.ts";
import { csvFile } from "../src/blocks/table/toolbar.tsx";
import { createFormatters, messages as allMessages } from "../src/i18n/index.ts";
import type { BlockEnvironment, RenderContextValue } from "../src/internal/contracts.ts";
import { RenderContext } from "../src/renderer/context.ts";
import { BlockEnvironmentContext } from "../src/renderer/environment.ts";
import { ENV_V03_DEFAULTS } from "./block-env-defaults.ts";
import type {
  BlockComponentProps,
  Column,
  DatasetState,
  InlineDatasetState,
  Row,
  Target,
  Tier,
} from "../src/types.ts";

const BOM = "\uFEFF";
const format = createFormatters({ locale: "en-US", meta: { currency: "USD" } as never });

/** The records of a CSV text whose fields hold no CRLF. */
function lines(csv: string): string[] {
  return csv.slice(BOM.length).split("\r\n").slice(0, -1);
}

/** The one data cell of a one-column CSV. */
function cellOf(type: string, value: unknown): string {
  const csv = toCsv(
    [{ key: "v", label: "V", type: type as Column["type"] }],
    [{ v: value } as Row],
  );
  return csv.slice(`${BOM}V\r\n`.length, -"\r\n".length);
}

describe("csv: layout", () => {
  const columns: Column[] = [
    { key: "name", label: "Name", type: "string" },
    { key: "amount", type: "number" },
  ];

  test("BOM, labels (else keys) in column order, CRLF after every line", () => {
    expect(
      toCsv(columns, [
        { name: "a", amount: 1 },
        { name: "b", amount: 2 },
      ]),
    ).toBe(`${BOM}Name,amount\r\na,1\r\nb,2\r\n`);
  });

  test("no rows: the header only", () => {
    expect(toCsv(columns, [])).toBe(`${BOM}Name,amount\r\n`);
  });

  test("only the given columns, in their order", () => {
    expect(toCsv([columns[1]!, columns[0]!], [{ name: "a", amount: 1, secret: "x" }])).toBe(
      `${BOM}amount,Name\r\n1,a\r\n`,
    );
  });

  test("RFC 4180 quoting of commas, quotes and line breaks, in cells and headers", () => {
    expect(cellOf("string", "a,b")).toBe('"a,b"');
    expect(cellOf("string", 'say "hi"')).toBe('"say ""hi"""');
    expect(cellOf("string", "one\ntwo")).toBe('"one\ntwo"');
    expect(cellOf("string", "one\rtwo")).toBe('"one\rtwo"');
    expect(cellOf("string", " plain text ")).toBe(" plain text ");
    expect(toCsv([{ key: "k", label: 'Size, "L"', type: "string" }], [])).toBe(
      `${BOM}"Size, ""L"""\r\n`,
    );
  });

  test("semicolons are quoted too: some spreadsheet locales split on them", () => {
    expect(cellOf("string", "a;=1+1")).toBe(`"a;'=1+1"`);
    expect(toCsv([{ key: "k", label: "Size; cm", type: "string" }], [])).toBe(
      `${BOM}"Size; cm"\r\n`,
    );
    // the formula guard first, then the quotes around it
    expect(cellOf("string", "=a;b")).toBe(`"'=a;b"`);
  });

  test("tabs are quoted too: some imports split on them", () => {
    expect(cellOf("string", "a\t=1+1")).toBe(`"a\t'=1+1"`);
  });
});

describe("csv: cell values", () => {
  test("raw values: dates as written, numbers unformatted, booleans as true / false", () => {
    const columns: Column[] = [
      { key: "day", type: "date", format: { dateStyle: "long" } },
      { key: "at", type: "datetime" },
      { key: "amount", type: "number", format: { style: "currency" } },
      { key: "open", type: "boolean" },
      { key: "closed", type: "boolean" },
    ];
    const row = {
      day: "2026-01-31",
      at: "2026-01-31T09:30:00+09:00",
      amount: 1234567.5,
      open: true,
      closed: false,
    };
    expect(lines(toCsv(columns, [row]))[1]).toBe(
      "2026-01-31,2026-01-31T09:30:00+09:00,1234567.5,true,false",
    );
  });

  // [column type, value]: the CSV cell is empty exactly where the table shows the cell as missing.
  const misfits: [string, unknown][] = [
    ["string", null],
    ["string", undefined],
    ["string", 5],
    ["number", "5"],
    ["number", Number.NaN],
    ["number", Number.POSITIVE_INFINITY],
    ["boolean", "true"],
    ["boolean", 0],
    ["date", "2026-02-30"],
    ["date", "yesterday"],
    ["datetime", "2026-01-01"],
    ["datetime", "2026-01-01T00:00:00"],
    // a column type of a later schema: only primitives are shown
    ["later-type", { a: 1 }],
    ["later-type", null],
  ];

  test.each(misfits)("%s column, %p: empty, as the table shows it as missing", (type, value) => {
    expect(format.cell(value, { key: "v", type: type as Column["type"] })).toBe("—");
    expect(cellOf(type, value)).toBe("");
  });

  test("an absent key is empty", () => {
    expect(
      lines(
        toCsv(
          [
            { key: "a", type: "string" },
            { key: "b", type: "string" },
          ],
          [{ b: "x" }],
        ),
      )[1],
    ).toBe(",x");
  });

  test("a column type of a later schema writes primitives as text", () => {
    expect(cellOf("later-type", "x")).toBe("x");
    expect(cellOf("later-type", 7)).toBe("7");
    expect(cellOf("later-type", false)).toBe("false");
  });

  test("a literal dash string is a value, not a missing cell", () => {
    expect(cellOf("string", "—")).toBe("—");
  });
});

describe("csv: formula guard", () => {
  test.each([
    ["=1+1", "'=1+1"],
    ["+81", "'+81"],
    ["-cmd", "'-cmd"],
    ["@SUM(A1)", "'@SUM(A1)"],
    ["\tx", '"\'\tx"'],
    ["\rx", '"\'\rx"'],
    ["\nx", '"\'\nx"'],
    ['=HYPERLINK("u","t")', '"\'=HYPERLINK(""u"",""t"")"'],
    // full-width forms: ＝ U+FF1D, ＋ U+FF0B, － U+FF0D, ＠ U+FF20
    ["＝1+1", "'＝1+1"],
    ["＋81", "'＋81"],
    ["－cmd", "'－cmd"],
    ["＠SUM(A1)", "'＠SUM(A1)"],
  ])("string cell %p is guarded, then quoted if needed", (value, expected) => {
    expect(cellOf("string", value)).toBe(expected);
  });

  test("only the first visible character counts", () => {
    expect(cellOf("string", "a=1")).toBe("a=1");
    expect(cellOf("string", " a=1")).toBe(" a=1");
    for (const blank of [" ", "  ", "\u3000", "\u00a0", "\u200b", "\ufeff", "\u0001"])
      expect(cellOf("string", `${blank}=1`)).toBe(`'${blank}=1`);
  });

  test("headers are guarded too, from the label or the key", () => {
    expect(
      toCsv(
        [
          { key: "a", label: "=SUM(A1)", type: "number" },
          { key: "-delta", type: "number" },
        ],
        [],
      ),
    ).toBe(`${BOM}'=SUM(A1),'-delta\r\n`);
  });

  // W2: every leader, in cells and in headers. TAB, CR and LF also force quotes.
  const leaders = [
    // ASCII
    "=",
    "+",
    "-",
    "@",
    // full-width
    "＝",
    "＋",
    "－",
    "＠",
    // small-form
    "﹦",
    "﹢",
    "﹣",
    "﹫",
    // minus sign
    "−",
  ].map((leader) => [leader, `'${leader}1`] as const);
  const quotedLeaders = ["\t", "\r", "\n"].map((leader) => [leader, `"'${leader}1"`] as const);

  test.each([...leaders, ...quotedLeaders])(
    "a leading %j is guarded in a cell and in a header",
    (leader, written) => {
      expect(cellOf("string", `${leader}1`)).toBe(written);
      expect(toCsv([{ key: "v", label: `${leader}1`, type: "string" }], [])).toBe(
        `${BOM}${written}\r\n`,
      );
    },
  );

  test("numbers are never guarded", () => {
    expect(cellOf("number", -5)).toBe("-5");
    expect(cellOf("later-type", -5)).toBe("-5");
  });

  test.each(["number", "date", "datetime", "boolean"])(
    "a string starting with = in a %s column cannot reach the file unguarded",
    (type) => {
      expect(cellOf(type, "=1+1")).toBe("");
    },
  );

  test("a string in a column of a later type is guarded", () => {
    expect(cellOf("later-type", "=1+1")).toBe("'=1+1");
  });
});

describe("csv: file name", () => {
  test("the block title, else the id", () => {
    expect(csvFileName("Monthly sales", "t1")).toBe("Monthly sales.csv");
    expect(csvFileName("売上一覧", "t1")).toBe("売上一覧.csv");
    expect(csvFileName(undefined, "t1")).toBe("t1.csv");
    expect(csvFileName("", "t1")).toBe("t1.csv");
  });

  test('path separators, control characters and <>:"/\\|?* are removed', () => {
    expect(csvFileName('../a/b\\c<d>e:f"g|h?i*j', "t1")).toBe("abcdefghij.csv");
    expect(csvFileName("a\u0000b\tc\r\nd\u007fe\u0085f", "t1")).toBe("abcdef.csv");
  });

  test("bidi controls and line / paragraph separators are removed", () => {
    expect(csvFileName("invoice\u202Efdp.csv", "t1")).toBe("invoicefdp.csv.csv");
    const rejected = [
      0x061c, 0x200e, 0x200f, 0x2028, 0x2029, 0x202a, 0x202b, 0x202c, 0x202d, 0x202e, 0x2066,
      0x2067, 0x2068, 0x2069,
    ];
    for (const code of rejected) {
      expect(csvFileName(`a${String.fromCodePoint(code)}b`, "t1")).toBe("ab.csv");
    }
    expect(csvFileName(undefined, "t\u202E1")).toBe("t1.csv");
  });

  test("ZWJ and ZWNJ stay: emoji sequences and Persian text need them", () => {
    const family = "\u{1F468}\u200D\u{1F469}\u200D\u{1F467}";
    expect(csvFileName(family, "t1")).toBe(`${family}.csv`);
    const persian = "می\u200Cشود";
    expect(csvFileName(persian, "t1")).toBe(`${persian}.csv`);
  });

  test("nothing left of the title: the id; nothing left of that: table.csv", () => {
    expect(csvFileName("///???", "t:1")).toBe("t1.csv");
    expect(csvFileName("///", "\\*")).toBe("table.csv");
    expect(csvFileName(undefined, "")).toBe("table.csv");
  });

  test("whitespace and dots are trimmed at both ends, in the title and the id", () => {
    expect(csvFileName(" . Q1 report. . ", "t1")).toBe("Q1 report.csv");
    expect(csvFileName("v1.2 final", "t1")).toBe("v1.2 final.csv");
    expect(csvFileName(undefined, " .orders. ")).toBe("orders.csv");
    // after the forbidden characters are gone, not before
    expect(csvFileName("/ .a. /", "t1")).toBe("a.csv");
  });

  test("a blank or dot-only title falls back to the id, then to table.csv", () => {
    expect(csvFileName("   ", "orders")).toBe("orders.csv");
    expect(csvFileName("..", "orders")).toBe("orders.csv");
    expect(csvFileName("..", "..")).toBe("table.csv");
    expect(csvFileName("   ", " . ")).toBe("table.csv");
  });

  test("a title with no visible character falls back to the id", () => {
    for (const unseen of ["\u200B", "\u200D", "\u2060", "\u00AD"]) {
      expect(csvFileName(unseen, "orders")).toBe("orders.csv");
      expect(csvFileName(` . ${unseen}${unseen} .${unseen} `, "orders")).toBe("orders.csv");
    }
    expect(csvFileName("\u200B\u200D\u2060\u00AD", "orders")).toBe("orders.csv");
  });

  test("an id with no visible character gives table.csv", () => {
    expect(csvFileName(undefined, "\u200B")).toBe("table.csv");
    expect(csvFileName("\u2060", " .\u00AD\u200D. ")).toBe("table.csv");
  });

  test("a cut that leaves no visible character counts as nothing left", () => {
    expect(csvFileName(`${"\u200B".repeat(100)}abc`, "orders")).toBe("orders.csv");
    expect(csvFileName(undefined, `${"\u00AD".repeat(100)}abc`)).toBe("table.csv");
  });

  test("invisible characters around visible text stay", () => {
    expect(csvFileName("\u200BQ1\u2060", "t1")).toBe("\u200BQ1\u2060.csv");
  });

  test("the Braille blank U+2800 shows nothing either", () => {
    expect(csvFileName("\u2800", "orders")).toBe("orders.csv");
    expect(csvFileName(" .\u2800\u200B\u2800. ", "orders")).toBe("orders.csv");
    expect(csvFileName(undefined, "\u2800")).toBe("table.csv");
    // next to visible text it stays
    expect(csvFileName("\u2800Q1", "t1")).toBe("\u2800Q1.csv");
  });

  test("trimmed before the cut, and the end again after it", () => {
    expect(csvFileName(`   ${"a".repeat(100)}`, "t1")).toBe(`${"a".repeat(100)}.csv`);
    expect(csvFileName(`${"a".repeat(99)} b`, "t1")).toBe(`${"a".repeat(99)}.csv`);
    expect(csvFileName(`${"a".repeat(99)}.b`, "t1")).toBe(`${"a".repeat(99)}.csv`);
  });

  test("a long run of spaces inside a title does not stall the trim", () => {
    const started = performance.now();
    expect(csvFileName(`a${" ".repeat(100_000)}b`, "t1")).toBe("a.csv");
    expect(performance.now() - started).toBeLessThan(1000);
  });

  test("cut to 100 code points, never splitting a surrogate pair", () => {
    expect(csvFileName("a".repeat(150), "t1")).toBe(`${"a".repeat(100)}.csv`);
    expect(csvFileName(`${"a".repeat(99)}😀b`, "t1")).toBe(`${"a".repeat(99)}😀.csv`);
    expect(csvFileName("😀".repeat(101), "t1")).toBe(`${"😀".repeat(100)}.csv`);
  });

  test("removed characters do not count towards the 100", () => {
    expect(csvFileName(`${"/".repeat(100)}name`, "t1")).toBe("name.csv");
  });
});

// ---------------------------------------------------------------------------------------
// The file of a table block, and the button
// ---------------------------------------------------------------------------------------

type TableProps = {
  columns?: string[];
  totalRow?: { label?: string; values: Record<string, string | number | null> };
  mobile?: "cards";
  csv?: boolean;
};

const columns: Column[] = [
  { key: "id", label: "ID", type: "string" },
  { key: "amount", label: "Amount", type: "number" },
];

function inline(rows: Row[]): InlineDatasetState {
  return {
    kind: "inline",
    status: rows.length ? "ready" : "empty",
    columns,
    rows,
    total: rows.length,
    sort: [],
    setSort() {},
  };
}

const rows: Row[] = [
  { id: "b", amount: 2 },
  { id: "a", amount: -5 },
  { id: "c", amount: 9 },
];

describe("csv: the file of a table block", () => {
  const block = (props?: TableProps, title?: string) => ({
    id: "orders",
    type: "table" as const,
    title,
    dataset: "ds",
    props,
  });

  test("the rows as the data layer gives them: no re-sorting", () => {
    const data: InlineDatasetState = { ...inline(rows), sort: [{ field: "id", dir: "asc" }] };
    expect(csvFile({ block: block(undefined, "Orders"), columns, data })).toEqual({
      filename: "Orders.csv",
      text: `${BOM}ID,Amount\r\nb,2\r\na,-5\r\nc,9\r\n`,
    });
  });

  test("the displayed columns, and the id when there is no title", () => {
    expect(csvFile({ block: block(), columns: [columns[1]!], data: inline(rows) })).toEqual({
      filename: "orders.csv",
      text: `${BOM}Amount\r\n2\r\n-5\r\n9\r\n`,
    });
  });

  test("the total row is never in the file", () => {
    const props: TableProps = { totalRow: { label: "Grand total", values: { amount: 6000 } } };
    const { text } = csvFile({ block: block(props), columns, data: inline(rows) });
    expect(lines(text)).toHaveLength(rows.length + 1);
    expect(text).not.toContain("Grand total");
    expect(text).not.toContain("6000");
  });

  test("inline export is not capped", () => {
    const many = Array.from({ length: 20_000 }, (_, i) => ({ id: `r${i}`, amount: i }));
    const { text } = csvFile({ block: block(), columns, data: inline(many) });
    expect(lines(text)).toHaveLength(20_001);
  });
});

describe("csv: the export button", () => {
  const label = allMessages.en.csvExport;

  function render(
    options: {
      data?: DatasetState;
      props?: TableProps;
      target?: Target;
      tier?: Tier;
      /** `null` leaves the block without a title. */
      title?: string | null;
      /** `null` renders without a render context. */
      csvExport?: boolean | null;
      messages?: typeof allMessages.en;
    } = {},
  ): string {
    const { data = inline(rows), props, target = "screen", tier = "wide" } = options;
    const csvExport = options.csvExport === undefined ? true : options.csvExport;
    const title = options.title === undefined ? "Orders" : (options.title ?? undefined);
    const env: BlockEnvironment = {
      width: { kind: "grid", span: 12 },
      scrollElement: undefined,
      messages: options.messages ?? allMessages.en,
      ...ENV_V03_DEFAULTS,
    };
    const blockProps: BlockComponentProps<TableProps | undefined> = {
      block: { id: "tbl-7f3", type: "table", title, dataset: "ds", props },
      data,
      mode: "dashboard",
      target,
      tier,
      format,
      reportSettled: () => {},
    };
    const table = (
      <BlockEnvironmentContext.Provider value={env}>
        <Table {...blockProps} />
      </BlockEnvironmentContext.Provider>
    );
    if (csvExport === null) return renderToString(table);
    const fakeDocument = { datasets: {}, filters: [] };
    const context = {
      csvExport,
      document: fakeDocument,
      state: {},
    } as unknown as RenderContextValue;
    return renderToString(<RenderContext.Provider value={context}>{table}</RenderContext.Provider>);
  }

  /** The `<button>` that carries the export label, or undefined. */
  const buttonOf = (html: string): string | undefined =>
    html.match(/<button[^>]*>(?:(?!<\/button>).)*<\/button>/g)?.find((b) => b.includes(label));

  test("shown for inline data on screen with csvExport", () => {
    const button = buttonOf(render());
    expect(button).toContain('type="button"');
    expect(button).toContain("min-height:44px");
  });

  test("named after the block title too, so several buttons can be told apart", () => {
    const button = buttonOf(render());
    expect(button).toContain(`aria-label="${label}: Orders"`);
    expect(button).toContain(`>${label}</button>`);
    expect(button).not.toContain("tbl-7f3");
  });

  test("the name comes from the csvExportNamed message, with the title as written", () => {
    const messages = { ...allMessages.en, csvExportNamed: "Export CSV of {title}" };
    const button = buttonOf(render({ messages, title: "$& and {title}" }));
    expect(button).toContain('aria-label="Export CSV of $&amp; and {title}"');
  });

  // Voice control users say what they see, so the name has to start with it.
  test.each(["ja", "en"] as const)("%s: the name starts with the visible label", (language) => {
    const { csvExport, csvExportNamed } = allMessages[language];
    expect(csvExportNamed.startsWith(csvExport)).toBe(true);
    expect(csvExportNamed).toContain("{title}");
  });

  test("no title, or a blank one: no aria-label, and never the block id", () => {
    for (const title of [null, "", "   "]) {
      const button = buttonOf(render({ title }));
      expect(button).toContain(`>${label}</button>`);
      expect(button).not.toContain("aria-label");
      expect(button).not.toContain("tbl-7f3");
    }
  });

  test("csv: true is the same as absent", () => {
    expect(buttonOf(render({ props: { csv: true } }))).toBeDefined();
  });

  test("shown for inline data too, with a place to announce how the export went", () => {
    // There before there is anything to say, or the first message is not announced; empty until a
    // click fails (a failure must show even when the host passes no onError).
    const html = render();
    expect(buttonOf(html)).toContain('type="button"');
    expect(html).toContain('aria-live="polite"');
    expect(html).not.toContain(allMessages.en.csvFailed);
  });

  test("shown for ref data, with a place to announce how the export went", () => {
    const data: DatasetState = {
      kind: "ref",
      status: "ready",
      columns,
      total: rows.length,
      sort: [],
      setSort() {},
      getRow: (i) => ({ state: "loaded", row: rows[i]! }),
      ensureRange() {},
      retry() {},
    };
    const html = render({ data });
    expect(buttonOf(html)).toContain('type="button"');
    expect(buttonOf(html)).toContain('aria-label="Export CSV: Orders"');
    // There before there is anything to say, or the first message is not announced.
    expect(html).toContain('aria-live="polite"');
    expect(render({ data, csvExport: false })).not.toContain(label);
    expect(render({ data, props: { csv: false } })).not.toContain(label);
  });

  test("hidden when csvExport is false", () => {
    expect(render({ csvExport: false })).not.toContain(label);
  });

  test("hidden when the block says csv: false", () => {
    expect(render({ props: { csv: false } })).not.toContain(label);
  });

  test("hidden for print", () => {
    expect(render({ target: "print" })).not.toContain(label);
  });

  test("hidden without a render context", () => {
    expect(render({ csvExport: null })).not.toContain(label);
  });

  test("shown above the card view too", () => {
    const html = render({ tier: "narrow", props: { mobile: "cards" } });
    expect(html).not.toContain("<table");
    expect(buttonOf(html)).toBeDefined();
  });
});

describe("csv: a failed export reaches onError", () => {
  test('as kind "export" (not "render"), with the table block and the cause', () => {
    const cause = new Error("createObjectURL is blocked");
    expect(csvExportErrorEvent("orders", cause)).toEqual({
      kind: "export",
      blockId: "orders",
      error: cause,
    });
  });
});

/** The cells a spreadsheet that splits on `delimiter` alone reads: a quote opens a field at its start only. */
function readWith(delimiter: string, csv: string): string[] {
  const end = `[${delimiter}\\r\\n]`;
  const token = new RegExp(`((?:"(?:[^"]|"")*"?)?[^${delimiter}\\r\\n]*)(?:\\r\\n|${end}|$)`, "g");
  return [...csv.slice(BOM.length).matchAll(token)].map((m) => {
    const raw = m[1] as string;
    const quoted = /^"((?:[^"]|"")*)"?([\s\S]*)$/.exec(raw);
    return quoted ? (quoted[1] as string).replaceAll('""', '"') + (quoted[2] as string) : raw;
  });
}

describe("csv: formula guard", () => {
  const columns: Column[] = [
    { key: "id", type: "string" },
    { key: "v", type: "string" },
    { key: "n", type: "number" },
  ];
  const formula = /^[\s\p{Cc}\u200B-\u200D\u2060]*[=+\-@\uFF1D]/u;
  const liveCells = (csv: string) =>
    [",", ";", "\t"]
      .flatMap((delimiter) => readWith(delimiter, csv))
      .filter((c) => formula.test(c) && !/^-\d+$/.test(c));

  test.each([
    "a;=1+1;b",
    "a\t=1+1\tb",
    "a\n=1+1",
    "a\r\n =1+1",
    'a;"=1+1;b',
    "a; \uFF1D1+1",
    "a;\u3000\u200B@SUM(A1)",
    "a;\t =1+1",
    'a\r\n"; "=1+1',
    "a\r\n\r\n-1+1",
  ])("%j starts no formula inside a column or its label", (value) => {
    expect(liveCells(toCsv(columns, [{ id: "x", v: value, n: -5 }]))).toEqual([]);
    expect(liveCells(toCsv(columns, [{ id: value, v: "x", n: -5 }]))).toEqual([]);
    expect(liveCells(toCsv([columns[0]!, { key: "v", label: value, type: "string" }], []))).toEqual(
      [],
    );
  });

  test("a quote left open in the line before starts no formula in the first column", () => {
    const rows = [
      { id: "x", v: 'a;"', n: 1 },
      { id: "c;=1+1", v: "y", n: 2 },
    ];
    expect(liveCells(toCsv(columns, rows))).toEqual([]);
  });

  test("a negative number of a number column stays a number", () => {
    expect(toCsv(columns, [{ id: "x", v: "y", n: -5 }])).toBe(`${BOM}id,v,n\r\nx,y,-5\r\n`);
  });

  test("a run of delimiters before a sign gets one apostrophe, and keeps its line breaks", () => {
    const written = (value: string) => toCsv([{ key: "v", type: "string" }], [{ v: value }]);
    expect(written("Summary\r\n\r\n- item")).toBe(`${BOM}v\r\n"Summary\r\n\r\n'- item"\r\n`);
    expect(written("a;\t =1")).toBe(`${BOM}v\r\n"a;\t' =1"\r\n`);
  });

  test("text without a formula after a delimiter is written as it is", () => {
    const csv = toCsv(columns, [{ id: "x", v: "a; b\nc\td", n: 1 }]);
    expect(csv).toBe(`${BOM}id,v,n\r\nx,"a; b\nc\td",1\r\n`);
  });
});

describe("csv: a long run of line breaks", () => {
  test("is read once, not once per break", () => {
    const value = `a${"\n".repeat(100_000)}b;${" ".repeat(100_000)}=1`;
    const start = performance.now();
    const written = toCsv(
      [{ key: "a" }, { key: "b" }].map((c) => ({ ...c, type: "string" }) as const),
      [{ a: "x", b: value }],
    );
    expect(performance.now() - start).toBeLessThan(1000);
    expect(written).toContain(`b;'${" ".repeat(100_000)}=1`);
  });
});
