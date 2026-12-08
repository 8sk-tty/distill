// Shared e2e fixtures (owner: T0.4). Sample names follow samples/manifest.json.
import { readFileSync } from "node:fs";
import { join } from "node:path";

export const SAMPLES_DIR = join(import.meta.dirname, "../../samples");

export interface Manifest {
  clean: Record<string, { resolvers?: string[] }>;
  compat: Record<string, { parser: string[]; rendererVersion?: string; parserWithVersion?: string[] }>;
  reserved: Record<string, { renderer: string[] }>;
  props: Record<string, { sample: string; mode: string; renderer: string[] }>;
}

export const manifest: Manifest = JSON.parse(readFileSync(join(SAMPLES_DIR, "manifest.json"), "utf8"));

export const WIDTHS = [390, 768, 1280] as const;
export const MODES = ["dashboard", "report"] as const;

/** Playground URL for a sample (see apps/playground/src/main.tsx). */
export function playgroundUrl(sample: string, mode: string = "dashboard"): string {
  return `/?sample=${encodeURIComponent(sample)}&mode=${mode}`;
}
