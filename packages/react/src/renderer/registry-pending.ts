// The components of `stack`, `section` and `page_break`. All three are drawn.
// A kind of the schema that is not drawn yet gets `UndrawnStub` here. For it the frame shows the
// unsupported fallback before any data request (`nodeFallback`), nothing below it is mounted, and
// `analyzeCapabilities` reports the kind once. To draw it: replace the stub here AND give
// `DataFrame` (block-frame.tsx) a branch that renders it. Replacing the stub alone still ends in the
// unsupported fallback.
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
