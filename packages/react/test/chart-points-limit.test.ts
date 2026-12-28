import { describe, expect, test } from "bun:test";
import { planSeries } from "../src/blocks/chart/plan.ts";

describe("planSeries: stacked lines", () => {
  test("many series are grouped in time that grows with their number", () => {
    const series = Array.from({ length: 40_000 }, (_, i) => ({ field: `f${i}` }));
    const start = performance.now();
    const plan = planSeries({
      cp: { chartType: "line", stacked: true, series, axes: {} },
      hidden: [],
      columns: [],
    });
    expect(performance.now() - start).toBeLessThan(1_000);
    expect(plan.lineStackGroups).toEqual([series.map((s) => s.field)]);
  }, 60_000);
});
