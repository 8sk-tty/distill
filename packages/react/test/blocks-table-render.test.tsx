import { describe, expect, test } from "bun:test";
import { renderToString } from "react-dom/server";
import { Table } from "../src/blocks/table/index.tsx";
import { registerOmittedUnknown } from "../src/data/columns.ts";
import { decideSettle, requestRows } from "../src/blocks/table/logic.ts";
import {
  DATE_COLUMN_WIDTH_PX,
  DATETIME_COLUMN_WIDTH_PX,
  MIN_COLUMN_WIDTH_PX,
} from "../src/blocks/table/constants.ts";
import { columnWidthPx } from "../src/blocks/table/parts.tsx";
import { ScreenTable, type RowSource } from "../src/blocks/table/screen-table.tsx";
import { createFormatters, messages as allMessages } from "../src/i18n/index.ts";
import { DOM_ROW_MARGIN, ROW_HEIGHT_PX } from "../src/internal/constants.ts";
import type { BlockEnvironment } from "../src/internal/contracts.ts";
import { BlockEnvironmentContext } from "../src/renderer/environment.ts";
import { ENV_V03_DEFAULTS } from "./block-env-defaults.ts";
import type {
  BlockComponentProps,
  Column,
  DatasetState,
  PrintDatasetState,
  RefDatasetState,
  RowState,
  SortSpec,
  Tier,
} from "../src/types.ts";

const columns: Column[] = [
  { key: "id", label: "ID", type: "string" },
  { key: "amount", label: "Amount", type: "number" },
  { key: "note", type: "string" },
];
const format = createFormatters({ locale: "en-US", meta: {} as never });
const messages = allMessages.en;
const env: BlockEnvironment = {
  width: { kind: "grid", span: 12 },
  scrollElement: undefined,
  messages,
  ...ENV_V03_DEFAULTS,
};

function render(
  data: DatasetState | undefined,
  options: {
    fmt?: typeof format;
    tier?: Tier;
    target?: "screen" | "print";
    props?: { columns?: string[] };
    title?: string | undefined;
    description?: string;
    scrollElement?: HTMLElement;
  } = {},
) {
  const settled: string[] = [];
  const props: BlockComponentProps<{ columns?: string[] } | undefined> = {
    block: {
      id: "t",
      type: "table",
      title: "title" in options ? options.title : "Orders",
      description: options.description,
      dataset: "ds",
      props: options.props,
    },
    data,
    mode: "dashboard",
    target: options.target ?? "screen",
    tier: options.tier ?? "wide",
    format: options.fmt ?? format,
    reportSettled: (s) => settled.push(s),
  };
  const html = renderToString(
    <BlockEnvironmentContext.Provider value={env}>
      <Table {...props} />
    </BlockEnvironmentContext.Provider>,
  );
  return { html, settled };
}

const count = (html: string, re: RegExp) => (html.match(re) ?? []).length;
const makeRows = (n: number) =>
  Array.from({ length: n }, (_, i) => ({ id: `r${i}`, amount: i, note: null }));

function inline(n: number, sort: SortSpec[] = []): DatasetState {
  const rows = makeRows(n);
  return {
    kind: "inline",
    status: n ? "ready" : "empty",
    columns,
    rows,
    total: n,
    sort,
    setSort() {},
  };
}

function print(over: Partial<PrintDatasetState> = {}): PrintDatasetState {
  const rows = makeRows(3);
  return {
    kind: "print",
    status: "ready",
    columns,
    rows,
    total: 3,
    omitted: 0,
    complete: true,
    ...over,
  };
}

function ref(
  over: Partial<RefDatasetState> = {},
  getRow: (i: number) => RowState = (i) => ({
    state: "loaded",
    row: { id: `r${i}`, amount: i, note: null },
  }),
): RefDatasetState {
  return {
    kind: "ref",
    status: "ready",
    columns,
    total: 100_000,
    sort: [],
    setSort() {},
    getRow,
    ensureRange() {},
    retry() {},
    ...over,
  };
}

describe("columns and cells", () => {
  test("header = label ?? key, in props.columns order; cells go through format.cell", () => {
    const { html } = render(inline(2), { props: { columns: ["note", "amount", "id"] } });
    const headers = [...html.matchAll(/<th [^>]*>[\s\S]*?<\/th>/g)].map((m) => m[0]);
    expect(headers).toHaveLength(3);
    expect(headers[0]).toContain(">note<");
    expect(headers[1]).toContain(">Amount<");
    expect(headers[2]).toContain(">ID<");
    expect(html).toContain("—"); // null cell through format.cell
  });
  test("without props.columns every data column is shown", () => {
    const { html } = render(inline(1));
    expect(count(html, /<th /g)).toBe(3);
  });
  test("numbers are end aligned with tabular-nums; every cell carries its full text in title; rows have the fixed height", () => {
    const { html } = render(inline(1));
    expect(html).toMatch(
      /<td class="[^"]*ds:text-end[^"]*ds:\[font-variant-numeric:tabular-nums\][^"]*" title="0"><bdi dir="ltr">0<\/bdi><\/td>/,
    );
    expect(html).toContain(`height:${ROW_HEIGHT_PX}px`);
    expect(html).toContain("ds:truncate");
  });
});

describe("sort headers (screen)", () => {
  test("each header is a real button inside the th, aria-sort only on the sorted column", () => {
    const { html } = render(inline(2, [{ field: "amount", dir: "desc" }]));
    expect(count(html, /<th [^>]*><button type="button"/g)).toBe(3);
    expect(count(html, /aria-sort="descending"/g)).toBe(1);
    expect(count(html, /aria-sort="none"/g)).toBe(2);
    expect(html).not.toContain('aria-sort="ascending"');
    expect(html).toMatch(/aria-sort="descending"[^>]*><button/);
  });
  test("a header button is named by messages.sortBy (the visible label stays inside the name)", () => {
    const { html } = render(inline(2));
    expect(html).toContain('aria-label="Sort by ID"');
    expect(html).toContain('aria-label="Sort by Amount"');
    expect(html).toContain('aria-label="Sort by note"'); // no label: the key
  });
  test("a whitespace-only description renders no description element", () => {
    const { html } = render(inline(2), { description: "   " });
    expect(html).not.toContain("<p");
  });
  test("the touch target of a header button is at least 44px", () => {
    expect(render(inline(1)).html).toContain("min-height:44px");
  });
});

describe("inline: plain or virtual rows", () => {
  test("200 rows: plain rows, no virtual markup", () => {
    const { html } = render(inline(200));
    expect(count(html, /<tbody>[\s\S]*<\/tbody>/g)).toBe(1);
    expect(count(html, /<tr[ >]/g)).toBe(201); // header + 200
    expect(html).not.toContain("aria-rowcount");
    expect(html).not.toContain("data-distill-spacer");
  });
  test("201 rows: virtual rows, aria-rowcount counts the header row, spacer keeps the scroll height", () => {
    const { html } = render(inline(201));
    expect(html).toContain('aria-rowcount="202"');
    expect(html).toContain("data-distill-spacer");
    const bodyRows = count(html, /<tr aria-rowindex="\d+" style/g) - 1; // minus the header row
    expect(bodyRows).toBeGreaterThan(0);
    expect(bodyRows).toBeLessThan(201);
    expect(html).toContain('aria-rowindex="2"'); // first body row = index 0 + 2
  });
  test("an inner vertical scroller (focusable, named, bounded) at every tier, narrow included", () => {
    // Fix round 2 (option A): narrow no longer pages with the window; it scrolls inside the block like wide.
    for (const tier of ["wide", "medium", "narrow"] as const) {
      const html = render(inline(300), { tier }).html;
      expect(html, tier).toMatch(
        /<div tabindex="0" role="region" aria-label="Orders" class="[^"]*ds:overflow-auto/,
      );
      expect(html, tier).toContain("max-height:");
      expect(html, tier).toContain("ds:sticky");
    }
  });
  test("no title: the focusable scroll region is still a named region (messages.tableRegion)", () => {
    const { html } = render(inline(3), { title: undefined });
    expect(html).toMatch(/<div tabindex="0" role="region" aria-label="Table"/);
  });
  test("a whitespace-only title does not name the region either", () => {
    expect(render(inline(3), { title: "  " }).html).toMatch(/role="region" aria-label="Table"/);
  });
  test("empty inline data shows messages.empty", () => {
    const { html } = render(inline(0));
    expect(html).toContain(messages.empty);
    expect(html).not.toContain("<table");
  });
  test("undefined data shows messages.error", () => {
    expect(render(undefined).html).toContain(messages.error);
  });
});

describe("date columns keep room on screen (screen only)", () => {
  const dated: Column[] = [
    { key: "id", label: "ID", type: "string" },
    { key: "day", label: "Day", type: "date" },
    { key: "at", label: "At", type: "datetime" },
    { key: "amount", label: "Amount", type: "number" },
  ];
  const rows = [{ id: "a", day: "2026-06-10", at: "2026-06-10T14:30:00+09:00", amount: 1 }];
  const data = (kind: "inline" | "print"): DatasetState =>
    kind === "inline"
      ? { kind: "inline", status: "ready", columns: dated, rows, total: 1, sort: [], setSort() {} }
      : {
          kind: "print",
          status: "ready",
          columns: dated,
          rows,
          total: 1,
          omitted: 0,
          complete: true,
        };

  test("columnWidthPx: a date or datetime column is wider than the minimum, the others get the minimum", () => {
    expect(columnWidthPx({ key: "a", type: "string" })).toBe(MIN_COLUMN_WIDTH_PX);
    expect(columnWidthPx({ key: "a", type: "number" })).toBe(MIN_COLUMN_WIDTH_PX);
    expect(columnWidthPx({ key: "a", type: "date" })).toBe(DATE_COLUMN_WIDTH_PX);
    expect(columnWidthPx({ key: "a", type: "datetime" })).toBe(DATETIME_COLUMN_WIDTH_PX);
    expect(DATE_COLUMN_WIDTH_PX).toBeGreaterThan(MIN_COLUMN_WIDTH_PX);
    expect(DATETIME_COLUMN_WIDTH_PX).toBeGreaterThan(DATE_COLUMN_WIDTH_PX);
  });

  test("the screen table fixes the widths of its date columns with a colgroup and sums the minimum width", () => {
    const { html } = render(data("inline"));
    const cols = html.match(/<col [^>]*>/g) ?? [];
    expect(cols.length).toBe(4);
    expect(cols[0]).toContain(`width:${MIN_COLUMN_WIDTH_PX}px`);
    expect(cols[1]).toContain(`width:${DATE_COLUMN_WIDTH_PX}px`);
    expect(cols[2]).toContain(`width:${DATETIME_COLUMN_WIDTH_PX}px`);
    expect(html).toContain(
      `min-width:${2 * MIN_COLUMN_WIDTH_PX + DATE_COLUMN_WIDTH_PX + DATETIME_COLUMN_WIDTH_PX}px`,
    );
  });

  test("the print table is untouched: no colgroup, no min-width", () => {
    const { html } = render(data("print"), { target: "print", tier: "print" });
    expect(html).not.toContain("<col");
    expect(html).not.toContain("min-width");
  });
});

describe("print variant", () => {
  test("native table with thead, whole rows, no buttons, no sort UI, no scroller", () => {
    const { html } = render(print(), { target: "print", tier: "print" });
    expect(html).toContain("<thead");
    expect(html).toContain("ds:table-header-group");
    expect(count(html, /ds:break-inside-avoid/g)).toBe(3);
    expect(html).not.toContain("<button");
    expect(html).not.toContain("aria-sort");
    expect(html).not.toContain("tabindex");
    expect(html).not.toContain("ds:overflow");
    expect(html).not.toContain("aria-rowcount");
  });
  test("omitted > 0 renders the 「他 N 件」 line from messages.omittedRows", () => {
    const { html } = render(print({ rows: makeRows(2), total: 502, omitted: 500 }), {
      target: "print",
    });
    expect(html).toContain("500 more rows");
  });
  test("a cursor dataset without a total says that rows are omitted, with no count", () => {
    const data = print({ rows: makeRows(2), total: 2, omitted: 1 });
    registerOmittedUnknown(data);
    const { html } = render(data, { target: "print" });
    expect(html).toContain(messages.rowsOmittedUnknown);
    expect(html).not.toContain("1 more row");
  });
  test("the omitted count goes through format.number: digit grouping of the document locale", () => {
    const data = print({ rows: makeRows(2), total: 1_234_567, omitted: 1_234_067 });
    expect(render(data, { target: "print" }).html).toContain("1,234,067 more rows");
    const de = createFormatters({ locale: "de-DE", meta: {} as never });
    const out = render(data, { target: "print", fmt: de }).html;
    expect(out).toContain("1.234.067 more rows");
    expect(out).not.toContain("1234067");
  });
  test("maxRows 0: header and the omitted line, not the empty message", () => {
    const { html } = render(print({ rows: [], total: 1000, omitted: 1000 }), { target: "print" });
    expect(html).toContain("<thead");
    expect(html).toContain("1,000 more rows");
    expect(html).not.toContain(messages.empty);
    expect(count(html, /<tbody>\s*<\/tbody>|<tbody><\/tbody>/g)).toBe(1);
  });
  test("complete === false adds the snapshot note", () => {
    expect(render(print({ complete: false }), { target: "print" }).html).toContain(
      messages.printLoadedRowsOnly,
    );
    expect(render(print(), { target: "print" }).html).not.toContain(messages.printLoadedRowsOnly);
  });
  test("a Ctrl+P snapshot taken before any row was loaded says the rows were not loaded, not a skeleton", () => {
    const { html } = render(print({ status: "loading", complete: false, rows: [], total: 0 }), {
      target: "print",
    });
    expect(html).toContain(messages.printNotLoaded);
    expect(html).not.toContain(messages.loading);
    expect(html).not.toContain('aria-busy="true"');
    expect(html).not.toContain(messages.empty);
  });
  test("empty / loading / error", () => {
    expect(
      render(print({ status: "empty", rows: [], total: 0 }), { target: "print" }).html,
    ).toContain(messages.empty);
    expect(
      render(print({ status: "loading", rows: [], total: 0 }), { target: "print" }).html,
    ).toContain(messages.loading);
    expect(
      render(print({ status: "error", rows: [], total: 0 }), { target: "print" }).html,
    ).toContain(messages.error);
  });
});

describe("ref states", () => {
  test("loading: skeleton, no table", () => {
    const { html } = render(ref({ status: "loading", total: undefined }));
    expect(html).toContain('aria-busy="true"');
    expect(html).not.toContain("<table");
  });
  test("error: message and a retry button that calls data.retry", () => {
    let retried = 0;
    const data = ref({ status: "error", total: undefined, retry: () => retried++ });
    const { html } = render(data);
    expect(html).toContain(messages.error);
    expect(html).toContain(`>${messages.retry}</button>`);
    expect(retried).toBe(0); // render does not call it
    expect(html).not.toContain("<table");
  });
  test("empty", () => {
    const { html } = render(ref({ status: "empty", total: 0 }));
    expect(html).toContain(messages.empty);
    expect(html).not.toContain("<table");
  });
  test("ready: virtual rows over total, never materialising it", () => {
    const { html } = render(ref());
    expect(html).toContain('aria-rowcount="100001"');
    const bodyRows = count(html, /<tr aria-rowindex="\d+" style/g) - 1;
    expect(bodyRows).toBeGreaterThan(0);
    expect(bodyRows).toBeLessThanOrEqual(Math.ceil(404 / ROW_HEIGHT_PX) + 1 + DOM_ROW_MARGIN);
    expect(html).toContain("data-distill-spacer");
  });
  test("ready with a small total is still virtual (aria-rowcount)", () => {
    expect(render(ref({ total: 5 })).html).toContain('aria-rowcount="6"');
  });
  test("row states: loaded -> cells, pending -> skeleton cells, failed -> one error row with retry", () => {
    const data = ref({ total: 6 }, (i) =>
      i < 2
        ? { state: "loaded", row: { id: `r${i}`, amount: i, note: null } }
        : i < 4
          ? { state: "pending" }
          : { state: "failed", error: new Error("x") },
    );
    const { html } = render(data);
    expect(html).toContain(">r0<");
    expect(html).toContain(">r1<");
    expect(count(html, /aria-busy="true"/g)).toBe(2);
    expect(count(html, /data-distill-row-state="failed"/g)).toBe(2);
    expect(count(html, new RegExp(`>${messages.retry}</button>`, "g"))).toBe(2);
    // every row keeps the fixed height
    expect(count(html, new RegExp(`height:${ROW_HEIGHT_PX}px`, "g"))).toBeGreaterThanOrEqual(6);
  });
  test("narrow tier without a scrollElement: the same bounded inner scroller as wide (it scrolls both ways)", () => {
    const { html } = render(ref(), { tier: "narrow" });
    expect(html).toContain("ds:overflow-auto");
    expect(html).toContain("max-height:");
    expect(html).toContain("ds:sticky");
    expect(html).toContain('aria-rowcount="100001"');
  });
  test("narrow tier with a scrollElement: no inner vertical scroller, the host element scrolls", () => {
    const host = { ...env, scrollElement: {} as HTMLElement };
    const html = renderToString(
      <BlockEnvironmentContext.Provider value={host}>
        <Table
          block={{ id: "t", type: "table", title: "Orders", dataset: "ds", props: undefined }}
          data={ref()}
          mode="dashboard"
          target="screen"
          tier="narrow"
          format={format}
          reportSettled={() => {}}
        />
      </BlockEnvironmentContext.Provider>,
    );
    expect(html).toContain("ds:overflow-x-auto");
    expect(html).not.toContain("ds:overflow-auto");
    // Not the max height of the inner scroller (the row height probe resets `max-height:none`).
    expect(html).not.toMatch(/max-height:\d/);
    expect(html).toContain('aria-rowcount="100001"');
  });
});

describe("requestRows (range handed to ensureRange)", () => {
  test("asks for [first, last + 1) of the rendered rows whenever the window moves", () => {
    const asked: [number, number][] = [];
    const ensure = (s: number, e: number) => asked.push([s, e]);
    requestRows(
      ensure,
      Array.from({ length: 30 }, (_, i) => i),
      100_000,
    );
    requestRows(
      ensure,
      Array.from({ length: 31 }, (_, i) => 1000 + i),
      100_000,
    );
    requestRows(ensure, [99_990, 99_991, 99_999], 100_000);
    expect(asked).toEqual([
      [0, 30],
      [1000, 1031],
      [99_990, 100_000],
    ]);
  });
  test("nothing rendered, nothing asked", () => {
    const asked: unknown[] = [];
    expect(requestRows((s, e) => asked.push([s, e]), [], 100)).toBeNull();
    expect(asked).toEqual([]);
  });
});

describe("rendered body and settle status agree (review fix 1)", () => {
  const cases: [string, DatasetState][] = [
    ["ref ready, total 0", ref({ total: 0 })],
    ["ref ready, total unknown", ref({ total: undefined })],
    [
      "inline ready, no rows",
      { kind: "inline", status: "ready", columns, rows: [], total: 0, sort: [], setSort() {} },
    ],
    ["print ready, no rows, total 0", print({ rows: [], total: 0, omitted: 0 })],
    ["print ready, rows missing but total > 0", print({ rows: [], total: 4, omitted: 0 })],
    ["print maxRows 0", print({ rows: [], total: 9, omitted: 9 })],
    ["print snapshot note only", print({ rows: [], total: 9, omitted: 0, complete: false })],
    ["inline rows", inline(3)],
    ["ref ready", ref({ total: 5 })],
  ];
  for (const [name, data] of cases) {
    test(name, () => {
      const loadedRows: RowState[] = [{ state: "loaded", row: { id: "x" } }];
      const settle = decideSettle(data, loadedRows);
      const { html } = render(data, { target: data.kind === "print" ? "print" : "screen" });
      expect(html.includes(messages.empty)).toBe(settle === "empty");
      expect(html.includes("<table")).toBe(settle === "success");
    });
  }
});

describe("aria-rowindex is consistent for loaded, pending and failed rows (review fix 5)", () => {
  const mixed = (i: number): RowState =>
    i === 0
      ? { state: "loaded", row: { id: "a", amount: 1, note: null } }
      : i === 1
        ? { state: "pending" }
        : { state: "failed", error: new Error("x") };
  function screen(total: number, kind: "inline" | "ref") {
    const source: RowSource = { kind, total, getRow: mixed, ensureRange() {}, retry() {} };
    return renderToString(
      <ScreenTable
        source={source}
        columns={columns}
        sort={[]}
        setSort={() => {}}
        tier="wide"
        format={format}
        messages={messages}
        label="Orders"
        scrollElement={undefined}
        requestKey=""
      />,
    );
  }
  test("plain table: no row carries aria-rowindex", () => {
    const html = screen(3, "inline");
    expect(html).toContain('aria-busy="true"'); // the pending row
    expect(html).toContain('data-distill-row-state="failed"');
    expect(html).not.toContain("aria-rowindex");
  });
  test("virtual table: every body row carries it (index + 2)", () => {
    const html = screen(3, "ref");
    const rows = html.match(/<tr [^>]*>/g) ?? [];
    const bodyRows = rows.filter((r) => !r.includes("aria-hidden"));
    expect(bodyRows).toHaveLength(4); // header + 3
    for (const r of bodyRows) expect(r).toContain("aria-rowindex=");
    for (const n of [2, 3, 4]) expect(html).toContain(`aria-rowindex="${n}"`);
  });
});

describe("failed-row retry and a not-yet-attached scroll container (review round 2)", () => {
  test("the failed-row retry button is a 44px touch target without growing the 36px row", () => {
    const data = ref({ total: 3 }, () => ({ state: "failed", error: new Error("x") }));
    const html = render(data).html;
    const button =
      html.match(/<button[^>]*>[^<]*<\/button>/g)?.find((b) => b.includes(messages.retry)) ?? "";
    expect(button).toContain("min-height:44px");
    expect(button).toContain("min-width:44px");
    // 1px less than the row: its border line comes on top of what the cell holds.
    expect(button).toContain(`margin-block:${(ROW_HEIGHT_PX - 1 - 44) / 2}px`);
  });
  test("narrow + scrollElement null: placeholder, no table and nothing mounted", () => {
    const withNull = { ...env, scrollElement: null };
    const html = renderToString(
      <BlockEnvironmentContext.Provider value={withNull}>
        <Table
          block={{ id: "t", type: "table", title: "Orders", dataset: "ds", props: undefined }}
          data={ref()}
          mode="dashboard"
          target="screen"
          tier="narrow"
          format={format}
          reportSettled={() => {}}
        />
      </BlockEnvironmentContext.Provider>,
    );
    expect(html).not.toContain("<table");
    expect(html).toContain('aria-busy="true"');
  });
});

// Checked by `pnpm typecheck`, not at runtime.
describe("Table props", () => {
  test("block.props carries every table prop of the schema", () => {
    type Props = NonNullable<Parameters<typeof Table>[0]["block"]["props"]>;
    const read = (props: Props) => {
      const totalRow: { label?: string | undefined } | undefined = props.totalRow;
      const frozenColumns: number | undefined = props.frozenColumns;
      const mobile: "scroll" | "cards" | undefined = props.mobile;
      const csv: boolean | undefined = props.csv;
      return { totalRow, frozenColumns, mobile, csv };
    };
    const props: Props = {
      totalRow: { label: "Total", values: { amount: 1 } },
      frozenColumns: 1,
      mobile: "cards",
      csv: true,
    };
    expect(read(props)).toEqual(props as ReturnType<typeof read>);
  });
});
