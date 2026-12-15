/**
 * Open / closed state of collapsible sections. STUB from C2a (the consumer's file, owned by T5):
 * the signatures are frozen here, T5 replaces the bodies (an `accordionGroup` closes its siblings).
 */
import type { ParsedDocument } from "@8sk-tty/distill-schema";
import type { DistillState } from "../types.ts";

/** Stub: sets `openSections[sectionId]`; returns the same object when nothing changes. */
export function applyOpenSection(
  state: DistillState,
  _document: ParsedDocument,
  sectionId: string,
  open: boolean,
): DistillState {
  if (state.openSections?.[sectionId] === open) return state;
  return { ...state, openSections: { ...state.openSections, [sectionId]: open } };
}

/** Stub: the ids of the sections that must be open to show `blockId`, outermost first. */
export function openPathFor(_document: ParsedDocument, _blockId: string): readonly string[] {
  return [];
}
