// Automatic alt text (m3.md 3.15): 「{type}: {title}。系列: {series}。{count} 行」, only from the chart type,
// the title, the series names and the row count (R1: no data value goes in). `props.alt` replaces it.
// It names the `role="img"` figure on screen. Print puts no alt text out (the v0.1 label stays).
import { describe, expect, test } from "bun:test";
import { chartAltText } from "../src/blocks/chart/alt.ts";
import { getMessages } from "../src/i18n/index.ts";
import { plotLabel, regionColumns, regionRows, renderChart } from "./chart-render-helper.tsx";

const ja = getMessages("ja-JP");
const en = getMessages("en-US");

describe("chartAltText", () => {
  test("with a title (ja)", () => {
    expect(
      chartAltText({
        messages: ja,
        chartType: "bar",
        title: "月次売上",
        seriesNames: ["売上", "原価"],
        rowCount: 6,
      }),
    ).toBe("棒グラフ: 月次売上。系列: 売上、原価。6 行");
  });
  test("without a title the heading part is dropped", () => {
    expect(
      chartAltText({
        messages: ja,
        chartType: "line",
        title: undefined,
        seriesNames: ["売上"],
        rowCount: 3,
      }),
    ).toBe("折れ線グラフ。系列: 売上。3 行");
  });
  test("a blank title counts as no title", () => {
    expect(
      chartAltText({
        messages: ja,
        chartType: "area",
        title: "  ",
        seriesNames: ["a"],
        rowCount: 1,
      }),
    ).toBe("面グラフ。系列: a。1 行");
  });
  test("each chart type has its own name (pie, donut included)", () => {
    const name = (chartType: string) =>
      chartAltText({
        messages: en,
        chartType,
        title: undefined,
        seriesNames: ["s"],
        rowCount: 1,
      }).split(".")[0];
    expect([name("bar"), name("line"), name("area"), name("pie"), name("donut")]).toEqual([
      en.chartTypeBar,
      en.chartTypeLine,
      en.chartTypeArea,
      en.chartTypePie,
      en.chartTypeDonut,
    ]);
  });
  test("the scatter, heatmap, funnel and waterfall types are named too", () => {
    for (const messages of [ja, en]) {
      const types = {
        scatter: messages.chartTypeScatter,
        heatmap: messages.chartTypeHeatmap,
        funnel: messages.chartTypeFunnel,
        waterfall: messages.chartTypeWaterfall,
      };
      for (const [chartType, typeName] of Object.entries(types)) {
        const text = chartAltText({
          messages,
          chartType,
          title: undefined,
          seriesNames: ["s"],
          rowCount: 1,
        });
        expect(text.startsWith(typeName)).toBe(true);
        expect(typeName).not.toBe(chartType);
      }
    }
  });
  test("props.alt wins, trimmed", () => {
    expect(
      chartAltText({
        messages: ja,
        chartType: "bar",
        title: "t",
        seriesNames: ["s"],
        rowCount: 2,
        alt: "  地域別の売上  ",
      }),
    ).toBe("地域別の売上");
  });
  test("an alt that is only blanks falls back to the automatic text", () => {
    expect(
      chartAltText({
        messages: ja,
        chartType: "bar",
        title: "t",
        seriesNames: ["s"],
        rowCount: 2,
        alt: "   ",
      }),
    ).toBe("棒グラフ: t。系列: s。2 行");
  });
  test("the only number in the automatic text is the row count", () => {
    const text = chartAltText({
      messages: ja,
      chartType: "bar",
      title: "売上",
      seriesNames: ["売上", "原価"],
      rowCount: 12,
    });
    expect(text.match(/\d+/g)).toEqual(["12"]);
  });
});

describe("alt text in the chart block", () => {
  const props = { chartType: "pie", x: "region", series: [{ field: "sales" }] };

  test("screen: aria-label of the role=img figure is the automatic text, with no data value", () => {
    const html = renderChart({ props, columns: regionColumns, rows: regionRows, title: "地域別" });
    expect(plotLabel(html)).toBe("円グラフ: 地域別。系列: 売上。4 行");
    expect(plotLabel(html)).not.toMatch(/400|300|180|120/);
  });
  test("props.alt replaces it", () => {
    const html = renderChart({
      props: { ...props, alt: "東が 4 割で最大" },
      columns: regionColumns,
      rows: regionRows,
      title: "地域別",
    });
    expect(plotLabel(html)).toBe("東が 4 割で最大");
  });
  test("a chart without a title still has the automatic text", () => {
    const html = renderChart({ props, columns: regionColumns, rows: regionRows });
    expect(plotLabel(html)).toBe("円グラフ。系列: 売上。4 行");
  });
  test("the row count is the dataset's, not the number of drawn slices", () => {
    const html = renderChart({
      props,
      columns: regionColumns,
      rows: [...regionRows, { region: "西南", sales: 0, share: 0 }],
    });
    expect(plotLabel(html)).toContain("5 行");
  });
  test("English", () => {
    const html = renderChart({
      props,
      columns: regionColumns,
      rows: regionRows,
      title: "By region",
      locale: "en-US",
    });
    expect(plotLabel(html)).toBe("Pie chart: By region. Series: 売上. Rows: 4");
  });
  test("series that are switched off are not in the name; the others are", () => {
    const two = { chartType: "line", x: "month", series: [{ field: "sales" }, { field: "cost" }] };
    const open = renderChart({ props: two, title: "月次" });
    expect(plotLabel(open)).toBe("折れ線グラフ: 月次。系列: 売上、原価。3 行");
    const hidden = renderChart({ props: two, title: "月次", hiddenSeries: ["sales"] });
    expect(plotLabel(hidden)).toBe("折れ線グラフ: 月次。系列: 原価。3 行");
    expect(plotLabel(hidden)).not.toContain("売上");
  });
  test("a name that is no series changes nothing (stale state)", () => {
    const two = { chartType: "bar", x: "month", series: [{ field: "sales" }, { field: "cost" }] };
    const html = renderChart({ props: two, hiddenSeries: ["ghost"] });
    expect(plotLabel(html)).toContain("系列: 売上、原価");
  });
  test("print without a title or description names the figure by its visible series too", () => {
    const two = { chartType: "bar", x: "month", series: [{ field: "sales" }, { field: "cost" }] };
    const html = renderChart({ props: two, target: "print", hiddenSeries: ["cost"] });
    expect(plotLabel(html)).toBe("売上");
  });
  test("the legend is not inside the figure's name: the label has no legend text", () => {
    const html = renderChart({ props, columns: regionColumns, rows: regionRows, title: "地域別" });
    expect(plotLabel(html)).not.toContain("東");
  });
  test("print puts out no alt text: the v0.1 label (the title) stays, props.alt is not used", () => {
    const html = renderChart({
      props: { ...props, alt: "代替" },
      columns: regionColumns,
      rows: regionRows,
      title: "地域別",
      target: "print",
      width: { kind: "flow", width: "full" },
    });
    expect(plotLabel(html)).toBe("地域別");
    expect(html).not.toContain("代替");
  });
});
