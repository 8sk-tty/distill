// Columns with `sortable: false` (m10-rc2.md §3.3): no sort control in the header or in the card view's select.
// A sort that is already applied (state, `defaultSort`) stays, and so does its `aria-sort`. A url dataset reaches
// the table in the inline shape with its declared columns; `m10-sortable.spec.ts` runs one through the renderer.
import { describe, expect, test } from "bun:test";
import { renderToString } from "react-dom/server";
import { Table } from "../src/blocks/table/index.tsx";
import { TableElement } from "../src/blocks/table/parts.tsx";
import { createFormatters, messages as allMessages } from "../src/i18n/index.ts";
import type { BlockEnvironment } from "../src/internal/contracts.ts";
import { BlockEnvironmentContext } from "../src/renderer/environment.ts";
import { ENV_V03_DEFAULTS } from "./block-env-defaults.ts";
import type { BlockComponentProps, Column, DatasetState, SortSpec, Tier } from "../src/types.ts";

const columns: Column[] = [
  { key: "id", label: "ID", type: "string", sortable: false },
  { key: "amount", label: "Amount", type: "number" },
  { key: "note", label: "Note", type: "string", sortable: true },
];
const none: Column[] = columns.map((c) => ({ ...c, sortable: false }));
const row = { id: "r0", amount: 1, note: "n" };

const inline = (cols: Column[], sort: SortSpec[]): DatasetState => ({
  kind: "inline",
  status: "ready",
  columns: cols,
  rows: [row],
  total: 1,
  sort,
  setSort() {},
});
const ref = (cols: Column[], sort: SortSpec[]): DatasetState => ({
  kind: "ref",
  status: "ready",
  columns: cols,
  total: 1,
  sort,
  setSort() {},
  getRow: () => ({ state: "loaded", row }),
  ensureRange() {},
  retry() {},
});

function render(data: DatasetState, tier: Tier = "wide") {
  const env: BlockEnvironment = {
    width: { kind: "grid", span: 12 },
    scrollElement: undefined,
    messages: allMessages.en,
    ...ENV_V03_DEFAULTS,
  };
  const props: BlockComponentProps<{ mobile: "cards" }> = {
    block: { id: "t", type: "table", dataset: "ds", props: { mobile: "cards" } },
    data,
    mode: "dashboard",
    target: "screen",
    tier,
    format: createFormatters({ locale: "en-US", meta: {} as never }),
    reportSettled: () => {},
  };
  return renderToString(
    <BlockEnvironmentContext.Provider value={env}>
      <Table {...props} />
    </BlockEnvironmentContext.Provider>,
  );
}

const headersOf = (html: string) =>
  [...html.matchAll(/<th [^>]*>[\s\S]*?<\/th>/g)].map((m) => m[0]);
const optionsOf = (html: string) =>
  [...html.matchAll(/<option [^>]*>([\s\S]*?)<\/option>/g)].map((m) => m[1]);
const selectedOf = (html: string) =>
  [...html.matchAll(/<option [^>]*selected=""[^>]*>([\s\S]*?)<\/option>/g)].map((m) => m[1]);
const arrow = (glyph: string) => new RegExp('<span aria-hidden="true"[^>]*>' + glyph + "</span>");

for (const [kind, make] of [
  ["inline", inline],
  ["ref", ref],
] as const) {
  describe(`${kind}: sortable: false`, () => {
    test("the header is plain text; the other headers are buttons", () => {
      const [id, amount, note] = headersOf(render(make(columns, [])));
      expect(id).not.toContain("<button");
      expect(id).not.toContain("aria-sort");
      expect(id).toContain(">ID</th>");
      expect(amount).toContain("<button");
      expect(note).toContain("<button");
    });

    test("an applied sort on the column keeps aria-sort, with no button", () => {
      const [id] = headersOf(render(make(columns, [{ field: "id", dir: "desc" }])));
      expect(id).toContain('aria-sort="descending"');
      expect(id).not.toContain("<button");
    });

    test("the card select leaves the column out", () => {
      expect(optionsOf(render(make(columns, []), "narrow"))).toEqual([
        "Default order",
        "Amount (ascending)",
        "Amount (descending)",
        "Note (ascending)",
        "Note (descending)",
      ]);
    });

    test("with no column to sort by and no applied sort there is no card select and no header button", () => {
      const cards = render(make(none, []), "narrow");
      expect(cards).toContain("data-distill-card");
      expect(cards).not.toContain("<select");
      expect(render(make(none, []))).not.toContain("<button");
    });

    test("with no column to sort by, an applied sort on one of them still shows the card select", () => {
      const html = render(make(none, [{ field: "id", dir: "asc" }]), "narrow");
      expect(optionsOf(html)).toEqual(["Default order", "ID (ascending)"]);
      expect(selectedOf(html)).toEqual(["ID (ascending)"]);
    });

    test("a sorted heading shows the direction, hidden from the accessibility tree", () => {
      for (const [dir, glyph] of [
        ["asc", "↑"],
        ["desc", "↓"],
      ] as const) {
        const [id] = headersOf(render(make(columns, [{ field: "id", dir }])));
        expect(id).toMatch(arrow(glyph));
        expect(id).toContain("ds:truncate");
        expect(id).toContain(">ID</span>");
      }
    });

    test("the card select shows the applied sort on the column, in that direction only", () => {
      const html = render(make(columns, [{ field: "id", dir: "desc" }]), "narrow");
      expect(optionsOf(html)).toEqual([
        "Default order",
        "ID (descending)",
        "Amount (ascending)",
        "Amount (descending)",
        "Note (ascending)",
        "Note (descending)",
      ]);
      expect(selectedOf(html)).toEqual(["ID (descending)"]);
    });

    test("once another sort applies, the option of the column is gone", () => {
      const html = render(make(columns, [{ field: "amount", dir: "asc" }]), "narrow");
      expect(optionsOf(html)).not.toContain("ID (descending)");
      expect(selectedOf(html)).toEqual(["Amount (ascending)"]);
    });

    test("a sort on a column that is not displayed shows the default choice", () => {
      const html = render(make(columns, [{ field: "other", dir: "asc" }]), "narrow");
      expect(optionsOf(html)).toHaveLength(5);
      expect(selectedOf(html)).toEqual(["Default order"]);
    });
  });
}

test("a wrapped heading keeps the arrow beside the clamped label", () => {
  const html = renderToString(
    <TableElement columns={columns} sort={[{ field: "id", dir: "asc" }]} onSort={() => {}} wrap>
      {null}
    </TableElement>,
  );
  const [id] = headersOf(html);
  expect(id).toContain("ds:line-clamp-6");
  expect(id).toMatch(arrow("↑"));
  expect(id).toContain("ds:shrink-0");
});
