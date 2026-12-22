// Shared e2e fixtures (owner: T0.4). Sample names follow samples/manifest.json.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { Page } from "@playwright/test";
import { withoutPending } from "../../samples/pending.ts";

export const SAMPLES_DIR = join(import.meta.dirname, "../../samples");

export interface Manifest {
  clean: Record<string, { resolvers?: string[]; pending?: boolean }>;
  compat: Record<
    string,
    { parser: string[]; rendererVersion?: string; parserWithVersion?: string[] }
  >;
  reserved: Record<string, { renderer: string[] }>;
  props: Record<
    string,
    {
      sample: string;
      mode: string;
      renderer: string[];
      /** A DistillState to start from (M3: `hiddenSeries`, `openSections`). */
      state?: Record<string, unknown>;
      pending?: boolean;
    }
  >;
}

/** The manifest without pending samples, so no spec enumerates a sample whose feature has not landed. */
export const manifest: Manifest = withoutPending(
  JSON.parse(readFileSync(join(SAMPLES_DIR, "manifest.json"), "utf8")) as Manifest,
);

export const WIDTHS = [390, 768, 1280] as const;
export const MODES = ["dashboard", "report"] as const;

export interface PageOptions {
  mode?: string;
  target?: "screen" | "print";
  /** Renderer box width in px (the viewport is set separately). */
  width?: number;
  /** Total rows served by the mock ref resolver (default 100000). */
  rows?: number;
  /** Resolver delay in ms. */
  delay?: number;
  theme?: "default" | "shadcn";
  /** Start state (url-props.ts): chart block id to hidden series names. Sent as JSON. */
  hiddenSeries?: Record<string, string[]>;
  /** Start state (url-props.ts): section id to open. Sent as JSON. */
  openSections?: Record<string, boolean>;
}

/** URL of the bare e2e page (apps/playground/e2e.html, src/e2e/main.tsx). */
export function e2eUrl(sample: string, options: PageOptions = {}): string {
  const p = new URLSearchParams({ sample });
  for (const [k, v] of Object.entries(options))
    if (v !== undefined) p.set(k, typeof v === "object" ? JSON.stringify(v) : String(v));
  return `/e2e.html?${p}`;
}

/** Whether a sample (`clean/m3-tables`) has a `paging: "cursor"` dataset. */
export function hasCursorDataset(sample: string): boolean {
  const doc = JSON.parse(readFileSync(join(SAMPLES_DIR, `${sample}.json`), "utf8")) as {
    datasets?: Record<string, { paging?: string }>;
  };
  return Object.values(doc.datasets ?? {}).some((ds) => ds.paging === "cursor");
}

/**
 * `e2eUrl` plus `cursor=paged` when the sample has a `paging: "cursor"` dataset: the e2e page serves those only when
 * asked (main.tsx), so a spec that loops over the manifest opens every sample through this.
 */
export function manifestSampleUrl(sample: string, options: PageOptions = {}): string {
  const url = e2eUrl(sample, options);
  return hasCursorDataset(sample) ? `${url}&cursor=paged` : url;
}

// A document with a chart type the renderer does not draw.
// pie / donut are drawn since M3, so the old `reserved/pie-chart` sample is `clean/pie-chart` now. The specs that need
// an unsupported chart (a block-level `unsupported` fallback and the `unsupported_chart_type` diagnostic) serve the same
// file with its chartType changed to `scatter` (and x / series to number columns, which scatter requires since M4),
// through the e2e page's `docUrl` parameter. The block id stays "pie".
const UNSUPPORTED_CHART_PATH = "/e2e-doc/unsupported-chart.json";

/**
 * Serves `clean/pie-chart` with `chartType: "scatter"` and returns the e2e page URL that loads it. Call it before
 * `page.goto`. (A `docUrl` page also records the readiness history; what is drawn is the same.)
 */
export async function unsupportedChartUrl(page: Page, options: PageOptions = {}): Promise<string> {
  const doc = JSON.parse(readFileSync(join(SAMPLES_DIR, "clean/pie-chart.json"), "utf8")) as {
    root: { children: { props: { chartType: string; x: string; series: { field: string }[] } }[] };
  };
  const props = doc.root.children[0]!.props;
  props.chartType = "scatter";
  // a scatter chart reads number columns (since M4 the parser checks it), as the react tests do
  props.x = "sales";
  props.series = [{ field: "new" }];
  await page.route(`**${UNSUPPORTED_CHART_PATH}`, (route) => route.fulfill({ json: doc }));
  return `${e2eUrl("clean/pie-chart", options)}&docUrl=${encodeURIComponent(UNSUPPORTED_CHART_PATH)}`;
}
