// The text of a block with no rows (design v1/m8.md 3.1): the block's `emptyMessage`; else, when a
// filter bound to its dataset holds a value, "nothing matches"; else "no data".
import type { Block } from "@8sk-tty/distill-schema";
import { replicaBlock } from "@8sk-tty/distill-schema/internal";
import { blockFilters, type FilterSource } from "../data/filtered.ts";
import type { Messages } from "../internal/contracts.ts";

export function emptyText(
  block: Block,
  source: FilterSource,
  messages: Pick<Messages, "empty" | "emptyFiltered">,
): string {
  const own = block.emptyMessage;
  if (own?.trim()) return own;
  // A repeat has no rows of its own: its replicas are filtered like its template. A replica's own
  // filter is left out (`blockFilters` without `replica`): it is not something the reader restricted.
  const filtered =
    blockFilters(block.type === "repeat" ? replicaBlock(block) : block, source).length > 0;
  return filtered ? messages.emptyFiltered : messages.empty;
}
