// Shared e2e fixtures (owner: T0.4). Sample names follow samples/manifest.json.
import { readFileSync } from "node:fs";
import { join } from "node:path";

export const SAMPLES_DIR = join(import.meta.dirname, "../../samples");

export interface Manifest {
  clean: Record<string, { resolvers?: string[] }>;
  compat: Record<
    string,
    { parser: string[]; rendererVersion?: string; parserWithVersion?: string[] }
  >;
  reserved: Record<string, { renderer: string[] }>;
  props: Record<string, { sample: string; mode: string; renderer: string[] }>;
}

export const manifest: Manifest = JSON.parse(
  readFileSync(join(SAMPLES_DIR, "manifest.json"), "utf8"),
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
}

/** URL of the bare e2e page (apps/playground/e2e.html, src/e2e/main.tsx). */
export function e2eUrl(sample: string, options: PageOptions = {}): string {
  const p = new URLSearchParams({ sample });
  for (const [k, v] of Object.entries(options)) if (v !== undefined) p.set(k, String(v));
  return `/e2e.html?${p}`;
}
