// Shared samples (samples/{clean,compat,reserved,edge}, assumption A3) and a mock resolver generated from columns.
import type { Column } from "@8sk-tty/distill-schema";
import type { Resolver, Row } from "@8sk-tty/distill";
import manifest from "../../../samples/manifest.json";
import { indexSamples } from "./sample-index.ts";

const files = import.meta.glob("../../../samples/{clean,compat,reserved,edge}/*.json", {
  eager: true,
  import: "default",
});

/** The samples a list shows: pending ones (manifest `pending: true`) are left out. */
export const samples: Record<string, unknown> = indexSamples(files, manifest, { pending: false });

/** Every sample, pending ones too: for a page that opens one by name (the e2e page). */
export const allSamples: Record<string, unknown> = indexSamples(files, manifest, { pending: true });

function mockValue(column: Column, i: number): Row[string] {
  switch (column.type) {
    case "number":
      return ((i * 7919) % 100000) + 1000;
    case "boolean":
      return i % 2 === 0;
    case "date":
      return `2026-${String((i % 12) + 1).padStart(2, "0")}-${String((i % 28) + 1).padStart(2, "0")}`;
    case "datetime":
      return `2026-${String((i % 12) + 1).padStart(2, "0")}-${String((i % 28) + 1).padStart(2, "0")}T09:00:00+09:00`;
    default:
      return `${column.label ?? column.key} ${i + 1}`;
  }
}

/** `total` generated rows (the same values `mockResolver` serves), for a resolver that needs them all at once. */
export function mockRows(columns: Column[], total = 100_000): Row[] {
  return Array.from({ length: total }, (_, i) =>
    Object.fromEntries(columns.map((c) => [c.key, mockValue(c, i)])),
  );
}

/** Row `i` of the generated rows (the same values `mockResolver` serves), for the cursor mock (mock-cursor.ts). */
export function mockRowAt(columns: Column[]): (i: number) => Row {
  return (i) => Object.fromEntries(columns.map((c) => [c.key, mockValue(c, i)]));
}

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
