// The documents the M4 chart-type spec serves through `docUrl`: a heatmap with more columns than a narrow screen has
// room for (one empty cell, a second series that must not be drawn), and one-chart documents for what the sample
// does not show (`serveChart`).
import type { Page } from "@playwright/test";

export const WIDE_HEATMAP_URL = "/m4-wide-heatmap.json";
export const WIDE_COLUMNS = 24;
export const WIDE_ROWS = ["Mon", "Tue", "Wed"];

export async function serveWideHeatmap(page: Page): Promise<void> {
  const rows = WIDE_ROWS.flatMap((day, y) =>
    Array.from({ length: WIDE_COLUMNS }, (_, x) => ({
      hour: `${String(x).padStart(2, "0")}h`,
      day,
      // one empty cell, in the middle of the first row
      visits: x === 3 && y === 0 ? null : x * 40 + y * 7,
      other: 1,
    })),
  );
  const column = (key: string, type: string, label: string) => ({ key, type, label });
  const document = {
    version: "1",
    meta: { title: "Wide heatmap", locale: "en-US", timezone: "UTC" },
    datasets: {
      visits: {
        type: "inline",
        columns: [
          column("hour", "string", "Hour"),
          column("day", "string", "Day"),
          column("visits", "number", "Visits"),
          column("other", "number", "Other series"),
        ],
        rows,
      },
    },
    root: {
      type: "grid",
      id: "root",
      children: [
        {
          type: "chart",
          id: "wide",
          title: "Visits by hour",
          dataset: "visits",
          props: {
            chartType: "heatmap",
            x: "hour",
            y: "day",
            series: [{ field: "visits" }, { field: "other" }],
          },
        },
      ],
    },
  };
  await page.route(`**${WIDE_HEATMAP_URL}`, (route) =>
    route.fulfill({ contentType: "application/json", body: JSON.stringify(document) }),
  );
}

export const CHART_URL = "/m4-chart.json";

/** A document with one chart (id `one`). `columns`: key to type and label. */
export async function serveChart(
  page: Page,
  chart: {
    columns: Record<string, [type: "string" | "number", label: string]>;
    rows: Record<string, string | number | null>[];
    props: Record<string, unknown>;
  },
): Promise<void> {
  const columns = Object.entries(chart.columns).map(([key, [type, label]]) => ({
    key,
    type,
    label,
  }));
  const document = {
    version: "1",
    meta: { title: "One chart", locale: "en-US", timezone: "UTC" },
    datasets: { d: { type: "inline", columns, rows: chart.rows } },
    root: {
      type: "grid",
      id: "root",
      children: [{ type: "chart", id: "one", title: "One", dataset: "d", props: chart.props }],
    },
  };
  await page.route(`**${CHART_URL}`, (route) =>
    route.fulfill({ contentType: "application/json", body: JSON.stringify(document) }),
  );
}
