// The tree a slide deck is planned and drawn from (m5.md 3.2): the document's without the blocks `when`
// hides. Paths are kept. Equal inputs give the same object, so what is cached per node stays valid.
import type { BlockNode, FilterState } from "@8sk-tty/distill-schema";
import { visibleNodes } from "../../layout/visible.ts";

const cache = new WeakMap<BlockNode, Map<string, BlockNode>>();

const isHidden = (node: BlockNode, values: FilterState) =>
  node.status === "ok" &&
  node.block.when !== undefined &&
  visibleNodes([node], "slides", undefined, values).length === 0;

export function shownTree(root: BlockNode, values: FilterState | undefined): BlockNode {
  if (values === undefined) return root;
  const hidden = new Set<BlockNode>();
  const find = (node: BlockNode) => {
    if (node.status !== "ok") return;
    for (const child of node.children) {
      if (isHidden(child, values)) hidden.add(child);
      else find(child);
    }
  };
  find(root);
  if (hidden.size === 0) return root;

  let trees = cache.get(root);
  if (!trees) cache.set(root, (trees = new Map()));
  const key = JSON.stringify([...hidden].map((node) => node.path));
  let tree = trees.get(key);
  if (!tree) {
    const prune = (node: BlockNode): BlockNode => {
      if (node.status !== "ok") return node;
      const children = node.children.filter((child) => !hidden.has(child)).map(prune);
      const same =
        children.length === node.children.length &&
        children.every((child, i) => child === node.children[i]);
      return same ? node : { ...node, children };
    };
    trees.set(key, (tree = prune(root)));
  }
  return tree;
}
