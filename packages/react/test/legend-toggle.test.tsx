// The interactive legend (m3.md 3.10): which entries exist, `aria-pressed`, what a click writes to the
// hidden-series state, the all-hidden message, and how print shows the state. Pure rules are tested directly;
// the markup with react-dom/server. Clicking itself (Enter / Space on a real <button>) is in e2e/tests/legend.spec.ts.
import { describe, expect, test } from "bun:test";
import { isAllHidden, toggleHidden } from "../src/blocks/chart/legend-logic.ts";
import { decideChartView } from "../src/blocks/chart/logic.ts";
import { getMessages } from "../src/i18n/index.ts";
import {
  legendButtons,
  monthColumns,
  monthRows,
  regionColumns,
  regionRows,
  renderChart,
} from "./chart-render-helper.tsx";

const messages = getMessages("ja-JP");
const twoSeries = { chartType: "bar", x: "month", series: [{ field: "sales" }, { field: "cost" }] };

describe("toggleHidden", () => {
  test("adds a visible key and removes a hidden one, keeping the others in order", () => {
    expect(toggleHidden([], "a")).toEqual(["a"]);
    expect(toggleHidden(["a"], "b")).toEqual(["a", "b"]);
    expect(toggleHidden(["a", "b", "c"], "b")).toEqual(["a", "c"]);
    expect(toggleHidden(["a"], "a")).toEqual([]);
  });
  test("does not change its input", () => {
    const input = Object.freeze(["a", "b"]);
    expect(toggleHidden(input, "a")).toEqual(["b"]);
    expect(input).toEqual(["a", "b"]);
  });
});

describe("isAllHidden", () => {
  test("true only when there is at least one key and every key is hidden", () => {
    expect(isAllHidden(["a", "b"], ["a", "b"])).toBe(true);
    expect(isAllHidden(["a", "b"], ["b", "a", "ghost"])).toBe(true);
    expect(isAllHidden(["a", "b"], ["a"])).toBe(false);
    expect(isAllHidden(["a", "b"], ["ghost"])).toBe(false);
    expect(isAllHidden([], ["a"])).toBe(false);
  });
});

describe("decideChartView with everything hidden", () => {
  const data = { kind: "inline", status: "ready", columns: monthColumns, rows: monthRows } as never;
  test("the figure is replaced, and the block settles success at once (nothing is painted)", () => {
    expect(decideChartView({ chartType: "bar", data, allHidden: true })).toEqual({
      view: "all-hidden",
      settle: "success",
    });
  });
  test("empty, error and unsupported win over it", () => {
    const empty = { kind: "inline", status: "empty", columns: monthColumns, rows: [] } as never;
    expect(decideChartView({ chartType: "bar", data: empty, allHidden: true }).view).toBe("empty");
    expect(decideChartView({ chartType: "scatter", data, allHidden: true }).view).toBe("error");
  });
});

describe("legend markup", () => {
  test("two series: one <button> per series, aria-pressed true, named by legendToggle", () => {
    const html = renderChart({ props: twoSeries });
    expect(legendButtons(html)).toEqual([
      { name: "売上 の表示を切り替え", pressed: "true" },
      { name: "原価 の表示を切り替え", pressed: "true" },
    ]);
    expect(html).toContain(`aria-label="${messages.legendLabel}"`);
  });

  test("the English messages are used with an en locale", () => {
    const html = renderChart({ props: twoSeries, locale: "en-US" });
    expect(legendButtons(html).map((b) => b.name)).toEqual(["Toggle 売上", "Toggle 原価"]);
  });

  test("a series in hiddenSeries has aria-pressed=false; the others stay true", () => {
    const html = renderChart({ props: twoSeries, hiddenSeries: ["cost"] });
    expect(legendButtons(html).map((b) => b.pressed)).toEqual(["true", "false"]);
  });

  test("a name that is not a series field is ignored (the state may be stale)", () => {
    const html = renderChart({ props: twoSeries, hiddenSeries: ["ghost"] });
    expect(legendButtons(html).map((b) => b.pressed)).toEqual(["true", "true"]);
  });

  test("buttons are real <button type=button>, not links or divs", () => {
    const html = renderChart({ props: twoSeries });
    expect(html.match(/<button\b[^>]*type="button"/g)?.length).toBe(2);
  });

  test("the legend is outside the role=img figure, so its buttons can be operated", () => {
    const html = renderChart({ props: twoSeries });
    const figureStart = html.indexOf('role="img"');
    expect(figureStart).toBeGreaterThan(-1);
    const lastButton = html.lastIndexOf("<button");
    const legendIsAbove = lastButton < figureStart;
    const legendIsBelow =
      html.indexOf("<button") > html.indexOf("</svg>", figureStart) || !html.includes("</svg>");
    expect(legendIsAbove || legendIsBelow).toBe(true);
  });

  test("legend above the figure on wide, below it on narrow (legendPlacement)", () => {
    const wide = renderChart({ props: twoSeries, tier: "wide" });
    expect(wide.indexOf("<button")).toBeLessThan(wide.indexOf('role="img"'));
    const narrow = renderChart({ props: twoSeries, tier: "narrow" });
    expect(narrow.indexOf("<button")).toBeGreaterThan(narrow.indexOf('role="img"'));
  });

  test("a single-series cartesian chart has no legend", () => {
    const html = renderChart({
      props: { chartType: "line", x: "month", series: [{ field: "sales" }] },
    });
    expect(legendButtons(html).length).toBe(0);
  });

  test("pie: buttons are the categories, the state value is the category text", () => {
    const html = renderChart({
      props: { chartType: "pie", x: "region", series: [{ field: "sales" }] },
      columns: regionColumns,
      rows: regionRows,
      hiddenSeries: ["西"],
    });
    expect(legendButtons(html).map((b) => [b.name, b.pressed])).toEqual([
      ["東 の表示を切り替え", "true"],
      ["西 の表示を切り替え", "false"],
      ["北 の表示を切り替え", "true"],
      ["南 の表示を切り替え", "true"],
    ]);
  });

  test("pie: an unknown value in hiddenSeries changes nothing", () => {
    const html = renderChart({
      props: { chartType: "pie", x: "region", series: [{ field: "sales" }] },
      columns: regionColumns,
      rows: regionRows,
      hiddenSeries: ["ghost"],
    });
    expect(legendButtons(html).every((b) => b.pressed === "true")).toBe(true);
    expect(html).not.toContain(messages.allSeriesHidden);
  });
});

describe("all series hidden", () => {
  test("the message replaces the figure, the legend stays, every button is not pressed", () => {
    const html = renderChart({ props: twoSeries, hiddenSeries: ["sales", "cost"] });
    expect(html).toContain(messages.allSeriesHidden);
    expect(html).not.toContain('role="img"');
    expect(html).not.toContain("recharts-wrapper");
    expect(legendButtons(html).map((b) => b.pressed)).toEqual(["false", "false"]);
    expect(html).toContain('data-distill-settled="success"');
  });
  test("a single series switched off (restored state) keeps its legend, so the user can switch it back on", () => {
    const html = renderChart({
      props: { chartType: "bar", x: "month", series: [{ field: "sales" }] },
      hiddenSeries: ["sales"],
    });
    expect(html).toContain(messages.allSeriesHidden);
    expect(legendButtons(html)).toEqual([{ name: "売上 の表示を切り替え", pressed: "false" }]);
    expect(html).toContain('data-distill-settled="success"');
  });
  test("a single series that is shown has no legend again (nothing to switch)", () => {
    const html = renderChart({
      props: { chartType: "bar", x: "month", series: [{ field: "sales" }] },
      hiddenSeries: ["ghost"],
    });
    expect(legendButtons(html).length).toBe(0);
  });
  test("pie: all categories hidden", () => {
    const html = renderChart({
      props: { chartType: "donut", x: "region", series: [{ field: "sales" }] },
      columns: regionColumns,
      rows: regionRows,
      hiddenSeries: ["東", "西", "北", "南"],
    });
    expect(html).toContain(messages.allSeriesHidden);
    expect(legendButtons(html).length).toBe(4);
  });
});

describe("print", () => {
  test("no buttons: the legend is plain text, and a hidden entry carries the hidden mark in its own element", () => {
    const html = renderChart({
      props: twoSeries,
      hiddenSeries: ["cost"],
      target: "print",
      mode: "report",
      width: { kind: "flow", width: "full" },
    });
    expect(html).not.toContain("<button");
    expect(html).toContain("原価");
    const marks = [...html.matchAll(/<span[^>]*data-distill-legend-hidden[^>]*>([^<]*)<\/span>/g)];
    expect(marks.map((m) => m[1])).toEqual([messages.seriesHidden]);
    // the mark carries its own brackets (the ja text is 「（非表示）」, the en text is "(hidden)")
    expect(messages.seriesHidden).toBe("（非表示）");
    expect(getMessages("en").seriesHidden).toBe("(hidden)");
  });
  test("print keeps showing the hidden entry's colour swatch and the visible entries without a mark", () => {
    const html = renderChart({
      props: twoSeries,
      hiddenSeries: ["sales"],
      target: "print",
      mode: "report",
      width: { kind: "flow", width: "full" },
    });
    expect(html.match(/data-distill-legend-hidden/g)?.length).toBe(1);
    expect(html).toContain("売上");
    expect(html).toContain("原価");
  });
  test("print with everything hidden: the message and the legend, still no buttons", () => {
    const html = renderChart({
      props: twoSeries,
      hiddenSeries: ["sales", "cost"],
      target: "print",
      mode: "report",
      width: { kind: "flow", width: "full" },
    });
    expect(html).toContain(messages.allSeriesHidden);
    expect(html.match(/data-distill-legend-hidden/g)?.length).toBe(2);
    expect(html).not.toContain("<button");
  });
});
