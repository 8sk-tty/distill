// Which samples a page can see. Pure (no `import.meta.glob`), so apps/playground/test/sample-index.test.ts can run it.
import { isPending } from "../../../samples/pending.ts";

/** `<category>/<name>` of a glob path such as `../../../samples/clean/kpi-dashboard.json`. */
export function sampleName(path: string): string {
  return path.replace(/^.*samples\//, "").replace(/\.json$/, "");
}

/**
 * The documents by name. `pending: false` is the playground's list: a sample marked `pending` in the manifest is
 * written ahead of the feature it exercises, so it is left out. `pending: true` keeps them, for a page that opens a
 * sample by name (the e2e page: `?sample=clean/m3-tables` while that sample is pending).
 */
export function indexSamples(
  files: Record<string, unknown>,
  manifest: object,
  { pending }: { pending: boolean },
): Record<string, unknown> {
  return Object.fromEntries(
    Object.entries(files)
      .map(([path, doc]) => [sampleName(path), doc] as const)
      .filter(([name]) => pending || !isPending(manifest, name)),
  );
}
