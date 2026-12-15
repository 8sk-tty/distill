/**
 * Block DOM ids (A-7). A document's block ids never reach the DOM: two renderers on one page can
 * hold the same ids, and an id may contain characters that are not valid in a selector. The frame
 * writes `<prefix>-b<n>` instead, where the prefix comes from `useId` and `n` is the position of
 * the block in a depth-first walk of the document (the root is 0). Anything that needs to find a
 * block's element (the table of contents, anchors) asks the map built here. A repeated block id
 * (both blocks fall back as duplicate_id, ADR 0002 A-8) belongs to the first node only: the frame
 * passes its node path, and the others get no id, so no id repeats in the page.
 *
 * Only the screen tree writes these ids: the print copy lives in the same page and would repeat
 * them.
 */
import type { BlockNode } from "@8sk-tty/distill-schema";

/**
 * `useId` output is not a CSS-safe token (`:r0:` in React 18, `«r0»` in React 19): keep letters,
 * digits, `_` and `-` only. An empty result becomes "ds", and a leading digit or hyphen gets "ds"
 * in front so the id also works in `#id` selectors.
 */
export function cssSafeIdPrefix(raw: string): string {
  const kept = raw.replace(/[^A-Za-z0-9_-]/g, "");
  if (kept === "") return "ds";
  return /^[0-9-]/.test(kept) ? `ds${kept}` : kept;
}

export interface BlockDomIds {
  /**
   * The DOM id of the block with this document id; undefined if no such block. With `path` (the
   * node that asks), only the node that owns the id gets it: a repeated id belongs to the first
   * node that has it, and the others (which fall back as duplicate_id) must not write it again.
   */
  get(blockId: string, path?: string): string | undefined;
}

/** Numbers every node that has an id, depth first in document order; the first of a repeated id owns it. */
export function createBlockDomIds(root: BlockNode, prefix: string): BlockDomIds {
  const safe = cssSafeIdPrefix(prefix);
  const map = new Map<string, { domId: string; path: string }>();
  let n = 0;
  const visit = (node: BlockNode): void => {
    const id = node.status === "ok" ? node.block.id : node.id;
    if (typeof id === "string" && !map.has(id))
      map.set(id, { domId: `${safe}-b${n}`, path: node.path });
    n += 1;
    if (node.status === "ok") for (const child of node.children) visit(child);
  };
  visit(root);
  return {
    get: (blockId, path) => {
      const owner = map.get(blockId);
      return owner && (path === undefined || owner.path === path) ? owner.domId : undefined;
    },
  };
}
