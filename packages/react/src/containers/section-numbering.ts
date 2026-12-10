/**
 * Section numbers (ADR 0002 D-4): 1, 1.1, 1.1.1, counted over the parsed tree for an effective mode,
 * in the order that mode shows the sections (`layout.report.order` / `layout.dashboard.order`).
 * The tier and the selected switch candidate never change them.
 */
import type { BlockNode, InvalidBlockNode } from "@8sk-tty/distill-schema";
import type { EffectiveMode } from "../internal/contracts.ts";
import { shownInOrder } from "../layout/plan.ts";
import { rendersNothing } from "./switch-logic.ts";

/** `node.path` → the section's number. Sections without a number are absent. */
export type SectionNumbers = ReadonlyMap<string, readonly number[]>;

/**
 * `rawNumbered` reads the raw `props.numbered` of a fallback section. The parsed node does not keep
 * props, so the renderer has no way to pass it today: a titled fallback section is always counted.
 */
export function numberSections(
  root: BlockNode,
  mode: EffectiveMode,
  rawNumbered?: (node: InvalidBlockNode) => unknown,
): SectionNumbers {
  const numbers = new Map<string, readonly number[]>();
  // `count` is how many numbers are used under `prefix` before this node; returns the count after it.
  const visit = (node: BlockNode, prefix: readonly number[], count: number): number => {
    if (node.status !== "ok") {
      const counted =
        node.type === "section" && !!node.title?.trim() && rawNumbered?.(node) !== false;
      if (counted) numbers.set(node.path, [...prefix, count + 1]);
      return counted ? count + 1 : count;
    }
    if (rendersNothing(node, mode, mode === "report")) return count;
    const b = node.block;
    // Every candidate starts at the same position; what follows continues after the largest.
    if (b.type === "switch")
      return Math.max(count, ...node.children.map((child) => visit(child, prefix, count)));
    // Only a grid and a section body reorder their children. `wide` is the tier without overrides.
    const children =
      b.type === "grid" || b.type === "section"
        ? shownInOrder(node.children, mode, "wide")
        : node.children;
    const walkChildren = (under: readonly number[], from: number) =>
      children.reduce((used, child) => visit(child, under, used), from);
    if (b.type !== "section" || !b.title?.trim() || b.props?.numbered === false)
      return walkChildren(prefix, count);
    const own = [...prefix, count + 1];
    numbers.set(node.path, own);
    walkChildren(own, 0);
    return count + 1;
  };
  visit(root, [], 0);
  return numbers;
}

const cache = new WeakMap<BlockNode, Partial<Record<EffectiveMode, SectionNumbers>>>();

/** `numberSections`, computed once per parsed tree and mode. */
export function sectionNumbers(root: BlockNode, mode: EffectiveMode): SectionNumbers {
  let byMode = cache.get(root);
  if (!byMode) cache.set(root, (byMode = {}));
  return (byMode[mode] ??= numberSections(root, mode));
}
