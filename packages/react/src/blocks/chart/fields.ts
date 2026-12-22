// The text of a chart's values (`ResolvedField.format`, docs/design/v1/m6.md 3.1). It is made here, once: an adapter
// formats no cell itself.
import type { Cell, Column, Format } from "@8sk-tty/distill-schema";
import type { Formatters } from "../../types.ts";
import { toFiniteNumber, xFormatterKind } from "./logic.ts";

/** The x categories and ticks, and the fields that are not series, by the column's type; an empty value reads like a missing number. */
export function xFormat(format: Formatters, column: Column | undefined): (value: Cell) => string {
  const kind = xFormatterKind(column?.type);
  return (v) => {
    if (v === null || v === undefined || v === "") return format.number(null);
    switch (kind) {
      case "date":
        return format.date(String(v), column?.format);
      case "datetime":
        return format.datetime(String(v), column?.format);
      case "number": {
        const n = toFiniteNumber(v);
        return n === undefined ? String(v) : format.number(n, column?.format);
      }
      default:
        return String(v);
    }
  };
}

/** A series' values, with the series' own format (else its column's). */
export function valueFormat(format: Formatters, spec: Format | undefined): (value: Cell) => string {
  return (v) => format.number(typeof v === "number" ? v : null, spec);
}
