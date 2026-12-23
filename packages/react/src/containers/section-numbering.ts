/**
 * Section numbers (ADR 0002 D-4): 1, 1.1, 1.1.1, counted over the parsed tree for an effective mode,
 * in the order the sections are shown: `layout.report.order` / `layout.dashboard.order` on screen,
 * and always `layout.report.order` in print, because print is laid out with it. Which sections show
 * still follows the mode. The screen tiers and the selected switch candidate never change the numbers.
 * With filter values, a block that its `when` hides takes no number.
 */
import type { BlockNode } from "@8sk-tty/distill-schema";
import { stableStringify } from "@8sk-tty/distill-schema/internal";
import type { EffectiveMode } from "../internal/contracts.ts";
import { shownInOrder } from "../layout/plan.ts";
import type { FilterState, Tier } from "../types.ts";
import { rendersNothing } from "./switch-logic.ts";

/** `node.path` → the section's number. Sections without a number are absent. */
export type SectionNumbers = ReadonlyMap<string, readonly number[]>;

export function numberSections(
  root: BlockNode,
  mode: EffectiveMode,
  tier?: Tier,
  values?: FilterState,
): SectionNumbers {
  const numbers = new Map<string, readonly number[]>();
  // Print is the only tier that changes the numbers. It is static output in both modes.
  const printTier = tier === "print" ? tier : undefined;
  const isStatic = mode === "report" || printTier !== undefined;
  // `count` is how many numbers are used under `prefix` before this node; returns the count after it.
  const visit = (node: BlockNode, prefix: readonly number[], count: number): number => {
    if (node.status !== "ok") {
      const counted = node.type === "section" && !!node.title?.trim() && node.numbered !== false;
      if (counted) numbers.set(node.path, [...prefix, count + 1]);
      return counted ? count + 1 : count;
    }
    if (rendersNothing(node, mode, isStatic, printTier, values)) return count;
    const b = node.block;
    // Every candidate starts at the same position; what follows continues after the largest.
    if (b.type === "switch")
      return Math.max(count, ...node.children.map((child) => visit(child, prefix, count)));
    // Only a grid and a section body reorder their children. In print this is the call the layout
    // makes (`planGrid`); on screen `wide` stands for every width, as the tier without overrides.
    const children =
      b.type === "grid" || b.type === "section"
        ? shownInOrder(node.children, mode, printTier ?? "wide", values)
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

const MAX_KEYS_PER_ROOT = 16;
const cache = new WeakMap<BlockNode, Map<string, SectionNumbers>>();

/** `numberSections`, computed once per parsed tree, mode, screen or print, and filter values. */
export function sectionNumbers(
  root: BlockNode,
  mode: EffectiveMode,
  tier: Tier,
  values?: FilterState,
): SectionNumbers {
  let byKey = cache.get(root);
  if (!byKey) cache.set(root, (byKey = new Map()));
  const key = `${mode} ${tier === "print" ? "print" : "screen"} ${stableStringify(values ?? null)}`;
  let numbers = byKey.get(key);
  if (!numbers) {
    if (byKey.size >= MAX_KEYS_PER_ROOT) byKey.clear();
    byKey.set(key, (numbers = numberSections(root, mode, tier, values)));
  }
  return numbers;
}
