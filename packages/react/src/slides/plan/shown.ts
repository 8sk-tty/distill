// The tree a slide deck is planned and drawn from (m5.md 3.2): the document's without the blocks `when`
// hides, the root included. Paths are kept. Equal inputs give the same object, so what is cached per
// node stays valid.
import type { BlockNode, FilterState } from "@8sk-tty/distill-schema";
import { visibleNodes } from "../../layout/visible.ts";

const cache = new WeakMap<BlockNode, Map<string, BlockNode>>();
/** Narrowed tree → the tree it was made from. */
const wholes = new WeakMap<BlockNode, BlockNode>();

const isHidden = (node: BlockNode, values: FilterState) =>
  node.status === "ok" &&
  node.block.when !== undefined &&
  visibleNodes([node], "slides", undefined, values).length === 0;

/** The paths of the topmost blocks `when` hides. */
export function hiddenPaths(root: BlockNode, values: FilterState | undefined): ReadonlySet<string> {
  const hidden = new Set<string>();
  if (values === undefined) return hidden;
  const find = (node: BlockNode) => {
    if (isHidden(node, values)) hidden.add(node.path);
    else if (node.status === "ok") node.children.forEach(find);
  };
  find(root);
  return hidden;
}

/** Undefined when the root itself is hidden: there is nothing to show. */
export function shownTree(root: BlockNode, values: FilterState | undefined): BlockNode | undefined {
  const hidden = hiddenPaths(root, values);
  if (hidden.size === 0) return root;
  if (hidden.has(root.path)) return undefined;

  let trees = cache.get(root);
  if (!trees) cache.set(root, (trees = new Map()));
  const key = JSON.stringify([...hidden]);
  let tree = trees.get(key);
  if (!tree) {
    const prune = (node: BlockNode): BlockNode => {
      if (node.status !== "ok") return node;
      const children = node.children.filter((child) => !hidden.has(child.path)).map(prune);
      const same =
        children.length === node.children.length &&
        children.every((child, i) => child === node.children[i]);
      return same ? node : { ...node, children };
    };
    trees.set(key, (tree = prune(root)));
    wholes.set(tree, root);
  }
  return tree;
}

/** The tree a narrowed one was made from, for what names a hidden block; `root` itself otherwise. */
export const wholeTree = (root: BlockNode): BlockNode => wholes.get(root) ?? root;
