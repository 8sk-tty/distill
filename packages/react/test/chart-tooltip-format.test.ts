// Tooltip text of pie / donut (m3.md 3.10): the category, the value and (only with percentField) the percent,
// each formatted with the column / series format. The tooltip itself is not rendered on a server, so the text
// is built by a pure function. (The cartesian tooltip keeps its tests in blocks-chart-*.)
import { describe, expect, test } from "bun:test";
import { buildPieSlices, pieTooltipLines } from "../src/blocks/chart/pie-logic.ts";
import { createFormatters } from "../src/i18n/index.ts";
import { regionColumns, regionRows } from "./chart-render-helper.tsx";

const format = createFormatters({ locale: "en-US", meta: { title: "t" } as never });
const slicesOf = (percentField: string | undefined, valueFormat?: object) =>
  buildPieSlices({
    columns: regionColumns,
    rows: regionRows,
    x: "region",
    field: "sales",
    percentField,
    hidden: [],
    format,
    valueFormat: valueFormat as never,
  }).slices;

describe("pieTooltipLines", () => {
  test("category, value and percent, in that order", () => {
    const [first] = slicesOf("share");
    expect(pieTooltipLines(first!)).toEqual(["東", "400", "40%"]);
  });
  test("no percent line without percentField (never computed)", () => {
    const [first] = slicesOf(undefined);
    expect(pieTooltipLines(first!)).toEqual(["東", "400"]);
  });
  test("the value uses the series format when given, else the column format", () => {
    const [withSeries] = slicesOf("share", {
      style: "currency",
      currency: "USD",
      maximumFractionDigits: 0,
    });
    expect(pieTooltipLines(withSeries!)[1]).toBe("$400");
    const [plain] = slicesOf("share");
    expect(pieTooltipLines(plain!)[1]).toBe("400");
  });
  test("a percent column without its own format shows the plain number as written", () => {
    const columns = [
      regionColumns[0]!,
      regionColumns[1]!,
      { key: "share", label: "構成比", type: "number" as const },
    ];
    const [first] = buildPieSlices({
      columns,
      rows: [{ region: "a", sales: 1, share: 0.4 }],
      x: "region",
      field: "sales",
      percentField: "share",
      hidden: [],
      format,
    }).slices;
    expect(pieTooltipLines(first!)[2]).toBe("0.4");
  });
});
