// Which blocks are in a slide, and in what order: visibility, switch selection, `layout.slides`.
import type { BlockNode, OkBlockNode } from "@8sk-tty/distill-schema";
import { isPageBreak, rendersNothing, resolveSwitch } from "../../containers/switch-logic.ts";
import type { EffectiveMode } from "../../internal/contracts.ts";
import { visibleNodes } from "../../layout/visible.ts";
import { COLUMNS } from "./constants.ts";

/** `EffectiveMode` has no "slides" yet; the helpers only test `visibility` and "dashboard". */
const MODE = "slides" as EffectiveMode;

export type Selection = Readonly<Record<string, string>>;

export interface BlockEntry {
  node: BlockNode;
  /** Takes the whole row whatever its span (a child of a vertical stack). */
  full?: boolean;
  /** Space above, when an opened stack sets it. */
  gap?: number;
  /** Opened wrappers whose source / footnote are drawn below this block, innermost first. */
  footers?: OkBlockNode[];
  /** Switches that opened a wrapper around this block, which is the first it gave. */
  switches?: OkBlockNode[];
  /** Inside a switch candidate: page breaks under this block do nothing (m4.md §3.1). */
  noBreaks?: boolean;
}

/** A block to place, or a request to move to the next slide. */
export type Entry = BlockEntry | "break";

const layoutOf = (node: BlockNode) => (node.status === "ok" ? node.block.layout : undefined);

export const spanOf = (node: BlockNode): number =>
  layoutOf(node)?.slides?.colSpan ?? layoutOf(node)?.colSpan ?? COLUMNS;

export const templateOf = (node: BlockNode) => layoutOf(node)?.slides?.template;

export const isHorizontal = (node: OkBlockNode): boolean =>
  node.block.type === "stack" &&
  (node.block as { props?: { direction?: string } }).props?.direction === "horizontal";

/** Blocks that are drawn: not hidden in slides, not empty, not a page break. */
export const isDrawn = (node: BlockNode): boolean =>
  !isPageBreak(node) && !rendersNothing(node, MODE, false);

/**
 * The drawn candidate of a switch (nested switches followed) and the switches it was reached through,
 * innermost first. `printAs` does not apply to slides.
 */
export function unwrap(
  node: BlockNode,
  selection: Selection,
): { node: BlockNode; switches: OkBlockNode[] } | undefined {
  if (node.status !== "ok" || node.block.type !== "switch") return { node, switches: [] };
  const output = resolveSwitch({
    childNodes: visibleNodes(node.children, MODE),
    allChildren: node.children,
    mode: MODE,
    tier: "wide",
    isStatic: false,
    props: node.block.props as Parameters<typeof resolveSwitch>[0]["props"],
    stateId: selection[node.block.id],
  });
  const inner = output && unwrap(output.selected.node, selection);
  return inner && { node: inner.node, switches: [...inner.switches, node] };
}

export const resolveNode = (node: BlockNode, selection: Selection): BlockNode | undefined =>
  unwrap(node, selection)?.node;

const orderOf = (node: BlockNode) => layoutOf(node)?.slides?.order;

/**
 * The children of a container in slides order. `layout.slides.order` sorts the blocks that have it
 * among their own places. A page break (or an empty grid, vertical stack or section holding one)
 * stays after as many blocks as are written before it.
 */
export function sequence(
  children: readonly BlockNode[],
  drawnIn: (node: BlockNode) => boolean = isDrawn,
): Entry[] {
  const drawn: BlockNode[] = [];
  const breaks: number[] = [];
  for (const child of children) {
    if (drawnIn(child)) drawn.push(child);
    else if (breaksSlide(child)) breaks.push(drawn.length);
  }
  const sorted = drawn
    .filter((n) => orderOf(n) !== undefined)
    .sort((a, b) => orderOf(a)! - orderOf(b)!);
  let next = 0;
  const entries: Entry[] = drawn.map((n) => ({
    node: orderOf(n) === undefined ? n : sorted[next++]!,
  }));
  for (let i = breaks.length - 1; i >= 0; i--) entries.splice(breaks[i]!, 0, "break");
  return entries;
}

/**
 * Whether a block that draws nothing still breaks the slide: it is, or holds under grids, vertical
 * stacks and sections only, a shown `page_break`. Horizontal stacks and switches do not (m4.md §3.1).
 */
function breaksSlide(node: BlockNode): boolean {
  if (node.status !== "ok" || visibleNodes([node], MODE).length === 0) return false;
  if (isPageBreak(node)) return true;
  const { type } = node.block;
  if (type !== "grid" && type !== "stack" && type !== "section") return false;
  return !isHorizontal(node) && node.children.some(breaksSlide);
}

/**
 * Drawn at the top level of the deck: also an empty `cover` section (it draws its own title), and a
 * grid or vertical stack that holds one.
 */
export function isTopDrawn(node: BlockNode): boolean {
  if (isDrawn(node)) return true;
  if (node.status !== "ok" || visibleNodes([node], MODE).length === 0) return false;
  if (isSection(node)) return templateOf(node) === "cover";
  const { type } = node.block;
  if (type !== "grid" && type !== "stack") return false;
  return !isHorizontal(node) && node.children.some(isTopDrawn);
}

/** A top-level section (ADR 0002 D-4): no section or horizontal stack above it. */
export const isSection = (node: BlockNode): node is OkBlockNode & { block: { type: "section" } } =>
  node.status === "ok" && node.block.type === "section";

/** Whether a top-level section is in (or is) this drawn block. */
export function holdsSection(node: BlockNode, selection: Selection): boolean {
  const content = resolveNode(node, selection);
  if (!content || content.status !== "ok") return false;
  if (isSection(content)) return true;
  if (content.block.type !== "grid" && content.block.type !== "stack") return false;
  if (isHorizontal(content)) return false;
  return content.children.some((child) => isTopDrawn(child) && holdsSection(child, selection));
}
