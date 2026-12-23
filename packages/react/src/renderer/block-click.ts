/**
 * The shared part of `onBlockClick` (design v1/m5.md 3.4): the handler a block reads, and the row
 * an event carries.
 */
import { createContext, useContext } from "react";
import type { BlockClickEvent, Row } from "../types.ts";
import { RenderContext } from "./context.ts";

export const BlockClickContext = createContext<((event: BlockClickEvent) => void) | undefined>(
  undefined,
);

/** `undefined` when the host gave no handler, and in a print tree: clicks are screen only. */
export function useBlockClick(): ((event: BlockClickEvent) => void) | undefined {
  const handler = useContext(BlockClickContext);
  const target = useContext(RenderContext)?.target;
  return target === "print" ? undefined : handler;
}

/** A frozen plain copy of a data row. A `__proto__` column stays an ordinary column. */
export function frozenRow(row: Readonly<Row>): Readonly<Row> {
  const copy: Row = {};
  for (const key of Object.keys(row))
    Object.defineProperty(copy, key, { value: row[key], enumerable: true });
  return Object.freeze(copy);
}
