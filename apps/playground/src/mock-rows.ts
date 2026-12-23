// Rows generated from column definitions. Apart from samples.ts, which only Vite can load, so `bun test` can use them.
import type { Column } from "@8sk-tty/distill-schema";
import type { Row } from "@8sk-tty/distill";

export function mockValue(column: Column, i: number): Row[string] {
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
