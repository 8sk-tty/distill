// What the speaker notes of a slide hold (m4.md 3.5): `props.notes` of the sections on it, and the
// insights on it, whose highlights and concerns are read here.
import type { BlockNode, OkBlockNode } from "@8sk-tty/distill-schema";
import type { PlannedSlide } from "../plan/types.ts";
import { isDrawn, resolveNode, type Selection } from "../plan/tree.ts";

export interface SlideNotes {
  /** Plain text, split on a line feed; nothing else breaks a paragraph. */
  paragraphs: { key: string; text: string }[];
  /** Insights with something to read, or to edit: in document order. */
  insights: OkBlockNode[];
}

const childrenOf = (node: OkBlockNode): readonly BlockNode[] =>
  (node as { children?: readonly BlockNode[] }).children ?? [];

export function slideNotes(root: BlockNode, slide: PlannedSlide, selection: Selection): SlideNotes {
  const placed = new Set<BlockNode>(slide.items.map((item) => item.node));
  const found: SlideNotes = { paragraphs: [], insights: [] };
  // Whether anything of the node is on this slide: its own notes count then.
  const visit = (node: BlockNode, whole: boolean): boolean => {
    const content = resolveNode(node, selection);
    if (content?.status !== "ok") return false;
    // The slide's own section counts even with nothing under it: a title-only cover is a slide.
    if (content !== slide.section && !isDrawn(content)) return false;
    const taken = whole || placed.has(content) || content === slide.section;
    const at = found.paragraphs.length;
    if (taken && content.block.type === "insight") found.insights.push(content);
    let holds = taken;
    for (const child of childrenOf(content)) {
      // Under the section of the slide only what the slide places counts: it may be one of its parts.
      if (visit(child, whole || placed.has(content))) holds = true;
    }
    if (holds && content.block.type === "section") {
      const notes = (content.block.props as { notes?: string } | undefined)?.notes;
      const lines = (notes ?? "").split("\n").filter((line) => line !== "");
      found.paragraphs.splice(
        at,
        0,
        ...lines.map((text, i) => ({ key: `${content.block.id}:${i}`, text })),
      );
    }
    return holds;
  };
  visit(slide.section ?? root, false);
  return found;
}
