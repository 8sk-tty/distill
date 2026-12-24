/** Tables in slides (m4.md §3.2): computed height and splitting by rows. */
import { describe, expect, test } from "bun:test";
import type { TableFacts } from "../src/slides/plan/index.ts";
import { codes, ids, md, parts, plan, section, switchOf, table } from "./slides-plan-helpers.ts";

// Untitled table: 34 (card) + 44 (header row) + rows × 36; titled: 34 more.
const facts = (rows: number, extra: Partial<TableFacts> = {}) => ({
  tables: () => ({ rows, omitted: 0, filtered: false, ...extra }),
});
const ranges = (result: ReturnType<typeof plan>) =>
  result.slides.flatMap((s) => s.items.flatMap((i) => (i.table ? [i.table] : [])));
const total = { totalRow: { values: { n: 1 } } };

describe("table height and placement", () => {
  test("title + header row + rows × row height", () => {
    expect(plan([table("t")], facts(5)).slides[0]!.items[0]!.height).toBe(34 + 44 + 5 * 36);
    expect(plan([table("t", { title: "T" })], facts(5)).slides[0]!.items[0]!.height).toBe(
      34 + 34 + 44 + 5 * 36,
    );
  });

  test("the CSV button bar of a screen table takes 52px of the slide", () => {
    const result = plan([table("t")], facts(5, { toolbar: true }));
    expect(result.slides[0]!.items[0]!.height).toBe(34 + 44 + 5 * 36 + 52);
  });

  test("a table that fits a fresh slide moves whole", () => {
    const result = plan([md("a"), table("t")], { heights: { a: 300 }, ...facts(10) });
    expect(ids(result)).toEqual([["a"], ["t"]]);
    expect(ranges(result)).toEqual([
      { start: 0, end: 10, last: true, showTotal: false, totalHidden: false, omitted: 0 },
    ]);
  });

  test("a longer table starts in the remaining room and repeats over slides", () => {
    const result = plan([md("a"), table("t")], { heights: { a: 200 }, ...facts(30) });
    // Room after `a`: 536 - 216 = 320 → (320 - 78) / 36 = 6 rows; a fresh slide holds 12.
    expect(ids(result)).toEqual([["a", "t"], ["t"], ["t"]]);
    expect(ranges(result).map((r) => [r.start, r.end, r.last])).toEqual([
      [0, 6, false],
      [6, 18, false],
      [18, 30, true],
    ]);
    expect(parts(result)).toEqual(["1/3", "2/3", "3/3"]);
  });

  test("with room for fewer than 3 rows it starts on the next slide", () => {
    const result = plan([md("a"), table("t")], { heights: { a: 340 }, ...facts(30) });
    expect(ids(result)[0]).toEqual(["a"]);
    expect(ranges(result)[0]).toMatchObject({ start: 0, end: 12 });
  });

  test("a continuation never gets fewer than 3 rows", () => {
    const result = plan([table("t")], facts(13));
    expect(ranges(result).map((r) => r.end - r.start)).toEqual([10, 3]);
  });

  test("total and omitted rows only on the last slide, and they take room", () => {
    const result = plan([table("t", {}, total)], facts(30, { omitted: 7 }));
    const slides = ranges(result);
    expect(slides.map((r) => r.showTotal)).toEqual([false, false, true]);
    expect(slides.map((r) => r.omitted)).toEqual([0, 0, 7]);
    for (const slide of result.slides) expect(slide.items[0]!.height).toBeLessThanOrEqual(536);
    expect(slides.at(-1)!.end).toBe(30);
    expect(slides.every((r) => r.end > r.start)).toBe(true);
  });

  test("the total is hidden while a filter is bound", () => {
    const result = plan([table("t", {}, total)], facts(3, { filtered: true }));
    expect(ranges(result)[0]).toMatchObject({ showTotal: false, totalHidden: true });
    expect(result.slides[0]!.items[0]!.height).toBe(34 + 44 + 3 * 36);
  });

  test("an empty table keeps one line", () => {
    const result = plan([table("t")], facts(0));
    expect(result.slides[0]!.items[0]!.height).toBe(34 + 44 + 36);
    expect(ranges(result)[0]).toMatchObject({ start: 0, end: 0, last: true });
  });

  test("an empty text is planned at its wrapped height, with the message's padding", () => {
    const short = plan([table("t")], facts(0, { emptyText: "No data" }));
    // 24px above and under one 20px line.
    expect(short.slides[0]!.items[0]!.height).toBe(34 + 44 + 48 + 20);

    const emptyText = "該当する注文はありません。".repeat(20).slice(0, 200);
    const third = { layout: { colSpan: 4 } };
    const result = plan([table("t", third), md("a", third), md("b", third), md("under")], {
      heights: { a: 10, b: 10, under: 10 },
      ...facts(0, { emptyText }),
    });
    const item = result.slides[0]!.items[0]!;
    const lines = Math.ceil(200 / Math.floor((item.width - 34) / 14));
    expect(lines).toBeGreaterThan(5);
    expect(item.height).toBe(34 + 44 + 48 + lines * 20);
    expect(codes(result)).toEqual([]);
  });

  test("a table with no facts (failed) is planned at the fallback height and not split", () => {
    const result = plan([table("t")], { tables: () => undefined });
    expect(result.slides[0]!.items[0]!.height).toBe(240);
    expect(ranges(result)).toEqual([]);
  });

  test("a table sharing a row is not split", () => {
    const half = { layout: { colSpan: 6 } };
    const result = plan([table("t", half), md("a", half)], { heights: { a: 10 }, ...facts(30) });
    expect(result.slides).toHaveLength(1);
    expect(codes(result)).toEqual(["slide_block_overflow:t"]);
  });

  test("a table that is not split still carries its flags", () => {
    const half = { layout: { colSpan: 6 } };
    const filtered = facts(2, { filtered: true, omitted: 4 });
    const slice = {
      start: 0,
      end: 2,
      last: true,
      showTotal: false,
      totalHidden: true,
      omitted: 4,
    };
    const shared = plan([table("t", half, total), md("a", half)], filtered);
    expect(ranges(shared)).toEqual([slice]);
    const columns = plan(
      [
        section("s", [md("a"), table("t", {}, total)], {
          layout: { slides: { template: "two-column" } },
        }),
      ],
      filtered,
    );
    expect(ranges(columns)).toEqual([slice]);
  });

  test("splits inside a nested section and as the selected switch candidate", () => {
    const nested = plan([section("s", [section("n", [table("t")])])], facts(30));
    expect(nested.slides.length).toBeGreaterThan(1);
    expect(nested.slides[0]!.items[0]!.headings.map((h) => h.block.id)).toEqual(["n"]);
    expect(nested.slides[1]!.items[0]!.headings).toEqual([]);
    const picked = plan([switchOf("w", [table("t")])], facts(30));
    expect(ids(picked).every((slide) => slide[0] === "t")).toBe(true);
    expect(picked.slides.length).toBeGreaterThan(1);
  });
});
