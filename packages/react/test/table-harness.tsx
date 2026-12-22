// Shared by the table tests of M3 (grouping, conditional formats, row detail, density / dir): renders the `Table`
// block to a string with a hand-made environment and render context, for the three data kinds.
import type { ComponentProps, ReactElement, ReactNode } from "react";
import { renderToString } from "react-dom/server";
import { Table } from "../src/blocks/table/index.tsx";
import { createFormatters, messages as allMessages } from "../src/i18n/index.ts";
import type { BlockEnvironment, RenderContextValue } from "../src/internal/contracts.ts";
import { RenderContext } from "../src/renderer/context.ts";
import { BlockEnvironmentContext } from "../src/renderer/environment.ts";
import { ENV_V03_DEFAULTS } from "./block-env-defaults.ts";
import type {
  Column,
  DatasetState,
  PrintDatasetState,
  RefDatasetState,
  RendererDiagnostic,
  Row,
  RowState,
  Target,
  Tier,
} from "../src/types.ts";

export const format = createFormatters({ locale: "en-US", meta: { currency: "USD" } as never });

export interface TableTestProps {
  columns?: string[];
  totalRow?: { label?: string; values: Record<string, string | number | null> };
  frozenColumns?: number;
  groupBy?: {
    field: string;
    dir?: "asc" | "desc";
    subtotals?: readonly {
      group: string | number | boolean | null;
      values: Readonly<Record<string, string | number | null>>;
    }[];
  };
  conditionalFormats?: unknown[];
  rowDetail?: { columns: readonly string[]; print?: "hide" | "expanded" };
  mobile?: "cards" | "scroll";
  sparklines?: { key: string; label?: string; columns: string[]; kind?: "line" | "bar" }[];
}

export interface RenderOptions {
  target?: Target;
  tier?: Tier;
  density?: "comfortable" | "compact";
  dir?: "ltr" | "rtl";
  domId?: string | undefined;
  scrollElement?: HTMLElement;
  /** Collects what the block reports. Reports are made from effects, so `renderToString` collects none: use `reported` for the pure parts. */
  reported?: RendererDiagnostic[];
  /** What the render context says the block's dataset is (default "inline"). */
  datasetType?: "inline" | "ref";
  /** Replaces what the render context says about filters (the dataset id that is filtered). */
  filtered?: boolean;
  /** The developer turned CSV export on. */
  csvExport?: boolean;
  /** Grid span of the block (default 12). */
  span?: number;
  /** Draws another table component (the slide table) in the same environment. */
  component?: (props: ComponentProps<typeof Table>) => ReactNode;
}

export function render(
  data: DatasetState | undefined,
  props?: TableTestProps,
  options: RenderOptions = {},
): string {
  const env: BlockEnvironment = {
    width: { kind: "grid", span: options.span ?? 12 },
    scrollElement: options.scrollElement,
    messages: allMessages.en,
    ...ENV_V03_DEFAULTS,
    density: options.density ?? "comfortable",
    dir: options.dir ?? "ltr",
    domId: "domId" in options ? options.domId : "blk-t",
  };
  const blockProps = {
    block: { id: "t", type: "table", title: "Orders", dataset: "ds", props } as never,
    data,
    mode: "dashboard",
    target: options.target ?? "screen",
    tier: options.tier ?? "wide",
    format,
    reportSettled: () => {},
  };
  const Component = options.component ?? Table;
  const table: ReactElement = (
    <BlockEnvironmentContext.Provider value={env}>
      <Component {...(blockProps as unknown as ComponentProps<typeof Table>)} />
    </BlockEnvironmentContext.Provider>
  );
  const context = {
    // `filtered`: a select filter bound to the block's dataset and holding a value (what `isDatasetFiltered` looks for).
    document: {
      datasets: {
        ds: { status: "ok", dataset: { type: options.datasetType ?? "inline", columns } },
      },
      filters: options.filtered
        ? [{ id: "f", type: "select", bindings: [{ dataset: "ds", field: "region" }] }]
        : [],
    },
    state: options.filtered ? { filters: { f: "east" } } : {},
    report: (d: RendererDiagnostic) => options.reported?.push(d),
    csvExport: options.csvExport === true,
  } as unknown as RenderContextValue;
  return renderToString(<RenderContext.Provider value={context}>{table}</RenderContext.Provider>);
}

export const columns: Column[] = [
  { key: "region", label: "Region", type: "string" },
  { key: "site", label: "Site", type: "string" },
  {
    key: "sales",
    label: "Sales",
    type: "number",
    format: { style: "currency", maximumFractionDigits: 0 },
  },
  {
    key: "cost",
    label: "Cost",
    type: "number",
    format: { style: "currency", maximumFractionDigits: 0 },
  },
  { key: "status", label: "Status", type: "string" },
];

/** The rows of samples/clean/m3-tables.json (`ledger`), already in region order. */
export const ledger: Row[] = [
  { region: "east", site: "North Plant", sales: 1200, cost: 300, status: "ok" },
  { region: "east", site: "South Plant", sales: 800, cost: 400, status: "late" },
  { region: "north", site: "Ridge", sales: 600, cost: 150, status: "ok" },
  { region: "south", site: "Dock", sales: 300, cost: 310, status: "hold" },
  { region: "west", site: "Harbor", sales: 950, cost: 250, status: "ok" },
  { region: "west", site: "Hill", sales: 400, cost: 380, status: "late" },
];

export function inline(rows: Row[] = ledger, cols: Column[] = columns): DatasetState {
  return {
    kind: "inline",
    status: rows.length ? "ready" : "empty",
    columns: cols,
    rows,
    total: rows.length,
    sort: [],
    setSort() {},
  };
}

export function ref(
  rows: Row[] = ledger,
  over: Partial<RefDatasetState> = {},
  getRow?: (i: number) => RowState,
): RefDatasetState {
  return {
    kind: "ref",
    status: "ready",
    columns,
    total: rows.length,
    sort: [],
    setSort() {},
    getRow:
      getRow ??
      ((i) => {
        const row = rows[i];
        return row ? { state: "loaded", row } : { state: "pending" };
      }),
    ensureRange() {},
    retry() {},
    ...over,
  };
}

export function print(
  rows: Row[] = ledger,
  over: Partial<PrintDatasetState> = {},
): PrintDatasetState {
  return {
    kind: "print",
    status: "ready",
    columns,
    rows,
    total: rows.length,
    omitted: 0,
    complete: true,
    ...over,
  };
}

export const count = (html: string, re: RegExp) => (html.match(re) ?? []).length;
/** The `<tr>` elements of the HTML, in order. */
export const rowsOf = (html: string): string[] => html.match(/<tr\b[\s\S]*?<\/tr>/g) ?? [];
/** The text of an element's cells, tags removed. */
export const textOf = (html: string): string => html.replace(/<[^>]*>/g, "");
