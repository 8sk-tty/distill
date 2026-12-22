// Page breaks of the page preview (m4.md 3.7): ADR 0002 D-4 print rules on measured units.
import { describe, expect, test } from "bun:test";
import { paginate, type Unit } from "../src/preview/paginate.ts";

/** Units stacked without gaps, from their heights. */
function stack(...specs: (number | (Omit<Unit, "top" | "bottom"> & { h: number }))[]): Unit[] {
  let top = 0;
  return specs.map((s) => {
    const { h, ...rest } = typeof s === "number" ? { h: s } : s;
    const unit = { ...rest, top, bottom: top + h };
    top += h;
    return unit;
  });
}

const PAGE_H = 1000;
const starts = (units: Unit[]) => paginate(units, PAGE_H).starts.map((s) => s.unit);

describe("paginate", () => {
  test("no units is one page", () => {
    expect(paginate([], PAGE_H)).toEqual({ starts: [], places: [], pages: 1 });
  });

  test("units that fit stay on one page", () => {
    expect(starts(stack(400, 600))).toEqual([]);
  });

  test("a unit that does not fit starts the next page", () => {
    expect(starts(stack(400, 700, 200))).toEqual([1]);
    expect(paginate(stack(400, 700, 200), PAGE_H).pages).toBe(2);
  });

  test("a forced break starts a page; on the first unit it does nothing", () => {
    expect(starts(stack({ h: 100, force: true }, 100, { h: 100, force: true }))).toEqual([2]);
  });

  test("a unit glued to the one before moves with it", () => {
    expect(starts(stack(800, 100, { h: 200, glue: true }))).toEqual([1]);
  });

  test("a glue chain that starts the page is cut where the content no longer fits", () => {
    expect(starts(stack(600, { h: 600, glue: true }))).toEqual([1]);
  });

  test("a unit taller than a page runs over several, and what follows shares its last page", () => {
    const layout = paginate(stack(100, 2500, 100), PAGE_H);
    expect(layout.starts).toEqual([{ unit: 1, paper: 1 }]);
    expect(layout.pages).toBe(4);
  });

  test("a repeated table header takes room on the page the table continues on", () => {
    const row = { h: 300, repeat: 200 };
    expect(starts(stack(1000, row, row, row))).toEqual([1, 3]);
  });

  test("gaps between units count", () => {
    const units = [
      { top: 0, bottom: 500 },
      { top: 600, bottom: 1100 },
    ];
    expect(starts(units)).toEqual([1]);
  });
});

/** Where every moved unit goes, as [unit, paper, offset from the top margin]. */
const places = (units: Unit[]): unknown[][] =>
  paginate(units, PAGE_H).places.map((p) => [p.unit, p.paper, p.offset]);

describe("paginate: after a unit taller than a page", () => {
  test("the next unit is placed where it falls on the last sheet", () => {
    const units = stack(100, 2500, 100);
    expect(places(units)).toEqual([
      [units[1], 1, 0],
      [units[2], 3, 500],
    ]);
  });

  test("a later glued break replaces that place, so a unit is placed once", () => {
    const units = stack(2500, 100, { h: 600, glue: true });
    expect(places(units)).toEqual([[units[1], 3, 0]]);
  });
});
