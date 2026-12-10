/** Heading levels around sections (ADR 0002 D-4). `depth` is `SectionContext.depth`. */
import { useContext } from "react";
import { SectionReactContext } from "../internal/section-context.ts";

export type HeadingLevel = 2 | 3 | 4 | 5 | 6;

/** A section's own heading: h2, one lower per section with a heading around it, down to h6. */
export function sectionHeadingLevel(depth: number): HeadingLevel {
  return Math.min(6, 2 + depth) as HeadingLevel;
}

/** A block's heading: one level below the section around it; h3 outside any section. */
export function blockHeadingLevel(depth: number): HeadingLevel {
  return sectionHeadingLevel(Math.max(1, depth));
}

/** The heading level of a block rendered here. */
export function useBlockHeadingLevel(): HeadingLevel {
  return blockHeadingLevel(useContext(SectionReactContext).depth);
}
