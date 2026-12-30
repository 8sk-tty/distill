// Shared samples (samples/{clean,compat,reserved,edge}, assumption A3) and a mock resolver generated from columns.
import type { Column } from "@8sk-tty/distill-schema";
import type { Resolver, Row } from "@8sk-tty/distill";
import manifest from "../../../samples/manifest.json";
import { mockValue } from "./mock-rows.ts";
import { replacedDocuments } from "./replaced-document.ts";
import { indexSamples } from "./sample-index.ts";

export { mockRowAt, mockRows } from "./mock-rows.ts";

const files = import.meta.glob("../../../samples/{clean,compat,reserved,edge}/*.json", {
  eager: true,
  import: "default",
});

/** The samples a list shows: pending ones (manifest `pending: true`) are left out. */
export const samples: Record<string, unknown> = replacedDocuments(
  indexSamples(files, manifest, { pending: false }),
);

/** Every sample, pending ones too: for a page that opens one by name (the e2e page). */
export const allSamples: Record<string, unknown> = replacedDocuments(
  indexSamples(files, manifest, { pending: true }),
);

/** Resolver that serves `total` generated rows for any ref dataset (Playground preview). */
export function mockResolver(columns: Column[], total = 100_000): Resolver {
  return async ({ page, pageSize, signal }) => {
    if (signal.aborted) throw new DOMException("aborted", "AbortError");
    const start = page * pageSize;
    const rows: Row[] = [];
    for (let i = start; i < Math.min(start + pageSize, total); i++) {
      rows.push(Object.fromEntries(columns.map((c) => [c.key, mockValue(c, i)])));
    }
    return { rows, total };
  };
}
