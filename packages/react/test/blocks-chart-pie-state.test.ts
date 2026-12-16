// M3 T3b carry-over from T3a: `series_state_invalid` for pie / donut. `renderer/state.ts` cannot know the slice keys
// (they come from the rows), so the chart reports the `hiddenSeries[blockId]` values that match no row once its rows
// are known. The pure rule is here; the emission through `useBlockDiagnostic` is checked in the browser (charts-ii.spec.ts).
import { describe, expect, test } from "bun:test";
import { buildPieSlices, pieStateDiagnostics } from "../src/blocks/chart/pie-logic.ts";
import { createFormatters } from "../src/i18n/index.ts";
import { regionColumns } from "./chart-render-helper.tsx";

const format = createFormatters({ locale: "en-US", meta: { title: "t" } as never });
const build = (rows: Record<string, unknown>[], hidden: string[] = []) =>
  buildPieSlices({
    columns: regionColumns,
    rows: rows as never,
    x: "region",
    field: "sales",
    percentField: undefined,
    hidden,
    format,
  });

describe("buildPieSlices exposes the key of every row", () => {
  test("skipped rows keep their key (decided over all rows)", () => {
    const { rowKeys } = build([
      { region: "東", sales: 3 },
      { region: "西", sales: 0 },
      { region: "東", sales: 2 },
    ]);
    expect(rowKeys).toEqual(["東", "西", "東#2"]);
  });
});

describe("pieStateDiagnostics", () => {
  const keys = ["東", "西", "東#2"];
  test("every hidden name is a key: nothing to report", () => {
    expect(pieStateDiagnostics("share", ["東", "東#2"], keys)).toEqual([]);
  });
  test("a name of a row that exists but was left out of the pie is still a known key", () => {
    expect(pieStateDiagnostics("share", ["西"], keys)).toEqual([]);
  });
  test("one diagnostic per unknown value, in the order given, each at its own field", () => {
    const ds = pieStateDiagnostics("share", ["東", "北", "南", "北"], keys);
    expect(ds.map((d) => d.code)).toEqual(["series_state_invalid", "series_state_invalid"]);
    expect(ds.map((d) => d.field)).toEqual([
      ["props", "x", "北"],
      ["props", "x", "南"],
    ]);
  });
  test("the message names the state entry and the unknown value, and never builds a state path", () => {
    const [d] = pieStateDiagnostics("share", ["北"], keys);
    expect(d?.message).toContain('state.hiddenSeries["share"]');
    expect(d?.message).toContain('"北"');
    expect(d?.field[0]).not.toBe("state");
  });
  test("a value that only looks like a key of an inherited property is unknown, not a crash", () => {
    const ds = pieStateDiagnostics("share", ["__proto__", "constructor", "toString"], keys);
    expect(ds).toHaveLength(3);
  });
  test("no rows known yet (no keys): nothing is reported", () => {
    expect(pieStateDiagnostics("share", ["北"], [])).toEqual([]);
  });
});
