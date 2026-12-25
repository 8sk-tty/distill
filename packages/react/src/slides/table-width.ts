// How wide a table on a slide is, from the document tree (m4.md 3.1). The environment cannot say: on screen a
// block in a nested grid is given its own span, not its share. The screen, the measuring stage and print all
// hold the same document, so they get the same answer. Where the planner opened a row (m10-rc2.md §4.2),
// the tree no longer says: the width it planned for the item does.
import type { BlockNode } from "@8sk-tty/distill-schema";
import { COLUMNS, CONTENT_WIDTH_PX, GAP_PX } from "./plan/constants.ts";
import {
  holdsSection,
  isDrawn,
  isHorizontal,
  resolveNode,
  spanOf,
  templateOf,
  type Selection,
} from "./plan/tree.ts";

/** Templates that place their blocks at widths of their own. */
const OWN_WIDTHS = new Set<unknown>(["hero", "two-column"]);

/** An item of a row the planner opened, and the share of the slide its planned width is, in columns. */
export interface OpenedWidth {
  readonly node: BlockNode;
  readonly share: number;
}

/** A width in px as a share of the slide, in columns. */
export const shareOfWidth = (width: number): number =>
  ((width + GAP_PX) * COLUMNS) / (CONTENT_WIDTH_PX + GAP_PX);

/**
 * The share of the slide that block `id` is drawn in, in columns (a fraction in a row of 5, say).
 * `undefined` where the tree alone does not say: the block is not found, a template sets the width, or a
 * switch and its candidate ask for different spans. With `opened`, only that item and what is in it are
 * looked at, from its share.
 */
export function slideSpanOf(
  root: BlockNode,
  id: string,
  selection: Selection,
  opened?: OpenedWidth,
): number | undefined {
  /** `top`: not yet inside a section or a horizontal stack, so sections are still opened. */
  const walk = (node: BlockNode, share: number, top: boolean): number | undefined => {
    const content = resolveNode(node, selection);
    if (content?.status !== "ok") return undefined;
    // The planner lays a top-level section, and what wraps one, across the whole slide.
    const own = top && holdsSection(content, selection) ? COLUMNS : share;
    if (content.block.id === id) return spanOf(content) === spanOf(node) ? own : undefined;
    const { type } = content.block;
    if (top && type === "section" && OWN_WIDTHS.has(templateOf(content))) return undefined;
    const row = isHorizontal(content);
    const children = content.children.filter(isDrawn);
    const stillTop = top && type !== "section" && !row;
    for (const child of children) {
      const childShare =
        type === "grid" || type === "section"
          ? (own * spanOf(child)) / COLUMNS
          : row
            ? own / children.length
            : own;
      const found = walk(child, childShare, stillTop);
      if (found !== undefined) return found;
    }
    return undefined;
  };
  if (opened) return walk(opened.node, opened.share, false);
  return isDrawn(root) ? walk(root, spanOf(root), true) : undefined;
}
