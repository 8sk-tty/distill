import type { BlockNode } from "@8sk-tty/distill-schema";
import type { EffectiveMode } from "../internal/contracts.ts";
import type { Target, Tier } from "../types.ts";

export type Control = "tabs" | "select" | "segmented";
export type PrintAs = "all" | "current" | "hide";

export interface Candidate {
  /** The child block id (the node path for an invalid node without an id). */
  id: string;
  label: string;
  node: BlockNode;
  /** false for an invalid node: it can be shown (as a fallback) but is never a default. */
  usable: boolean;
}

/** Candidate name: the child `title`, else its `id` (an invalid node without either: its path). */
export function candidateLabel(node: BlockNode): string {
  if (node.status === "ok") return node.block.title ?? node.block.id;
  return node.title ?? node.id ?? node.path;
}

/** Candidates are exactly the (already visibility-filtered, R3) children, in order. */
export function candidatesOf(childNodes: readonly BlockNode[]): Candidate[] {
  const taken = new Set<string>();
  return childNodes.map((node) => {
    const own = node.status === "ok" ? node.block.id : (node.id ?? node.path);
    // The parser invalidates both blocks of a duplicate id but keeps the id: the later candidate falls back
    // to its path so ids stay unique (documents without duplicates keep their ids, state is unchanged).
    const id = taken.has(own) ? node.path : own;
    taken.add(id);
    return { id, label: candidateLabel(node), node, usable: node.status === "ok" };
  });
}

/**
 * The shown candidate: the one in state, else `defaultValue`, else the first usable candidate
 * (the parser's `switch_default_not_found` promises "the first usable candidate"; with only
 * invalid candidates, the first). A stale id (gone, hidden) or an unknown / unusable
 * `defaultValue` falls through. Never written back into state: it is computed on every render.
 */
export function selectedCandidate(candidates: readonly Candidate[], stateId: string | undefined, defaultValue: string | undefined): Candidate | undefined {
  const fromState = stateId === undefined ? undefined : candidates.find((c) => c.id === stateId);
  if (fromState) return fromState;
  const fromDefault = defaultValue === undefined ? undefined : candidates.find((c) => c.id === defaultValue && c.usable);
  if (fromDefault) return fromDefault;
  return candidates.find((c) => c.usable) ?? candidates[0];
}

/**
 * Default `printAs` (design ch.9): `all` for tabs with 5 or fewer candidates, `current` for a select
 * or for tabs with 6 or more. Uses the DECLARED control (segmented counts as tabs), never the
 * narrow-screen downgrade, so a printed result does not change with the screen width.
 */
export function defaultPrintAs(control: Control, count: number): "all" | "current" {
  return control === "select" || count >= 6 ? "current" : "all";
}

export function printAsOf(props: { control: Control; printAs?: PrintAs | undefined }, count: number): PrintAs {
  return props.printAs ?? defaultPrintAs(props.control, count);
}

/** The control shown on screen: narrow is always a select; `segmented` (reserved) is rendered as tabs. */
export function chooseControl(control: Control, tier: Tier): "tabs" | "select" {
  if (tier === "narrow" || control === "select") return "select";
  return "tabs";
}

/** Report (also on screen) and every print target have nothing to operate: `printAs` applies. */
export function isStaticOutput(mode: EffectiveMode, target: Target): boolean {
  return mode === "report" || target === "print";
}

/** 「表示中：{label}」 with the placeholder replaced inline (a function replacer: `$` in a label is literal). */
export function currentCandidateText(template: string, label: string): string {
  return template.replace("{label}", () => label);
}
