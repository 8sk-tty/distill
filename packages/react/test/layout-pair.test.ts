import { describe, expect, test } from "bun:test";
import { pairForReport } from "../src/layout/index.ts";

type W = "full" | "half";
const items = (spec: string) =>
  [...spec].map((c, i) => ({ item: `${c}${i}`, width: (c === "F" ? "full" : "half") as W }));
const ids = (rows: readonly (readonly string[])[]) => rows.map((r) => r.join("+"));

describe("pairForReport", () => {
  test("pairs halves front to back, two at a time", () => {
    expect(ids(pairForReport(items("HHHH")))).toEqual(["H0+H1", "H2+H3"]);
  });
  test("an odd leftover half stays alone (rendered half width, left)", () => {
    expect(ids(pairForReport(items("HHH")))).toEqual(["H0+H1", "H2"]);
    expect(ids(pairForReport(items("H")))).toEqual(["H0"]);
  });
  test("a full item between two halves breaks the pairing (no jumping over)", () => {
    expect(ids(pairForReport(items("HFH")))).toEqual(["H0", "F1", "H2"]);
    expect(ids(pairForReport(items("HHFHH")))).toEqual(["H0+H1", "F2", "H3+H4"]);
    expect(ids(pairForReport(items("HHHFH")))).toEqual(["H0+H1", "H2", "F3", "H4"]);
  });
  test("full items each get their own row", () => {
    expect(ids(pairForReport(items("FF")))).toEqual(["F0", "F1"]);
  });
  test("empty input", () => {
    expect(pairForReport([])).toEqual([]);
  });
  test("property: order preserved, nothing lost or duplicated, rows hold 1-2 items, pairs are halves only", () => {
    let seed = 12345;
    const rand = () => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff;
    for (let n = 0; n < 300; n++) {
      const len = Math.floor(rand() * 12);
      const input = Array.from({ length: len }, (_, i) => ({
        item: { i },
        width: (rand() < 0.55 ? "half" : "full") as W,
      }));
      const rows = pairForReport(input);
      expect(rows.flat()).toEqual(input.map((x) => x.item));
      const widthOf = new Map(input.map((x) => [x.item, x.width]));
      for (const row of rows) {
        expect(row.length === 1 || row.length === 2).toBe(true);
        if (row.length === 2) for (const it of row) expect(widthOf.get(it)).toBe("half");
      }
      // Greedy: a lone half row is never followed directly by a half (it would have paired).
      for (let r = 0; r + 1 < rows.length; r++) {
        const a = rows[r]!;
        const b = rows[r + 1]!;
        if (a.length === 1 && widthOf.get(a[0]!) === "half")
          expect(widthOf.get(b[0]!)).toBe("full");
      }
    }
  });
});
