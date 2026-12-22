// A plan made for one document, over the blocks of another: what the deck draws after an edit was
// saved, until the plan of the new document is made.
import type { BlockNode, OkBlockNode } from "@8sk-tty/distill-schema";
import type { SlidePlan } from "./types.ts";

const nameOf = (node: BlockNode): string =>
  JSON.stringify(node.status === "ok" ? [node.block.id, node.block.type] : [node.id, node.type]);

/**
 * The same slides with every block replaced by the one at its path under `root`. Undefined when a
 * block the plan uses is not there any more, or is another one (id, type or validity).
 */
export function rebase(plan: SlidePlan, root: BlockNode): SlidePlan | undefined {
  const byPath = new Map<string, BlockNode>();
  const add = (node: BlockNode) => {
    byPath.set(node.path, node);
    if (node.status === "ok") node.children.forEach(add);
  };
  add(root);

  let same = true;
  const to = <T extends BlockNode>(node: T): T => {
    const next = byPath.get(node.path);
    if (next?.status === node.status && nameOf(next) === nameOf(node)) return next as T;
    same = false;
    return node;
  };
  const all = (nodes: readonly OkBlockNode[]) => nodes.map(to);

  const slides = plan.slides.map((slide) => ({
    ...slide,
    ...(slide.section && { section: to(slide.section) }),
    ...(slide.switches && { switches: all(slide.switches) }),
    items: slide.items.map((item) => ({
      ...item,
      node: to(item.node),
      headings: all(item.headings),
      footers: all(item.footers),
      ...(item.switches && { switches: all(item.switches) }),
      ...(item.frames && {
        frames: new Map([...item.frames].map(([node, frame]) => [to(node), frame] as const)),
      }),
    })),
  }));
  return same ? { ...plan, slides } : undefined;
}
