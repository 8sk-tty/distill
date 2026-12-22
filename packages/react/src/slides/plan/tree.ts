// Which blocks are in a slide, and in what order: visibility, switch selection, `layout.slides`.
import type { BlockNode, OkBlockNode } from "@8sk-tty/distill-schema";
import {
  holdsPageBreak,
  isPageBreak,
  rendersNothing,
  resolveSwitch,
} from "../../containers/switch-logic.ts";
import type { EffectiveMode } from "../../internal/contracts.ts";
import { visibleNodes } from "../../layout/visible.ts";
import { COLUMNS } from "./constants.ts";

/** `EffectiveMode` has no "slides" yet; the helpers only test `visibility` and "dashboard". */
const MODE = "slides" as EffectiveMode;

export type Selection = Readonly<Record<string, string>>;

/** A block to place, or a request to move to the next slide. */
/** `full`: takes the whole row whatever its span (a child of a vertical stack). */
export type Entry = { node: BlockNode; full?: boolean } | "break";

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

/** The drawn candidate of a switch (nested switches followed). `printAs` does not apply to slides. */
export function resolveNode(node: BlockNode, selection: Selection): BlockNode | undefined {
  if (node.status !== "ok" || node.block.type !== "switch") return node;
  const output = resolveSwitch({
    childNodes: visibleNodes(node.children, MODE),
    allChildren: node.children,
    mode: MODE,
    tier: "wide",
    isStatic: false,
    props: node.block.props as Parameters<typeof resolveSwitch>[0]["props"],
    stateId: selection[node.block.id],
  });
  return output && resolveNode(output.selected.node, selection);
}

const orderOf = (node: BlockNode) => layoutOf(node)?.slides?.order;

/**
 * The children of a container in slides order. `layout.slides.order` sorts the blocks that have it
 * among their own places. A page break (or an empty container holding one, as in print) stays after
 * as many blocks as are written before it.
 */
export function sequence(children: readonly BlockNode[]): Entry[] {
  const drawn: BlockNode[] = [];
  const breaks: number[] = [];
  for (const child of children) {
    if (isDrawn(child)) drawn.push(child);
    else if (isPageBreak(child) ? visibleNodes([child], MODE).length > 0 : holds(child))
      breaks.push(drawn.length);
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

const holds = (node: BlockNode) => holdsPageBreak(node, MODE);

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
  return content.children.some((child) => isDrawn(child) && holdsSection(child, selection));
}
