// Row detail of the table block (m3.md 3.11, S3): the expand button, the detail row, and print.
import { describe, expect, test } from "bun:test";
import { renderToString } from "react-dom/server";
import { DetailRow, detailItems } from "../src/blocks/table/detail.tsx";
import { messages as allMessages } from "../src/i18n/index.ts";
import { ROW_HEIGHT_PX, rowHeightPx } from "../src/internal/constants.ts";
import {
  columns,
  count,
  format,
  inline,
  ledger,
  print,
  ref,
  render,
  rowsOf,
  textOf,
} from "./table-harness.tsx";

const rowDetail = { columns: ["cost", "status"] } as const;
const bodyRows = (html: string) => rowsOf(html).filter((r) => !r.includes('scope="col"'));
const toggles = (html: string) => html.match(/<button[^>]*aria-expanded[^>]*>/g) ?? [];

describe("the expand button", () => {
  test("each loaded row has one in its first column: collapsed, named, pointing at its detail", () => {
    const html = render(inline(), { rowDetail });
    const found = toggles(html);
    expect(found).toHaveLength(ledger.length);
    expect(found[0]).toContain('aria-expanded="false"');
    expect(found[0]).toContain('aria-controls="blk-t-detail-0"');
    expect(found[0]).toContain('aria-label="Expand row"');
    expect(found[3]).toContain('aria-controls="blk-t-detail-3"');
    // inside the first cell, which still shows the value
    const first = bodyRows(html)[0]!;
    expect(first.indexOf("<button")).toBeLessThan(first.indexOf("</td>"));
    expect(textOf(first)).toContain("east");
  });

  test("the button is 44px wide and as tall as its row, so it never covers a neighbouring row's button", () => {
    const [first] = toggles(render(inline(), { rowDetail }));
    expect(first).toContain("min-width:44px");
    expect(first).toContain(`height:${ROW_HEIGHT_PX}px`);
    expect(first).not.toContain("min-height");
    expect(first).toContain("inset-block-start:0");
    const [compact] = toggles(render(inline(), { rowDetail }, { density: "compact" }));
    expect(compact).toContain(`height:${rowHeightPx("compact")}px`);
    expect(compact).toContain("inset-block-start:0");
  });

  test("no rowDetail: no button", () => {
    expect(toggles(render(inline()))).toHaveLength(0);
  });

  test("ref rows: loaded rows only (a pending row has nothing to expand)", () => {
    const html = render(
      ref(ledger, {}, (i) => (i < 2 ? { state: "loaded", row: ledger[i]! } : { state: "pending" })),
      { rowDetail },
    );
    expect(toggles(html)).toHaveLength(2);
  });

  test("without a dom id the button names no controlled element", () => {
    const html = render(inline(), { rowDetail }, { domId: undefined });
    expect(toggles(html)[0]).not.toContain("aria-controls");
  });

  test("a frozen first column keeps its frozen markup around the button", () => {
    const html = render(inline(), { rowDetail, frozenColumns: 1 });
    expect(bodyRows(html)[0]).toMatch(/<td[^>]*data-distill-frozen[^>]*><button/);
  });

  test("grouped: the heading rows have no button", () => {
    const html = render(inline(), { rowDetail, groupBy: { field: "region" } });
    expect(toggles(html)).toHaveLength(ledger.length);
  });
});

describe("detailItems", () => {
  test("column name and formatted value for each rowDetail column, in the written order", () => {
    const items = detailItems(ledger[1]!, ["status", "cost"], columns, format);
    expect(items).toEqual([
      { key: "status", label: "Status", text: "late", column: columns[4]! },
      { key: "cost", label: "Cost", text: "$400", column: columns[3]! },
    ]);
  });
  test("a column the dataset does not have is left out", () => {
    expect(detailItems(ledger[0]!, ["nope", "cost"], columns, format).map((i) => i.key)).toEqual([
      "cost",
    ]);
  });
  test("a missing value reads like a missing cell of the table (the formatter's dash)", () => {
    expect(detailItems({}, ["cost"], columns, format)[0]!.text).toBe(
      format.cell(undefined, columns[3]!),
    );
  });
});

describe("DetailRow", () => {
  const items = detailItems(ledger[1]!, ["cost", "status"], columns, format);
  const html = renderToString(
    <table>
      <tbody>
        <DetailRow
          id="blk-t-detail-1"
          items={items}
          columnCount={5}
          rowIndex={5}
          messages={allMessages.en}
          measureIndex={4}
        />
      </tbody>
    </table>,
  );

  test("one cell across the table, with the id the button points at", () => {
    expect(html).toContain('id="blk-t-detail-1"');
    expect(html).toContain('colSpan="5"');
    expect(html).toContain('aria-rowindex="5"');
    expect(html).toContain('data-index="4"');
  });
  test("a definition list of name and value, in a named group", () => {
    expect(html).toMatch(/<div role="group" aria-label="Row detail"/);
    expect(html).toContain("<dl");
    expect(html).toMatch(/<dt[^>]*>Cost<\/dt><dd[^>]*><bdi dir="ltr">\$400<\/bdi><\/dd>/);
    expect(html).toMatch(/<dt[^>]*>Status<\/dt><dd[^>]*>late<\/dd>/);
    expect(count(html, /<dt\b/g)).toBe(2);
  });
});

describe("print", () => {
  const expanded = { columns: ["cost", "status"], print: "expanded" } as const;

  test("hide (the default): no button, no detail", () => {
    const html = render(print(), { rowDetail }, { target: "print" });
    expect(toggles(html)).toHaveLength(0);
    expect(html).not.toContain("<dl");
    const hidden = render(
      print(),
      { rowDetail: { ...rowDetail, print: "hide" } },
      { target: "print" },
    );
    expect(hidden).not.toContain("<dl");
  });

  test("expanded: every row is followed by its detail, as one block that never splits", () => {
    const html = render(print(), { rowDetail: expanded }, { target: "print" });
    expect(count(html, /<dl\b/g)).toBe(ledger.length);
    expect(toggles(html)).toHaveLength(0); // a button means nothing on paper
    // each row and its detail share a tbody that avoids a break
    const groups =
      html.match(/<tbody class="[^"]*break-inside-avoid[^"]*">[\s\S]*?<\/tbody>/g) ?? [];
    expect(groups).toHaveLength(ledger.length);
    for (const group of groups) {
      expect(count(group, /<tr\b/g)).toBe(2);
      expect(group.indexOf("<dl")).toBeGreaterThan(group.indexOf("</tr>"));
    }
    expect(textOf(groups[1]!)).toContain("South Plant");
    expect(textOf(groups[1]!)).toContain("$400");
  });

  test("expanded: detail columns need not be displayed", () => {
    const html = render(
      print(),
      { columns: ["region"], rowDetail: { columns: ["cost"], print: "expanded" } },
      { target: "print" },
    );
    expect(html).toContain("<dt");
    expect(textOf(html)).toContain("$300");
  });

  test("expanded and grouped: a detail stays with its row, after the heading", () => {
    const html = render(
      print(),
      { rowDetail: expanded, groupBy: { field: "region" } },
      { target: "print" },
    );
    const text = textOf(html);
    expect(text.indexOf("east")).toBeLessThan(text.indexOf("North Plant"));
    expect(count(html, /<dl\b/g)).toBe(ledger.length);
  });
});
