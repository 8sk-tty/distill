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

/** A row of cells side by side: it starts at `top` and ends with its longest cell. */
function sideBySide(top: number, ...heights: number[][]): Unit {
  const lanes = heights.map((cell) => {
    let y = top;
    return cell.map((h): Unit => ({ top: y, bottom: (y += h) }));
  });
  return { top, bottom: Math.max(...lanes.map((l) => l.at(-1)!.bottom)), lanes };
}

describe("paginate: a row taller than a page", () => {
  test("a cell that starts further down the row does not move the row, and gets its own page", () => {
    const table = sideBySide(900, [50, 900, 900]);
    const short = (top: number): Unit => ({ top, bottom: top + 40 });
    // Centred and bottom-aligned cells: inside a later page, and across a page break.
    const middle = short(2300);
    const straddling = short(1980);
    // On the row's own page too: the cell is held where it was measured.
    const first = short(940);
    table.lanes!.push([middle], [straddling], [first]);
    const units = [{ top: 0, bottom: 900 }, table];
    const layout = paginate(units, PAGE_H);
    expect(layout.starts).toEqual([]);
    const at = (unit: Unit) => layout.places.find((p) => p.unit === unit);
    expect(at(table)).toBeUndefined();
    expect(at(middle)).toEqual({ unit: middle, paper: 2, offset: 300 });
    expect(at(straddling)).toEqual({ unit: straddling, paper: 2, offset: 0 });
    expect(at(first)).toEqual({ unit: first, paper: 0, offset: 940 });
  });

  test("a lower cell that begins with a tall row moves when the heads of that row would be cut", () => {
    const table = sideBySide(0, [900, 900, 900]);
    // A row just over a page long, whose cells have 50px heads that cross the end of the second page.
    const nested = sideBySide(1980, [50, 960], [50, 960]);
    table.lanes!.push([nested]);
    table.bottom = nested.bottom;
    const layout = paginate([table], PAGE_H);
    expect(layout.places.find((p) => p.unit === nested)).toEqual({
      unit: nested,
      paper: 2,
      offset: 0,
    });
  });

  test("a cell with no pieces is left out", () => {
    const table = sideBySide(0, [600, 600]);
    table.lanes!.push([]);
    const cut = paginate([table], PAGE_H);
    expect(cut.places.map((p) => p.unit)).toEqual([table.lanes![0]![1]!]);
  });

  test("is cut between the pieces of its long cell, and what follows comes after the longest cell", () => {
    const table = sideBySide(100, [300, 300, 300, 300, 300, 300], [200]);
    const units = [{ top: 0, bottom: 100 }, table, { top: 1900, bottom: 2000 }];
    const layout = paginate(units, PAGE_H);
    expect(layout.starts).toEqual([]);
    expect(layout.pages).toBe(2);
    expect(places(units)).toEqual([
      [table.lanes![0]![3], 1, 0],
      [units[2], 1, 900],
    ]);
  });

  test("each long cell is cut on its own", () => {
    const table = sideBySide(0, [600, 600], [400, 400, 400]);
    expect(places([table])).toEqual([
      [table.lanes![0]![1], 1, 0],
      [table.lanes![1]![2], 1, 0],
    ]);
  });

  test("moves whole when the head of a cell does not fit the page it would start on", () => {
    const table = sideBySide(900, [200, 400, 500], [100]);
    const units = [{ top: 0, bottom: 900 }, table];
    expect(paginate(units, PAGE_H).starts).toEqual([{ unit: 1, paper: 1 }]);
    expect(places(units)).toEqual([
      [table, 1, 0],
      [table.lanes![0]![2], 2, 0],
    ]);
  });
});
