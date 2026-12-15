/**
 * What the frame asks about one block BEFORE it builds the block's props (rev 3 H2):
 * `useBlockOverlay = compose(useBlockNotes, useEditSlot)`. Each part returns its own keys and the
 * result is the union, so T3 (notes) and T6 (edit) change only their own file. There is no `badges`
 * key: the review badge is drawn by the block itself (`ui/review-badge.tsx`).
 */
import type { OkBlockNode } from "@8sk-tty/distill-schema";
import type { BlockOverlay, UseBlockOverlay } from "../internal/contracts.ts";
import { useBlockNotes } from "./block-notes.tsx";
import { useEditSlot } from "./edit-slot.tsx";
import { useRenderContext } from "./context.ts";

export const useBlockOverlay: UseBlockOverlay = (node: OkBlockNode): BlockOverlay => {
  const { target } = useRenderContext();
  const notes = useBlockNotes(node);
  const edit = useEditSlot(node);
  const overlay: BlockOverlay = { ...edit, ...notes };
  // The print tree never shows the edit button or menu (the copy is read-only).
  if (target === "print") delete overlay.actions;
  return overlay;
};
