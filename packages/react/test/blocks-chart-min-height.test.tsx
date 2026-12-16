// M3 T3b, minHeight (m3.md 3.16): the chart fills what the frame gives it. The frame's content area is
// `flex: 1; min-height: 0` (C2, renderer/block-frame.tsx) and the grid cell sets `--ds-block-min-height`. A server
// render has no layout, so this checks the markup the fill rests on; the measured fill is in e2e/tests/charts-ii.spec.ts.
// Print, narrow and report keep their own sizes: they never see a grid row to fill.
import { describe, expect, test } from "bun:test";
import { renderChart } from "./chart-render-helper.tsx";

const props = { chartType: "bar", x: "month", series: [{ field: "sales" }, { field: "cost" }] };
const tag = (html: string, attr: string) =>
  new RegExp(`<div[^>]*${attr}[^>]*>`).exec(html)?.[0] ?? "";
const styleOf = (t: string) => /style="([^"]*)"/.exec(t)?.[1] ?? "";

describe("the chart fills the height of its frame", () => {
  test("the chart root takes the content area's height and is a flex column", () => {
    const root = tag(renderChart({ props, mode: "report" }), "data-distill-chart=");
    expect(root).toContain("ds:h-full");
    expect(root).toContain("ds:flex");
    expect(root).toContain("ds:flex-col");
  });
  test("the card inside grows with it", () => {
    // SSR escapes `&` and `>` in the class attribute.
    expect(renderChart({ props })).toContain("ds:[&amp;&gt;section]:flex-1");
  });
  test("the plot grows into the room that is left, but never below the tier's own height", () => {
    const wide = styleOf(tag(renderChart({ props, tier: "wide" }), "data-distill-chart-plot"));
    expect(wide).toContain("min-height:300px");
    expect(wide).toContain("flex:1 1 auto");
    expect(
      styleOf(tag(renderChart({ props, tier: "narrow" }), "data-distill-chart-plot")),
    ).toContain("min-height:240px");
    expect(
      styleOf(tag(renderChart({ props, tier: "medium" }), "data-distill-chart-plot")),
    ).toContain("min-height:280px");
  });
  test("the plot box is positioned so the measured chart can fill it", () => {
    const style = styleOf(tag(renderChart({ props }), "data-distill-chart-plot"));
    expect(style).toContain("position:relative");
    expect(style).toContain("width:100%");
  });
  test("print keeps its fixed size and takes no part in the fill", () => {
    const style = styleOf(tag(renderChart({ props, target: "print" }), "data-distill-chart-plot"));
    expect(style).toContain("width:702px");
    expect(style).toContain("height:300px");
    expect(style).not.toContain("min-height");
    expect(style).not.toContain("flex");
  });
  test("pie / donut fill the same way", () => {
    const html = renderChart({
      props: { chartType: "donut", x: "month", series: [{ field: "sales" }] },
    });
    expect(tag(html, "data-distill-chart=")).toContain("ds:h-full");
    expect(styleOf(tag(html, "data-distill-chart-plot"))).toContain("min-height:300px");
  });
});
