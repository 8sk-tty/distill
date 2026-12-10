// A sample marked `"pending": true` in manifest.json is written ahead of the feature it exercises.
// Every sample loader goes through this file, so it is skipped until the feature's owner removes the flag.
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
