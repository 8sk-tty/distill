/**
 * What is drawn: visibility by mode, tier and `when`, containers with nothing in them, and which
 * candidates a switch shows. The renderer and `getInitialQueries` both read it from here, so a
 * server asks for the rows of the blocks the page draws.
 *
 * `values` are the checked filter values (ADR 0002 D-5). Without them `when` is not read.
 * A block that validation replaced by its fallback ignores `when`, `visibility` and `hidden`.
 */
import type { Mode } from "./layout.ts";
import type { BlockNode } from "./parse.ts";
import type { FilterState } from "./query.ts";
import { evaluateWhen } from "./when.ts";

export type Tier = "narrow" | "medium" | "wide" | "print";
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

/**
 * R3: blocks hidden for the mode, by the tier's `hidden` override or by `when` are dropped; invalid
 * nodes stay (they show a fallback).
 */
export function visibleNodes(
  nodes: readonly BlockNode[],
  mode: Mode,
  tier?: Tier,
  values?: FilterState,
): BlockNode[] {
  return nodes.filter((n) => {
    if (n.status === "invalid") return true;
    const { visibility, layout, when } = n.block;
    if (visibility && !visibility.includes(mode)) return false;
    if ((tier === "narrow" || tier === "medium") && layout?.[tier]?.hidden) return false;
    return values === undefined || evaluateWhen(when, values);
  });
}

export function isPageBreak(node: BlockNode): boolean {
  return node.status === "ok" && node.block.type === "page_break";
}

/** A title counts only when it is a non-empty string after trim (an empty title is not a name). */
export function hasText(title: string | undefined): title is string {
  return title !== undefined && title.trim() !== "";
}

/** Candidate name: the child `title` when it has text, else its `id` (an invalid node without either: its path). */
export function candidateLabel(node: BlockNode): string {
  if (node.status === "ok") return hasText(node.block.title) ? node.block.title : node.block.id;
  if (hasText(node.title)) return node.title;
  return node.id ?? node.path;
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
export function selectedCandidate(
  candidates: readonly Candidate[],
  stateId: string | undefined,
  defaultValue: string | undefined,
): Candidate | undefined {
  const fromState = stateId === undefined ? undefined : candidates.find((c) => c.id === stateId);
  if (fromState) return fromState;
  const fromDefault =
    defaultValue === undefined
      ? undefined
      : candidates.find((c) => c.id === defaultValue && c.usable);
  if (fromDefault) return fromDefault;
  return candidates.find((c) => c.usable) ?? candidates[0];
}

/**
 * Default `printAs` (design ch.9): `all` for tabs with 5 or fewer candidates, `current` for a select
 * or for tabs with 6 or more. Uses the DECLARED control (segmented counts as tabs), never the
 * narrow-screen downgrade, and a count that ignores the tier (`effectivePrintAs`), so a printed
 * result does not change with the screen width.
 */
export function defaultPrintAs(control: Control, count: number): "all" | "current" {
  return control === "select" || count >= 6 ? "current" : "all";
}

export function printAsOf(
  props: { control: Control; printAs?: PrintAs | undefined },
  count: number,
): PrintAs {
  return props.printAs ?? defaultPrintAs(props.control, count);
}

/**
 * The `printAs` in effect for a switch. The default counts the candidates that render something
 * with no tier, so `layout.*.hidden` does not change it: `children` are all the declared ones, not
 * those already filtered for a tier.
 */
export function effectivePrintAs(
  props: { control: Control; printAs?: PrintAs | undefined },
  children: readonly BlockNode[],
  mode: Mode,
  isStatic: boolean,
  values?: FilterState,
): PrintAs {
  return printAsOf(props, offeredCandidates(children, mode, isStatic, undefined, values).length);
}

/**
 * Report (also on screen) and every print target have nothing to operate: `printAs` applies. Slides
 * are the exception, in print too: a switch is one block showing its selected candidate (m4.md 3.1).
 */
export function isStaticOutput(mode: Mode, target: "screen" | "print"): boolean {
  return mode === "report" || (target === "print" && mode !== "slides");
}

/** The candidates on the page: the selected one on screen; in static output what `printAs` says. */
export function shownCandidates(
  candidates: readonly Candidate[],
  selected: Candidate,
  isStatic: boolean,
  printAs: PrintAs,
): readonly Candidate[] {
  if (!isStatic || printAs === "current") return [selected];
  return printAs === "hide" ? [] : candidates;
}

export function rendersNothing(
  node: BlockNode,
  mode: Mode,
  isStatic: boolean,
  tier?: Tier,
  values?: FilterState,
): boolean {
  if (node.status !== "ok") return false;
  if (visibleNodes([node], mode, tier, values).length === 0) return true;
  // Slides draw no page break: the slide planner reads it from the node list (`orderWithBreaks`).
  if (node.block.type === "page_break")
    return mode === "slides" || (mode === "dashboard" && tier !== "print");
  if (node.block.type === "grid" || node.block.type === "stack" || node.block.type === "section") {
    // ADR 0002 D-4; a fallback child is content.
    return !node.children.some(
      (child) => !isPageBreak(child) && !rendersNothing(child, mode, isStatic, tier, values),
    );
  }
  if (node.block.type !== "switch") return false;
  if (offeredCandidates(node.children, mode, isStatic, tier, values).length === 0) return true;
  // The default is never "hide".
  return (
    isStatic && mode !== "slides" && (node.block.props as { printAs?: PrintAs }).printAs === "hide"
  );
}

/**
 * Whether a node that renders nothing still asks print for a page break where it sits: it is, or
 * holds, a `page_break` that would print. A `page_break` is nothing as a switch candidate, and of the
 * other candidates only `printAs: "all"` prints more than the selected one.
 */
export function holdsPageBreak(
  node: BlockNode,
  mode: Mode,
  tier?: Tier,
  values?: FilterState,
): boolean {
  if (node.status !== "ok" || visibleNodes([node], mode, tier, values).length === 0) return false;
  const { type } = node.block;
  if (type === "page_break") return true;
  // On slides a break inside a horizontal stack or a switch candidate does nothing (m4.md 3.1).
  if (
    mode === "slides" &&
    type === "stack" &&
    (node.block.props as { direction?: string } | undefined)?.direction === "horizontal"
  )
    return false;
  if (type === "grid" || type === "stack" || type === "section")
    return node.children.some((child) => holdsPageBreak(child, mode, tier, values));
  if (type !== "switch" || mode === "slides") return false;
  const props = node.block.props as { control: Control; printAs?: PrintAs };
  return (
    effectivePrintAs(props, node.children, mode, true, values) === "all" &&
    node.children.some((child) => !isPageBreak(child) && holdsPageBreak(child, mode, tier, values))
  );
}

/**
 * The candidates a switch offers (tabs, options, selection): the children that render something here.
 * A `page_break` is never one: it means nothing as a candidate.
 */
export function offeredCandidates(
  childNodes: readonly BlockNode[],
  mode: Mode,
  isStatic: boolean,
  tier?: Tier,
  values?: FilterState,
): Candidate[] {
  return candidatesOf(
    childNodes.filter(
      (node) => !isPageBreak(node) && !rendersNothing(node, mode, isStatic, tier, values),
    ),
  );
}
