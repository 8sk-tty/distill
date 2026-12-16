// The exported blocks mounted BARE: inside the block environment only, with no <DistillRenderer> and so no render
// context. A story or an isolated harness does exactly this. `packages/react/test/blocks-bare-render.test.tsx` covers the
// server render, where effects never run; this page runs them in a browser, so the no-context branch of
// `useBlockDiagnostic` (it reports nowhere and does nothing) is exercised. Spec: e2e/tests/bare-blocks.spec.ts.
// URL: /bare-blocks.html (a dev-server page like spike-s1.html; it is not in the build's inputs).
// Test ids: bare-chart-line, bare-chart-pie, bare-image-ok, bare-image-blocked, bare-kpi, bare-table.
// `window.__bare.settled` records each reportSettled call (block id → status): the image block calls it from an effect
// right after its diagnostic effect, so a recorded call means the block's effects ran.
import "@8sk-tty/distill/styles.css";
import { type ComponentProps, StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { Chart } from "../../../../packages/react/src/blocks/chart/index.tsx";
import { Image } from "../../../../packages/react/src/blocks/image/index.tsx";
import { KpiGrid } from "../../../../packages/react/src/blocks/kpi-grid/index.tsx";
import { Table } from "../../../../packages/react/src/blocks/table/index.tsx";
import { createFormatters, messages } from "../../../../packages/react/src/i18n/index.ts";
import { BlockEnvironmentContext } from "../../../../packages/react/src/renderer/environment.ts";
import type {
  BlockComponentProps,
  Column,
  DatasetState,
  Row,
} from "../../../../packages/react/src/types.ts";

declare global {
  interface Window {
    __bare: { settled: Record<string, string[]> };
  }
}
window.__bare = { settled: {} };

const format = createFormatters({ locale: "en-US", meta: { title: "bare" } as never });

function props<P>(
  id: string,
  type: string,
  blockProps: P,
  data?: DatasetState,
  title?: string,
): BlockComponentProps<P> {
  return {
    block: { id, type, ...(title === undefined ? {} : { title }), props: blockProps },
    data,
    mode: "dashboard",
    target: "screen",
    tier: "wide",
    format,
    reportSettled: (status) => {
      (window.__bare.settled[id] ??= []).push(String(status));
    },
  } as BlockComponentProps<P>;
}

function inline(columns: Column[], rows: Row[]): DatasetState {
  return {
    kind: "inline",
    status: "ready",
    columns,
    rows,
    total: rows.length,
    sort: [],
    setSort() {},
  };
}

const REGIONS: Column[] = [
  { key: "region", label: "Region", type: "string" },
  { key: "sales", label: "Sales", type: "number" },
];
// One row cannot be a slice (a negative value): chart_value_skipped is reported in an effect, and the rest still draws.
const REGION_ROWS: Row[] = [
  { region: "East", sales: 400 },
  { region: "West", sales: 300 },
  { region: "North", sales: 200 },
  { region: "South", sales: -5 },
];
const MONTHS: Column[] = [
  { key: "month", label: "Month", type: "date" },
  { key: "sales", label: "Sales", type: "number" },
];
const MONTH_ROWS: Row[] = [
  { month: "2026-01-01", sales: 10 },
  { month: "2026-02-01", sales: 12 },
  { month: "2026-03-01", sales: 9 },
];
const LEDGER: Column[] = [
  { key: "region", label: "Region", type: "string" },
  { key: "site", label: "Site", type: "string" },
  { key: "sales", label: "Sales", type: "number" },
];
const LEDGER_ROWS: Row[] = [
  { region: "east", site: "North Plant", sales: 1200 },
  { region: "east", site: "South Plant", sales: 800 },
  { region: "west", site: "Harbor", sales: 950 },
];
const PNG =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";

const pieProps = props(
  "pie",
  "chart",
  { chartType: "pie", category: "region", series: [{ field: "sales" }] },
  inline(REGIONS, REGION_ROWS),
  "Bare pie",
);
const lineProps = props(
  "line",
  "chart",
  { chartType: "line", x: "month", series: [{ field: "sales" }] },
  inline(MONTHS, MONTH_ROWS),
  "Bare line",
);
const imageOk = props("image-ok", "image", { src: PNG, alt: "A figure" });
const imageBlocked = props("image-blocked", "image", {
  src: "https://blocked.example/a.png",
  alt: "Blocked figure",
});
const kpi = props("kpi", "kpi_grid", {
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
});
const table = props(
  "table",
  "table",
  { groupBy: { field: "region" } },
  inline(LEDGER, LEDGER_ROWS),
  "Bare table",
);

function Bare() {
  return (
    <BlockEnvironmentContext.Provider
      value={{
        width: { kind: "grid", span: 12 },
        scrollElement: undefined,
        messages: messages.en,
        dir: "ltr",
        density: "comfortable",
        domId: undefined,
        palette: undefined,
        imageOrigins: [],
        reviewBadge: false,
        hiddenSeries: [],
        setHiddenSeries: () => {},
      }}
    >
      <div className="ds-root" style={{ display: "grid", gap: 24, padding: 16, maxWidth: 720 }}>
        <section data-testid="bare-chart-line">
          <Chart {...(lineProps as ComponentProps<typeof Chart>)} />
        </section>
        <section data-testid="bare-chart-pie">
          <Chart {...(pieProps as ComponentProps<typeof Chart>)} />
        </section>
        <section data-testid="bare-image-ok">
          <Image {...(imageOk as ComponentProps<typeof Image>)} />
        </section>
        <section data-testid="bare-image-blocked">
          <Image {...(imageBlocked as ComponentProps<typeof Image>)} />
        </section>
        <section data-testid="bare-kpi">
          <KpiGrid {...(kpi as ComponentProps<typeof KpiGrid>)} />
        </section>
        <section data-testid="bare-table">
          <Table {...(table as ComponentProps<typeof Table>)} />
        </section>
      </div>
    </BlockEnvironmentContext.Provider>
  );
}

const root = document.getElementById("root");
if (!root) throw new Error("#root is missing");
createRoot(root).render(
  <StrictMode>
    <Bare />
  </StrictMode>,
);
