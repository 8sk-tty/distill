// A plan already made, over the blocks of the current tree: what the deck draws after an edit was
// saved or a filter hid or showed blocks, until the next plan is made.
import type { BlockNode, OkBlockNode } from "@8sk-tty/distill-schema";
import { isDrawn } from "./tree.ts";
import type { SlidePlan } from "./types.ts";

const nameOf = (node: BlockNode): string =>
  JSON.stringify(node.status === "ok" ? [node.block.id, node.block.type] : [node.id, node.type]);

/**
 * The same slides with every block replaced by the one at its path under `root`, without the blocks
 * at or under a path of `hidden`. A slide that loses everything, or whose section is hidden or left
 * with nothing to draw (no heading then, m5.md 3.2), stays, empty, so that the slides after it keep
 * their numbers. Undefined when another block the plan uses is not there any more, or
 * is another one (id, type or validity).
 */
export function rebase(
  plan: SlidePlan,
  root: BlockNode,
  hidden: ReadonlySet<string> = new Set(),
): SlidePlan | undefined {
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
  const gone = ({ path }: BlockNode) =>
    [...hidden].some((h) => path === h || path.startsWith(`${h}.`));
  const all = (nodes: readonly OkBlockNode[]) => nodes.filter((n) => !gone(n)).map(to);

  // A section with nothing to draw by design (a title-only cover) was so before, and stays.
  const emptied = (section: OkBlockNode) => isDrawn(section) && !isDrawn(to(section));

  const slides = plan.slides.map(({ section, switches, footers, items, ...slide }) => {
    // With its section gone, so is all that was on the slide. `titleArea` with no section: no title.
    if (section && (gone(section) || emptied(section))) {
      const { group, part, total } = slide;
      return { group, part, total, titleArea: true, items: [] };
    }
    return {
      ...slide,
      ...(section && { section: to(section) }),
      ...(switches && { switches: all(switches) }),
      ...(footers && { footers: all(footers) }),
      items: items
        .filter((item) => !gone(item.node))
        .map((item) => ({
          ...item,
          node: to(item.node),
          headings: all(item.headings),
          footers: all(item.footers),
          ...(item.switches && { switches: all(item.switches) }),
          ...(item.frames && {
            frames: new Map(
              [...item.frames]
                .filter(([node]) => !gone(node))
                .map(([node, frame]) => [to(node), frame] as const),
            ),
          }),
        })),
    };
  });
  return same ? { ...plan, slides } : undefined;
}
