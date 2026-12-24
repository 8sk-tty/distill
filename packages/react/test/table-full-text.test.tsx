// Text cut with "…" (design v1/m8.md 3.10): the A4 print wraps it, the screen and slides keep "…", and
// the press box for touch and pen leaves nothing in server markup. Presses are e2e/tests/m8-full-text.spec.ts.
import { describe, expect, test } from "bun:test";
import { TableSlide } from "../src/blocks/table/slide.tsx";
import { placeBox } from "../src/ui/full-text.ts";
import type { Column, Row } from "../src/types.ts";
import { inline, print, render, rowsOf } from "./table-harness.tsx";

const long = "a text that is much too long for its column";
const columns: Column[] = [
  { key: "region", label: "Region", type: "string" },
  { key: "note", label: "A long header", type: "string" },
  { key: "sales", label: "Sales", type: "number" },
];
const rows: Row[] = [{ region: "east", note: long, sales: 1200 }];
const props = {
  groupBy: { field: "region", subtotals: [{ group: "east", values: { note: long, sales: 1 } }] },
  totalRow: { label: "Total", values: { note: long, sales: 1 } },
};
const printed = () => render(print(rows, { columns }), props, { target: "print" });

/** The class and title of each cell of `html`. */
const cells = (html: string) =>
  [...html.matchAll(/<(t[hd])\b([^>]*)>/g)].map(([, tag, attrs]) => ({
    tag,
    classes: /class="([^"]*)"/.exec(attrs!)?.[1] ?? "",
    title: /title="([^"]*)"/.exec(attrs!)?.[1],
  }));
const isNumber = (c: { classes: string }) => c.classes.includes("tabular-nums");
const isHeader = (row: string) => row.includes('scope="col"');

describe("print: the whole text", () => {
  test("headers, group rows, text cells and total rows wrap, long unbroken strings too", () => {
    const all = rowsOf(printed());
    expect(all.length).toBe(4); // header, group, data, total
    for (const row of all)
      for (const cell of cells(row)) {
        if (isNumber(cell) && !isHeader(row)) continue;
        expect(cell.classes).not.toContain("ds:truncate");
        expect(cell.classes).toContain("ds:wrap-anywhere");
        expect(cell.classes).toContain("ds:whitespace-normal");
      }
  });

  test("a heading without subtotals wraps in its span", () => {
    const html = render(
      print(rows, { columns }),
      { groupBy: { field: "region" } },
      { target: "print" },
    );
    expect(html).toMatch(/<span class="[^"]*ds:wrap-anywhere[^"]*"[^>]*>east<\/span>/);
  });

  test("a whole text has no title; a number cell keeps its own", () => {
    for (const row of rowsOf(printed()))
      for (const cell of cells(row)) {
        if (isNumber(cell) && !isHeader(row)) expect(cell.title).toBeDefined();
        else expect(cell.title).toBeUndefined();
      }
  });

  test("number cells keep one line, tabular digits and their alignment", () => {
    const numbers = rowsOf(printed())
      .filter((row) => !isHeader(row))
      .flatMap(cells)
      .filter(isNumber);
    expect(numbers.length).toBe(3);
    for (const cell of numbers) {
      expect(cell.classes).toContain("ds:truncate");
      expect(cell.classes).toContain("ds:text-end");
    }
  });
});

// A4 portrait is 718 px wide: 8 equal columns leave 65 px of text each, 9 leave 55 px.
describe("print: columns too narrow to wrap", () => {
  const texts = (count: number): Column[] =>
    Array.from({ length: count }, (_, i) => ({
      key: i === 0 ? "region" : i === 1 ? "note" : `c${i}`,
      label: `Header ${i}`,
      type: "string",
    }));
  const printedWith = (cols: Column[], extra: object = {}) =>
    render(print(rows, { columns: cols }), { ...props, ...extra }, { target: "print" });
  const expectOneLine = (html: string) => {
    const all = rowsOf(html);
    expect(all.length).toBe(4);
    for (const row of all)
      for (const cell of cells(row)) {
        expect(cell.classes).toContain("ds:truncate");
        expect(cell.classes).not.toContain("ds:wrap-anywhere");
        // a sparkline or an empty total has no text, and so nothing to name
        if (isHeader(row)) expect(cell.title).toBeDefined();
      }
  };

  test("56 px of text or more wraps; less keeps the whole table on one line with its title", () => {
    expect(printedWith(texts(8))).toContain("ds:wrap-anywhere");
    const narrow = printedWith(texts(9));
    expectOneLine(narrow);
    expect(narrow).toContain(`title="${long}"`);
  });

  test("a heading that spans the narrow table still wraps", () => {
    const html = printedWith(texts(9), { groupBy: { field: "region" }, totalRow: undefined });
    expect(html).toMatch(/<span class="[^"]*ds:wrap-anywhere[^"]*"[^>]*>east<\/span>/);
  });

  test("the fixed sparkline columns take their width first", () => {
    const sparklines = ["s1", "s2", "s3"].map((key) => ({ key, columns: ["x", "y"] }));
    const all: Column[] = [...texts(5), { key: "x", type: "number" }, { key: "y", type: "number" }];
    const shown = (count: number) =>
      render(
        print(rows, { columns: all }),
        { columns: [...texts(count).map((c) => c.key), "s1", "s2", "s3"], sparklines },
        { target: "print" },
      );
    expect(shown(4)).toContain("ds:wrap-anywhere");
    // 8 equal columns would be wide enough; 5 beside 3 figures are not
    expect(shown(5)).not.toContain("ds:wrap-anywhere");
  });
});

describe("the screen and slides keep …", () => {
  for (const [name, html] of [
    ["screen", () => render(inline(rows, columns), props)],
    [
      "slides in print",
      () => render(print(rows, { columns }), props, { component: TableSlide, target: "print" }),
    ],
  ] as const) {
    test(name, () => {
      const out = html();
      expect(out).not.toContain("ds:wrap-anywhere");
      expect(out).toContain(`title="${long}"`);
    });
  }

  test("server markup holds nothing of the press box", () => {
    expect(render(inline(rows, columns), props)).not.toContain("data-distill-full-text");
  });
});

describe("where the box goes", () => {
  const view = { left: 0, top: 0, width: 400, height: 600 };
  const size = { width: 200, height: 100 };
  const anchor = { left: 50, right: 150, top: 100, bottom: 130 };

  test("under the text, from its start edge", () => {
    expect(placeBox(anchor, size, view, "ltr")).toEqual({ left: 50, top: 134 });
    expect(placeBox({ ...anchor, left: 250, right: 350 }, size, view, "rtl")).toEqual({
      left: 150,
      top: 134,
    });
  });

  test("above the text when there is no room below", () => {
    expect(placeBox({ ...anchor, top: 540, bottom: 570 }, size, view, "ltr").top).toBe(436);
  });

  test("inside the viewport on every side", () => {
    expect(placeBox({ ...anchor, left: 350, right: 450 }, size, view, "ltr").left).toBe(192);
    expect(placeBox({ ...anchor, left: -40, right: 40 }, size, view, "rtl").left).toBe(8);
    expect(placeBox({ ...anchor, top: 20, bottom: 590 }, size, view, "ltr").top).toBe(8);
  });

  test("relative to the visible part of a zoomed page", () => {
    const zoomed = { left: 100, top: 200, width: 200, height: 300 };
    expect(placeBox(anchor, size, zoomed, "ltr")).toEqual({ left: 92 + 16, top: 208 });
  });
});
