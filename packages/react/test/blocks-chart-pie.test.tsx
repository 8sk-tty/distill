// Pie / donut (m3.md 3.10): the slices, the percent (only from `percentField`, never computed), the centre value,
// and the markup of the chart block for them. Pure parts are tested directly, the rest with react-dom/server.
import { describe, expect, test } from "bun:test";
import type { BlockNode } from "@8sk-tty/distill-schema";
import { blockFieldPath } from "../src/blocks/diagnostic-path.ts";
import {
  buildPieSlices,
  pieColorIndices,
  pieSkippedDiagnostic,
} from "../src/blocks/chart/pie-logic.ts";
import { decideChartView, seriesColor } from "../src/blocks/chart/logic.ts";
import { rechartsSupports } from "../src/blocks/chart/registry.ts";
import { createFormatters, getMessages } from "../src/i18n/index.ts";
import { legendButtons, regionColumns, regionRows, renderChart } from "./chart-render-helper.tsx";

const format = createFormatters({ locale: "ja-JP", meta: { title: "t" } as never });
const base = {
  columns: regionColumns,
  x: "region",
  field: "sales",
  percentField: "share" as string | undefined,
  hidden: [] as string[],
  format,
};
const pieProps = {
  chartType: "pie",
  x: "region",
  series: [{ field: "sales" }],
  percentField: "share",
};
const donutProps = {
  ...pieProps,
  chartType: "donut",
  centerValue: { value: 1000, label: "合計", format: { style: "currency", currency: "JPY" } },
};

describe("pie / donut are supported chart types", () => {
  test("the built-in adapter and decideChartView accept them", () => {
    expect(rechartsSupports("pie")).toBe(true);
    expect(rechartsSupports("donut")).toBe(true);
    expect(rechartsSupports("scatter")).toBe(false);
    const data = {
      kind: "inline",
      status: "ready",
      columns: regionColumns,
      rows: regionRows,
    } as never;
    expect(decideChartView({ chartType: "pie", data }).view).toBe("chart");
    expect(decideChartView({ chartType: "donut", data }).view).toBe("chart");
  });
});

describe("buildPieSlices", () => {
  test("one slice per row in row order, with the category as its key", () => {
    const { slices } = buildPieSlices({ ...base, rows: regionRows });
    expect(slices.map((s) => s.key)).toEqual(["東", "西", "北", "南"]);
    expect(slices.map((s) => s.value)).toEqual([400, 300, 180, 120]);
    expect(slices.map((s) => s.index)).toEqual([0, 1, 2, 3]);
  });

  test("keys are unique: the first row of a category keeps the plain key, a repeat gets '#<row index>'", () => {
    const rows = [
      { region: "A", sales: 1, share: 0.1 },
      { region: "A", sales: 2, share: 0.2 },
      { region: "B", sales: 3, share: 0.3 },
      { region: "A", sales: 4, share: 0.4 },
    ];
    const { slices } = buildPieSlices({ ...base, rows });
    expect(slices.map((s) => s.key)).toEqual(["A", "A#1", "B", "A#3"]);
    expect(slices.map((s) => s.label)).toEqual(["A", "A", "B", "A"]);
  });

  test("a null and an empty-string category do not share a key", () => {
    const rows = [
      { region: null, sales: 1, share: 0 },
      { region: "", sales: 2, share: 0 },
    ];
    const { slices } = buildPieSlices({ ...base, rows });
    expect(new Set(slices.map((s) => s.key)).size).toBe(2);
    expect(slices[0]?.key).toBe("");
  });

  test("a generated key never collides with a real category, and keys do not depend on skipped rows", () => {
    const rows = [
      { region: "A", sales: 0, share: 0 },
      { region: "A", sales: 2, share: 0 },
      { region: "A#1", sales: 3, share: 0 },
    ];
    const { slices } = buildPieSlices({ ...base, rows });
    const keys = slices.map((s) => s.key);
    expect(new Set(keys).size).toBe(keys.length);
    // the skipped first row still owns the plain "A": the key of a row does not change when an earlier row is (un)skipped
    expect(keys[0]).toBe("A#1");
    expect(keys[1]).not.toBe("A#1");
  });

  test("hiding one of two same-category slices hides that slice only", () => {
    const rows = [
      { region: "A", sales: 1, share: 0 },
      { region: "A", sales: 2, share: 0 },
      { region: "B", sales: 3, share: 0 },
    ];
    expect(buildPieSlices({ ...base, rows, hidden: ["A"] }).slices.map((s) => s.hidden)).toEqual([
      true,
      false,
      false,
    ]);
    expect(buildPieSlices({ ...base, rows, hidden: ["A#1"] }).slices.map((s) => s.hidden)).toEqual([
      false,
      true,
      false,
    ]);
  });

  test("percent text comes only from percentField, formatted with that column's format", () => {
    const { slices } = buildPieSlices({ ...base, rows: regionRows });
    expect(slices.map((s) => s.percentText)).toEqual(["40%", "30%", "18%", "12%"]);
  });

  test("the percent is NOT computed from the values: a percentField that disagrees is shown as written (R1)", () => {
    const rows = [
      { region: "東", sales: 50, share: 0.9 },
      { region: "西", sales: 50, share: 0.1 },
    ];
    const { slices } = buildPieSlices({ ...base, rows });
    expect(slices.map((s) => s.percentText)).toEqual(["90%", "10%"]);
  });

  test("without percentField there is no percent at all", () => {
    const { slices } = buildPieSlices({ ...base, percentField: undefined, rows: regionRows });
    expect(slices.every((s) => s.percentText === undefined)).toBe(true);
  });

  test("a percent cell that is not a finite number has no percent text", () => {
    const rows = [
      { region: "東", sales: 5, share: null },
      { region: "西", sales: 5, share: "x" },
      { region: "北", sales: 5, share: 0.5 },
    ];
    const { slices } = buildPieSlices({ ...base, rows });
    expect(slices.map((s) => s.percentText)).toEqual([undefined, undefined, "50%"]);
  });

  test("null, 0, negative and non-numeric values are not drawn, and are counted", () => {
    const rows = [
      { region: "a", sales: 10, share: 0.5 },
      { region: "b", sales: null, share: 0 },
      { region: "c", sales: 0, share: 0 },
      { region: "d", sales: -5, share: 0 },
      { region: "e", sales: "7", share: 0 },
      { region: "f", sales: 10, share: 0.5 },
    ];
    const { slices, skipped } = buildPieSlices({ ...base, rows });
    expect(slices.map((s) => s.key)).toEqual(["a", "f"]);
    expect(skipped).toBe(4);
  });

  test("colours are by position among the drawn slices and do not move when a slice is hidden", () => {
    const rows = [
      { region: "a", sales: 10, share: 0.2 },
      { region: "z", sales: 0, share: 0 },
      { region: "b", sales: 20, share: 0.4 },
      { region: "c", sales: 20, share: 0.4 },
    ];
    const open = buildPieSlices({ ...base, rows });
    const hidden = buildPieSlices({ ...base, rows, hidden: ["a"] });
    expect(open.slices.map((s) => s.index)).toEqual([0, 1, 2]);
    expect(hidden.slices.map((s) => s.index)).toEqual([0, 1, 2]);
  });

  test("slices carry their colour index: position over the colour count, cycling", () => {
    const rows = Array.from({ length: 5 }, (_, i) => ({ region: `r${i}`, sales: 1, share: 0 }));
    expect(
      buildPieSlices({ ...base, rows, colorCount: 3 }).slices.map((s) => s.colorIndex),
    ).toEqual([0, 1, 2, 0, 1]);
    expect(buildPieSlices({ ...base, rows }).slices.map((s) => s.colorIndex)).toEqual([
      0, 1, 2, 3, 4,
    ]);
  });

  test("hiding a category marks it hidden and leaves the percent text untouched", () => {
    const { slices } = buildPieSlices({ ...base, rows: regionRows, hidden: ["西"] });
    expect(slices.map((s) => s.hidden)).toEqual([false, true, false, false]);
    expect(slices.map((s) => s.percentText)).toEqual(["40%", "30%", "18%", "12%"]);
  });

  test("a hidden name that is not a category is ignored", () => {
    const { slices } = buildPieSlices({ ...base, rows: regionRows, hidden: ["ghost", "sales"] });
    expect(slices.some((s) => s.hidden)).toBe(false);
  });

  test("a category is matched as a string, so a number category can be hidden by its text", () => {
    const rows = [
      { region: 2024, sales: 5, share: 0.5 },
      { region: 2025, sales: 5, share: 0.5 },
    ];
    const { slices } = buildPieSlices({
      ...base,
      columns: [{ key: "region", label: "年", type: "number" }, ...regionColumns.slice(1)],
      rows,
      hidden: ["2025"],
    });
    expect(slices.map((s) => s.hidden)).toEqual([false, true]);
  });

  test("tooltip texts: category, value (series format > column format) and percent", () => {
    const { slices } = buildPieSlices({
      ...base,
      rows: regionRows,
      valueFormat: { style: "currency", currency: "JPY" },
    });
    expect(slices[0]?.label).toBe("東");
    expect(slices[0]?.valueText).toBe(format.number(400, { style: "currency", currency: "JPY" }));
    expect(slices[0]?.percentText).toBe("40%");
  });

  test("the category is formatted with the x column format (a date column)", () => {
    const { slices } = buildPieSlices({
      ...base,
      columns: [{ key: "region", label: "日", type: "date" }, ...regionColumns.slice(1)],
      rows: [{ region: "2026-01-05", sales: 3, share: 1 }],
    });
    expect(slices[0]?.key).toBe("2026-01-05");
    expect(slices[0]?.label).toBe(format.date("2026-01-05"));
  });
});

describe("pieSkippedDiagnostic (m3.md 3.10: rows that are not drawn)", () => {
  test("no skipped row, no diagnostic", () => {
    expect(pieSkippedDiagnostic("pie", 0)).toBeUndefined();
  });
  // The block does not know its document path: `useBlockDiagnostic` / `blockFieldPath` turn the field below the
  // block into the parser's node path (["root", "children", 0, "props", ...]), so the input carries `field` only.
  test("skipped rows: the code, the field below the block, and a message that names the block and the count", () => {
    const d = pieSkippedDiagnostic("region-share", 3);
    expect(d?.code).toBe("chart_value_skipped");
    expect(d?.field).toEqual(["props", "series", 0, "field"]);
    expect(d?.message).toContain("region-share");
    expect(d?.message).toContain("3");
    expect(d).not.toHaveProperty("path");
  });
  test("the path it ends up with is the parser's node path, never a top-level blocks key", () => {
    const node = (id: string, type: string, path: string) => ({
      status: "ok",
      path,
      block: { id, type },
      children: [],
    });
    const root = {
      ...node("root", "grid", "root"),
      children: [
        node("a", "markdown", "root.children[0]"),
        node("region-share", "chart", "root.children[1]"),
      ],
    } as unknown as BlockNode;
    const d = pieSkippedDiagnostic("region-share", 1);
    expect(blockFieldPath(root, "region-share", ...(d?.field ?? []))).toEqual([
      "root",
      "children",
      1,
      "props",
      "series",
      0,
      "field",
    ]);
  });
  test("buildPieSlices counts null, 0, negative and non-numeric rows as skipped", () => {
    const rows = [
      { region: "東", sales: 400, share: 0.4 },
      { region: "西", sales: 0, share: 0 },
      { region: "北", sales: null, share: 0 },
      { region: "南", sales: -5, share: 0 },
      { region: "中", sales: "x", share: 0 },
    ];
    const r = buildPieSlices({ ...base, rows });
    expect(r.slices.length).toBe(1);
    expect(r.skipped).toBe(4);
  });
});

describe("pieColorIndices (the closing seam of a pie)", () => {
  test("up to as many slices as colours: simply 0, 1, 2 ...", () => {
    expect(pieColorIndices(3, 8)).toEqual([0, 1, 2]);
    expect(pieColorIndices(8, 8)).toEqual([0, 1, 2, 3, 4, 5, 6, 7]);
    expect(pieColorIndices(0, 8)).toEqual([]);
  });
  test("more slices than colours: the last slice never takes the first slice's colour", () => {
    expect(pieColorIndices(9, 8)).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 1]);
    expect(pieColorIndices(4, 3)).toEqual([0, 1, 2, 1]);
    expect(pieColorIndices(17, 8).at(-1)).toBe(1);
  });
  test("only the closing seam is moved: a cycle that ends on another colour is left alone", () => {
    expect(pieColorIndices(10, 8)).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 0, 1]);
    expect(pieColorIndices(5, 3)).toEqual([0, 1, 2, 0, 1]);
  });
  test("neighbours differ everywhere, the closing seam included, for 3 or more colours", () => {
    for (const colors of [3, 4, 5, 8, 12]) {
      for (let n = 2; n <= 40; n += 1) {
        const idx = pieColorIndices(n, colors);
        expect(idx.length).toBe(n);
        for (let i = 1; i < n; i += 1) expect(idx[i]).not.toBe(idx[i - 1]);
        expect(idx[n - 1]).not.toBe(idx[0]);
        expect(Math.max(...idx)).toBeLessThan(colors);
      }
    }
  });
  test("the seam is fixed over the slices that are drawn: hiding slices cannot make the ends match", () => {
    const shown = (n: number, hidden: number[]) =>
      Array.from({ length: n }, (_, i) => !hidden.includes(i));
    // 10 slices on 8 colours: the cycle is [0..7, 0, 1]. Hiding the last leaves slice 8 (colour 0) closing on slice 0.
    expect(pieColorIndices(10, 8, shown(10, [9]))).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 1, 1]);
    // 9 slices, the first hidden: the drawn ends are colours 1 and 0, nothing to fix (the all-visible fix is not applied)
    expect(pieColorIndices(9, 8, shown(9, [0]))).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 0]);
    // only slices 0 and 8 drawn: both are colour 0
    expect(pieColorIndices(9, 8, shown(9, [1, 2, 3, 4, 5, 6, 7]))[8]).toBe(1);
    // nothing hidden is the same as no argument
    expect(pieColorIndices(9, 8, shown(9, []))).toEqual(pieColorIndices(9, 8));
  });
  test("for any hidden set the first and last drawn slices differ (the seam; other gaps are not corrected)", () => {
    for (const colors of [3, 4, 8, 12]) {
      for (let n = 3; n <= 30; n += 1) {
        for (let h = 0; h < n; h += 1) {
          const shown = Array.from({ length: n }, (_, i) => i !== h && i !== (h * 7) % n);
          const idx = pieColorIndices(n, colors, shown);
          const drawn = idx.filter((_, i) => shown[i]);
          if (drawn.length < 2) continue;
          expect(drawn.at(-1)).not.toBe(drawn[0]);
        }
      }
    }
  });
  test("with 1 or 2 colours there is no colour to move to: plain cycling", () => {
    expect(pieColorIndices(3, 2)).toEqual([0, 1, 0]);
    expect(pieColorIndices(3, 1)).toEqual([0, 0, 0]);
  });
});

describe("pie / donut markup", () => {
  test("pie: figure with role=img, data-distill-chart=pie, legend with one button per slice", () => {
    const html = renderChart({
      props: pieProps,
      columns: regionColumns,
      rows: regionRows,
      title: "地域別",
    });
    expect(html).toContain('data-distill-chart="pie"');
    expect(html).toContain('role="img"');
    expect(legendButtons(html).map((b) => b.pressed)).toEqual(["true", "true", "true", "true"]);
  });

  test("percentField: the share is in the legend entry (screen and print), not only in the tooltip", () => {
    const pct = (v: number) => format.number(v, { style: "percent" });
    const screen = renderChart({ props: pieProps, columns: regionColumns, rows: regionRows });
    const items = [
      ...screen.matchAll(/<button\b[^>]*data-distill-legend-item[^>]*>(.*?)<\/button>/g),
    ];
    expect(items.length).toBe(4);
    expect(items[0]?.[1]).toMatch(/<span[^>]*data-distill-legend-detail[^>]*>/);
    expect(items[0]?.[1]).toContain(pct(0.4));
    expect(items[3]?.[1]).toContain(pct(0.12));
    // the visible text is part of the button's name (WCAG 2.5.3)
    expect(legendButtons(screen)[0]?.name).toContain("東");
    expect(legendButtons(screen)[0]?.name).toContain(pct(0.4));
    // print has no tooltip: the share is plain text in the legend
    const print = renderChart({
      props: pieProps,
      columns: regionColumns,
      rows: regionRows,
      target: "print",
    });
    const entries = [...print.matchAll(/<li\b[^>]*data-distill-legend-entry[^>]*>(.*?)<\/li>/g)];
    expect(entries.length).toBe(4);
    for (const [i, share] of [0.4, 0.3, 0.18, 0.12].entries()) {
      expect(entries[i]?.[1]).toContain(pct(share));
    }
  });

  test("no percentField: the legend has no share (it is never computed)", () => {
    const html = renderChart({
      props: { ...pieProps, percentField: undefined },
      columns: regionColumns,
      rows: regionRows,
    });
    expect(html).not.toContain("data-distill-legend-detail");
    expect(legendButtons(html)[0]?.name).not.toMatch(/%/);
  });

  test("duplicate categories: the legend has one button per slice and each is pressed on its own", () => {
    const rows = [
      { region: "A", sales: 1, share: 0 },
      { region: "A", sales: 2, share: 0 },
      { region: "B", sales: 3, share: 0 },
    ];
    const html = renderChart({
      props: pieProps,
      columns: regionColumns,
      rows,
      hiddenSeries: ["A#1"],
    });
    expect(legendButtons(html).map((b) => b.pressed)).toEqual(["true", "false", "true"]);
  });

  test("a single-series pie still gets a legend (the categories); a single-series bar does not", () => {
    const pie = renderChart({ props: pieProps, columns: regionColumns, rows: regionRows });
    expect(legendButtons(pie).length).toBe(4);
    const bar = renderChart({
      props: { chartType: "bar", x: "region", series: [{ field: "sales" }] },
      columns: regionColumns,
      rows: regionRows,
    });
    expect(legendButtons(bar).length).toBe(0);
    expect(bar).not.toContain("data-distill-chart-legend");
  });

  test("legend swatches use --ds-series-N by slice index (no hex, no --ds-chart-N)", () => {
    const html = renderChart({ props: pieProps, columns: regionColumns, rows: regionRows });
    expect(html).toContain("var(--ds-series-1)");
    expect(html).toContain("var(--ds-series-4)");
    expect(html).not.toContain("var(--ds-chart-");
    expect(html).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
  });

  test("nine categories on the 8 default colours: the last swatch is not the first one's colour", () => {
    const rows = Array.from({ length: 9 }, (_, i) => ({ region: `r${i}`, sales: i + 1, share: 0 }));
    const html = renderChart({ props: pieProps, columns: regionColumns, rows });
    const used = [...html.matchAll(/var\(--ds-series-(\d+)\)/g)].map((m) => Number(m[1]));
    expect(used.slice(0, 9)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 2]);
  });

  test("ten categories, the last one hidden: the last drawn swatch is still not the first one's colour", () => {
    const rows = Array.from({ length: 10 }, (_, i) => ({
      region: `r${i}`,
      sales: i + 1,
      share: 0,
    }));
    const html = renderChart({
      props: pieProps,
      columns: regionColumns,
      rows,
      hiddenSeries: ["r9"],
    });
    const used = [...html.matchAll(/var\(--ds-series-(\d+)\)/g)].map((m) => Number(m[1]));
    expect(used.slice(0, 10)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 2, 2]);
  });

  test("the colours cycle over the palette length when the document brings its own palette", () => {
    expect(seriesColor(0, 3)).toBe("var(--ds-series-1)");
    expect(seriesColor(3, 3)).toBe("var(--ds-series-1)");
    expect(seriesColor(8)).toBe("var(--ds-series-1)");
    expect(seriesColor(7)).toBe("var(--ds-series-8)");
    const html = renderChart({
      props: pieProps,
      columns: regionColumns,
      rows: regionRows,
      palette: ["#111111", "#222222"],
    });
    expect(html).toContain("var(--ds-series-2)");
    expect(html).not.toContain("var(--ds-series-3)");
  });

  test("donut: the centre value and its label are text outside the role=img figure", () => {
    const html = renderChart({ props: donutProps, columns: regionColumns, rows: regionRows });
    const centre = /<div[^>]*data-distill-chart-center[^>]*>(.*?)<\/div>/.exec(html);
    expect(centre).not.toBeNull();
    expect(centre?.[1]).toContain(format.number(1000, { style: "currency", currency: "JPY" }));
    expect(centre?.[1]).toContain("合計");
    // not inside the role=img element (it would be flattened into the figure's name)
    const start = html.search(/<div[^>]*role="img"/);
    expect(start).toBeGreaterThanOrEqual(0);
    let depth = 0;
    let end = -1;
    for (const m of html.slice(start).matchAll(/<div\b|<\/div>/g)) {
      depth += m[0] === "</div>" ? -1 : 1;
      if (depth === 0) {
        end = start + m.index + m[0].length;
        break;
      }
    }
    expect(end).toBeGreaterThan(start);
    expect(html.indexOf("data-distill-chart-center")).toBeGreaterThanOrEqual(end);
  });

  test("pie never shows a centre value, even if the props carry one", () => {
    const html = renderChart({
      props: { ...donutProps, chartType: "pie" },
      columns: regionColumns,
      rows: regionRows,
    });
    expect(html).not.toContain("data-distill-chart-center");
  });

  test("the centre value stays when a slice is hidden (it is the document's number, not a sum)", () => {
    const html = renderChart({
      props: donutProps,
      columns: regionColumns,
      rows: regionRows,
      hiddenSeries: ["東"],
    });
    expect(html).toContain(format.number(1000, { style: "currency", currency: "JPY" }));
  });

  test("a null centre value still shows its label and the missing-value mark (schema: number | null)", () => {
    const html = renderChart({
      props: { ...donutProps, centerValue: { value: null, label: "合計" } },
      columns: regionColumns,
      rows: regionRows,
    });
    const centre = /<div[^>]*data-distill-chart-center[^>]*>(.*?)<\/div>/.exec(html);
    expect(centre).not.toBeNull();
    expect(centre?.[1]).toContain(format.number(null));
    expect(centre?.[1]).toContain("合計");
  });

  test("a centre value that is not a number or null (missing, a string) draws no centre", () => {
    for (const centerValue of [{ label: "合計" }, { value: "1000", label: "合計" }, "x"]) {
      const html = renderChart({
        props: { ...donutProps, centerValue },
        columns: regionColumns,
        rows: regionRows,
      });
      expect(html).not.toContain("data-distill-chart-center");
    }
  });

  test("the centre value is named for a screen reader: label, else the centreValueLabel message", () => {
    const msg = getMessages("ja-JP").centerValueLabel;
    const noLabel = renderChart({
      props: { ...donutProps, centerValue: { value: 1000 } },
      columns: regionColumns,
      rows: regionRows,
    });
    const centre = /<div[^>]*data-distill-chart-center[^>]*>(.*?)<\/div>/.exec(noLabel);
    expect(centre?.[1]).toMatch(new RegExp('<span class="ds:sr-only">' + msg + "</span>"));
    // the figure is linked to it, so its description is read with the figure
    const id = /<div[^>]*\bid="([^"]+)"[^>]*data-distill-chart-center/.exec(noLabel)?.[1];
    expect(id).toBeDefined();
    expect(/<div[^>]*role="img"[^>]*>/.exec(noLabel)?.[0]).toContain(
      'aria-describedby="' + id + '"',
    );
    // with a label, the label already says what the number is
    const labelled = renderChart({ props: donutProps, columns: regionColumns, rows: regionRows });
    expect(labelled).not.toContain(msg);
  });

  test("a donut without centerValue has no centre element", () => {
    const html = renderChart({
      props: { ...donutProps, centerValue: undefined },
      columns: regionColumns,
      rows: regionRows,
    });
    expect(html).not.toContain("data-distill-chart-center");
  });

  test("rows that are all 0 / null leave nothing to draw: the empty view and an empty settle, not 'all hidden'", () => {
    const html = renderChart({
      props: pieProps,
      columns: regionColumns,
      rows: [
        { region: "a", sales: 0, share: 0 },
        { region: "b", sales: null, share: 0 },
      ],
    });
    expect(html).toContain(getMessages("ja-JP").empty);
    expect(html).not.toContain(getMessages("ja-JP").allSeriesHidden);
    expect(html).toContain('data-distill-settled="empty"');
    expect(legendButtons(html).length).toBe(0);
    expect(html).not.toContain("<ul");
  });

  test("decideChartView: nothing drawable is empty, and wins over all-hidden; error and unsupported still win over it", () => {
    const data = {
      kind: "inline",
      status: "ready",
      columns: regionColumns,
      rows: regionRows,
    } as never;
    expect(decideChartView({ chartType: "pie", data, nothingToDraw: true })).toEqual({
      view: "empty",
      settle: "empty",
    });
    expect(
      decideChartView({ chartType: "pie", data, nothingToDraw: true, allHidden: true }).view,
    ).toBe("empty");
    expect(decideChartView({ chartType: "scatter", data, nothingToDraw: true }).view).toBe("error");
  });

  test("slices that exist but are all hidden are still 'all hidden' (nothing to draw is only for no slices)", () => {
    const html = renderChart({
      props: pieProps,
      columns: regionColumns,
      rows: regionRows,
      hiddenSeries: ["東", "西", "北", "南"],
    });
    expect(html).toContain(getMessages("ja-JP").allSeriesHidden);
    expect(html).toContain('data-distill-settled="success"');
    expect(legendButtons(html).length).toBe(4);
  });

  test("unsupported types stay unsupported (scatter)", () => {
    const html = renderChart({
      props: { chartType: "scatter", x: "region", series: [{ field: "sales" }] },
      columns: regionColumns,
      rows: regionRows,
    });
    expect(html).toContain('data-distill-settled="error"');
  });
});
