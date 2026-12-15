/**
 * Source and footnote lines of a block (T3 replaces the body). STUB from C2a: the seam is the
 * return shape `{ notes }`, which the frame renders below the content, in print too.
 */
import type { OkBlockNode } from "@8sk-tty/distill-schema";
import type { BlockOverlay } from "../internal/contracts.ts";

export function useBlockNotes(_node: OkBlockNode): Pick<BlockOverlay, "notes"> {
  return { notes: null };
}
