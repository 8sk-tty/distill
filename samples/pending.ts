// A sample marked `"pending": true` in manifest.json is written ahead of the feature it exercises.
// Loaders that list the manifest's samples use this file to skip it until the feature's owner removes the flag.
// Loaders that open a sample by name (renderer-ssr / renderer-frame / renderer-providers tests,
// apps/example-next, the e2e page's `?sample=` through `allSamples` in apps/playground/src/samples.ts)
// do not check the flag.
type Categories = Record<string, Record<string, { pending?: boolean }>>;

/** Whether `sample` ("clean/monthly-report") is marked pending in the manifest. */
export function isPending(manifest: object, sample: string): boolean {
  const [category = "", name = ""] = sample.split("/");
  return (manifest as Categories)[category]?.[name]?.pending === true;
}

/** The manifest without its pending entries. */
export function withoutPending<M extends object>(manifest: M): M {
  return Object.fromEntries(
    Object.entries(manifest as Categories).map(([category, entries]) => [
      category,
      Object.fromEntries(Object.entries(entries).filter(([, entry]) => entry.pending !== true)),
    ]),
  ) as M;
}
