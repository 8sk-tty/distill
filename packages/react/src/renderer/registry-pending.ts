// Block kinds of the schema that this version knows but does not draw yet. For them the frame shows
// the unsupported fallback before any data request (`nodeFallback`), nothing below them is mounted,
// and `analyzeCapabilities` reports each kind once.
// To draw a kind: replace its stub here AND give `DataFrame` (block-frame.tsx) a branch that renders
// it. Replacing the stub alone still ends in the unsupported fallback.
import type { ComponentType } from "react";
import { PageBreak } from "../blocks/page-break/index.tsx";
import { Section } from "../containers/section.tsx";
import { Stack } from "../containers/stack.tsx";

export type PendingBlockType = "stack" | "section" | "page_break";

/** Stands for "not drawn yet". It is never mounted. */
export function UndrawnStub(): null {
  return null;
}

export const PENDING_BLOCKS: Record<PendingBlockType, ComponentType<any>> = {
  stack: Stack,
  section: Section,
  page_break: PageBreak,
};

export function isUndrawnType(type: string): boolean {
  return (
    Object.hasOwn(PENDING_BLOCKS, type) && PENDING_BLOCKS[type as PendingBlockType] === UndrawnStub
  );
}
