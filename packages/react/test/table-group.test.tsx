// Grouping of the table block (m3.md 3.11): heading rows with subtotals on inline data, the group value on the
// first row only on ref data, and what print does with them.
import { describe, expect, test } from "bun:test";
import type { BlockNode } from "@8sk-tty/distill-schema";
import { groupDiagnostics } from "../src/blocks/table/diagnostics.ts";
import { ROW_HEIGHT_PX } from "../src/internal/constants.ts";
import type { Row } from "../src/types.ts";
import { inline, ledger, print, ref, render, rowsOf, textOf } from "./table-harness.tsx";

const groupBy = { field: "region" } as const;
const withSubtotals = {
  field: "region",
  subtotals: [
    { group: "east", values: { sales: 2000, cost: 700 } },
    { group: "west", values: { sales: 1350 } },
  ],
} as const;

const headings = (html: string) =>
  rowsOf(html).filter((r) => r.includes("data-distill-group-heading"));
const dataRows = (html: string) =>
  rowsOf(html).filter(
    (r) => !r.includes("data-distill-group-heading") && !r.includes("data-distill-total-row"),
  );
// the tbody rows only (the header row is not a data row)
const bodyRows = (html: string) => dataRows(html).filter((r) => !r.includes('scope="col"'));

describe("inline: heading rows", () => {
  test("one heading per group, in front of its rows, and every data row is still drawn", () => {
    const html = render(inline(), { groupBy });
    expect(headings(html)).toHaveLength(4);
    expect(bodyRows(html)).toHaveLength(ledger.length);
    const order = rowsOf(html)
      .slice(1) // header row
      .map((r) => (r.includes("data-distill-group-heading") ? textOf(r).trim() : "row"));
    expect(order).toEqual([
      "east",
      "row",
      "row",
      "north",
      "row",
      "south",
      "row",
      "west",
      "row",
      "row",
    ]);
  });

  test("the heading is a th scope=rowgroup spanning every column (no subtotal), at the row height", () => {
    const [first] = headings(render(inline(), { groupBy }));
    expect(first).toContain('<th scope="rowgroup" colSpan="5"');
    expect(first).toContain(`height:${ROW_HEIGHT_PX}px`);
  });

  test("the heading cell does not clip, so its sticky text can follow a sideways scroll", () => {
    const [first] = headings(render(inline(), { groupBy }));
    const th = first!.slice(first!.indexOf("<th"), first!.indexOf(">", first!.indexOf("<th")));
    // overflow: hidden on the cell would make the cell the text's scroll container (it never scrolls)
    expect(th).not.toContain("ds:truncate");
    expect(th).toContain("ds:overflow-visible");
    expect(first).toContain("ds:sticky");
  });

  test("the group value is formatted by its column, whether or not that column is shown", () => {
    const html = render(inline(), { groupBy: { field: "sales" }, columns: ["region", "site"] });
    expect(textOf(headings(html)[0]!)).toContain("$1,200");
  });

  test("no groupBy: no heading and no rowgroup cell", () => {
    const html = render(inline());
    expect(html).not.toContain("data-distill-group-heading");
    expect(html).not.toContain('scope="rowgroup"');
  });

  test("a group with a subtotal shows it under its columns, formatted like the total row", () => {
    const [east, north] = headings(render(inline(), { groupBy: withSubtotals }));
    expect(textOf(east!)).toContain("$2,000");
    expect(textOf(east!)).toContain("$700");
    expect(east).toContain('<th scope="rowgroup"');
    expect(east).not.toContain('colSpan="5"');
    expect(east).toContain('<bdi dir="ltr">$2,000</bdi>');
    // north has none: a plain full-width heading
    expect(north).toContain('colSpan="5"');
    expect(textOf(north!)).not.toContain("$");
  });

  test("a subtotal written for the first column shows next to the group label (the label does not replace it)", () => {
    const html = render(inline(), { groupBy: withSubtotals, columns: ["sales", "region", "cost"] });
    const east = headings(html)[0]!;
    const th = east.slice(east.indexOf("<th"), east.indexOf("</th>"));
    expect(th).toContain("east");
    expect(th).toContain("$2,000");
    expect(th).toContain('<bdi dir="ltr">$2,000</bdi>');
    // a group whose subtotal has no value for the first column keeps the label alone
    const west = headings(html)[3]!;
    const westTh = west.slice(west.indexOf("<th"), west.indexOf("</th>"));
    expect(westTh).toContain("west");
    expect(westTh).toContain("$1,350");
    const plain = headings(render(inline(), { groupBy: withSubtotals }))[0]!;
    expect(plain.slice(plain.indexOf("<th"), plain.indexOf("</th>"))).not.toContain("$");
  });

  test("a filter on the dataset hides the subtotals (the written values no longer match the rows)", () => {
    const html = render(inline(), { groupBy: withSubtotals }, { filtered: true });
    expect(headings(html)).toHaveLength(4);
    expect(html).not.toContain("$2,000");
    expect(html).not.toContain("$1,350");
  });

  test("the total row still follows the last group", () => {
    const html = render(inline(), { groupBy, totalRow: { values: { sales: 4250 } } });
    const rows = rowsOf(html);
    expect(rows.at(-1)).toContain("data-distill-total-row");
  });
});

describe("inline, virtual: a heading is a row of the virtual list", () => {
  const many: Row[] = Array.from({ length: 300 }, (_, i) => ({
    region: `g${String(Math.floor(i / 3)).padStart(3, "0")}`,
    site: `s${i}`,
    sales: i,
    cost: i,
    status: "ok",
  }));

  test("aria-rowcount counts the headings, and aria-rowindex numbers rows and headings alike", () => {
    const html = render(inline(many), { groupBy });
    // 300 rows + 100 headings + the header row
    expect(html).toContain('aria-rowcount="401"');
    const first = rowsOf(html)
      .slice(1, 4)
      .map((r) => /aria-rowindex="(\d+)"/.exec(r)?.[1]);
    expect(first).toEqual(["2", "3", "4"]);
    expect(headings(html)[0]).toContain('aria-rowindex="2"');
  });

  test("the total row comes after every heading and row", () => {
    const html = render(inline(many), { groupBy, totalRow: { values: { sales: 1 } } });
    expect(html).toContain('aria-rowcount="402"');
    expect(rowsOf(html).at(-1)).toContain('aria-rowindex="402"');
  });
});

describe("ref: no heading rows, the value shows on the first row of a group", () => {
  test("only the first row of each group has the group value; its neighbours are blank", () => {
    const html = render(ref(), { groupBy });
    expect(headings(html)).toHaveLength(0);
    expect(html).not.toContain('scope="rowgroup"');
    const regionCells = bodyRows(html).map((r) => /<td[^>]*>([^<]*)<\/td>/.exec(r)?.[1]);
    expect(regionCells).toEqual(["east", "", "north", "south", "west", ""]);
  });

  test("an unloaded neighbour does not hide the value", () => {
    const html = render(
      ref(ledger, {}, (i) =>
        i === 1 ? { state: "pending" } : { state: "loaded", row: ledger[i] as Row },
      ),
      { groupBy },
    );
    const loaded = bodyRows(html).filter((r) => !r.includes("aria-busy"));
    const cells = loaded.map((r) => /<td[^>]*>([^<]*)<\/td>/.exec(r)?.[1]);
    // row 2 (north) follows a pending row: shown; row 0 shows; row 5 follows a loaded west: blank
    expect(cells).toContain("east");
    expect(cells).toContain("north");
  });

  test("a blank group cell keeps its title empty (nothing to read out twice)", () => {
    const html = render(ref(), { groupBy });
    const second = bodyRows(html)[1]!;
    expect(second).toContain('title=""');
  });

  test("without groupBy ref rows show every value", () => {
    const html = render(ref());
    const regionCells = bodyRows(html).map((r) => /<td[^>]*>([^<]*)<\/td>/.exec(r)?.[1]);
    expect(regionCells).toEqual(["east", "east", "north", "south", "west", "west"]);
  });
});

describe("print", () => {
  test("headings are drawn and must stay with their first row; rows keep their own no-break", () => {
    const html = render(print(), { groupBy: withSubtotals }, { target: "print" });
    const heads = headings(html);
    expect(heads).toHaveLength(4);
    expect(html).toContain("ds:break-after-avoid");
    expect(textOf(heads[0]!)).toContain("$2,000");
    expect(bodyRows(html)).toHaveLength(ledger.length);
  });

  test("a ref dataset prints no heading rows and no subtotals (as on screen); the value shows on the first row of a group", () => {
    const html = render(
      print(),
      { groupBy: withSubtotals },
      { target: "print", datasetType: "ref" },
    );
    expect(headings(html)).toHaveLength(0);
    expect(html).not.toContain('scope="rowgroup"');
    expect(html).not.toContain("$2,000");
    const regionCells = bodyRows(html).map((r) => /<td[^>]*>([^<]*)<\/td>/.exec(r)?.[1]);
    expect(regionCells).toEqual(["east", "", "north", "south", "west", ""]);
  });

  test("a ref snapshot with only the loaded rows (complete: false) shows every group value: a gap cannot be compared", () => {
    const html = render(
      print(ledger, { complete: false }),
      { groupBy },
      { target: "print", datasetType: "ref" },
    );
    expect(headings(html)).toHaveLength(0);
    const regionCells = bodyRows(html).map((r) => /<td[^>]*>([^<]*)<\/td>/.exec(r)?.[1]);
    expect(regionCells).toEqual(["east", "east", "north", "south", "west", "west"]);
  });

  test("a print table's omitted-row note still counts data rows only", () => {
    const html = render(print(ledger, { omitted: 7 }), { groupBy }, { target: "print" });
    expect(html).toContain("7");
    expect(headings(html)).toHaveLength(4);
  });
});

describe("groupDiagnostics (what the block reports)", () => {
  // The table is the first child of a grid, which is the second child of the root: the parser's
  // diagnostic path for it is ["root", "children", 1, "children", 0, ...].
  const ok = (id: string, path: string, children: BlockNode[] = []): BlockNode =>
    ({ status: "ok", path, block: { id, type: "grid" }, children }) as unknown as BlockNode;
  const root = ok("root", "root", [
    ok("other", "root.children[0]"),
    ok("g", "root.children[1]", [ok("t", "root.children[1].children[0]")]),
  ]);
  const base = { blockId: "t", root };
  const TABLE = ["root", "children", 1, "children", 0];

  test("a replica of a repeat, which is not in the document: at the replica's own path", () => {
    const at = (n: number) =>
      groupDiagnostics({
        blockId: `rep#${n + 1}`,
        root,
        replicaPath: `root.children[0].replicas[${n}]`,
        kind: "ref",
        grouped: true,
        unmatched: [],
      })[0]!.path;
    expect(at(1)).toEqual(["root", "children", 0, "replicas", 1, "props", "groupBy"]);
    expect(at(0)).not.toEqual(at(1));
  });

  test("ref data with a groupBy: table_group_ref_limited, at the node path of the groupBy", () => {
    const out = groupDiagnostics({ ...base, kind: "ref", grouped: true, unmatched: [] });
    expect(out.map((d) => d.code)).toEqual(["table_group_ref_limited"]);
    expect(out[0]).toMatchObject({ severity: "warning", category: "semantic", blockId: "t" });
    expect(out[0]!.path).toEqual([...TABLE, "props", "groupBy"]);
  });
  test("inline data with a groupBy and every subtotal matched: nothing", () => {
    expect(groupDiagnostics({ ...base, kind: "inline", grouped: true, unmatched: [] })).toEqual([]);
  });
  test("each subtotal without a row: table_subtotal_unmatched, naming the group", () => {
    const out = groupDiagnostics({
      ...base,
      kind: "inline",
      grouped: true,
      unmatched: [
        { index: 1, group: "mars" },
        { index: 3, group: null },
      ],
    });
    expect(out.map((d) => d.code)).toEqual([
      "table_subtotal_unmatched",
      "table_subtotal_unmatched",
    ]);
    expect(out[0]!.message).toContain("mars");
    expect(out[1]!.message).toContain("null");
    expect(out[0]!.path).not.toEqual(out[1]!.path); // `report` dedupes by code and path
    // the path walks the document: `subtotals` is an array, so the entry is its index
    expect(out[0]!.path).toEqual([...TABLE, "props", "groupBy", "subtotals", 1]);
    expect(out[1]!.path).toEqual([...TABLE, "props", "groupBy", "subtotals", 3]);
  });
  test("the path starts at the root of the document, never at a made-up `blocks`", () => {
    const out = groupDiagnostics({
      ...base,
      kind: "ref",
      grouped: true,
      unmatched: [{ index: 0, group: "x" }],
    });
    for (const d of out) expect(d.path[0]).toBe("root");
  });
  test("two tables never share a path (report() removes repeats by code + path)", () => {
    const two = ok("root", "root", [ok("t", "root.children[0]"), ok("u", "root.children[1]")]);
    const path = (blockId: string) =>
      groupDiagnostics({ blockId, root: two, kind: "ref", grouped: true, unmatched: [] })[0]!.path;
    expect(path("t")).not.toEqual(path("u"));
  });
  test("a table with no document root to look in: the path is the field below the block", () => {
    const out = groupDiagnostics({
      blockId: "t",
      root: undefined,
      kind: "ref",
      grouped: true,
      unmatched: [],
    });
    expect(out[0]!.path).toEqual(["props", "groupBy"]);
  });
  test("no groupBy: nothing, whatever the data", () => {
    expect(groupDiagnostics({ ...base, kind: "ref", grouped: false, unmatched: [] })).toEqual([]);
  });
  test("print data reports nothing (the screen tree reports it)", () => {
    expect(
      groupDiagnostics({
        ...base,
        kind: "print",
        grouped: true,
        unmatched: [{ index: 0, group: "x" }],
      }),
    ).toEqual([]);
  });
});
