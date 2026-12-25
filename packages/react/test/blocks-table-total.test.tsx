// Total row and frozen columns of the table block (ADR 0002 D-1 / D-5).
import { describe, expect, test } from "bun:test";
import type { ReactElement } from "react";
import { renderToString } from "react-dom/server";
import { HEADER_HEIGHT_PX } from "../src/blocks/table/constants.ts";
import { Table } from "../src/blocks/table/index.tsx";
import { frozenColumnCount } from "../src/blocks/table/logic.ts";
import { ScreenTable, type ScreenTableProps } from "../src/blocks/table/screen-table.tsx";
import { showTotalRow } from "../src/blocks/table/total.tsx";
import { createFormatters, messages as allMessages } from "../src/i18n/index.ts";
import { ROW_HEIGHT_PX, VIRTUALIZE_ABOVE_ROWS } from "../src/internal/constants.ts";
import type { BlockEnvironment, Messages, RenderContextValue } from "../src/internal/contracts.ts";
import { RenderContext } from "../src/renderer/context.ts";
import { BlockEnvironmentContext } from "../src/renderer/environment.ts";
import { ENV_V03_DEFAULTS } from "./block-env-defaults.ts";
import type {
  BlockComponentProps,
  Column,
  DatasetState,
  PrintDatasetState,
  RefDatasetState,
  Row,
  RowState,
  Target,
  Tier,
} from "../src/types.ts";

const columns: Column[] = [
  { key: "id", label: "ID", type: "string" },
  {
    key: "amount",
    label: "Amount",
    type: "number",
    format: { style: "currency", maximumFractionDigits: 0 },
  },
  { key: "opened", label: "Opened", type: "datetime" },
  { key: "note", label: "Note", type: "string" },
];
const format = createFormatters({ locale: "en-US", meta: { currency: "USD" } as never });
// What a parsed document always has and the filter lookup reads.
const fakeDocument = { datasets: {}, filters: [] };

type TableProps = {
  columns?: string[];
  totalRow?: { label?: string; values: Record<string, string | number | null> };
  frozenColumns?: number;
};

function render(
  data: DatasetState | undefined,
  props?: TableProps,
  options: {
    messages?: Messages;
    target?: Target;
    context?: boolean;
    tier?: Tier;
    scrollElement?: HTMLElement;
  } = {},
): string {
  const env: BlockEnvironment = {
    width: { kind: "grid", span: 12 },
    scrollElement: options.scrollElement,
    messages: options.messages ?? allMessages.en,
    ...ENV_V03_DEFAULTS,
  };
  const blockProps: BlockComponentProps<TableProps | undefined> = {
    block: { id: "t", type: "table", title: "Orders", dataset: "ds", props },
    data,
    mode: "dashboard",
    target: options.target ?? "screen",
    tier: options.tier ?? "wide",
    format,
    reportSettled: () => {},
  };
  const table = (
    <BlockEnvironmentContext.Provider value={env}>
      <Table {...blockProps} />
    </BlockEnvironmentContext.Provider>
  );
  if (options.context === false) return renderToString(table);
  // The total row only reads `document` and `state` (to ask whether the dataset is filtered).
  const context = { document: fakeDocument, state: {} } as unknown as RenderContextValue;
  return renderToString(<RenderContext.Provider value={context}>{table}</RenderContext.Provider>);
}

const makeRows = (n: number): Row[] =>
  Array.from({ length: n }, (_, i) => ({
    id: `r${i}`,
    amount: i,
    opened: "2026-01-01T00:00:00Z",
    note: "ok",
  }));

function inline(n: number): DatasetState {
  return {
    kind: "inline",
    status: n ? "ready" : "empty",
    columns,
    rows: makeRows(n),
    total: n,
    sort: [],
    setSort() {},
  };
}

function ref(
  over: Partial<RefDatasetState> = {},
  getRow: (i: number) => RowState = (i) => ({ state: "loaded", row: makeRows(i + 1)[i]! }),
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

function print(over: Partial<PrintDatasetState> = {}): PrintDatasetState {
  return {
    kind: "print",
    status: "ready",
    columns,
    rows: makeRows(3),
    total: 3,
    omitted: 0,
    complete: true,
    ...over,
  };
}

const totalRow = { values: { amount: 1234567 } };

const count = (html: string, re: RegExp) => (html.match(re) ?? []).length;
const totalRows = (html: string): string[] =>
  [...html.matchAll(/<tr[^>]*data-distill-total-row[^>]*>[\s\S]*?<\/tr>/g)].map((m) => m[0]);
const cellsOf = (row: string) =>
  [...row.matchAll(/<(td|th)\b([^>]*)>([\s\S]*?)<\/\1>/g)].map((m) => ({
    tag: m[1]!,
    attrs: m[2]!,
    text: m[3]!.replace(/<[^>]*>/g, ""),
  }));
/** Cell texts of the single total row. */
function totalTexts(html: string): string[] {
  const rows = totalRows(html);
  expect(rows).toHaveLength(1);
  return cellsOf(rows[0]!).map((c) => c.text);
}
const frozenCells = (html: string) =>
  [...html.matchAll(/<(?:td|th)\b[^>]*data-distill-frozen[^>]*>/g)].map((m) => m[0]);
const leftOf = (cell: string) => /style="[^"]*inset-inline-start:(\d+)(?:px)?/.exec(cell)?.[1];

describe("showTotalRow", () => {
  test("shown when the document has a total row and the dataset is not filtered", () => {
    expect(showTotalRow(totalRow, false)).toBe(true);
  });
  test("hidden while the dataset is filtered", () => {
    expect(showTotalRow(totalRow, true)).toBe(false);
  });
  test("nothing to show without a total row", () => {
    expect(showTotalRow(undefined, false)).toBe(false);
    expect(showTotalRow(undefined, true)).toBe(false);
  });
});

describe("total row: content", () => {
  test("label (default) in the first column, written values with the column format, blank where nothing is written", () => {
    const html = render(inline(2), { totalRow });
    expect(totalTexts(html)).toEqual(["Total", "$1,234,567", "", ""]);
  });
  test("the default label follows the locale; a written label wins; an empty label is the default", () => {
    expect(totalTexts(render(inline(1), { totalRow }, { messages: allMessages.ja }))[0]).toBe(
      "合計",
    );
    expect(
      totalTexts(render(inline(1), { totalRow: { label: "Grand total", values: {} } }))[0],
    ).toBe("Grand total");
    expect(totalTexts(render(inline(1), { totalRow: { label: "", values: {} } }))[0]).toBe("Total");
  });
  test("the label goes in the first DISPLAYED column and that column's value is not used; hidden columns are not shown", () => {
    const html = render(inline(1), {
      columns: ["amount", "note"],
      totalRow: { values: { amount: 999, note: "all", opened: "2026-05-05T00:00:00Z" } },
    });
    expect(totalTexts(html)).toEqual(["Total", "all"]);
    expect(totalRows(html)[0]).not.toContain("999");
    expect(totalRows(html)[0]).not.toContain("2026");
  });
  test("a value that does not fit the column type, or null, shows as missing", () => {
    const html = render(inline(1), {
      totalRow: { values: { amount: "lots", opened: "soon", note: null } },
    });
    expect(totalTexts(html)).toEqual(["Total", "—", "—", "—"]);
  });
  test("values are looked up as own keys only", () => {
    const odd: Column[] = [
      { key: "id", type: "string" },
      { key: "toString", type: "string" },
      { key: "constructor", type: "number" },
    ];
    const data: DatasetState = {
      kind: "inline",
      status: "ready",
      columns: odd,
      rows: [{ id: "a", toString: "b", constructor: 1 } as unknown as Row],
      total: 1,
      sort: [],
      setSort() {},
    };
    expect(totalTexts(render(data, { totalRow: { values: {} } }))).toEqual(["Total", "", ""]);
  });
  test("the label cell is the row header; text is never rendered as HTML", () => {
    const html = render(inline(1), { totalRow: { label: "<b>x</b>", values: {} } });
    expect(cellsOf(totalRows(html)[0]!)[0]!.tag).toBe("th");
    expect(cellsOf(totalRows(html)[0]!)[0]!.attrs).toContain('scope="row"');
    expect(html).not.toContain("<b>x</b>");
  });
});

describe("total row: screen", () => {
  test("plain table: the last row, not pinned, no aria row numbers", () => {
    const html = render(inline(3), { totalRow });
    const row = totalRows(html)[0]!;
    expect(html.lastIndexOf("<tr")).toBe(html.indexOf(row));
    expect(row).not.toContain("ds:bottom-0");
    expect(row).not.toContain("aria-rowindex");
    expect(html).not.toContain("aria-rowcount");
    expect(html).not.toContain("<tfoot");
  });
  test("virtual inline table: pinned to the bottom and counted by aria-rowcount / aria-rowindex", () => {
    const n = VIRTUALIZE_ABOVE_ROWS + 1;
    const html = render(inline(n), { totalRow });
    expect(html).toContain(`aria-rowcount="${n + 2}"`); // header + rows + total
    const row = totalRows(html)[0]!;
    expect(row).toContain(`aria-rowindex="${n + 2}"`);
    for (const cell of cellsOf(row)) {
      expect(cell.attrs).toContain("ds:sticky");
      expect(cell.attrs).toContain("ds:bottom-0");
      expect(cell.attrs).toContain("ds:bg-card");
    }
  });
  test("ref table: same numbering", () => {
    const html = render(ref(), { totalRow });
    expect(html).toContain('aria-rowcount="100002"');
    expect(totalRows(html)[0]).toContain('aria-rowindex="100002"');
  });
  test("without a total row the count stays rows + header", () => {
    expect(render(ref())).toContain('aria-rowcount="100001"');
  });
  test("not shown while loading, on error or when empty", () => {
    const states: DatasetState[] = [
      inline(0),
      ref({ status: "loading", total: undefined }),
      ref({ status: "error", total: undefined }),
      ref({ status: "empty", total: 0 }),
      print({ status: "loading", rows: [], total: 0 }),
      print({ status: "error", rows: [], total: 0 }),
      print({ status: "empty", rows: [], total: 0 }),
    ];
    for (const data of states) expect(totalRows(render(data, { totalRow }))).toHaveLength(0);
  });
});

describe("total row: print", () => {
  const printed = (data: PrintDatasetState, props: TableProps = { totalRow }) =>
    render(data, props, { target: "print" });

  test("exactly once, after the last row, without <tfoot> and not pinned", () => {
    const html = printed(print());
    expect(totalTexts(html)).toEqual(["Total", "$1,234,567", "", ""]);
    expect(html.indexOf(">r2<")).toBeLessThan(html.indexOf("data-distill-total-row"));
    expect(html).not.toContain("<tfoot");
    expect(html).not.toContain("table-footer-group");
    expect(totalRows(html)[0]).not.toContain("ds:sticky");
    expect(count(html, /<thead/g)).toBe(1);
  });
  test("with truncated rows it sits below the omitted-rows line", () => {
    const html = printed(print({ total: 10, omitted: 7 }));
    const omitted = html.indexOf("7 more rows");
    expect(omitted).toBeGreaterThan(-1);
    expect(totalRows(html)).toHaveLength(1);
    expect(html.indexOf("data-distill-total-row")).toBeGreaterThan(omitted);
  });
  test("one cell per displayed column", () => {
    const html = printed(print(), { columns: ["id", "amount"], totalRow });
    expect(cellsOf(totalRows(html)[0]!)).toHaveLength(2);
  });
});

// There is no DOM here, so a remount cannot be observed. React keeps a subtree (scroll position,
// virtualiser) only while the element type at its root stays the same: compare what ScreenTable
// returns. It is called inside a component so that its hooks are valid.
describe("total row: adding or removing it does not remount the table", () => {
  function returned(over: Partial<ScreenTableProps>, context = true): ReactElement {
    let element: ReactElement | undefined;
    function Probe() {
      element = ScreenTable({
        source: {
          kind: "inline",
          total: 1,
          getRow: () => ({ state: "pending" }),
          ensureRange() {},
          retry() {},
        },
        columns,
        sort: [],
        setSort() {},
        tier: "wide",
        format,
        messages: allMessages.en,
        label: "Orders",
        scrollElement: undefined,
        requestKey: "",
        dataset: "ds",
        ...over,
      });
      return null;
    }
    const value = { document: fakeDocument, state: {} } as unknown as RenderContextValue;
    renderToString(
      context ? (
        <RenderContext.Provider value={value}>
          <Probe />
        </RenderContext.Provider>
      ) : (
        <Probe />
      ),
    );
    return element!;
  }

  test("the same root element type with and without it", () => {
    expect(returned({ totalRow }).type).toBe(returned({}).type);
  });
  test("a table without it needs no render context", () => {
    expect(returned({}, false).type).toBe(returned({}).type);
  });
});

// A page break right before the total would leave it alone on a page, without rows or headers.
describe("total row: print page break", () => {
  const truncated = print({ total: 10, omitted: 7 });
  const totalTable = (html: string) =>
    /<table[^>]*>(?=<tbody><tr[^>]*data-distill-total-row)/.exec(html)![0];
  const omittedLine = (html: string) => /<p[^>]*>(?=7 more rows)/.exec(html)![0];

  test("no break before the total row", () => {
    const html = render(print(), { totalRow }, { target: "print" });
    expect(totalTable(html)).toContain("ds:break-before-avoid");
  });
  test("nor before the omitted-rows line above it, so the last rows and the header come along", () => {
    const html = render(truncated, { totalRow }, { target: "print" });
    expect(totalTable(html)).toContain("ds:break-before-avoid");
    expect(omittedLine(html)).toContain("ds:break-before-avoid");
  });
  test("without a total row the omitted-rows line is unchanged", () => {
    const html = render(truncated, undefined, { target: "print" });
    expect(omittedLine(html)).toBe('<p class="ds:m-0 ds:pt-2 ds:text-sm ds:text-muted-fg">');
  });
});

const scrollerTag = (html: string) => /<div[^>]*data-distill-table-scroller[^>]*>/.exec(html)![0];
/** The narrow tier with a host element that scrolls: the paged table. */
const hostPaged = { tier: "narrow", scrollElement: {} as HTMLElement } as const;

describe("total row: focus is not hidden under the pinned row", () => {
  test("the inner scroller keeps one row of scroll padding at the bottom", () => {
    expect(scrollerTag(render(ref(), { totalRow }))).toContain(
      `scroll-padding-bottom:${ROW_HEIGHT_PX}px`,
    );
  });
  test("only while a total row is pinned", () => {
    expect(render(ref())).not.toContain("scroll-padding-bottom");
    // plain table: the total row is not pinned
    expect(render(inline(3), { totalRow })).not.toContain("scroll-padding");
  });
});

describe("focus is not hidden under the sticky header", () => {
  const padding = `scroll-padding-top:${HEADER_HEIGHT_PX + 1}px`;

  test("the inner scroller always keeps the header's height of scroll padding at the top", () => {
    expect(scrollerTag(render(ref()))).toContain(padding);
    expect(scrollerTag(render(ref(), { totalRow }))).toContain(padding);
    expect(scrollerTag(render(ref(), undefined, { tier: "narrow" }))).toContain(padding);
  });
  test("the other tables have no sticky header, and no top padding", () => {
    expect(render(inline(3))).not.toContain("scroll-padding-top");
    expect(render(ref(), undefined, hostPaged)).not.toContain("scroll-padding-top");
  });
});

describe("focus is not hidden under the frozen columns", () => {
  // widths: opened (datetime) 176, id 120
  const props = { columns: ["opened", "id", "amount"], frozenColumns: 2 };

  test("the plain table and the inner scroller pad their inline start by the frozen width", () => {
    expect(scrollerTag(render(inline(2), props))).toContain("scroll-padding-inline-start:296px");
    expect(scrollerTag(render(ref(), props))).toContain("scroll-padding-inline-start:296px");
  });
  test("only the columns that are in fact frozen count", () => {
    const html = render(inline(1), { columns: ["id", "amount"], frozenColumns: 9 });
    expect(scrollerTag(html)).toContain("scroll-padding-inline-start:120px");
  });
  test("no inline-start padding when nothing is frozen", () => {
    for (const data of [inline(2), ref()]) {
      expect(render(data)).not.toContain("scroll-padding-inline-start");
      expect(render(data, { columns: ["id"], frozenColumns: 1 })).not.toContain(
        "scroll-padding-inline-start",
      );
    }
  });
});

describe("frozen columns are ignored on the narrow tier", () => {
  const props = { frozenColumns: 2, totalRow };
  const narrow = { tier: "narrow" } as const;

  test.each([
    ["plain table", inline(2), narrow],
    ["inner scroller", ref(), narrow],
    ["inner scroller with pending rows", ref({ total: 2 }, () => ({ state: "pending" })), narrow],
    ["host-paged table", ref(), hostPaged],
  ])("%s: no frozen cell, no inline-start padding", (_, data, options) => {
    const html = render(data, props, options);
    expect(html).toContain("data-distill-table-scroller");
    expect(frozenCells(html)).toHaveLength(0);
    expect(html).not.toContain("scroll-padding-inline-start");
  });
  test("the medium tier still freezes", () => {
    const html = render(inline(2), props, { tier: "medium" });
    expect(frozenCells(html).length).toBeGreaterThan(0);
  });
});

describe("frozenColumnCount", () => {
  test("defaults to 0", () => {
    expect(frozenColumnCount(undefined, 4)).toBe(0);
    expect(frozenColumnCount(0, 4)).toBe(0);
  });
  test("counts columns from the left, at most displayed - 1", () => {
    expect(frozenColumnCount(2, 4)).toBe(2);
    expect(frozenColumnCount(3, 4)).toBe(3);
    expect(frozenColumnCount(4, 4)).toBe(3);
    expect(frozenColumnCount(99, 4)).toBe(3);
  });
  test("never negative", () => {
    expect(frozenColumnCount(2, 1)).toBe(0);
    expect(frozenColumnCount(2, 0)).toBe(0);
    expect(frozenColumnCount(-1, 4)).toBe(0);
  });
});

describe("frozen columns", () => {
  test("header and body cells of the first N displayed columns are sticky at the summed column widths", () => {
    // widths: opened (datetime) 176, id 120
    const html = render(inline(2), { columns: ["opened", "id", "amount"], frozenColumns: 2 });
    const cells = frozenCells(html);
    expect(cells).toHaveLength(6); // (1 header + 2 rows) x 2
    expect(cells.map(leftOf)).toEqual(["0", "176", "0", "176", "0", "176"]);
    for (const cell of cells) {
      expect(cell).toContain("ds:sticky");
      expect(cell).toContain("ds:bg-card");
    }
  });
  test("clamped to displayed - 1", () => {
    const html = render(inline(1), { columns: ["id", "amount"], frozenColumns: 9 });
    expect(frozenCells(html)).toHaveLength(2);
  });
  test("each frozen header cell has one z-index class, also in the sticky header", () => {
    const html = render(ref(), { frozenColumns: 1 });
    const header = frozenCells(html)[0]!;
    expect(header.startsWith("<th")).toBe(true);
    expect(header).toContain("ds:top-0");
    expect(count(header, /ds:z-/g)).toBe(1);
  });
  test("pending rows and the total row are frozen too", () => {
    const pending = render(
      ref({ total: 2 }, () => ({ state: "pending" })),
      { frozenColumns: 1 },
    );
    expect(frozenCells(pending)).toHaveLength(3); // header + 2 pending rows

    const withTotal = render(inline(1), { frozenColumns: 2, totalRow });
    const cells = cellsOf(totalRows(withTotal)[0]!);
    expect(cells.map((c) => c.attrs.includes("data-distill-frozen"))).toEqual([
      true,
      true,
      false,
      false,
    ]);
  });
  test("ignored in print", () => {
    const html = render(print(), { frozenColumns: 2, totalRow }, { target: "print" });
    expect(frozenCells(html)).toHaveLength(0);
    expect(html).not.toContain("ds:sticky");
  });
});

// Recorded before the feature existed: 0 / absent must not change the markup. The exceptions since M3: the root of a
// ref (virtual) table holds the empty live region of the retry (D1; it is made focusable only while a retry press
// keeps the focus), a block's header (title and description) carries `data-ds-block-title` (the print rule that keeps it with its block),
// and the table block's own `<table>` carries `data-distill-table` (it tells it from a GFM table inside markdown). A print table whose body is one unit also carries `data-distill-unsplittable` (the last describe in this file).
describe("without the new props the markup is unchanged", () => {
  const small: Column[] = [
    { key: "id", label: "ID", type: "string" },
    { key: "amount", label: "Amount", type: "number" },
  ];
  const data: DatasetState = {
    kind: "inline",
    status: "ready",
    columns: small,
    rows: [{ id: "a", amount: 1 }],
    total: 1,
    sort: [],
    setSort() {},
  };
  const virtual = ref({ columns: small, total: 1 }, () => ({ state: "pending" }));

  test("plain table", () => {
    const html = render(data, undefined, { context: false });
    expect(render(data, { frozenColumns: 0 }, { context: false })).toBe(html);
    expect(html).toMatchInlineSnapshot(
      `"<section aria-labelledby="_R_0_" data-ds-card="" class="ds:flex ds:min-w-0 ds:flex-col ds:gap-[calc(var(--ds-space-unit)*3)] ds:rounded-(--ds-radius) ds:border ds:border-solid ds:border-(color:--ds-border) ds:bg-(--ds-card) ds:p-(--ds-card-padding) ds:text-(color:--ds-card-fg) ds:in-data-[distill-target=print]:rounded-none ds:in-data-[distill-target=print]:border-x-0 ds:in-data-[distill-target=print]:px-0"><header data-ds-block-title="" class="ds:flex ds:flex-col ds:gap-1"><h3 id="_R_0_" class="ds:m-0 ds:text-(length:--ds-h4-size) ds:leading-[var(--ds-heading-line-height,1.375)] ds:font-semibold">Orders</h3></header><div><div tabindex="0" role="region" aria-label="Orders" class="ds:overflow-x-auto ds:focus-visible:outline-2 ds:focus-visible:outline-offset-2 ds:focus-visible:outline-(color:--ds-ring)" data-distill-table-scroller=""><table data-distill-table="" class="ds:m-0 ds:w-full ds:table-fixed ds:border-collapse ds:p-0 ds:text-sm" style="min-width:240px"><colgroup><col style="width:120px"/><col style="width:120px"/></colgroup><thead class="ds:table-header-group"><tr style="height:44px"><th scope="col" class="ds:font-semibold ds:border-0 ds:border-b ds:border-solid ds:border-border ds:text-start ds:p-0" aria-sort="none"><button type="button" aria-label="Sort by ID" class="ds:m-0 ds:flex ds:w-full ds:cursor-pointer ds:appearance-none ds:items-center ds:gap-1 ds:border-0 ds:bg-transparent ds:px-3 ds:py-0 ds:text-inherit ds:[font:inherit] ds:focus-visible:outline-2 ds:focus-visible:-outline-offset-2 ds:focus-visible:outline-(color:--ds-ring) ds:justify-start" style="min-height:44px;height:44px" title="ID"><span class="ds:min-w-0 ds:truncate">ID</span><span aria-hidden="true" class="ds:inline-block ds:w-3 ds:shrink-0"></span></button></th><th scope="col" class="ds:font-semibold ds:border-0 ds:border-b ds:border-solid ds:border-border ds:text-end ds:p-0" aria-sort="none"><button type="button" aria-label="Sort by Amount" class="ds:m-0 ds:flex ds:w-full ds:cursor-pointer ds:appearance-none ds:items-center ds:gap-1 ds:border-0 ds:bg-transparent ds:px-3 ds:py-0 ds:text-inherit ds:[font:inherit] ds:focus-visible:outline-2 ds:focus-visible:-outline-offset-2 ds:focus-visible:outline-(color:--ds-ring) ds:justify-end" style="min-height:44px;height:44px" title="Amount"><span class="ds:min-w-0 ds:truncate">Amount</span><span aria-hidden="true" class="ds:inline-block ds:w-3 ds:shrink-0"></span></button></th></tr></thead><tbody><tr style="height:36px"><td class="ds:truncate ds:px-3 ds:py-0 ds:border-0 ds:border-b ds:border-solid ds:border-border ds:text-start" title="a">a</td><td class="ds:truncate ds:px-3 ds:py-0 ds:border-0 ds:border-b ds:border-solid ds:border-border ds:text-end ds:[font-variant-numeric:tabular-nums]" title="1"><bdi dir="ltr">1</bdi></td></tr></tbody></table></div><span aria-hidden="true" style="display:block;position:relative;height:0;overflow:hidden;visibility:hidden;margin:0;padding:0;border:0;min-height:0;max-height:none;transition:none"><span style="display:block;position:absolute;width:1px;height:var(--distill-row-height);margin:0;padding:0;border:0;min-height:0;max-height:none;transition:none"></span></span></div></section>"`,
    );
  });
  test("virtual table with a sticky header and a pending row", () => {
    const html = render(virtual, undefined, { context: false });
    expect(render(virtual, { frozenColumns: 0 }, { context: false })).toBe(html);
    expect(html).toMatchInlineSnapshot(
      `"<section aria-labelledby="_R_0_" data-ds-card="" class="ds:flex ds:min-w-0 ds:flex-col ds:gap-[calc(var(--ds-space-unit)*3)] ds:rounded-(--ds-radius) ds:border ds:border-solid ds:border-(color:--ds-border) ds:bg-(--ds-card) ds:p-(--ds-card-padding) ds:text-(color:--ds-card-fg) ds:in-data-[distill-target=print]:rounded-none ds:in-data-[distill-target=print]:border-x-0 ds:in-data-[distill-target=print]:px-0"><header data-ds-block-title="" class="ds:flex ds:flex-col ds:gap-1"><h3 id="_R_0_" class="ds:m-0 ds:text-(length:--ds-h4-size) ds:leading-[var(--ds-heading-line-height,1.375)] ds:font-semibold">Orders</h3></header><div class="ds:focus-visible:outline-2 ds:focus-visible:outline-offset-2 ds:focus-visible:outline-(color:--ds-ring) ds:relative"><div tabindex="0" role="region" aria-label="Orders" class="ds:relative ds:overflow-auto ds:[overflow-anchor:none] ds:has-[thead_:focus]:scroll-pt-0! ds:focus-visible:outline-2 ds:focus-visible:outline-offset-2 ds:focus-visible:outline-(color:--ds-ring)" style="max-height:404px;scroll-padding-top:45px" data-distill-table-scroller=""><table data-distill-table="" class="ds:m-0 ds:w-full ds:table-fixed ds:border-collapse ds:p-0 ds:text-sm" style="min-width:240px" aria-rowcount="2"><colgroup><col style="width:120px"/><col style="width:120px"/></colgroup><thead class="ds:table-header-group"><tr aria-rowindex="1" style="height:44px"><th scope="col" class="ds:font-semibold ds:border-0 ds:border-b ds:border-solid ds:border-border ds:text-start ds:sticky ds:top-0 ds:z-10 ds:bg-card ds:p-0" aria-sort="none"><button type="button" aria-label="Sort by ID" class="ds:m-0 ds:flex ds:w-full ds:cursor-pointer ds:appearance-none ds:items-center ds:gap-1 ds:border-0 ds:bg-transparent ds:px-3 ds:py-0 ds:text-inherit ds:[font:inherit] ds:focus-visible:outline-2 ds:focus-visible:-outline-offset-2 ds:focus-visible:outline-(color:--ds-ring) ds:justify-start" style="min-height:44px;height:44px" title="ID"><span class="ds:min-w-0 ds:truncate">ID</span><span aria-hidden="true" class="ds:inline-block ds:w-3 ds:shrink-0"></span></button></th><th scope="col" class="ds:font-semibold ds:border-0 ds:border-b ds:border-solid ds:border-border ds:text-end ds:sticky ds:top-0 ds:z-10 ds:bg-card ds:p-0" aria-sort="none"><button type="button" aria-label="Sort by Amount" class="ds:m-0 ds:flex ds:w-full ds:cursor-pointer ds:appearance-none ds:items-center ds:gap-1 ds:border-0 ds:bg-transparent ds:px-3 ds:py-0 ds:text-inherit ds:[font:inherit] ds:focus-visible:outline-2 ds:focus-visible:-outline-offset-2 ds:focus-visible:outline-(color:--ds-ring) ds:justify-end" style="min-height:44px;height:44px" title="Amount"><span class="ds:min-w-0 ds:truncate">Amount</span><span aria-hidden="true" class="ds:inline-block ds:w-3 ds:shrink-0"></span></button></th></tr></thead><tbody><tr aria-rowindex="2" aria-busy="true" style="height:36px"><td class="ds:truncate ds:px-3 ds:py-0 ds:border-0 ds:border-b ds:border-solid ds:border-border ds:text-start"><span aria-hidden="true" class="ds:block ds:h-3 ds:w-2/3 ds:rounded-sm ds:bg-border ds:motion-safe:animate-pulse"></span></td><td class="ds:truncate ds:px-3 ds:py-0 ds:border-0 ds:border-b ds:border-solid ds:border-border ds:text-end ds:[font-variant-numeric:tabular-nums]"><span aria-hidden="true" class="ds:block ds:h-3 ds:w-2/3 ds:rounded-sm ds:bg-border ds:motion-safe:animate-pulse"></span></td></tr></tbody></table></div><span aria-hidden="true" style="display:block;position:relative;height:0;overflow:hidden;visibility:hidden;margin:0;padding:0;border:0;min-height:0;max-height:none;transition:none"><span style="display:block;position:absolute;width:1px;height:var(--distill-row-height);margin:0;padding:0;border:0;min-height:0;max-height:none;transition:none"></span></span><span aria-live="polite" class="ds:sr-only"></span></div></section>"`,
    );
  });
});

// The printed table block tells the print CSS when its body cannot split (`data-distill-unsplittable` on its own
// `<table>`): `base.css` then keeps the whole card on one page, so the title cannot be left alone above it. A GFM table
// inside markdown is not a table block and never carries it.
describe("print: the table block marks a body that cannot split", () => {
  const printed = (rows: number, props: Record<string, unknown> = {}) =>
    render(print({ rows: makeRows(rows), total: rows }), props as TableProps, { target: "print" });
  const marked = (html: string) => html.includes("data-distill-unsplittable");
  const detail = { columns: ["note"], print: "expanded" };

  test("one row: marked, on the table block's own `<table>`", () => {
    expect(marked(printed(1))).toBe(true);
    expect(/<table data-distill-table="" data-distill-unsplittable=""/.test(printed(1))).toBe(true);
  });

  test("two rows split between the rows: not marked", () => {
    expect(marked(printed(2))).toBe(false);
    expect(marked(printed(3))).toBe(false);
  });

  test("one row with its detail expanded (row and detail are one `<tbody>`): marked", () => {
    expect(marked(printed(1, { columns: ["id", "amount"], rowDetail: detail }))).toBe(true);
  });

  test("two rows with their details expanded split between the two `<tbody>`: not marked", () => {
    expect(marked(printed(2, { columns: ["id", "amount"], rowDetail: detail }))).toBe(false);
  });

  test("one row under a group heading (the heading is kept with the row): marked; two groups: not", () => {
    expect(marked(printed(1, { groupBy: { field: "note" } }))).toBe(true);
    expect(marked(printed(2, { groupBy: { field: "id" } }))).toBe(false);
  });

  test("on screen nothing is marked", () => {
    expect(marked(render(inline(1)))).toBe(false);
  });
});
