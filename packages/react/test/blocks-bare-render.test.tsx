// A block can be rendered on its own: with the block environment (`BlockEnvironmentContext`) and no
// `<DistillRenderer>` around it, so no `RenderContext`. An isolated harness (a story, a unit test) does
// exactly this. The blocks that report a diagnostic (chart, image, kpi_grid, a grouped table) read the
// render context as OPTIONAL: with none they render and report nothing (the report is a no-op), the way
// they did before `useBlockDiagnostic` existed. Nothing here wraps the block in a render context.
// This file is a server render, where effects never run; the no-context branch of `useBlockDiagnostic` itself
// (called from an effect) is covered in a browser by e2e/tests/bare-blocks.spec.ts.
import { describe, expect, test } from "bun:test";
import type { ComponentProps } from "react";
import { renderToString } from "react-dom/server";
import { Image } from "../src/blocks/image/index.tsx";
import { KpiGrid } from "../src/blocks/kpi-grid/index.tsx";
import { Table } from "../src/blocks/table/index.tsx";
import { messages } from "../src/i18n/index.ts";
import { BlockEnvironmentContext } from "../src/renderer/environment.ts";
import { ENV_V03_DEFAULTS } from "./block-env-defaults.ts";
import { makeProps, render } from "./blocks-simple-helpers.tsx";
import { regionColumns, regionRows, renderChart } from "./chart-render-helper.tsx";
import { format, ledger, ref } from "./table-harness.tsx";

describe("a block rendered with the block environment only (no RenderContext)", () => {
  test("chart: a line chart and a pie chart render", () => {
    const line = renderChart({
      props: { chartType: "line", x: "month", series: [{ field: "sales" }] },
    });
    expect(line).toContain("data-distill-chart");
    const pie = renderChart({
      props: { chartType: "pie", category: "region", series: [{ field: "sales" }] },
      columns: regionColumns,
      rows: regionRows,
    });
    expect(pie).toContain("data-distill-chart");
  });

  test("image: a picture and a blocked picture render", () => {
    const shown = render(
      <Image {...makeProps({ src: "data:image/png;base64,iVBORw0KGgo=", alt: "A figure" })} />,
    );
    expect(shown).toContain("<img");
    const blocked = render(
      <Image {...makeProps({ src: "https://blocked.example/a.png", alt: "Blocked figure" })} />,
    );
    // The stand-in of a blocked picture: its state, the alt text and the blocked message, and no <img>.
    expect(blocked).toContain('data-distill-image-state="blocked"');
    expect(blocked).toContain("Blocked figure");
    expect(blocked).toContain(messages.en.imageBlocked);
    expect(blocked).not.toContain("<img");
  });

  test("kpi_grid: a card with four comparisons (one is cut) renders", () => {
    const html = render(
      <KpiGrid
        {...makeProps({
          items: [
            {
              label: "Sales",
              value: 12,
              comparisons: [1, 2, 3, 4].map((n) => ({
                label: `C${n}`,
                value: n / 10,
                kind: "relative" as const,
              })),
            },
          ],
        })}
      />,
    );
    expect(html).toContain("Sales");
    expect(html).toContain("C3");
    expect(html).not.toContain("C4");
  });

  test("table: a grouped table on ref data renders", () => {
    const table = {
      block: {
        id: "t",
        type: "table",
        title: "Orders",
        dataset: "ds",
        props: { groupBy: { field: "region" } },
      },
      data: ref(ledger),
      mode: "dashboard",
      target: "screen",
      tier: "wide",
      format,
      reportSettled: () => {},
    } as unknown as ComponentProps<typeof Table>;
    const html = renderToString(
      <BlockEnvironmentContext.Provider
        value={{
          width: { kind: "grid", span: 12 },
          scrollElement: undefined,
          messages: messages.en,
          ...ENV_V03_DEFAULTS,
        }}
      >
        <Table {...table} />
      </BlockEnvironmentContext.Provider>,
    );
    expect(html).toContain("Orders");
  });
});
