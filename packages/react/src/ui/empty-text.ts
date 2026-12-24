// The text of a block with no rows (design v1/m8.md 3.1): the block's `emptyMessage`; else, when a
// filter bound to its dataset holds a value and no row is left, "nothing matches"; else "no data".
import type { Block } from "@8sk-tty/distill-schema";
import { blockFilters, type FilterSource } from "../data/filtered.ts";
import type { Messages } from "../internal/contracts.ts";
import type { DatasetState } from "../types.ts";

/** Whether the filtered data still has rows: a block that draws nothing from them was not filtered to zero. */
export function hasRows(data: DatasetState | undefined): boolean {
  if (data === undefined) return false;
  if (data.kind === "inline") return data.rows.length > 0;
  return (data.total ?? 0) > 0 || (data.kind === "print" && data.rows.length > 0);
}

export function emptyText(
  block: Block,
  source: FilterSource,
  messages: Pick<Messages, "empty" | "emptyFiltered">,
  rowsLeft = false,
): string {
  const own = block.emptyMessage;
  if (own?.trim()) return own;
  // A repeat with no replicas has no rows at all: its replicas come from all rows (`expandRepeat`).
  if (rowsLeft || block.type === "repeat") return messages.empty;
  // A replica's own filter is left out (`blockFilters` without `replica`): it is not something the
  // reader restricted.
  return blockFilters(block, source).length > 0 ? messages.emptyFiltered : messages.empty;
}
